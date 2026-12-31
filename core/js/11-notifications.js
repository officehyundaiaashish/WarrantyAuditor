// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 11 — TOAST NOTIFICATIONS
        // ═══════════════════════════════════════════════════════ââ€¢
        function showToast(msg, type, dur) {
            _showSpringToast(msg, type || 'info', '', typeof dur === 'number' ? dur : 0);
        }

        let _syncTimer = null, _syncing = false, _syncPending = false;
        const SYNC_INTERVAL = 3 * 60 * 1000;
        function isAutoSyncOn() { return localStorage.getItem('gist_autosync') === 'true'; }
        function toggleAutoSync() { const n = !isAutoSyncOn(); localStorage.setItem('gist_autosync', n ? 'true' : 'false'); n ? startSyncTimer() : stopSyncTimer(); updateSyncUI(); if (n) { const w = document.getElementById('autosync-warning'); if (w) w.style.display = 'block'; } }
        function startSyncTimer() { stopSyncTimer(); _syncTimer = setInterval(() => silentAutoSync('3min'), SYNC_INTERVAL); }
        function stopSyncTimer() { if (_syncTimer) { clearInterval(_syncTimer); _syncTimer = null; } }

        function updateSyncUI() {
            const en = isAutoSyncOn(), btn = document.getElementById('btn-autosync-toggle');
            if (!btn) return;
            const st = document.getElementById('autosync-status-text'), tr = document.getElementById('autosync-triggers'), wa = document.getElementById('autosync-warning');
            if (en) { btn.innerText = 'ON'; btn.style.cssText = 'padding:6px 14px;border-radius:20px;font-size:0.78rem;font-weight:700;cursor:pointer;background:rgba(16,185,129,0.15);color:var(--success);border:1px solid rgba(16,185,129,0.4);'; const ls = localStorage.getItem('gist_last_sync'); if (st) st.innerText = ls ? 'Last sync: ' + ls : 'Active — not synced yet'; if (tr) tr.style.display = 'block'; if (wa) wa.style.display = 'block'; }
            else { btn.innerText = 'OFF'; btn.style.cssText = 'padding:6px 14px;border-radius:20px;font-size:0.78rem;font-weight:700;cursor:pointer;background:var(--surface);color:var(--text-muted);border:1px solid var(--border);'; if (st) st.innerText = 'Enable to auto-backup on close & every 3 min'; if (tr) tr.style.display = 'none'; if (wa) wa.style.display = 'none'; }
            updateLastSyncCard();
        }

        function updateLastSyncCard() {
            const card = document.getElementById('last-sync-card'), disp = document.getElementById('last-sync-display'), age = document.getElementById('last-sync-age');
            if (!card || !disp) return;
            const ls = localStorage.getItem('gist_last_sync');
            if (ls) {
                card.style.display = 'block'; disp.innerText = ls;
                // Use ISO timestamp for accurate age calculation; fallback to locale string parse
                const isoTs = localStorage.getItem('gist_last_sync_iso');
                const d = isoTs ? new Date(isoTs) : new Date(ls);
                if (!isNaN(d)) { const diff = Math.floor((Date.now() - d) / 1000); age.innerText = diff < 60 ? diff + 's ago' : diff < 3600 ? Math.floor(diff / 60) + 'm ago' : diff < 86400 ? Math.floor(diff / 3600) + 'h ago' : Math.floor(diff / 86400) + 'd ago'; }
            }
            else { card.style.display = 'none'; }
        }

        async function silentAutoSync(trigger) {
            if (!isAutoSyncOn() || !localStorage.getItem('gist_token_enc')) return;
            // Background timers only run if passphrase already cached (no UI prompt)
            if (!_gistPassCache) return; // never prompt during auto-sync — only sync if passphrase already cached
            if (_syncing) { _syncPending = true; return; }
            _syncing = true; showSyncDot(true);
            try {
                // getDecryptedToken handles both: returns cached token or prompts user
                const tok = await getDecryptedToken();
                if (!tok) { return; }
                let bk = {}; const ks = await localforage.keys(); for (let k of ks) bk[k] = await localforage.getItem(k);
                bk['_secConfig'] = localStorage.getItem('auditor_sec') || '{}'; bk['_autosync'] = localStorage.getItem('gist_autosync') || 'false'; bk['_theme'] = localStorage.getItem('auditor_theme') || 'light'; bk['_accentId'] = localStorage.getItem('auditor_accent_id') || 'blue'; bk['_accentMode'] = localStorage.getItem('auditor_accent_mode') || 'solid'; bk['_customCodes'] = localStorage.getItem('auditor_custom_codes') || '{}'; bk['_supabaseConfig'] = localStorage.getItem('supabase_config_v1') || '';
                const gid = localStorage.getItem('gist_id'), ds = new Date().toLocaleString();
                const localAuditCount = ks.filter(k => k.startsWith('audit_')).length;
                const localMrsCount = Array.isArray(bk['mrs_ledger']) ? bk['mrs_ledger'].length : 0;
                if (gid && localAuditCount === 0 && localMrsCount === 0) {
                    if (alert) {
                        showLoader(false);
                        return showAppAlert('Backup Blocked — Empty Device!\n\nThis device has 0 audits, while a GitHub Gist backup already exists. Use "Restore from Gist" to load your data first.');
                    }
                    return;
                }
                const res = await fetch(gid ? 'https://api.github.com/gists/' + gid : 'https://api.github.com/gists', { method: gid ? 'PATCH' : 'POST', headers: { 'Authorization': 'token ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ description: 'WA Auto-Backup[' + trigger + '] ' + ds, public: false, files: { 'auditor_backup.json': { content: JSON.stringify(bk) } } }) });
                bumpRate();
                if (res.ok) { const j = await res.json(); localStorage.setItem('gist_id', j.id); localStorage.setItem('gist_last_sync', ds); localStorage.setItem('gist_last_sync_iso', new Date().toISOString()); localStorage.removeItem('gist_dirty_flag'); const sel = document.getElementById('autosync-status-text'); if (sel && isAutoSyncOn()) sel.innerText = 'Last sync: ' + ds; updateLastSyncCard(); showToast('Auto-sync complete! ' + ds, 'success', 4000); }
                else if (res.status === 403 || res.status === 429) { localStorage.setItem('gist_autosync', 'false'); stopSyncTimer(); updateSyncUI(); showToast('Auto-Sync disabled — GitHub rate limit hit (' + res.status + '). Turned OFF automatically.', 'danger', 10000); }
            } catch (e) { console.warn('silent sync fail:', e.message); }
            finally { _syncing = false; showSyncDot(false); if (_syncPending) { _syncPending = false; setTimeout(() => silentAutoSync('queued'), 3000); } }
        }
        function showSyncDot(s) { const el = document.getElementById('gist-sync-indicator'); if (el) el.style.display = s ? 'inline' : 'none'; }

        window.addEventListener('beforeunload', () => { if (isAutoSyncOn() && localStorage.getItem('gist_token_enc')) localStorage.setItem('gist_dirty_flag', 'true'); });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') {
                // Page going to standby/background — pause the timer, no sync
                if (_syncTimer) stopSyncTimer();
            } else {
                // Page back in focus — resume timer if autosync on
                if (isAutoSyncOn() && localStorage.getItem('gist_token_enc') && !_syncTimer) startSyncTimer();
            }
        });

        // ◀◀ Header shortcut: show minimal method picker then act ◀◀
