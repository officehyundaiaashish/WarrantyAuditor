/**
 * Audit-it — Supabase Remote Bridge Client (modules/ndms_portal/supabase_client.js)
 *
 * Zero-dependency UMD module providing:
 *  - Persistent Supabase config in localStorage ('supabase_config_v1')
 *  - Backup & Restore export/import helpers
 *  - Real-time NDMS job execution over Supabase PostgREST + Realtime WebSocket
 *    (with automatic REST polling fallback + optional local extension bridge fallback)
 *  - Live host PC / NDMS session presence monitoring ('ndms_bridge_status')
 *  - Self-contained responsive Settings card renderer (works across all 4 UI densities)
 */
(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.NdmsSupabaseClient = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const STORAGE_KEY = 'supabase_config_v1';
    const DEFAULT_CFG = { url: '', anonKey: '', channelId: 'default', enabled: true };

    const SUPABASE_SETUP_SQL = `-- Run once in Supabase SQL Editor (Project -> SQL Editor -> New Query)
create table if not exists public.ndms_bridge_jobs (
  id uuid primary key default gen_random_uuid(),
  channel_id text not null default 'default',
  action text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','processing','done','error','cancelled')),
  result jsonb,
  error text,
  requester text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists idx_ndms_bridge_jobs_poll
  on public.ndms_bridge_jobs (channel_id, status, created_at);

create table if not exists public.ndms_bridge_status (
  channel_id text primary key,
  online boolean not null default false,
  site_open boolean not null default false,
  logged_in boolean not null default false,
  dealer_code text default '',
  ext_version text default '',
  last_seen_at timestamptz not null default now()
);

alter table public.ndms_bridge_jobs enable row level security;
alter table public.ndms_bridge_status enable row level security;

drop policy if exists "ndms_jobs_anon_all" on public.ndms_bridge_jobs;
create policy "ndms_jobs_anon_all" on public.ndms_bridge_jobs
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "ndms_status_anon_all" on public.ndms_bridge_status;
create policy "ndms_status_anon_all" on public.ndms_bridge_status
  for all to anon, authenticated using (true) with check (true);

alter table public.ndms_bridge_jobs replica identity full;
alter table public.ndms_bridge_status replica identity full;

do $$ begin
  alter publication supabase_realtime add table public.ndms_bridge_jobs;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.ndms_bridge_status;
exception when duplicate_object then null; end $$;`;

    let ws = null;
    let wsState = 'disconnected';
    let wsRef = 0;
    let wsHbTimer = null;
    let wsReconnectTimer = null;
    let wsReconnectDelay = 2500;
    let statusPollTimer = null;
    let jobListeners = new Map(); // jobId -> fn(row)
    let statusListeners = new Set();
    let currentStatus = {
        configured: false,
        enabled: true,
        transport: 'none', // supabase | local | none
        wsState: 'disconnected',
        pcOnline: false,
        siteOpen: false,
        loggedIn: false,
        dealerCode: '',
        extVersion: '',
        lastSeenAt: '',
        error: ''
    };

    function normalizeUrl(raw) {
        const s = String(raw || '').trim().replace(/\/+$/, '');
        if (!s) return '';
        return /^https?:\/\//i.test(s) ? s : ('https://' + s);
    }

    function normalizeChannel(raw) {
        return String(raw || '').trim().replace(/[^a-zA-Z0-9._-]/g, '') || 'default';
    }

    function getConfig() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return Object.assign({}, DEFAULT_CFG);
            const obj = JSON.parse(raw);
            return {
                url: normalizeUrl(obj.url || obj.supabaseUrl || ''),
                anonKey: String(obj.anonKey || obj.supabaseAnonKey || '').trim(),
                channelId: normalizeChannel(obj.channelId || obj.supabaseChannelId || 'default'),
                enabled: obj.enabled !== false && obj.enabled !== 'false'
            };
        } catch (_) {
            return Object.assign({}, DEFAULT_CFG);
        }
    }

    function isConfigured(cfg) {
        const c = cfg || getConfig();
        return !!(c.url && c.anonKey && /^https:\/\//i.test(c.url));
    }

    function saveConfig(cfg) {
        const clean = {
            url: normalizeUrl(cfg && cfg.url),
            anonKey: String((cfg && cfg.anonKey) || '').trim(),
            channelId: normalizeChannel(cfg && cfg.channelId),
            enabled: !(cfg && (cfg.enabled === false || cfg.enabled === 'false'))
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
        restartMonitoring();
        return clean;
    }

    function clearConfig() {
        localStorage.removeItem(STORAGE_KEY);
        stopMonitoring();
        currentStatus = Object.assign({}, currentStatus, {
            configured: false,
            transport: 'none',
            pcOnline: false,
            siteOpen: false,
            loggedIn: false,
            dealerCode: '',
            lastSeenAt: '',
            error: ''
        });
        emitStatus();
    }

    function exportConfigForBackup() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw || '';
        } catch (_) {
            return '';
        }
    }

    function importConfigFromBackup(raw) {
        if (!raw) return false;
        try {
            const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
            if (!obj || typeof obj !== 'object') return false;
            const clean = {
                url: normalizeUrl(obj.url || obj.supabaseUrl || ''),
                anonKey: String(obj.anonKey || obj.supabaseAnonKey || '').trim(),
                channelId: normalizeChannel(obj.channelId || obj.supabaseChannelId || 'default'),
                enabled: obj.enabled !== false && obj.enabled !== 'false'
            };
            localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
            if (clean.url && clean.anonKey && clean.enabled && typeof restartMonitoring === 'function') {
                setTimeout(() => restartMonitoring(), 50);
            }
            return true;
        } catch (_) {
            return false;
        }
    }

    function headers(cfg, extra) {
        return Object.assign({
            'apikey': cfg.anonKey,
            'Authorization': 'Bearer ' + cfg.anonKey,
            'Content-Type': 'application/json'
        }, extra || {});
    }

    async function supaFetch(path, opts, cfgOverride) {
        const cfg = cfgOverride || getConfig();
        if (!isConfigured(cfg)) throw new Error('Supabase is not configured. Open Settings -> Supabase Remote Bridge.');
        const resp = await fetch(cfg.url + path, Object.assign({}, opts || {}, {
            headers: headers(cfg, opts && opts.headers)
        }));
        const text = await resp.text();
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch (_) { json = null; }
        if (!resp.ok) {
            const msg = (json && (json.message || json.hint || json.error || json.details)) || text.slice(0, 220) || ('HTTP ' + resp.status);
            const err = new Error(msg);
            err.status = resp.status;
            throw err;
        }
        return json;
    }

    function emitStatus() {
        const snap = Object.assign({}, currentStatus);
        statusListeners.forEach(fn => {
            try { fn(snap); } catch (_) {}
        });
    }

    function onStatusChange(fn) {
        if (typeof fn !== 'function') return () => {};
        statusListeners.add(fn);
        try { fn(Object.assign({}, currentStatus)); } catch (_) {}
        return () => statusListeners.delete(fn);
    }

    function applyStatusRow(row) {
        const cfg = getConfig();
        if (!row) {
            currentStatus = Object.assign({}, currentStatus, {
                configured: isConfigured(cfg),
                enabled: cfg.enabled,
                transport: isConfigured(cfg) && cfg.enabled ? 'supabase' : 'none',
                pcOnline: false,
                siteOpen: false,
                loggedIn: false,
                dealerCode: '',
                extVersion: '',
                lastSeenAt: ''
            });
            emitStatus();
            return;
        }
        const ageMs = row.last_seen_at ? (Date.now() - new Date(row.last_seen_at).getTime()) : Infinity;
        const fresh = ageMs < 60000;
        currentStatus = Object.assign({}, currentStatus, {
            configured: isConfigured(cfg),
            enabled: cfg.enabled,
            transport: 'supabase',
            pcOnline: !!row.online && fresh,
            siteOpen: !!row.site_open && fresh,
            loggedIn: !!row.logged_in && fresh,
            dealerCode: row.dealer_code || '',
            extVersion: row.ext_version || '',
            lastSeenAt: row.last_seen_at || '',
            error: ''
        });
        emitStatus();
    }

    async function refreshStatus() {
        const cfg = getConfig();
        if (!isConfigured(cfg) || !cfg.enabled) {
            const localOk = await checkLocalBridgeQuick(400);
            currentStatus = Object.assign({}, currentStatus, {
                configured: isConfigured(cfg),
                enabled: cfg.enabled,
                transport: localOk ? 'local' : 'none',
                wsState: 'disconnected',
                pcOnline: localOk && localOk.siteOpen !== undefined ? true : false,
                siteOpen: !!(localOk && localOk.siteOpen),
                loggedIn: !!(localOk && localOk.loggedIn),
                dealerCode: (localOk && localOk.user) || '',
                error: ''
            });
            emitStatus();
            return Object.assign({}, currentStatus);
        }
        try {
            const rows = await supaFetch(
                `/rest/v1/ndms_bridge_status?channel_id=eq.${encodeURIComponent(cfg.channelId)}&limit=1`,
                { method: 'GET' },
                cfg
            );
            applyStatusRow(Array.isArray(rows) ? rows[0] : null);
        } catch (err) {
            currentStatus = Object.assign({}, currentStatus, {
                configured: true,
                enabled: cfg.enabled,
                transport: 'supabase',
                pcOnline: false,
                error: String((err && err.message) || err)
            });
            emitStatus();
        }
        return Object.assign({}, currentStatus);
    }

    function checkLocalBridgeQuick(timeoutMs = 500) {
        return new Promise((resolve) => {
            const reqId = 'supa_lp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
            let done = false;
            const onMsg = (e) => {
                if (!e || !e.data || e.data.type !== 'NDMS_BRIDGE_PONG' || e.data.requestId !== reqId) return;
                done = true;
                window.removeEventListener('message', onMsg);
                resolve(e.data);
            };
            window.addEventListener('message', onMsg);
            window.postMessage({ type: 'NDMS_BRIDGE_PING', requestId: reqId }, '*');
            setTimeout(() => {
                if (done) return;
                window.removeEventListener('message', onMsg);
                resolve(null);
            }, timeoutMs);
        });
    }

    function execLocalBridge(action, payload, timeoutMs = 45000) {
        return new Promise((resolve, reject) => {
            const reqId = 'supa_le_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
            let done = false;
            const timer = setTimeout(() => {
                if (done) return;
                done = true;
                window.removeEventListener('message', onMsg);
                reject(new Error('Local NDMS Desk extension did not respond.'));
            }, timeoutMs);
            function onMsg(e) {
                if (!e || !e.data || e.data.type !== 'NDMS_REMOTE_EXEC_RESULT' || e.data.requestId !== reqId) return;
                if (done) return;
                done = true;
                clearTimeout(timer);
                window.removeEventListener('message', onMsg);
                if (e.data.ok) resolve(e.data.result);
                else reject(new Error(e.data.error || 'Local bridge request failed.'));
            }
            window.addEventListener('message', onMsg);
            window.postMessage({ type: 'NDMS_REMOTE_EXEC', requestId: reqId, action, payload: payload || {} }, '*');
        });
    }

    // ─── REALTIME WEBSOCKET (Phoenix v1) ───────────────────────────────────────
    function stopWs() {
        clearTimeout(wsReconnectTimer);
        wsReconnectTimer = null;
        clearInterval(wsHbTimer);
        wsHbTimer = null;
        if (ws) {
            try { ws.onclose = null; ws.close(); } catch (_) {}
            ws = null;
        }
        wsState = 'disconnected';
    }

    function connectWs() {
        stopWs();
        const cfg = getConfig();
        if (!isConfigured(cfg) || !cfg.enabled) return;
        const wsBase = cfg.url.replace(/^http/i, 'ws');
        const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(cfg.anonKey)}&vsn=1.0.0`;
        wsState = 'connecting';
        currentStatus.wsState = wsState;
        emitStatus();

        try {
            const sock = new WebSocket(wsUrl);
            ws = sock;
            const jobsTopic = 'realtime:public:ndms_bridge_jobs';
            const statusTopic = 'realtime:public:ndms_bridge_status';

            sock.onopen = () => {
                wsReconnectDelay = 2500;
                sock.send(JSON.stringify({
                    topic: jobsTopic,
                    event: 'phx_join',
                    payload: {
                        config: {
                            broadcast: { self: false },
                            presence: { key: '' },
                            postgres_changes: [{
                                event: 'UPDATE',
                                schema: 'public',
                                table: 'ndms_bridge_jobs',
                                filter: `channel_id=eq.${cfg.channelId}`
                            }]
                        }
                    },
                    ref: String(++wsRef)
                }));
                sock.send(JSON.stringify({
                    topic: statusTopic,
                    event: 'phx_join',
                    payload: {
                        config: {
                            broadcast: { self: false },
                            presence: { key: '' },
                            postgres_changes: [{
                                event: '*',
                                schema: 'public',
                                table: 'ndms_bridge_status',
                                filter: `channel_id=eq.${cfg.channelId}`
                            }]
                        }
                    },
                    ref: String(++wsRef)
                }));
                clearInterval(wsHbTimer);
                wsHbTimer = setInterval(() => {
                    if (sock.readyState === WebSocket.OPEN) {
                        try {
                            sock.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++wsRef) }));
                        } catch (_) {}
                    }
                }, 25000);
            };

            sock.onmessage = (ev) => {
                let msg;
                try { msg = JSON.parse(ev.data); } catch (_) { return; }
                if (msg.event === 'phx_reply' && msg.topic === jobsTopic && msg.payload && msg.payload.status === 'ok') {
                    wsState = 'connected';
                    currentStatus.wsState = 'connected';
                    emitStatus();
                } else if (msg.event === 'postgres_changes' && msg.payload && msg.payload.data) {
                    const data = msg.payload.data;
                    const rec = data.record || data.new;
                    if (!rec) return;
                    if (data.table === 'ndms_bridge_status' && rec.channel_id === cfg.channelId) {
                        applyStatusRow(rec);
                    } else if (data.table === 'ndms_bridge_jobs' && rec.id) {
                        const fn = jobListeners.get(rec.id);
                        if (fn) fn(rec);
                    }
                }
            };

            sock.onerror = () => { wsState = 'disconnected'; };
            sock.onclose = () => {
                clearInterval(wsHbTimer);
                ws = null;
                wsState = 'disconnected';
                currentStatus.wsState = 'disconnected';
                emitStatus();
                if (isConfigured(getConfig()) && getConfig().enabled) {
                    const d = wsReconnectDelay;
                    wsReconnectDelay = Math.min(wsReconnectDelay * 1.6, 30000);
                    wsReconnectTimer = setTimeout(connectWs, d);
                }
            };
        } catch (_) {
            wsState = 'disconnected';
        }
    }

    function stopMonitoring() {
        stopWs();
        clearInterval(statusPollTimer);
        statusPollTimer = null;
    }

    function restartMonitoring() {
        stopMonitoring();
        const cfg = getConfig();
        if (!isConfigured(cfg) || !cfg.enabled) {
            refreshStatus();
            return;
        }
        connectWs();
        refreshStatus();
        statusPollTimer = setInterval(refreshStatus, 12000);
    }

    // ─── EXECUTE REMOTE NDMS ACTION (REALTIME + POLLING FALLBACK) ─────────────
    async function exec(action, payload, opts) {
        const options = opts || {};
        const timeoutMs = options.timeoutMs || 45000;
        const cfg = getConfig();

        if (!isConfigured(cfg) || !cfg.enabled) {
            // Try local extension bridge transparently if running on same PC
            const local = await checkLocalBridgeQuick(500);
            if (local && local.connected && !local.disconnected) {
                return await execLocalBridge(action, payload, timeoutMs);
            }
            throw new Error('Supabase is not configured. Open Settings -> Supabase Remote Bridge to connect.');
        }

        const requester = (() => {
            try { return (localStorage.getItem('gdrive_user_email') || 'audit-it-user').slice(0, 60); } catch (_) { return 'audit-it-user'; }
        })();

        // 1. Insert job row
        const inserted = await supaFetch('/rest/v1/ndms_bridge_jobs', {
            method: 'POST',
            headers: { 'Prefer': 'return=representation' },
            body: JSON.stringify({
                channel_id: cfg.channelId,
                action,
                payload: payload || {},
                status: 'pending',
                requester
            })
        }, cfg);

        const job = Array.isArray(inserted) ? inserted[0] : inserted;
        if (!job || !job.id) throw new Error('Failed to queue request on Supabase.');
        const jobId = job.id;

        if (wsState !== 'connected') connectWs();

        // 2. Await completion via Realtime UPDATE + fallback REST poll
        return await new Promise((resolve, reject) => {
            let settled = false;
            let pollTimer = null;
            let timeoutTimer = null;

            const cleanup = () => {
                jobListeners.delete(jobId);
                clearInterval(pollTimer);
                clearTimeout(timeoutTimer);
            };

            const deleteJobRow = () => {
                supaFetch(`/rest/v1/ndms_bridge_jobs?id=eq.${encodeURIComponent(jobId)}`, {
                    method: 'DELETE',
                    headers: { 'Prefer': 'return=minimal' }
                }, cfg).catch(() => {});
            };

            const handleRow = (row) => {
                if (settled || !row) return;
                if (row.status === 'done') {
                    settled = true;
                    cleanup();
                    deleteJobRow();
                    resolve(row.result);
                } else if (row.status === 'error') {
                    settled = true;
                    cleanup();
                    deleteJobRow();
                    reject(new Error(row.error || 'Remote NDMS request failed.'));
                } else if (row.status === 'cancelled') {
                    settled = true;
                    cleanup();
                    deleteJobRow();
                    reject(new Error('Request was cancelled.'));
                }
            };

            jobListeners.set(jobId, handleRow);

            const checkOnce = async () => {
                if (settled) return;
                try {
                    const rows = await supaFetch(
                        `/rest/v1/ndms_bridge_jobs?id=eq.${encodeURIComponent(jobId)}&select=id,status,result,error&limit=1`,
                        { method: 'GET' },
                        cfg
                    );
                    if (Array.isArray(rows) && rows[0]) handleRow(rows[0]);
                } catch (_) {}
            };

            pollTimer = setInterval(checkOnce, 1400);
            setTimeout(checkOnce, 500);

            timeoutTimer = setTimeout(() => {
                if (settled) return;
                settled = true;
                cleanup();
                deleteJobRow();
                reject(new Error('Timed out waiting for NDMS Desk on your host PC. Make sure the PC is on, Chrome is open, and NDMS is logged in.'));
            }, timeoutMs);
        });
    }

    async function testConnection(cfgOverride) {
        const cfg = cfgOverride ? {
            url: normalizeUrl(cfgOverride.url),
            anonKey: String(cfgOverride.anonKey || '').trim(),
            channelId: normalizeChannel(cfgOverride.channelId),
            enabled: true
        } : getConfig();
        if (!isConfigured(cfg)) {
            return { ok: false, error: 'Please enter a valid https:// Supabase Project URL and Anon Key.' };
        }
        try {
            const statusRows = await supaFetch(
                `/rest/v1/ndms_bridge_status?channel_id=eq.${encodeURIComponent(cfg.channelId)}&limit=1`,
                { method: 'GET' },
                cfg
            );
            await supaFetch('/rest/v1/ndms_bridge_jobs?select=id&limit=1', { method: 'GET' }, cfg);
            const row = Array.isArray(statusRows) ? statusRows[0] : null;
            const ageMs = row && row.last_seen_at ? (Date.now() - new Date(row.last_seen_at).getTime()) : Infinity;
            const pcOnline = !!(row && row.online && ageMs < 60000);
            return {
                ok: true,
                pcOnline,
                loggedIn: !!(pcOnline && row.logged_in),
                dealerCode: (row && row.dealer_code) || '',
                message: pcOnline
                    ? `Connected! Host PC online${row.dealer_code ? ' · ' + row.dealer_code : ''}${row.logged_in ? ' (NDMS Logged In)' : ' (NDMS Logged Out)'}`
                    : 'Supabase reachable! Waiting for NDMS Desk extension heartbeat on this channel.'
            };
        } catch (err) {
            const msg = String((err && err.message) || err);
            const missingTable = /does not exist|Could not find the table|PGRST205/i.test(msg);
            return {
                ok: false,
                missingTable,
                error: missingTable
                    ? 'Connected, but bridge tables are missing. Click "Copy SQL" and run it once in Supabase SQL Editor.'
                    : msg
            };
        }
    }

    // ─── SETTINGS CARD UI (reusable in #screen-settings AND NDMS modal) ───────
    function injectSettingsStyles() {
        if (document.getElementById('supa-settings-styles')) return;
        const st = document.createElement('style');
        st.id = 'supa-settings-styles';
        st.textContent = `
        .supa-card { width:100%; box-sizing:border-box; }
        .supa-card * { box-sizing:border-box; }
        .supa-head { display:flex; align-items:flex-start; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
        .supa-head-title { display:flex; flex-direction:column; align-items:flex-start; gap:6px; min-width:0; }
        .supa-head-title h4 { margin:0; font-size:0.98rem; font-weight:800; color:var(--text-main,#0f172a); }
        .supa-pill { display:inline-flex; align-items:center; gap:5px; padding:3px 10px; border-radius:999px !important; font-size:0.7rem; font-weight:800; white-space:nowrap; }
        .supa-pill.ok { background:rgba(16,185,129,0.14); color:#059669; border:1px solid rgba(16,185,129,0.35); }
        .supa-pill.warn { background:rgba(245,158,11,0.14); color:#b45309; border:1px solid rgba(245,158,11,0.35); }
        .supa-pill.err { background:rgba(239,68,68,0.14); color:#dc2626; border:1px solid rgba(239,68,68,0.35); }
        .supa-pill.idle { background:rgba(100,116,139,0.12); color:var(--text-muted,#64748b); border:1px solid var(--border,#e2e8f0); }
        .supa-desc { font-size:0.78rem; color:var(--text-muted,#64748b); line-height:1.45; margin:0 0 12px 0; }
        .supa-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
        .supa-field { display:flex; flex-direction:column; gap:4px; min-width:0; }
        .supa-field.full { grid-column:1 / -1; }
        .supa-field label { font-size:0.72rem; font-weight:700; color:var(--text-muted,#64748b); }
        .supa-field .input, .supa-field input { margin:0 !important; width:100%; min-width:0; border-radius:999px !important; padding-left:14px !important; }
        .supa-key-row { display:flex; align-items:center; position:relative; width:100%; overflow:visible; }
        .supa-key-row .input, .supa-key-row input { flex:1; min-width:0; height:38px !important; min-height:38px !important; margin:0 !important; padding-left:14px !important; padding-right:42px !important; border-radius:999px !important; box-sizing:border-box !important; }
        .supa-eye-btn { position:absolute; right:8px; top:50%; transform:translateY(-50%); width:24px !important; height:24px !important; min-width:24px !important; min-height:24px !important; aspect-ratio:1/1 !important; margin:0 !important; padding:0 !important; border-radius:50% !important; border:1px solid var(--border,#cbd5e1); background:var(--bg-base,#f8fafc); color:var(--text-muted,#64748b); display:inline-flex; align-items:center; justify-content:center; cursor:pointer; flex-shrink:0; z-index:2; transition:color 0.15s ease, border-color 0.15s ease, background 0.15s ease; }
        .supa-eye-btn svg { width:13px; height:13px; display:block; }
        @media (max-width:640px) {
            .supa-key-row .input, .supa-key-row input { height:38px !important; min-height:38px !important; padding-right:40px !important; }
            .supa-eye-btn { right:8px !important; width:22px !important; height:22px !important; min-width:22px !important; min-height:22px !important; aspect-ratio:1/1 !important; border-radius:50% !important; }
            .supa-eye-btn svg { width:12px !important; height:12px !important; }
        }
        .supa-eye-btn:hover { color:var(--primary,#348f85); border-color:var(--primary,#348f85); background:rgba(52,143,133,0.08); }
        .supa-toggle-wrap { display:inline-flex; align-items:center; gap:8px; font-size:0.74rem; font-weight:700; color:var(--text-main,#1e293b); cursor:pointer; white-space:nowrap; user-select:none; }
        .supa-toggle-wrap input { position:absolute; opacity:0; width:0; height:0; pointer-events:none; }
        .supa-toggle-track { position:relative; width:36px; height:20px; border-radius:9999px; background:rgba(100,116,139,0.28); border:1px solid var(--border,#cbd5e1); transition:background 0.2s ease, border-color 0.2s ease; flex-shrink:0; }
        .supa-toggle-track::after { content:''; position:absolute; top:2px; left:2px; width:14px; height:14px; border-radius:50%; background:#fff; box-shadow:0 1px 3px rgba(15,23,42,0.22); transition:transform 0.22s cubic-bezier(0.22,1,0.36,1); }
        .supa-toggle-wrap input:checked + .supa-toggle-track { background:var(--primary,#348f85); border-color:var(--primary,#348f85); }
        .supa-toggle-wrap input:checked + .supa-toggle-track::after { transform:translateX(16px); }
        .supa-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; align-items:center; }
        .supa-actions .btn { width:auto !important; margin:0 !important; flex:1 1 auto; min-width:108px; justify-content:center; border-radius:9999px !important; }
        .supa-feedback { margin-top:10px; font-size:0.75rem; line-height:1.4; padding:8px 14px; border-radius:999px !important; border:1px solid var(--border,#e2e8f0); background:var(--bg-base,#f8fafc); color:var(--text-muted,#64748b); overflow-wrap:anywhere; }
        .supa-feedback.ok { background:rgba(16,185,129,0.08); border-color:rgba(16,185,129,0.35); color:#047857; }
        .supa-feedback.err { background:rgba(239,68,68,0.08); border-color:rgba(239,68,68,0.35); color:#b91c1c; }
        .supa-feedback.warn { background:rgba(245,158,11,0.08); border-color:rgba(245,158,11,0.35); color:#b45309; }
        @media (max-width:640px) {
            .supa-grid { grid-template-columns:1fr; gap:8px; }
            .supa-actions .btn { min-width:0; flex:1 1 calc(50% - 4px); }
        }
        html[data-compact="3"] .supa-head { margin-bottom:8px; }
        html[data-compact="3"] .supa-desc { font-size:0.74rem; margin-bottom:8px; }
        html[data-compact="4"] .supa-head { margin-bottom:6px; gap:6px; }
        html[data-compact="4"] .supa-desc { font-size:0.72rem; margin-bottom:6px; }
        html[data-compact="4"] .supa-actions { gap:6px; margin-top:8px; }
        `;
        document.head.appendChild(st);
    }

    function renderSettingsCard(container, opts) {
        if (!container) return;
        injectSettingsStyles();
        const options = opts || {};
        const cfg = getConfig();
        const uid = 'supa_' + Math.random().toString(36).slice(2, 7);

        container.innerHTML = `
            <div class="${options.bare ? '' : 'card '}supa-card">
                <div class="supa-head">
                    <div class="supa-head-title">
                        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                            <span style="width:28px;height:28px;border-radius:8px;background:rgba(16,185,129,0.14);color:#059669;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>
                            </span>
                            <h4>Supabase Remote Bridge (NDMS)</h4>
                        </div>
                    </div>
                    <label class="supa-toggle-wrap" title="Enable or pause Supabase bridge">
                        <input type="checkbox" id="${uid}_enabled" ${cfg.enabled ? 'checked' : ''}>
                        <span class="supa-toggle-track"></span>
                        <span>Enabled</span>
                    </label>
                </div>
                <div class="supa-grid">
                    <div class="supa-field">
                        <label for="${uid}_url">Supabase Project URL</label>
                        <input type="url" id="${uid}_url" class="input" data-no-keypad="1" autocomplete="off" spellcheck="false" placeholder="https://xxxx.supabase.co" style="border-radius:999px !important;" value="${(cfg.url || '').replace(/"/g, '&quot;')}">
                    </div>
                    <div class="supa-field">
                        <label for="${uid}_ch">Bridge Channel ID</label>
                        <input type="text" id="${uid}_ch" class="input" data-no-keypad="1" autocomplete="off" spellcheck="false" placeholder="e.g. N3235" style="border-radius:999px !important;" value="${(cfg.channelId || 'default').replace(/"/g, '&quot;')}">
                    </div>
                    <div class="supa-field full">
                        <label for="${uid}_key">Supabase Anon / Publishable Key</label>
                        <div class="supa-key-row">
                            <input type="text" id="${uid}_key" class="input" data-no-keypad="1" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="eyJhbGciOi... or sb_publishable_..." style="-webkit-text-security:disc;border-radius:999px !important;padding-right:40px !important;" value="${(cfg.anonKey || '').replace(/"/g, '&quot;')}">
                            <button type="button" class="supa-eye-btn" id="${uid}_eye" title="Show key" aria-label="Show key">
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                            </button>
                        </div>
                    </div>
                </div>
                <div class="supa-actions">
                    <button type="button" class="btn primary" id="${uid}_save">Save &amp; Connect</button>
                    <button type="button" class="btn" id="${uid}_test">Test Connection</button>
                    <button type="button" class="btn danger" id="${uid}_clear">Disconnect</button>
                </div>
                <div class="supa-feedback" id="${uid}_msg" style="border-radius:999px !important;">Ready.</div>
            </div>
        `;
        // Place status pill directly to the left of the modal Close button when inside #npModalBg
        const oldHeadPill = document.getElementById('supaModalHeadPill');
        if (oldHeadPill) oldHeadPill.remove();
        const pillElHost = document.createElement('span');
        pillElHost.className = 'supa-pill idle';
        pillElHost.id = uid + '_pill';
        pillElHost.textContent = 'Checking...';
        pillElHost.style.marginLeft = 'auto';
        const modalClose = container.closest && container.closest('#npModalBg') ? document.getElementById('npMClose') : null;
        if (modalClose && modalClose.parentElement) {
            pillElHost.setAttribute('data-supa-head-pill', '1');
            modalClose.parentElement.querySelectorAll('[data-supa-head-pill]').forEach(el => el.remove());
            modalClose.parentElement.insertBefore(pillElHost, modalClose);
        } else {
            const ht = container.querySelector('.supa-head-title');
            if (ht) ht.appendChild(pillElHost);
        }

        const urlEl = document.getElementById(uid + '_url');
        const chEl = document.getElementById(uid + '_ch');
        const keyEl = document.getElementById(uid + '_key');
        const enEl = document.getElementById(uid + '_enabled');
        const eyeEl = document.getElementById(uid + '_eye');
        const pillEl = document.getElementById(uid + '_pill');
        const msgEl = document.getElementById(uid + '_msg');
        const saveBtn = document.getElementById(uid + '_save');
        const testBtn = document.getElementById(uid + '_test');
        const clearBtn = document.getElementById(uid + '_clear');

        const setMsg = (txt, kind) => {
            msgEl.textContent = txt;
            msgEl.className = 'supa-feedback' + (kind ? ' ' + kind : '');
        };
        const paintStatus = (st) => {
            if (!st.configured) {
                pillEl.textContent = st.transport === 'local' ? 'Local Bridge' : 'Not Connected';
                pillEl.className = 'supa-pill ' + (st.transport === 'local' ? 'ok' : 'idle');
            } else if (!st.enabled) {
                pillEl.textContent = 'Paused';
                pillEl.className = 'supa-pill warn';
            } else if (st.pcOnline && st.loggedIn) {
                pillEl.textContent = 'PC Online' + (st.dealerCode ? ' · ' + st.dealerCode : '');
                pillEl.className = 'supa-pill ok';
            } else if (st.pcOnline) {
                pillEl.textContent = 'NDMS Logged Out';
                pillEl.className = 'supa-pill warn';
            } else if (st.error) {
                pillEl.textContent = 'Error';
                pillEl.className = 'supa-pill err';
            } else {
                pillEl.textContent = 'PC Offline';
                pillEl.className = 'supa-pill warn';
            }
        };

        const unsub = onStatusChange(paintStatus);

        const eyeShowSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
        const eyeHideSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
        let hidden = true;
        eyeEl.onclick = () => {
            hidden = !hidden;
            keyEl.style.webkitTextSecurity = hidden ? 'disc' : 'none';
            eyeEl.innerHTML = hidden ? eyeShowSvg : eyeHideSvg;
            eyeEl.title = hidden ? 'Show key' : 'Hide key';
            eyeEl.setAttribute('aria-label', hidden ? 'Show key' : 'Hide key');
        };

        saveBtn.onclick = async () => {
            const urlVal = normalizeUrl(urlEl.value);
            const keyVal = keyEl.value.trim();
            const chVal = normalizeChannel(chEl.value);
            chEl.value = chVal;
            urlEl.value = urlVal;
            if (!urlVal || !/^https:\/\//i.test(urlVal) || !keyVal) {
                setMsg('Please enter a valid https:// Supabase Project URL and Anon Key.', 'err');
                return;
            }
            saveBtn.disabled = true;
            saveConfig({ url: urlVal, anonKey: keyVal, channelId: chVal, enabled: enEl.checked });
            setMsg('Testing saved Supabase connection...', '');
            const res = await testConnection();
            saveBtn.disabled = false;
            if (res.ok) {
                setMsg(res.message, res.pcOnline ? 'ok' : 'warn');
                if (typeof window.showToast === 'function') window.showToast('Supabase saved & connected!', 'success', 2800);
            } else {
                setMsg(res.error, 'err');
            }
            refreshStatus();
        };

        testBtn.onclick = async () => {
            const candidate = { url: urlEl.value, anonKey: keyEl.value, channelId: chEl.value };
            testBtn.disabled = true;
            setMsg('Testing Supabase connection...', '');
            const res = await testConnection(candidate);
            testBtn.disabled = false;
            if (res.ok) setMsg(res.message, res.pcOnline ? 'ok' : 'warn');
            else setMsg(res.error, res.missingTable ? 'warn' : 'err');
        };

        clearBtn.onclick = () => {
            const doClear = () => {
                clearConfig();
                urlEl.value = '';
                keyEl.value = '';
                chEl.value = 'default';
                setMsg('Disconnected and cleared saved Supabase credentials.', '');
            };
            if (typeof window.showAppConfirm === 'function') {
                window.showAppConfirm('Disconnect Supabase Remote Bridge?\n\nSaved Project URL and Anon Key will be removed from this device.', doClear);
            } else {
                doClear();
            }
        };

        refreshStatus();
        return { destroy: unsub };
    }

    // Auto-connect immediately on launch and automatically reconnect on network/visibility changes
    if (typeof window !== 'undefined') {
        const autoConnectSupabase = () => {
            if (isConfigured()) {
                restartMonitoring();
                refreshStatus();
            }
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => setTimeout(autoConnectSupabase, 100), { once: true });
        } else {
            setTimeout(autoConnectSupabase, 100);
        }
        window.addEventListener('online', () => {
            if (isConfigured()) autoConnectSupabase();
        });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && isConfigured() && wsState !== 'connected') {
                autoConnectSupabase();
            }
        });
    }

    return {
        name: 'NdmsSupabaseClient',
        version: '1.0.0',
        STORAGE_KEY,
        SUPABASE_SETUP_SQL,
        getConfig,
        saveConfig,
        clearConfig,
        isConfigured,
        exportConfigForBackup,
        importConfigFromBackup,
        refreshStatus,
        getStatus: () => Object.assign({}, currentStatus),
        onStatusChange,
        testConnection,
        exec,
        restartMonitoring,
        stopMonitoring,
        renderSettingsCard
    };
}));
