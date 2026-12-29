/**
 * WarrantyAuditor — Photo Storage Overview Module
 * Standalone UMD module showing storage usage, read/write/delete activity,
 * and a searchable gallery of all uploaded claim photos without exposing any backend details.
 */
(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.PhotoStorageModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const TOTAL_CAPACITY_BYTES = 25 * 1024 * 1024 * 1024; // 25 GB pool
    const USAGE_ENDPOINT = 'https://warranty-auditor.vercel.app/api/cloudinary-usage';
    const LIST_ENDPOINT = 'https://warranty-auditor.vercel.app/api/cloudinary-list';
    const DATA_LIMITS = { reads: 50000, writes: 20000, deletes: 20000 };
    const WARN_THRESHOLD_PCT = 80;
    let initialized = false;
    let allItems = [];
    let searchTerm = '';
    let liveUsage = null;
    let dismissedWarnKey = '';
    let dataHooksInstalled = false;
    let hasLoadedServerOnce = false;
    let apiResetTimer = null;
    let apiResetAtMs = 0;

    function scheduleHiddenApiReset(resetAtIso, remainingSec) {
        if (apiResetTimer) { clearTimeout(apiResetTimer); apiResetTimer = null; }
        let waitMs = 0;
        if (typeof remainingSec === 'number' && remainingSec > 0) {
            waitMs = remainingSec * 1000;
            apiResetAtMs = Date.now() + waitMs;
        } else if (resetAtIso) {
            const parsed = Date.parse(resetAtIso);
            if (!isNaN(parsed) && parsed > Date.now()) {
                apiResetAtMs = parsed;
                waitMs = parsed - Date.now();
            }
        }
        if (waitMs > 0) {
            apiResetTimer = setTimeout(() => {
                apiResetTimer = null;
                apiResetAtMs = 0;
                if (liveUsage && liveUsage.api) {
                    liveUsage.api.used = 0;
                    liveUsage.api.pct = 0;
                    liveUsage.api.remainingSec = 0;
                    renderStats();
                    renderHeaderPill();
                    updateGlobalWarningBanner(liveUsage);
                }
            }, waitMs + 1000);
        }
    }
    let sessionDataUsage = { reads: 0, writes: 0, deletes: 0 }; // RAM only (cleared on refresh/logout)
    try {
        localStorage.removeItem('wa_media_usage_snapshot_v1');
        localStorage.removeItem('wa_cloud_data_usage_v1');
    } catch (_) {}

    function getDataUsage() {
        return { ...sessionDataUsage };
    }

    function bumpDataUsage(kind, delta) {
        const inc = Math.max(1, Number(delta) || 1);
        if (kind === 'read') sessionDataUsage.reads += inc;
        else if (kind === 'write') sessionDataUsage.writes += inc;
        else if (kind === 'delete') sessionDataUsage.deletes += inc;
        renderHeaderPill();
        updateGlobalWarningBanner(liveUsage);
    }

    function installDataUsageHooks() {
        if (dataHooksInstalled) return;
        let hookedAny = false;
        const wrapFn = (name, onDone) => {
            const orig = window[name];
            if (typeof orig !== 'function' || orig.__waUsageWrapped) return false;
            const wrapped = function (...args) {
                const res = orig.apply(this, args);
                if (res && typeof res.then === 'function') {
                    return res.then((val) => {
                        try { onDone(val); } catch (_) {}
                        return val;
                    });
                }
                try { onDone(res); } catch (_) {}
                return res;
            };
            wrapped.__waUsageWrapped = true;
            window[name] = wrapped;
            return true;
        };

        if (wrapFn('_fbGetDoc', () => bumpDataUsage('read', 1))) hookedAny = true;
        if (wrapFn('_fbGetDocs', (snap) => {
            const n = snap && typeof snap.size === 'number' ? Math.max(1, snap.size) : 1;
            bumpDataUsage('read', n);
        })) hookedAny = true;
        if (wrapFn('_fbSetDoc', () => bumpDataUsage('write', 1))) hookedAny = true;
        if (wrapFn('_fbUpdateDoc', () => bumpDataUsage('write', 1))) hookedAny = true;
        if (wrapFn('_fbDeleteDoc', () => bumpDataUsage('delete', 1))) hookedAny = true;

        if (hookedAny) dataHooksInstalled = true;
    }

    function getQuotaSummary() {
        const mediaCreditPct = liveUsage && liveUsage.credits ? Number(liveUsage.credits.pct || 0) : 0;
        const mediaApiPct = liveUsage && liveUsage.api ? Number(liveUsage.api.pct || 0) : 0;
        const mediaPct = Math.max(mediaCreditPct, mediaApiPct);

        const du = getDataUsage();
        const dataReadPct = Math.min(100, (du.reads / DATA_LIMITS.reads) * 100);
        const dataWritePct = Math.min(100, (du.writes / DATA_LIMITS.writes) * 100);
        const dataDelPct = Math.min(100, (du.deletes / DATA_LIMITS.deletes) * 100);
        const dataPct = Math.max(dataReadPct, dataWritePct, dataDelPct);

        return {
            mediaCreditPct, mediaApiPct, mediaPct,
            dataReadPct, dataWritePct, dataDelPct, dataPct,
            du
        };
    }

    const OPS_PILL_KEY = 'wa_show_ops_pill';
    function isOpsPillEnabled() {
        try {
            const v = localStorage.getItem(OPS_PILL_KEY);
            return v === null ? true : v !== '0';
        } catch (_) {
            return true;
        }
    }
    function applyOpsPillVisibility(enabled) {
        const hostPill = document.getElementById('session-ops-pill');
        if (hostPill) hostPill.style.display = enabled ? 'inline-flex' : 'none';
        const chk = document.getElementById('ps-toggle-ops-pill');
        if (chk) chk.checked = Boolean(enabled);
    }
    async function setOpsPillEnabled(enabled) {
        const flag = Boolean(enabled);
        try { localStorage.setItem(OPS_PILL_KEY, flag ? '1' : '0'); } catch (_) {}
        applyOpsPillVisibility(flag);
        try {
            const dealerId = getDealerId();
            if (dealerId && window._fbDb && typeof window._fbDoc === 'function' && typeof window._fbSetDoc === 'function') {
                await window._fbSetDoc(
                    window._fbDoc(window._fbDb, 'users', dealerId, 'preferences', 'ui'),
                    { showOpsPill: flag },
                    { merge: true }
                );
            }
        } catch (_) {}
    }
    async function pullOpsPillPref() {
        try {
            const dealerId = getDealerId();
            if (dealerId && window._fbDb && typeof window._fbDoc === 'function' && typeof window._fbGetDoc === 'function') {
                const snap = await window._fbGetDoc(window._fbDoc(window._fbDb, 'users', dealerId, 'preferences', 'ui'));
                if (snap && snap.exists()) {
                    const data = snap.data() || {};
                    if (typeof data.showOpsPill === 'boolean') {
                        localStorage.setItem(OPS_PILL_KEY, data.showOpsPill ? '1' : '0');
                        applyOpsPillVisibility(data.showOpsPill);
                    }
                }
            }
        } catch (_) {}
    }

    function renderHeaderPill() {
        // Remove legacy standalone pill if ever present — now merged into #session-ops-pill
        const oldPill = document.getElementById('ps-header-quota-pill');
        if (oldPill) oldPill.remove();

        const q = getQuotaSummary();
        const mTxt = liveUsage ? `${Math.round(q.mediaPct)}%` : '—';
        const dTxt = `${Math.round(q.dataPct)}%`;
        const mEl = document.getElementById('ops-pill-m');
        const qEl = document.getElementById('ops-pill-q');
        const hostPill = document.getElementById('session-ops-pill');
        if (mEl) mEl.textContent = mTxt;
        if (qEl) qEl.textContent = dTxt;
        if (hostPill) {
            const isWarn = q.mediaPct >= WARN_THRESHOLD_PCT || q.dataPct >= WARN_THRESHOLD_PCT;
            hostPill.classList.toggle('ops-warn', isWarn);
            hostPill.style.display = isOpsPillEnabled() ? 'inline-flex' : 'none';
        }
    }

    function loadCachedUsage() {
        try {
            const raw = JSON.parse(localStorage.getItem(SNAPSHOT_KEY) || 'null');
            if (raw && raw.ok) return raw;
        } catch (_) {}
        return null;
    }

    function saveCachedUsage(data) {
        try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(data)); } catch (_) {}
    }

    function updateGlobalWarningBanner(usage) {
        const existing = document.getElementById('ps-global-warn');
        const q = getQuotaSummary();
        const warnings = [];
        if (usage && usage.ok) {
            if (q.mediaCreditPct >= WARN_THRESHOLD_PCT) warnings.push(`Media Credits ${q.mediaCreditPct.toFixed(0)}%`);
            if (q.mediaApiPct >= WARN_THRESHOLD_PCT) warnings.push(`Media API ${q.mediaApiPct.toFixed(0)}%`);
        }
        if (q.dataReadPct >= WARN_THRESHOLD_PCT) warnings.push(`Data Reads ${q.dataReadPct.toFixed(0)}%`);
        if (q.dataWritePct >= WARN_THRESHOLD_PCT) warnings.push(`Data Writes ${q.dataWritePct.toFixed(0)}%`);
        if (q.dataDelPct >= WARN_THRESHOLD_PCT) warnings.push(`Data Deletes ${q.dataDelPct.toFixed(0)}%`);

        if (!warnings.length) {
            if (existing) existing.remove();
            return;
        }

        const warnKey = warnings.join('|');
        if (dismissedWarnKey === warnKey) return;

        let bar = existing;
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'ps-global-warn';
            bar.className = 'ps-global-warn';
            document.body.appendChild(bar);
        }
        bar.innerHTML = `
            <span class="ps-warn-text"><strong>Quota Alert:</strong> ${escHtml(warnings.join(' • '))}</span>
            <div class="ps-warn-actions">
                <button type="button" class="ps-warn-btn primary" id="ps-warn-open">Open</button>
                <button type="button" class="ps-warn-btn" id="ps-warn-dismiss">Dismiss</button>
            </div>
        `;
        bar.querySelector('#ps-warn-open').addEventListener('click', () => open());
        bar.querySelector('#ps-warn-dismiss').addEventListener('click', () => {
            dismissedWarnKey = warnKey;
            bar.remove();
        });
    }

    async function fetchLiveUsage() {
        const sNote = document.getElementById('ps-sync-note');
        const toast = (msg, err) => {
            if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.showPhotoToast === 'function') {
                window.ClaimPhotosModule.showPhotoToast(msg, err);
            }
        };
        if (!navigator.onLine) {
            if (sNote) sNote.textContent = 'No internet connection.';
            toast('No internet connection.', true);
            return null;
        }
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
        try {
            const fbUser = window._fbUser;
            const idToken = (fbUser && typeof fbUser.getIdToken === 'function') ? await fbUser.getIdToken() : '';
            if (!idToken) {
                if (sNote) sNote.textContent = 'Please sign in again to check quota.';
                toast('Please sign in again.', true);
                return null;
            }
            const res = await fetch(USAGE_ENDPOINT, {
                method: 'GET',
                headers: { 'Authorization': `Bearer ${idToken}` },
                ...(ctrl ? { signal: ctrl.signal } : {})
            });
            if (!res.ok) {
                if (sNote) sNote.textContent = 'Unable to check quota right now.';
                toast('Unable to check quota right now.', true);
                return null;
            }
            const data = await res.json();
            if (data && data.ok) {
                liveUsage = data;
                if (data.api) {
                    scheduleHiddenApiReset(data.api.resetAt, data.api.remainingSec);
                }
                renderStats();
                renderHeaderPill();
                updateGlobalWarningBanner(data);
                toast('Quota updated');
                return data;
            }
            if (sNote) sNote.textContent = 'Unable to check quota right now.';
            toast('Unable to check quota right now.', true);
        } catch (err) {
            const msg = (err && err.name === 'AbortError')
                ? 'Request timed out. Please try again.'
                : 'Unable to check quota right now.';
            if (sNote) sNote.textContent = msg;
            toast(msg, true);
        } finally {
            if (timer) clearTimeout(timer);
        }
        return null;
    }

    function escHtml(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function fmtBytes(bytes) {
        const b = Math.max(0, Number(bytes) || 0);
        if (b < 1024) return `${b} B`;
        if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
        if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
        return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    }

    function injectStyles() {
        if (document.getElementById('photo-storage-styles')) return;
        const style = document.createElement('style');
        style.id = 'photo-storage-styles';
        style.textContent = `
        #screen-photo-storage .ps-wrap {
            width: 100%;
            display: flex;
            flex-direction: column;
            gap: 14px;
        }
        #screen-photo-storage .ps-sub-desc {
            margin: -6px 0 0 0;
            font-size: 0.78rem;
            color: var(--text-muted, #64748b);
        }
        .ps-topbar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            flex-wrap: wrap;
        }
        .ps-title-group h2 {
            margin: 0;
            font-size: 1.2rem;
            font-weight: 800;
            color: var(--text-main, #0f172a);
        }
        .ps-title-group p {
            margin: 2px 0 0 0;
            font-size: 0.78rem;
            color: var(--text-muted, #64748b);
        }
        .ps-btn-row {
            display: flex;
            gap: 8px;
        }
        .ps-pill-btn {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 8px 16px;
            border-radius: 9999px;
            border: 1px solid var(--border, #cbd5e1);
            background: var(--surface, #ffffff);
            color: var(--text-main, #0f172a);
            font-size: 0.8rem;
            font-weight: 600;
            cursor: pointer;
        }
        .ps-pill-btn:hover {
            border-color: var(--primary, #1a73e8);
        }
        .ps-card {
            background: var(--surface, #ffffff);
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 20px;
            padding: 16px;
        }
        .ps-meter-head {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            gap: 10px;
            flex-wrap: wrap;
            margin-bottom: 10px;
        }
        .ps-meter-main {
            font-size: 1.05rem;
            font-weight: 800;
            color: var(--text-main, #0f172a);
        }
        .ps-meter-sub {
            font-size: 0.78rem;
            font-weight: 600;
            color: var(--text-muted, #64748b);
        }
        .ps-bar-track {
            width: 100%;
            height: 12px;
            border-radius: 9999px;
            background: var(--bg-base, #e2e8f0);
            overflow: hidden;
        }
        .ps-bar-fill {
            height: 100%;
            border-radius: 9999px;
            background: linear-gradient(90deg, var(--primary, #1a73e8), var(--accent, #10b981));
            min-width: 2px;
            transition: width 0.3s ease;
        }
        .ps-kpi-grid {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 10px;
        }
        .ps-kpi {
            background: var(--surface, #ffffff);
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 18px;
            padding: 14px;
        }
        .ps-kpi-lbl {
            display: block;
            font-size: 0.72rem;
            font-weight: 700;
            color: var(--text-muted, #64748b);
            margin-bottom: 4px;
        }
        .ps-kpi-val {
            display: block;
            font-size: 1.25rem;
            font-weight: 800;
            color: var(--text-main, #0f172a);
            font-variant-numeric: tabular-nums;
        }
        .ps-ops-grid {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 10px;
        }
        .ps-op-card {
            background: var(--surface, #ffffff);
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 18px;
            padding: 14px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
        }
        .ps-op-name {
            font-size: 0.85rem;
            font-weight: 700;
            color: var(--text-main, #0f172a);
            margin: 0;
        }
        .ps-op-count {
            font-size: 0.74rem;
            color: var(--text-muted, #64748b);
            margin: 2px 0 0 0;
        }
        .ps-status-pill {
            padding: 4px 10px;
            border-radius: 9999px;
            font-size: 0.68rem;
            font-weight: 700;
            background: rgba(16, 185, 129, 0.14);
            color: #059669;
            border: 1px solid rgba(16, 185, 129, 0.3);
            white-space: nowrap;
        }
        .ps-search-row {
            display: flex;
            align-items: center;
            gap: 10px;
            flex-wrap: nowrap;
            margin-bottom: 12px;
        }
        .ps-search-wrap {
            position: relative;
            flex: 1 1 auto;
            min-width: 0;
        }
        .ps-search-wrap svg {
            position: absolute;
            left: 14px;
            top: 50%;
            transform: translateY(-50%);
            width: 15px;
            height: 15px;
            stroke: var(--text-muted, #64748b);
            fill: none;
            pointer-events: none;
        }
        .ps-search {
            width: 100%;
            max-width: none !important;
            padding: 10px 16px 10px 38px;
            border-radius: 9999px !important;
            border: 1px solid var(--border, #cbd5e1);
            background: var(--bg-base, #f8fafc);
            color: var(--text-main, #0f172a);
            font-size: 0.84rem;
            outline: none;
        }
        .ps-group-list {
            display: flex;
            flex-direction: column;
            gap: 14px;
        }
        .ps-group-card {
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 18px;
            overflow: hidden;
            background: var(--bg-base, #f8fafc);
        }
        .ps-group-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 11px 14px;
            background: var(--surface, #ffffff);
            border-bottom: 1px solid var(--border, #e2e8f0);
        }
        .ps-group-title {
            font-size: 0.88rem;
            font-weight: 800;
            color: var(--text-main, #0f172a);
        }
        .ps-group-pill {
            padding: 3px 10px;
            border-radius: 9999px;
            background: color-mix(in srgb, var(--primary, #1a73e8) 10%, transparent);
            color: var(--primary, #1a73e8);
            font-size: 0.7rem;
            font-weight: 700;
            white-space: nowrap;
        }
        .ps-claim-list {
            display: flex;
            flex-direction: column;
            gap: 10px;
            padding: 12px;
        }
        .ps-claim-group {
            background: var(--surface, #ffffff);
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 14px;
            padding: 11px 12px;
        }
        .ps-claim-head {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 8px;
            margin-bottom: 8px;
            flex-wrap: wrap;
        }
        .ps-claim-id {
            font-size: 0.84rem;
            font-weight: 800;
            color: var(--text-main, #0f172a);
        }
        .ps-claim-meta {
            font-size: 0.72rem;
            color: var(--text-muted, #64748b);
            margin-top: 2px;
        }
        .ps-claim-thumbs {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
            gap: 8px;
        }
        .ps-gallery {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(185px, 1fr));
            gap: 12px;
        }
        .ps-item {
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 16px;
            overflow: hidden;
            background: var(--bg-base, #f8fafc);
            display: flex;
            flex-direction: column;
        }
        .ps-item img {
            width: 100%;
            aspect-ratio: 4 / 3;
            object-fit: cover;
            display: block;
            cursor: pointer;
            background: #e2e8f0;
        }
        .ps-item-body {
            padding: 10px;
            display: flex;
            flex-direction: column;
            gap: 4px;
        }
        .ps-item-claim {
            font-size: 0.82rem;
            font-weight: 800;
            color: var(--text-main, #0f172a);
        }
        .ps-item-meta {
            font-size: 0.7rem;
            color: var(--text-muted, #64748b);
        }
        .ps-item-actions {
            display: flex;
            gap: 6px;
            margin-top: 6px;
        }
        .ps-mini-btn {
            flex: 1;
            padding: 6px 8px;
            border-radius: 9999px;
            border: 1px solid var(--border, #cbd5e1);
            background: var(--surface, #ffffff);
            color: var(--text-main, #0f172a);
            font-size: 0.7rem;
            font-weight: 700;
            cursor: pointer;
            text-align: center;
            text-decoration: none;
        }
        .ps-mini-btn.del {
            background: rgba(239, 68, 68, 0.1);
            color: #dc2626;
            border-color: rgba(239, 68, 68, 0.3);
        }
        .ps-empty {
            padding: 24px 16px;
            text-align: center;
            color: var(--text-muted, #64748b);
            font-size: 0.82rem;
            border: 1px dashed var(--border, #cbd5e1);
            border-radius: 12px;
            background: var(--bg-base, #f8fafc);
        }
        .ps-bar-fill.warn {
            background: linear-gradient(90deg, #f59e0b, #ef4444);
        }
        .ps-quota-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 10px;
        }
        .ps-sync-note {
            font-size: 0.72rem;
            color: var(--text-muted, #64748b);
            margin-top: 6px;
        }
        #screen-photo-storage button:disabled {
        opacity: 0.45 !important;
        cursor: not-allowed !important;
        box-shadow: none !important;
        transform: none !important;
    }
    .ps-inquire-btn {
        padding: 9px 18px;
        border-radius: 999px;
        border: none;
        background: var(--primary, #1a73e8);
        color: #fff;
        font-size: 0.82rem;
        font-weight: 700;
        cursor: pointer;
        white-space: nowrap;
        box-shadow: 0 3px 10px color-mix(in srgb, var(--primary, #1a73e8) 28%, transparent);
    }
    .ps-inquire-btn:disabled { opacity: 0.65; cursor: wait; }
    .ps-group-head { cursor: pointer; user-select: none; }
    .ps-claim-head { cursor: pointer; }
    .ps-claim-head:hover { opacity: 0.85; }
    .ps-side-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.36);
        backdrop-filter: blur(2px);
        z-index: 99990;
        display: none;
    }
    .ps-side-backdrop.open { display: block; }
    .ps-side-panel {
        position: fixed;
        top: 0;
        right: 0;
        bottom: 0;
        width: min(420px, 94vw);
        background: var(--surface, #fff);
        color: var(--text-main, #0f172a);
        border-left: 1px solid var(--border, #e2e8f0);
        box-shadow: -12px 0 36px rgba(15, 23, 42, 0.18);
        z-index: 99991;
        transform: translateX(100%);
        transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }
    .ps-side-panel.open { transform: translateX(0); }
    .ps-side-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 14px 16px;
        border-bottom: 1px solid var(--border, #e2e8f0);
    }
    .ps-side-body {
        flex: 1;
        overflow-y: auto;
        padding: 14px 16px;
        display: flex;
        flex-direction: column;
        gap: 14px;
    }
    .ps-detail-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px 12px;
        background: var(--bg-base, #f8fafc);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px;
        padding: 12px;
        font-size: 0.78rem;
    }
    .ps-detail-grid .k { color: var(--text-muted, #64748b); font-size: 0.68rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; }
    .ps-detail-grid .v { color: var(--text-main, #0f172a); font-weight: 700; word-break: break-word; }
    .ps-toggle-card {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            background: var(--surface, #ffffff);
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 18px;
            padding: 12px 16px;
        }
        .ps-toggle-info {
            min-width: 0;
        }
        .ps-toggle-title {
            font-size: 0.84rem;
            font-weight: 700;
            color: var(--text-main, #0f172a);
            margin: 0;
        }
        .ps-toggle-sub {
            font-size: 0.72rem;
            color: var(--text-muted, #64748b);
            margin: 2px 0 0 0;
        }
        .ps-switch {
            position: relative;
            display: inline-block;
            width: 44px;
            height: 24px;
            flex-shrink: 0;
        }
        .ps-switch input {
            opacity: 0;
            width: 0;
            height: 0;
        }
        .ps-slider {
            position: absolute;
            inset: 0;
            cursor: pointer;
            background: #cbd5e1;
            border-radius: 9999px;
            transition: background 0.18s ease;
        }
        .ps-slider::before {
            content: '';
            position: absolute;
            width: 18px;
            height: 18px;
            left: 3px;
            bottom: 3px;
            border-radius: 9999px;
            background: #ffffff;
            transition: transform 0.18s ease;
            box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
        }
        .ps-switch input:checked + .ps-slider {
            background: var(--primary, #1a73e8);
        }
        .ps-switch input:checked + .ps-slider::before {
            transform: translateX(20px);
        }
        .ps-header-pill {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            height: 24px;
            padding: 0 9px;
            margin-left: 8px;
            margin-right: auto;
            border-radius: 9999px;
            border: 1px solid var(--border, #cbd5e1);
            background: var(--surface, #ffffff);
            color: var(--text-main, #0f172a);
            font-size: 0.68rem;
            font-weight: 700;
            font-variant-numeric: tabular-nums;
            line-height: 1;
            white-space: nowrap;
            cursor: pointer;
            flex-shrink: 0;
            box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
        }
        .ps-header-pill:hover { border-color: var(--primary, #1a73e8); }
        .ps-hp-dot {
            width: 6px;
            height: 6px;
            border-radius: 9999px;
            background: #10b981;
            flex-shrink: 0;
        }
        .ps-hp-short { display: none; }
        .ps-hp-full { display: inline; }
        @media (max-width: 640px) {
            .ps-header-pill {
                height: 20px;
                padding: 0 6px;
                margin-left: 6px;
                gap: 4px;
                font-size: 0.6rem;
            }
            .ps-hp-dot { width: 5px; height: 5px; }
            .ps-hp-full { display: none; }
            .ps-hp-short { display: inline; }
        }
        .ps-header-pill.warn {
            background: rgba(239, 68, 68, 0.12);
            border-color: rgba(239, 68, 68, 0.42);
            color: #b91c1c;
        }
        .ps-header-pill.warn .ps-hp-dot { background: #ef4444; }
        .ps-global-warn {
            position: fixed;
            left: 50%;
            bottom: 16px;
            transform: translateX(-50%);
            z-index: 99990;
            width: min(94vw, 620px);
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            flex-wrap: wrap;
            padding: 11px 16px;
            border-radius: 9999px;
            background: #991b1b;
            color: #ffffff;
            box-shadow: 0 12px 32px rgba(0, 0, 0, 0.32);
            border: 1px solid rgba(255, 255, 255, 0.2);
            font-size: 0.8rem;
        }
        .ps-warn-actions {
            display: flex;
            gap: 6px;
        }
        .ps-warn-btn {
            padding: 5px 12px;
            border-radius: 9999px;
            border: 1px solid rgba(255, 255, 255, 0.35);
            background: rgba(255, 255, 255, 0.14);
            color: #ffffff;
            font-size: 0.74rem;
            font-weight: 700;
            cursor: pointer;
        }
        .ps-warn-btn.primary {
            background: #ffffff;
            color: #991b1b;
            border-color: #ffffff;
        }
        @media (max-width: 768px) {
            .ps-quota-grid { grid-template-columns: 1fr; }
            .ps-global-warn { border-radius: 18px; }
            .ps-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
            .ps-ops-grid { grid-template-columns: 1fr; }
            .ps-gallery { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
        }
        `;
        document.head.appendChild(style);
    }

    function ensureScreenShell() {
        const el = document.getElementById('screen-photo-storage');
        if (!el || el.dataset.psReady === '1') return el;
        el.dataset.psReady = '1';
        el.innerHTML = `
            <div class="flex-between">
                <h3>Media &amp; Quota</h3>
                <div style="display:flex; gap:8px; align-items:center;">
                    <button type="button" class="btn primary" style="width:auto;" id="ps-btn-fetch-usage" ${navigator.onLine ? '' : 'disabled'}>Fetch Usage</button>
                    <button type="button" class="btn" style="width:auto;" id="ps-btn-refresh" disabled>Refresh</button>
                    <button type="button" class="btn" style="width:auto;" id="ps-btn-back"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg> Back</button>
                </div>
            </div>
            <div class="ps-wrap">
                <div class="ps-card" id="ps-usage-card" style="padding:0;overflow:hidden;">
                    <div id="ps-usage-toggle" role="button" tabindex="0" aria-expanded="false"
                        style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 16px;cursor:pointer;user-select:none;">
                        <span style="font-size:0.86rem;font-weight:800;color:var(--text-main,#0f172a);display:inline-flex;align-items:center;gap:8px;">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--primary,#1a73e8)" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M18 20V10"/><path d="M12 20V4"/><path d="M6 20v-6"/></svg>
                            <span>Usage &amp; Quota Details</span>
                        </span>
                        <span style="display:inline-flex;align-items:center;gap:8px;">
                            <span id="ps-usage-summary-pill" style="font-size:0.68rem;font-weight:700;padding:3px 10px;border-radius:999px;background:color-mix(in srgb, var(--primary,#1a73e8) 12%, transparent);color:var(--primary,#1a73e8);">Show Usage</span>
                            <svg id="ps-usage-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="transition:transform 0.2s ease;"><polyline points="6 9 12 15 18 9"/></svg>
                        </span>
                    </div>
                    <div id="ps-usage-body" style="display:none;padding:14px 16px;border-top:1px solid var(--border,#e2e8f0);display:none;flex-direction:column;gap:12px;">
                <div class="ps-toggle-card">
                    <div class="ps-toggle-info">
                        <p class="ps-toggle-title">Show Header Usage Pill</p>
                        <p class="ps-toggle-sub">Displays live R/W/D &amp; quota percentages in the top bar</p>
                    </div>
                    <label class="ps-switch" title="Show or hide header usage pill">
                        <input type="checkbox" id="ps-toggle-ops-pill" ${isOpsPillEnabled() ? 'checked' : ''}>
                        <span class="ps-slider"></span>
                    </label>
                </div>

                <div class="ps-quota-grid">
                    <div class="ps-card">
                        <div class="ps-meter-head">
                            <span class="ps-meter-main" id="ps-credit-main">Credits: — / 25</span>
                            <span class="ps-meter-sub" id="ps-credit-pct">0%</span>
                        </div>
                        <div class="ps-bar-track">
                            <div class="ps-bar-fill" id="ps-credit-bar" style="width:0%;"></div>
                        </div>
                        <div class="ps-sync-note" id="ps-sync-note">Tap "Fetch Usage" to check live quota</div>
                    </div>
                    <div class="ps-card">
                        <div class="ps-meter-head">
                            <span class="ps-meter-main" id="ps-api-main">API Usage: — / 500</span>
                            <span class="ps-meter-sub" id="ps-api-pct">0%</span>
                        </div>
                        <div class="ps-bar-track">
                            <div class="ps-bar-fill" id="ps-api-bar" style="width:0%;"></div>
                        </div>
                        <div class="ps-sync-note" id="ps-bw-note">Bandwidth used: —</div>
                    </div>
                </div>

                <div class="ps-card">
                    <div class="ps-meter-head">
                        <span class="ps-meter-main" id="ps-meter-main">0 B used of 25.00 GB</span>
                        <span class="ps-meter-sub" id="ps-meter-sub">25.00 GB available</span>
                    </div>
                    <div class="ps-bar-track">
                        <div class="ps-bar-fill" id="ps-bar-fill" style="width:0%;"></div>
                    </div>
                </div>

                <div class="ps-kpi-grid">
                    <div class="ps-kpi">
                        <span class="ps-kpi-lbl">Used Space</span>
                        <span class="ps-kpi-val" id="ps-kpi-used">0 B</span>
                    </div>
                    <div class="ps-kpi">
                        <span class="ps-kpi-lbl">Available Space</span>
                        <span class="ps-kpi-val" id="ps-kpi-avail">25.00 GB</span>
                    </div>
                    <div class="ps-kpi">
                        <span class="ps-kpi-lbl">Images Uploaded</span>
                        <span class="ps-kpi-val" id="ps-kpi-count">0</span>
                    </div>
                    <div class="ps-kpi">
                        <span class="ps-kpi-lbl">Claims With Photos</span>
                        <span class="ps-kpi-val" id="ps-kpi-claims">0</span>
                    </div>
                </div>

                <div class="ps-ops-grid">
                    <div class="ps-op-card">
                        <div>
                            <p class="ps-op-name">Read Access</p>
                            <p class="ps-op-count" id="ps-op-read-cnt">0 views recorded</p>
                        </div>
                        <span class="ps-status-pill">Active</span>
                    </div>
                    <div class="ps-op-card">
                        <div>
                            <p class="ps-op-name">Write / Upload</p>
                            <p class="ps-op-count" id="ps-op-write-cnt">0 uploads recorded</p>
                        </div>
                        <span class="ps-status-pill">Active</span>
                    </div>
                    <div class="ps-op-card">
                        <div>
                            <p class="ps-op-name">Delete Access</p>
                            <p class="ps-op-count" id="ps-op-del-cnt">0 deletes recorded</p>
                        </div>
                        <span class="ps-status-pill">Active</span>
                    </div>
                </div>

                <div class="ps-ops-grid">
                    <div class="ps-card">
                        <div class="ps-meter-head">
                            <span class="ps-meter-main" id="ps-db-read-main">Data Reads: 0 / 50k</span>
                            <span class="ps-meter-sub" id="ps-db-read-pct">0%</span>
                        </div>
                        <div class="ps-bar-track">
                            <div class="ps-bar-fill" id="ps-db-read-bar" style="width:0%;"></div>
                        </div>
                        <div class="ps-sync-note">Daily quota</div>
                    </div>
                    <div class="ps-card">
                        <div class="ps-meter-head">
                            <span class="ps-meter-main" id="ps-db-write-main">Data Writes: 0 / 20k</span>
                            <span class="ps-meter-sub" id="ps-db-write-pct">0%</span>
                        </div>
                        <div class="ps-bar-track">
                            <div class="ps-bar-fill" id="ps-db-write-bar" style="width:0%;"></div>
                        </div>
                        <div class="ps-sync-note">Daily quota</div>
                    </div>
                    <div class="ps-card">
                        <div class="ps-meter-head">
                            <span class="ps-meter-main" id="ps-db-del-main">Data Deletes: 0 / 20k</span>
                            <span class="ps-meter-sub" id="ps-db-del-pct">0%</span>
                        </div>
                        <div class="ps-bar-track">
                            <div class="ps-bar-fill" id="ps-db-del-bar" style="width:0%;"></div>
                        </div>
                        <div class="ps-sync-note">Daily quota</div>
                    </div>
                </div>
                    </div>
                </div>

                <div class="ps-card">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
                        <span style="font-size:0.84rem;font-weight:800;color:var(--text-main,#0f172a);">Uploaded Photos</span>
                        <span class="ps-meter-sub" id="ps-gallery-count">Tap Search to load</span>
                    </div>
                    <div class="ps-search-row">
                        <div class="ps-search-wrap">
                            <svg viewBox="0 0 24 24" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                            <input type="search" id="ps-search" class="ps-search" placeholder="Search by Claim No, Month, or Remark...">
                        </div>
                        <button type="button" id="ps-btn-inquire" class="ps-inquire-btn" style="flex:0 0 auto;">Search</button>
                    </div>
                    <div id="ps-gallery-wrap">
                        <div class="ps-empty">Enter a Claim No, Month, or leave blank and tap <b>Search</b> to view photos grouped by Audit Month &amp; Year.</div>
                    </div>
                </div>
            </div>
            <div id="ps-side-backdrop" class="ps-side-backdrop"></div>
            <aside id="ps-side-panel" class="ps-side-panel" aria-hidden="true">
                <div class="ps-side-head">
                    <div>
                        <div id="ps-side-title" style="font-size:0.95rem;font-weight:800;">Claim Details</div>
                        <div id="ps-side-sub" style="font-size:0.72rem;color:var(--text-muted,#64748b);"></div>
                    </div>
                    <button type="button" id="ps-side-close" class="ps-mini-btn" style="padding:6px 12px;">Close</button>
                </div>
                <div id="ps-side-body" class="ps-side-body"></div>
            </aside>
        `;
        const usageToggle = el.querySelector('#ps-usage-toggle');
        const usageBody = el.querySelector('#ps-usage-body');
        const usageChev = el.querySelector('#ps-usage-chevron');
        const usagePill = el.querySelector('#ps-usage-summary-pill');
        if (usageToggle && usageBody) {
            const toggleUsage = () => {
                const open = usageBody.style.display === 'none';
                usageBody.style.display = open ? 'flex' : 'none';
                usageToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
                if (usageChev) usageChev.style.transform = open ? 'rotate(180deg)' : 'rotate(0deg)';
                if (usagePill) usagePill.textContent = open ? 'Hide Usage' : 'Show Usage';
            };
            usageToggle.addEventListener('click', toggleUsage);
            usageToggle.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleUsage(); }
            });
        }
        el.querySelector('#ps-btn-back').addEventListener('click', () => {
            if (typeof window.showScreen === 'function') window.showScreen('screen-menu');
        });
        const pillToggle = el.querySelector('#ps-toggle-ops-pill');
        if (pillToggle) {
            pillToggle.addEventListener('change', (e) => {
                setOpsPillEnabled(e.target.checked);
                if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.showPhotoToast === 'function') {
                    window.ClaimPhotosModule.showPhotoToast(e.target.checked ? 'Header pill enabled' : 'Header pill hidden');
                }
            });
        }
        el.querySelector('#ps-btn-refresh').addEventListener('click', () => refresh(true));
        el.querySelector('#ps-btn-fetch-usage').addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true;
            const prev = btn.textContent;
            btn.textContent = 'Checking...';
            try {
                await fetchLiveUsage();
            } finally {
                btn.disabled = false;
                btn.textContent = prev;
            }
        });
        const searchEl = el.querySelector('#ps-search');
        const inquireBtn = el.querySelector('#ps-btn-inquire');
        const runInquire = async () => {
            searchTerm = String((searchEl && searchEl.value) || '').trim().toLowerCase();
            hasInquiredOnce = true;
            const wrap = document.getElementById('ps-gallery-wrap');
            if (inquireBtn) inquireBtn.disabled = true;
            if (wrap) {
                wrap.innerHTML = '<div class="wa-table-loading"><span class="wa-table-spinner"></span><span>Searching photos &amp; audit details...</span></div>';
            }
            try {
                allItems = await collectAllPhotos(false);
                const rBtn = document.getElementById('ps-btn-refresh');
                if (rBtn) rBtn.disabled = !(hasLoadedServerOnce && navigator.onLine);
                renderStats();
                renderGallery();
            } finally {
                if (inquireBtn) inquireBtn.disabled = !navigator.onLine;
            }
        };
        if (inquireBtn) inquireBtn.addEventListener('click', runInquire);
        if (searchEl) {
            searchEl.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); runInquire(); }
            });
        }
        const closePanel = () => closeClaimSidePanel();
        const sideClose = el.querySelector('#ps-side-close');
        const sideBackdrop = el.querySelector('#ps-side-backdrop');
        if (sideClose) sideClose.addEventListener('click', closePanel);
        if (sideBackdrop) sideBackdrop.addEventListener('click', closePanel);
        return el;
    }

    function getDealerId() {
        try {
            if (window._fbUser && window._fbUser.email) {
                return window._fbUser.email.split('@')[0].toUpperCase();
            }
        } catch (_) {}
        return '';
    }

    async function collectAllPhotos(forceServer) {
        if (!forceServer && hasLoadedServerOnce && allItems.length) {
            return allItems;
        }
        // Build read-only metadata lookup strictly from already-open RAM sessions (0 database reads!)
        const metaByClaim = {};
        const dbIdx = window.dbIndex || {};
        const indexRows = (auditKey, month, rows, cmap, auditMap) => {
            const cKey = (cmap && cmap.claim_no) || 'Claim No';
            (Array.isArray(rows) ? rows : []).forEach(r => {
                const cn = r && r[cKey] ? String(r[cKey]).trim().toUpperCase() : '';
                if (!cn) return;
                const entry = (auditMap && auditMap[cn]) || {};
                const regNo = (typeof window.getNdmsRegNo === 'function') ? (window.getNdmsRegNo(r, cmap) || '') : '';
                metaByClaim[cn] = {
                    auditKey: auditKey || '',
                    month: month || 'General',
                    regNo,
                    roNo: r[cmap.ro_no] || r['R/O No'] || '',
                    claimType: r[cmap.claim_type] || r['Claim Type'] || '',
                    causalPart: r[cmap.causal_part] || r['Causal Part'] || '',
                    partDesc: r[cmap.part_desc] || r['Part Desc'] || '',
                    prodDate: r[cmap.prod_date] || r['Pdctn Date'] || '',
                    amount: r[cmap.amount] || r['Total Amt'] || '',
                    remark: entry.optional_remark || '',
                    findings: (Array.isArray(entry.findings) ? entry.findings : []).join('; ')
                };
            });
        };
        try {
            if (typeof window.getActiveAuditSnapshot === 'function') {
                const snap = window.getActiveAuditSnapshot();
                if (snap && snap.key) {
                    indexRows(snap.key, (dbIdx[snap.key] && dbIdx[snap.key].month) || 'Current Audit', snap.rows, snap.colMap || {}, snap.auditData || {});
                }
            }
            const ramAudits = (window._sessionRamCache && window._sessionRamCache.audits) || {};
            Object.keys(ramAudits).forEach(k => {
                const s = ramAudits[k];
                if (!s) return;
                const rows = (Array.isArray(s.filtered_data) && s.filtered_data.length) ? s.filtered_data : (s.raw_data || []);
                indexRows(k, (dbIdx[k] && dbIdx[k].month) || s.month || 'General', rows, s.col_map || {}, s.audit_data || s.auditData || {});
            });
            // Also index locally cached audits from localforage (0 database reads!)
            if (window.localforage && typeof window.localforage.getItem === 'function') {
                const idx = Object.keys(dbIdx).length ? dbIdx : ((await window.localforage.getItem('db_index')) || {});
                for (const k of Object.keys(idx)) {
                    if (ramAudits[k]) continue;
                    const s = await window.localforage.getItem(k);
                    if (!s) continue;
                    const rows = (Array.isArray(s.filtered_data) && s.filtered_data.length) ? s.filtered_data : (s.raw_data || []);
                    indexRows(k, (idx[k] && idx[k].month) || s.month || 'General', rows, s.col_map || {}, s.audit_data || s.auditData || {});
                }
            }
        } catch (_) {}

        // Fetch strictly the REAL existing images directly from the media server (0 database reads!)
        const items = [];
        if (!navigator.onLine) {
            if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.showPhotoToast === 'function') {
                window.ClaimPhotosModule.showPhotoToast('No internet connection.', true);
            }
            return items;
        }
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 15000) : null;
        try {
            const fbUser = window._fbUser;
            const idToken = (fbUser && typeof fbUser.getIdToken === 'function') ? await fbUser.getIdToken() : '';
            if (!idToken) return items;
            const res = await fetch(LIST_ENDPOINT, {
                method: 'GET',
                headers: { 'Authorization': `Bearer ${idToken}` },
                ...(ctrl ? { signal: ctrl.signal } : {})
            });
            if (!res.ok) throw new Error('list_failed');
            const data = await res.json();
            const rawList = (data && data.ok && Array.isArray(data.items)) ? data.items : [];
            // If any photo claim is missing metadata locally, fetch only uncached audits via 1-read version gate (early-exit once resolved)
            const neededClaims = new Set();
            rawList.forEach(r => {
                const cn = String(r.claimNo || '').trim().toUpperCase();
                if (cn && !cn.startsWith('_') && !metaByClaim[cn]) neededClaims.add(cn);
            });
            if (neededClaims.size > 0 && navigator.onLine && window.CloudSyncModule && typeof window.CloudSyncModule.fetchFreshAuditSession === 'function') {
                const allKeys = Object.keys(dbIdx);
                const ramAudits = (window._sessionRamCache && window._sessionRamCache.audits) || {};
                for (const k of allKeys) {
                    if (neededClaims.size === 0) break;
                    if (ramAudits[k]) continue;
                    try {
                        const fresh = await window.CloudSyncModule.fetchFreshAuditSession(k);
                        if (!fresh) continue;
                        const rows = (Array.isArray(fresh.filtered_data) && fresh.filtered_data.length) ? fresh.filtered_data : (fresh.raw_data || []);
                        indexRows(k, (dbIdx[k] && dbIdx[k].month) || fresh.month || 'General', rows, fresh.col_map || {}, fresh.audit_data || fresh.auditData || {});
                        if (window._sessionRamCache && window._sessionRamCache.audits) {
                            window._sessionRamCache.audits[k] = fresh;
                        }
                        for (const cn of Array.from(neededClaims)) {
                            if (metaByClaim[cn]) neededClaims.delete(cn);
                        }
                    } catch (_) {}
                }
            }
            rawList.forEach(r => {
                const cn = String(r.claimNo || 'Unassigned').trim().toUpperCase();
                if (cn.startsWith('_')) return; // hide internal test folders like _verify
                const m = metaByClaim[cn] || {};
                items.push({
                    auditKey: m.auditKey || '',
                    month: m.month || 'Media Library',
                    claimNo: r.claimNo || cn,
                    regNo: m.regNo || '',
                    roNo: m.roNo || '',
                    claimType: m.claimType || '',
                    causalPart: m.causalPart || '',
                    partDesc: m.partDesc || '',
                    prodDate: m.prodDate || '',
                    amount: m.amount || '',
                    remark: m.remark || '',
                    findings: m.findings || '',
                    photo: {
                        url: r.url,
                        publicId: r.publicId,
                        name: r.name,
                        bytes: r.bytes,
                        uploadedAt: r.uploadedAt
                    },
                    photoIndex: 0
                });
            });
            hasLoadedServerOnce = true;
        } catch (err) {
            if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.showPhotoToast === 'function') {
                window.ClaimPhotosModule.showPhotoToast(
                    (err && err.name === 'AbortError') ? 'Request timed out. Please try again.' : 'Unable to load media list right now.',
                    true
                );
            }
        } finally {
            if (timer) clearTimeout(timer);
        }

        items.sort((a, b) => String((b.photo && b.photo.uploadedAt) || '').localeCompare(String((a.photo && a.photo.uploadedAt) || '')));
        return items;
    }

    function renderStats() {
        const totalBytes = allItems.reduce((sum, x) => sum + (Number(x.photo && x.photo.bytes) || 0), 0);
        const availBytes = Math.max(0, TOTAL_CAPACITY_BYTES - totalBytes);
        const pct = Math.min(100, (totalBytes / TOTAL_CAPACITY_BYTES) * 100);
        const uniqueClaims = new Set(allItems.map(x => `${x.auditKey}|${x.claimNo}`)).size;

        const mMain = document.getElementById('ps-meter-main');
        const mSub = document.getElementById('ps-meter-sub');
        const bar = document.getElementById('ps-bar-fill');
        if (mMain) mMain.textContent = `${fmtBytes(totalBytes)} used of ${fmtBytes(TOTAL_CAPACITY_BYTES)}`;
        if (mSub) mSub.textContent = `${fmtBytes(availBytes)} available`;
        if (bar) bar.style.width = `${totalBytes > 0 ? Math.max(1, pct) : 0}%`;

        const kUsed = document.getElementById('ps-kpi-used');
        const kAvail = document.getElementById('ps-kpi-avail');
        const kCount = document.getElementById('ps-kpi-count');
        const kClaims = document.getElementById('ps-kpi-claims');
        if (kUsed) kUsed.textContent = fmtBytes(totalBytes);
        if (kAvail) kAvail.textContent = fmtBytes(availBytes);
        if (kCount) kCount.textContent = String(allItems.length);
        if (kClaims) kClaims.textContent = String(uniqueClaims);

        const act = (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.getActivity === 'function')
            ? window.ClaimPhotosModule.getActivity()
            : { reads: 0, writes: 0, deletes: 0 };
        const rEl = document.getElementById('ps-op-read-cnt');
        const wEl = document.getElementById('ps-op-write-cnt');
        const dEl = document.getElementById('ps-op-del-cnt');
        if (rEl) rEl.textContent = `${act.reads} view${act.reads === 1 ? '' : 's'} recorded`;
        if (wEl) wEl.textContent = `${act.writes} upload${act.writes === 1 ? '' : 's'} recorded`;
        if (dEl) dEl.textContent = `${act.deletes} delete${act.deletes === 1 ? '' : 's'} recorded`;

        if (liveUsage && liveUsage.ok) {
            const c = liveUsage.credits || { used: 0, limit: 25, pct: 0 };
            const a = liveUsage.api || { used: 0, limit: 500, pct: 0 };
            const cMain = document.getElementById('ps-credit-main');
            const cPct = document.getElementById('ps-credit-pct');
            const cBar = document.getElementById('ps-credit-bar');
            const aMain = document.getElementById('ps-api-main');
            const aPct = document.getElementById('ps-api-pct');
            const aBar = document.getElementById('ps-api-bar');
            const sNote = document.getElementById('ps-sync-note');
            const bwNote = document.getElementById('ps-bw-note');

            if (cMain) cMain.textContent = `Credits: ${c.used} / ${c.limit}`;
            if (cPct) cPct.textContent = `${Number(c.pct).toFixed(1)}%`;
            if (cBar) { cBar.style.width = `${c.pct > 0 ? Math.max(1, c.pct) : 0}%`; cBar.classList.toggle('warn', c.pct >= WARN_THRESHOLD_PCT); }

            if (aMain) aMain.textContent = `API Usage: ${a.used} / ${a.limit}`;
            if (aPct) aPct.textContent = `${Number(a.pct).toFixed(1)}%`;
            if (aBar) { aBar.style.width = `${a.pct > 0 ? Math.max(1, a.pct) : 0}%`; aBar.classList.toggle('warn', a.pct >= WARN_THRESHOLD_PCT); }

            if (sNote && liveUsage.fetchedAt) sNote.textContent = `Last synced: ${new Date(liveUsage.fetchedAt).toLocaleTimeString()}`;
            if (bwNote) {
                const parts = [];
                if (liveUsage.bandwidth) parts.push(`Bandwidth used: ${fmtBytes(liveUsage.bandwidth.usedBytes)}`);
                if (apiResetAtMs > Date.now()) {
                    const minsLeft = Math.max(1, Math.ceil((apiResetAtMs - Date.now()) / 60000));
                    parts.push(`Resets in ${minsLeft}m`);
                }
                bwNote.textContent = parts.join(' • ') || 'Bandwidth used: —';
            }
            if (liveUsage.storage && Number(liveUsage.storage.usedBytes) > 0) {
                const sb = Number(liveUsage.storage.usedBytes);
                const sl = Number(liveUsage.storage.limitBytes) || TOTAL_CAPACITY_BYTES;
                const sp = Math.min(100, (sb / sl) * 100);
                if (mMain) mMain.textContent = `${fmtBytes(sb)} used of ${fmtBytes(sl)}`;
                if (mSub) mSub.textContent = `${fmtBytes(Math.max(0, sl - sb))} available`;
                if (bar) { bar.style.width = `${Math.max(1, sp)}%`; bar.classList.toggle('warn', sp >= WARN_THRESHOLD_PCT); }
                if (kUsed) kUsed.textContent = fmtBytes(sb);
                if (kAvail) kAvail.textContent = fmtBytes(Math.max(0, sl - sb));
            }
            if (kCount && typeof liveUsage.objects === 'number' && liveUsage.objects >= allItems.length) {
                kCount.textContent = String(liveUsage.objects);
            }
        }

        // Daily Cloud Data (Read / Write / Delete) quota bars
        const q = getQuotaSummary();
        const updDb = (prefix, label, used, limit, pct) => {
            const m = document.getElementById(`ps-db-${prefix}-main`);
            const p = document.getElementById(`ps-db-${prefix}-pct`);
            const b = document.getElementById(`ps-db-${prefix}-bar`);
            if (m) m.textContent = `${label}: ${used.toLocaleString()} / ${limit / 1000}k`;
            if (p) p.textContent = `${pct.toFixed(1)}%`;
            if (b) { b.style.width = `${pct > 0 ? Math.max(1, pct) : 0}%`; b.classList.toggle('warn', pct >= WARN_THRESHOLD_PCT); }
        };
        updDb('read', 'Data Reads', q.du.reads, DATA_LIMITS.reads, q.dataReadPct);
        updDb('write', 'Data Writes', q.du.writes, DATA_LIMITS.writes, q.dataWritePct);
        updDb('del', 'Data Deletes', q.du.deletes, DATA_LIMITS.deletes, q.dataDelPct);
        renderHeaderPill();
    }

    async function deletePhotoItem(item, skipRemote) {
        if (!item || !item.photo) return;
        const doRemove = async () => {
            try {
                const targetId = item.photo.publicId || item.photo.url;
                if (!skipRemote && item.photo.publicId && window.ClaimPhotosModule && typeof window.ClaimPhotosModule.remoteDelete === 'function') {
                    const delRes = await window.ClaimPhotosModule.remoteDelete(item.photo.publicId);
                    if (delRes && delRes.ok === false) {
                        if (typeof window.ClaimPhotosModule.showPhotoToast === 'function') {
                            window.ClaimPhotosModule.showPhotoToast(delRes.error || 'Couldn\'t delete photo.', true);
                        }
                        return;
                    }
                }
                // Always strip link from Firestore + localforage even if auditKey wasn't open in RAM
                if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.removePhotoLinkFromFirestore === 'function') {
                    await window.ClaimPhotosModule.removePhotoLinkFromFirestore(item.claimNo, targetId, item.auditKey || '');
                }
                // Mirror update in active workspace RAM if currently open & auto-refresh tables
                if (typeof window.getActiveAuditSnapshot === 'function') {
                    const snap = window.getActiveAuditSnapshot();
                    if (snap && snap.auditData && snap.auditData[item.claimNo]) {
                        const cur = (snap.auditData[item.claimNo].photos || []).filter(p => (p.publicId || p.url) !== targetId);
                        if (cur.length) snap.auditData[item.claimNo].photos = cur;
                        else delete snap.auditData[item.claimNo].photos;
                        if (typeof window.updateWorkspaceDirtyUI === 'function') window.updateWorkspaceDirtyUI();
                        if (typeof window.renderTablePage === 'function') window.renderTablePage();
                    }
                }
                if (typeof window.renderDashTable === 'function') {
                    try { window.renderDashTable(); } catch (_) {}
                }
                await refresh(true);
                if (!skipRemote && window.ClaimPhotosModule && typeof window.ClaimPhotosModule.showPhotoToast === 'function') {
                    window.ClaimPhotosModule.showPhotoToast('Photo deleted successfully.');
                }
            } catch (_) {
                if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.showPhotoToast === 'function') {
                    window.ClaimPhotosModule.showPhotoToast('Couldn\'t delete photo. Please try again.', true);
                }
            }
        };
        if (!skipRemote && typeof window.showAppConfirm === 'function') {
            window.showAppConfirm(`Delete this photo from claim ${item.claimNo}?`, doRemove);
        } else if (!skipRemote && confirm(`Delete this photo from claim ${item.claimNo}?`)) {
            await doRemove();
        } else if (skipRemote) {
            await doRemove();
        }
    }

    let hasInquiredOnce = false;

    function closeClaimSidePanel() {
        const panel = document.getElementById('ps-side-panel');
        const back = document.getElementById('ps-side-backdrop');
        if (panel) { panel.classList.remove('open'); panel.setAttribute('aria-hidden', 'true'); }
        if (back) back.classList.remove('open');
    }

    function openClaimSidePanel(claimNo, monthLabel, claimItems) {
        const panel = document.getElementById('ps-side-panel');
        const back = document.getElementById('ps-side-backdrop');
        const title = document.getElementById('ps-side-title');
        const sub = document.getElementById('ps-side-sub');
        const body = document.getElementById('ps-side-body');
        if (!panel || !body || !claimItems || !claimItems.length) return;
        const first = claimItems[0];
        if (title) title.textContent = claimNo;
        if (sub) sub.textContent = `${monthLabel} • ${claimItems.length} photo${claimItems.length === 1 ? '' : 's'}`;
        const rows = [
            ['Audit Period', monthLabel],
            ['Reg No', first.regNo || '—'],
            ['R/O No', first.roNo || '—'],
            ['Claim Type', first.claimType || '—'],
            ['Causal Part', first.causalPart || '—'],
            ['Part Desc', first.partDesc || '—'],
            ['Prod Date', first.prodDate || '—'],
            ['Amount', first.amount || '—']
        ];
        body.innerHTML = `
            <div class="ps-detail-grid">
                ${rows.map(([k, v]) => `<div><div class="k">${escHtml(k)}</div><div class="v">${escHtml(v)}</div></div>`).join('')}
                ${first.findings ? `<div style="grid-column:1/-1;"><div class="k">Findings</div><div class="v">${escHtml(first.findings)}</div></div>` : ''}
                ${first.remark ? `<div style="grid-column:1/-1;"><div class="k">Remark</div><div class="v">${escHtml(first.remark)}</div></div>` : ''}
            </div>
            <div id="ps-side-photos" class="ps-claim-thumbs" style="grid-template-columns:repeat(2,minmax(0,1fr));"></div>
        `;
        const grid = body.querySelector('#ps-side-photos');
        const claimPhotos = claimItems.map(ci => ci.photo);
        claimItems.forEach((item, idx) => {
            const p = item.photo;
            const c = document.createElement('div');
            c.className = 'ps-item';
            c.innerHTML = `
                <img src="${escHtml(p.url)}" alt="${escHtml(claimNo)}" loading="lazy">
                <div class="ps-item-body">
                    <div class="ps-item-meta">${escHtml(fmtBytes(p.bytes))}</div>
                    <div class="ps-item-actions">
                        <button type="button" class="ps-mini-btn view">View</button>
                        <button type="button" class="ps-mini-btn del">Del</button>
                    </div>
                </div>
            `;
            const openView = () => {
                if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.openGallery === 'function') {
                    window.ClaimPhotosModule.openGallery(claimPhotos, idx, { allowDelete: true, auditKey: item.auditKey || '', details: { claimNo, statusLabel: monthLabel, regNo: first.regNo || '-', roNo: first.roNo || '-', claimType: first.claimType || '-', causalPart: first.causalPart || '-', partDesc: first.partDesc || '-', prodDate: first.prodDate || '-', amount: first.amount || '-', remark: first.remark || '-', findings: first.findings || '-' } });
                }
            };
            c.querySelector('img').addEventListener('click', openView);
            c.querySelector('.view').addEventListener('click', openView);
            c.querySelector('.del').addEventListener('click', () => deletePhotoItem(item, false));
            grid.appendChild(c);
        });
        panel.classList.add('open');
        panel.setAttribute('aria-hidden', 'false');
        if (back) back.classList.add('open');
    }

    function _parseMonthSortTs(label, sampleAuditKey) {
        if (label === 'Media Library') return -1;
        const km = String(sampleAuditKey || '').match(/(\d{4})-(\d{2})/);
        if (km) return Date.UTC(Number(km[1]), Number(km[2]) - 1, 1);
        const dt = Date.parse('1 ' + String(label || ''));
        return isNaN(dt) ? 0 : dt;
    }

    function renderGallery() {
        const wrap = document.getElementById('ps-gallery-wrap');
        const cntEl = document.getElementById('ps-gallery-count');
        if (!wrap) return;
        if (!hasInquiredOnce) {
            if (cntEl) cntEl.textContent = 'Tap Search to load';
            wrap.innerHTML = '<div class="ps-empty">Enter a Claim No, Month, or leave blank and tap <b>Search</b> to view photos grouped by Audit Month &amp; Year.</div>';
            return;
        }

        const filtered = allItems.filter(x => {
            if (!searchTerm) return true;
            return [x.claimNo, x.month, x.remark, x.findings].join(' ').toLowerCase().includes(searchTerm);
        });
        if (cntEl) cntEl.textContent = `${filtered.length} image${filtered.length === 1 ? '' : 's'}`;

        if (!filtered.length) {
            wrap.innerHTML = `<div class="ps-empty">${allItems.length ? 'No matching photos found.' : 'No photos uploaded yet.'}</div>`;
            return;
        }

        // Group by Audit Month → Claim No
        const monthMap = new Map();
        filtered.forEach(item => {
            const mKey = item.month || 'General';
            if (!monthMap.has(mKey)) monthMap.set(mKey, new Map());
            const claimMap = monthMap.get(mKey);
            if (!claimMap.has(item.claimNo)) claimMap.set(item.claimNo, []);
            claimMap.get(item.claimNo).push(item);
        });

        const listEl = document.createElement('div');
        listEl.className = 'ps-group-list';

        const sortedMonths = Array.from(monthMap.entries()).sort((a, b) => {
            const firstA = Array.from(a[1].values()).flat()[0] || {};
            const firstB = Array.from(b[1].values()).flat()[0] || {};
            return _parseMonthSortTs(b[0], firstB.auditKey) - _parseMonthSortTs(a[0], firstA.auditKey);
        });

        sortedMonths.forEach(([monthLabel, claimMap]) => {
            const monthItems = Array.from(claimMap.values()).flat();
            const monthBytes = monthItems.reduce((s, x) => s + (Number(x.photo && x.photo.bytes) || 0), 0);

            const groupCard = document.createElement('div');
            groupCard.className = 'ps-group-card';
            groupCard.innerHTML = `
                <div class="ps-group-head">
                    <span class="ps-group-title">${escHtml(monthLabel)}</span>
                    <span class="ps-group-pill">${claimMap.size} claim${claimMap.size === 1 ? '' : 's'} • ${monthItems.length} photo${monthItems.length === 1 ? '' : 's'} • ${escHtml(fmtBytes(monthBytes))} ▾</span>
                </div>
                <div class="ps-claim-list"></div>
            `;
            const claimListEl = groupCard.querySelector('.ps-claim-list');
            groupCard.querySelector('.ps-group-head').addEventListener('click', () => {
                claimListEl.style.display = claimListEl.style.display === 'none' ? '' : 'none';
            });

            claimMap.forEach((claimItems, claimNo) => {
                const first = claimItems[0];
                const claimEl = document.createElement('div');
                claimEl.className = 'ps-claim-group';
                const metaLine = [first.regNo, first.findings, first.remark].filter(Boolean).join(' • ');
                claimEl.innerHTML = `
                    <div class="ps-claim-head">
                        <div>
                            <div class="ps-claim-id">${escHtml(claimNo)}${first.partDesc ? ` <span style="font-weight:500;color:var(--text-muted,#64748b);font-size:0.74rem;">— ${escHtml(first.partDesc)}</span>` : ''}</div>
                            ${metaLine ? `<div class="ps-claim-meta">${escHtml(metaLine)}</div>` : ''}
                        </div>
                        <span class="ps-group-pill">${claimItems.length}</span>
                    </div>
                    <div class="ps-claim-thumbs"></div>
                `;
                const thumbsEl = claimEl.querySelector('.ps-claim-thumbs');
                const headEl = claimEl.querySelector('.ps-claim-head');
                if (headEl) {
                    headEl.title = 'Click to open claim details side panel';
                    headEl.addEventListener('click', () => openClaimSidePanel(claimNo, monthLabel, claimItems));
                }
                const claimPhotos = claimItems.map(ci => ci.photo);

                claimItems.forEach((item, idx) => {
                    const p = item.photo;
                    const dlUrl = p.url && p.url.includes('/upload/') ? p.url.replace('/upload/', '/upload/fl_attachment/') : p.url;
                    const card = document.createElement('div');
                    card.className = 'ps-item';
                    card.innerHTML = `
                        <img src="${escHtml(p.url)}" alt="${escHtml(claimNo)}" loading="lazy">
                        <div class="ps-item-body">
                            <div class="ps-item-meta">${escHtml(fmtBytes(p.bytes))}</div>
                            <div class="ps-item-actions">
                                <button type="button" class="ps-mini-btn view">View</button>
                                <button type="button" class="ps-mini-btn save">Save</button>
                                <button type="button" class="ps-mini-btn del">Del</button>
                            </div>
                        </div>
                    `;
                    const openView = () => {
                        if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.openGallery === 'function') {
                            window.ClaimPhotosModule.openGallery(claimPhotos, idx, {
                                allowDelete: true,
                                auditKey: item.auditKey || '',
                                details: {
                                    claimNo,
                                    statusLabel: monthLabel,
                                    regNo: first.regNo || '-',
                                    roNo: first.roNo || '-',
                                    claimType: first.claimType || '-',
                                    causalPart: first.causalPart || '-',
                                    partDesc: first.partDesc || '-',
                                    prodDate: first.prodDate || '-',
                                    amount: first.amount || '-',
                                    findings: first.findings || '-',
                                    remark: first.remark || '-'
                                },
                                onDelete: async () => {
                                    await deletePhotoItem(item, true);
                                }
                            });
                            renderStats();
                        }
                    };
                    card.querySelector('img').addEventListener('click', openView);
                    card.querySelector('.view').addEventListener('click', openView);
                    card.querySelector('.save').addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.triggerAnimatedDownload === 'function') {
                            window.ClaimPhotosModule.triggerAnimatedDownload(p, e.currentTarget, true);
                        }
                    });
                    card.querySelector('.del').addEventListener('click', () => deletePhotoItem(item));
                    thumbsEl.appendChild(card);
                });

                claimListEl.appendChild(claimEl);
            });

            listEl.appendChild(groupCard);
        });

        wrap.innerHTML = '';
        wrap.appendChild(listEl);
    }

    async function refresh(forceServer) {
        ensureScreenShell();
        allItems = await collectAllPhotos(Boolean(forceServer));
        renderStats();
        renderGallery();
    }

    function init() {
        if (initialized) return;
        initialized = true;
        injectStyles();
        ensureScreenShell();
        installDataUsageHooks();
        setTimeout(installDataUsageHooks, 1500);
        setTimeout(installDataUsageHooks, 4000);
        applyOpsPillVisibility(isOpsPillEnabled());
        // showOpsPill is synced from the single preferences/ui pull inside user_prefs.js (saves 1 read per load)
        renderHeaderPill();
    }

    function resetSessionCache() {
        if (apiResetTimer) { clearTimeout(apiResetTimer); apiResetTimer = null; }
        apiResetAtMs = 0;
        hasLoadedServerOnce = false;
        allItems = [];
        liveUsage = null;
        searchTerm = '';
        dismissedWarnKey = '';
        sessionDataUsage = { reads: 0, writes: 0, deletes: 0 };
        const sEl = document.getElementById('ps-search');
        if (sEl) sEl.value = '';
        const warn = document.getElementById('ps-global-warn');
        if (warn) warn.remove();
        const wrap = document.getElementById('ps-gallery-wrap');
        if (wrap) wrap.innerHTML = '';
        renderHeaderPill();
    }

    async function open() {
        init();
        if (typeof window.showScreen === 'function') {
            window.showScreen('screen-photo-storage');
        }
        await refresh(!hasLoadedServerOnce);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        name: 'PhotoStorageModule',
        version: '2.0.0',
        init,
        open,
        refresh,
        fetchLiveUsage,
        resetSessionCache
    };
}));
