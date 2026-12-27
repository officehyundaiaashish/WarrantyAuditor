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
    const SNAPSHOT_KEY = 'wa_media_usage_snapshot_v1';
    const WARN_THRESHOLD_PCT = 80;
    const POLL_INTERVAL_MS = 5 * 60 * 1000;
    let initialized = false;
    let allItems = [];
    let searchTerm = '';
    let liveUsage = null;
    let pollTimer = null;
    let dismissedWarnKey = '';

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
        if (!usage || !usage.ok) { if (existing) existing.remove(); return; }

        const creditPct = Number((usage.credits && usage.credits.pct) || 0);
        const apiPct = Number((usage.api && usage.api.pct) || 0);
        const warnings = [];
        if (creditPct >= WARN_THRESHOLD_PCT) warnings.push(`Storage Credits at ${creditPct.toFixed(1)}%`);
        if (apiPct >= WARN_THRESHOLD_PCT) warnings.push(`API Usage at ${apiPct.toFixed(1)}%`);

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
            <span class="ps-warn-text"><strong>Quota Alert:</strong> ${escHtml(warnings.join(' • '))}. Please review Photo Storage.</span>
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
        try {
            const fbUser = window._fbUser;
            const idToken = (fbUser && typeof fbUser.getIdToken === 'function') ? await fbUser.getIdToken() : '';
            if (!idToken) return null;
            const res = await fetch(USAGE_ENDPOINT, {
                method: 'GET',
                headers: { 'Authorization': `Bearer ${idToken}` }
            });
            if (!res.ok) return null;
            const data = await res.json();
            if (data && data.ok) {
                liveUsage = data;
                saveCachedUsage(data);
                renderStats();
                updateGlobalWarningBanner(data);
                return data;
            }
        } catch (_) {}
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
            max-width: 1120px;
            margin: 0 auto;
            padding: 14px;
            display: flex;
            flex-direction: column;
            gap: 14px;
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
            justify-content: space-between;
            gap: 10px;
            flex-wrap: wrap;
            margin-bottom: 12px;
        }
        .ps-search {
            flex: 1 1 240px;
            max-width: 380px;
            padding: 9px 16px;
            border-radius: 9999px !important;
            border: 1px solid var(--border, #cbd5e1);
            background: var(--bg-base, #f8fafc);
            color: var(--text-main, #0f172a);
            font-size: 0.84rem;
            outline: none;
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
            padding: 28px 14px;
            text-align: center;
            color: var(--text-muted, #64748b);
            font-size: 0.85rem;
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
            <div class="ps-wrap">
                <div class="ps-topbar">
                    <div class="ps-title-group">
                        <h2>Photo Storage</h2>
                        <p>Claim media usage, access activity, and uploaded image library</p>
                    </div>
                    <div class="ps-btn-row">
                        <button type="button" class="ps-pill-btn" id="ps-btn-refresh">Refresh</button>
                        <button type="button" class="ps-pill-btn" id="ps-btn-back">Back</button>
                    </div>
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
                        <div class="ps-sync-note" id="ps-sync-note">Waiting for live sync...</div>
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

                <div class="ps-card">
                    <div class="ps-search-row">
                        <input type="search" id="ps-search" class="ps-search" placeholder="Search by Claim No, Month, or Remark...">
                        <span class="ps-meter-sub" id="ps-gallery-count">0 images</span>
                    </div>
                    <div id="ps-gallery-wrap"></div>
                </div>
            </div>
        `;
        el.querySelector('#ps-btn-back').addEventListener('click', () => {
            if (typeof window.showScreen === 'function') window.showScreen('screen-menu');
        });
        el.querySelector('#ps-btn-refresh').addEventListener('click', () => refresh());
        el.querySelector('#ps-search').addEventListener('input', (e) => {
            searchTerm = String(e.target.value || '').trim().toLowerCase();
            renderGallery();
        });
        return el;
    }

    async function collectAllPhotos() {
        const items = [];
        const seen = new Set();
        const dbIdx = window.dbIndex || {};

        const pushFromSession = (auditKey, session) => {
            if (!session || !session.auditData || typeof session.auditData !== 'object') return;
            const month = (dbIdx[auditKey] && dbIdx[auditKey].month) || session.month || '';
            Object.keys(session.auditData).forEach(claimNo => {
                const entry = session.auditData[claimNo];
                if (!entry || !Array.isArray(entry.photos)) return;
                entry.photos.forEach((p, idx) => {
                    if (!p || !p.url) return;
                    const dedupeKey = `${auditKey}|${claimNo}|${p.publicId || p.url}`;
                    if (seen.has(dedupeKey)) return;
                    seen.add(dedupeKey);
                    items.push({
                        auditKey,
                        month,
                        claimNo,
                        remark: entry.optional_remark || '',
                        findings: (Array.isArray(entry.findings) ? entry.findings : []).join('; '),
                        photo: p,
                        photoIndex: idx
                    });
                });
            });
        };

        try {
            if (typeof window.currentSessionKey === 'string' && window.currentSessionKey && window.currentAuditData) {
                pushFromSession(window.currentSessionKey, { auditData: window.currentAuditData });
            }
        } catch (_) {}

        if (window.localforage) {
            const keys = Object.keys(dbIdx);
            for (const k of keys) {
                try {
                    const sess = await window.localforage.getItem(k);
                    pushFromSession(k, sess);
                } catch (_) {}
            }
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
            if (bwNote && liveUsage.bandwidth) bwNote.textContent = `Bandwidth used: ${fmtBytes(liveUsage.bandwidth.usedBytes)}`;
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
    }

    async function deletePhotoItem(item) {
        if (!item || !item.photo) return;
        const doRemove = async () => {
            try {
                if (item.photo.publicId && window.ClaimPhotosModule && typeof window.ClaimPhotosModule.remoteDelete === 'function') {
                    await window.ClaimPhotosModule.remoteDelete(item.photo.publicId);
                }
                if (window.localforage && item.auditKey) {
                    const sess = await window.localforage.getItem(item.auditKey);
                    if (sess && sess.auditData && sess.auditData[item.claimNo] && Array.isArray(sess.auditData[item.claimNo].photos)) {
                        const updated = sess.auditData[item.claimNo].photos.filter(p => (p.publicId || p.url) !== (item.photo.publicId || item.photo.url));
                        if (updated.length) sess.auditData[item.claimNo].photos = updated;
                        else delete sess.auditData[item.claimNo].photos;
                        await window.localforage.setItem(item.auditKey, sess);
                    }
                }
                if (window.currentSessionKey === item.auditKey && window.currentAuditData && window.currentAuditData[item.claimNo]) {
                    const cur = (window.currentAuditData[item.claimNo].photos || []).filter(p => (p.publicId || p.url) !== (item.photo.publicId || item.photo.url));
                    if (cur.length) window.currentAuditData[item.claimNo].photos = cur;
                    else delete window.currentAuditData[item.claimNo].photos;
                    if (typeof window.updateWorkspaceDirtyUI === 'function') window.updateWorkspaceDirtyUI();
                }
                await refresh();
            } catch (_) {}
        };
        if (typeof window.showAppConfirm === 'function') {
            window.showAppConfirm(`Delete this photo from claim ${item.claimNo}?`, doRemove);
        } else if (confirm(`Delete this photo from claim ${item.claimNo}?`)) {
            await doRemove();
        }
    }

    function renderGallery() {
        const wrap = document.getElementById('ps-gallery-wrap');
        const cntEl = document.getElementById('ps-gallery-count');
        if (!wrap) return;

        const filtered = allItems.filter(x => {
            if (!searchTerm) return true;
            return [x.claimNo, x.month, x.remark, x.findings].join(' ').toLowerCase().includes(searchTerm);
        });
        if (cntEl) cntEl.textContent = `${filtered.length} image${filtered.length === 1 ? '' : 's'}`;

        if (!filtered.length) {
            wrap.innerHTML = `<div class="ps-empty">${allItems.length ? 'No matching photos found.' : 'No photos uploaded yet.'}</div>`;
            return;
        }

        const grid = document.createElement('div');
        grid.className = 'ps-gallery';
        filtered.forEach(item => {
            const p = item.photo;
            const dateTxt = p.uploadedAt ? new Date(p.uploadedAt).toLocaleDateString() : '';
            const card = document.createElement('div');
            card.className = 'ps-item';
            const dlUrl = p.url && p.url.includes('/upload/') ? p.url.replace('/upload/', '/upload/fl_attachment/') : p.url;
            card.innerHTML = `
                <img src="${escHtml(p.url)}" alt="${escHtml(item.claimNo)}" loading="lazy">
                <div class="ps-item-body">
                    <div class="ps-item-claim">${escHtml(item.claimNo)}</div>
                    <div class="ps-item-meta">${escHtml([item.month, fmtBytes(p.bytes), dateTxt].filter(Boolean).join(' • '))}</div>
                    <div class="ps-item-actions">
                        <button type="button" class="ps-mini-btn view">View</button>
                        <a class="ps-mini-btn" href="${escHtml(dlUrl)}" download="${escHtml(p.name || 'claim-photo.jpg')}" target="_blank" rel="noopener">Save</a>
                        <button type="button" class="ps-mini-btn del">Delete</button>
                    </div>
                </div>
            `;
            const openView = () => {
                if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.openGallery === 'function') {
                    window.ClaimPhotosModule.openGallery([p], 0, {
                        allowDelete: true,
                        details: {
                            claimNo: item.claimNo,
                            statusLabel: item.month || 'Photo Storage',
                            findings: item.findings || '-',
                            remark: item.remark || '-'
                        },
                        onDelete: () => deletePhotoItem(item)
                    });
                    renderStats();
                }
            };
            card.querySelector('img').addEventListener('click', openView);
            card.querySelector('.view').addEventListener('click', openView);
            card.querySelector('.del').addEventListener('click', () => deletePhotoItem(item));
            grid.appendChild(card);
        });
        wrap.innerHTML = '';
        wrap.appendChild(grid);
    }

    async function refresh() {
        ensureScreenShell();
        allItems = await collectAllPhotos();
        renderStats();
        renderGallery();
        await fetchLiveUsage();
    }

    function init() {
        if (initialized) return;
        initialized = true;
        injectStyles();
        ensureScreenShell();
        liveUsage = loadCachedUsage();
        if (liveUsage) updateGlobalWarningBanner(liveUsage);
        // Background real-time check after auth initializes + every 5 min
        setTimeout(() => fetchLiveUsage(), 3500);
        if (!pollTimer) pollTimer = setInterval(() => fetchLiveUsage(), POLL_INTERVAL_MS);
    }

    async function open() {
        init();
        if (typeof window.showScreen === 'function') {
            window.showScreen('screen-photo-storage');
        }
        await refresh();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        name: 'PhotoStorageModule',
        version: '1.1.0',
        init,
        open,
        refresh,
        fetchLiveUsage
    };
}));
