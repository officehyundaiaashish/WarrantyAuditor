/**
 * Warranty Auditor — NDMS Live Sync & Diff Merge Module
 * Checks NDMS tab/login status via Chrome Extension Bridge (window.postMessage),
 * fetches (or accepts uploaded) latest Warranty Claim List, displays a full
 * Old vs New diff summary, and requires Confirmation + Master PIN to update
 * all audit sessions, Sublet Claims, and Freight Claims.
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.NdmsSyncModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    let pendingDiffs = []; // Array of { sessionKey, auditPeriod, claimNo, roNo, partDesc, rowIndex, changes: [{ key, label, oldCol, newCol, oldVal, newVal, rawNewVal }], newRow, newColMap }
    let latestRowsCache = [];
    let latestColMapCache = {};
    let compareMode = 'status'; // 'status' | 'amount'

    const styles = `
    .ndms-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(11, 17, 32, 0.58);
        z-index: 9950;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 16px;
    }
    .ndms-backdrop.active {
        display: flex;
    }
    .ndms-sheet {
        background: var(--surface, #ffffff);
        color: var(--text-main, #0f172a);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 20px;
        width: 100%;
        max-width: 840px;
        max-height: 88vh;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        box-shadow: 0 24px 48px -12px rgba(0,0,0,0.35);
    }
    .ndms-header {
        background: var(--surface, #ffffff);
        padding: 16px 22px;
        border-bottom: 1px solid var(--border, #e2e8f0);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-shrink: 0;
    }
    .ndms-header-left {
        display: flex;
        align-items: center;
        gap: 12px;
    }
    .ndms-header-icon {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        background: linear-gradient(135deg, var(--primary, #2ab5a5) 0%, var(--accent, #0ea5e9) 100%);
        color: #ffffff;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
    }
    .ndms-header h3 {
        margin: 0;
        font-size: 1.05rem;
        font-weight: 800;
        color: var(--text-main, #0f172a);
    }
    .ndms-subtitle {
        font-size: 0.75rem;
        color: var(--text-muted, #64748b);
        margin-top: 2px;
    }
    .ndms-close-x {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: 1px solid var(--border, #e2e8f0);
        background: var(--bg-base, #f8fafc);
        color: var(--text-muted, #64748b);
        font-size: 1.1rem;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.15s ease;
    }
    .ndms-close-x:hover {
        background: rgba(239,68,68,0.1);
        color: #ef4444;
        border-color: rgba(239,68,68,0.3);
    }
    .ndms-body {
        background: var(--surface, #ffffff);
        padding: 16px 22px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 14px;
        flex: 1;
    }
    .ndms-status-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
    }
    @media (max-width: 560px) {
        .ndms-status-grid { grid-template-columns: 1fr; }
    }
    .ndms-check-card {
        padding: 10px 12px;
        border-radius: 12px;
        border: 1px solid var(--border, #e2e8f0);
        background: var(--bg-base, #f8fafc);
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 0.82rem;
        font-weight: 700;
    }
    .ndms-pill {
        padding: 2px 9px;
        border-radius: 999px;
        font-size: 0.72rem;
        font-weight: 800;
    }
    .ndms-pill.ok { background: rgba(16,185,129,0.14); color: #059669; }
    .ndms-pill.fail { background: rgba(239,68,68,0.14); color: #dc2626; }
    .ndms-pill.wait { background: rgba(245,158,11,0.14); color: #d97706; }
    .ndms-date-row {
        display: grid;
        grid-template-columns: 1fr 1fr 170px auto;
        gap: 10px;
        align-items: end;
    }
    @media (max-width: 680px) {
        .ndms-date-row { grid-template-columns: 1fr 1fr; }
    }
    @media (max-width: 480px) {
        .ndms-date-row { grid-template-columns: 1fr; }
    }
    .ndms-compare-dropdown {
        margin-bottom: 0 !important;
        width: 100% !important;
    }
    .ndms-compare-dropdown .custom-select-trigger {
        padding: 9px 11px;
        font-size: 0.8rem;
        font-weight: 700;
        border-radius: 10px;
    }
    .ndms-compare-dropdown .custom-options {
        position: fixed !important;
        min-width: 170px;
        z-index: 9999 !important;
    }
    .ndms-date-field label {
        display: block;
        font-size: 0.72rem;
        font-weight: 700;
        color: var(--text-muted, #64748b);
        margin-bottom: 4px;
    }
    .ndms-date-field input {
        margin-bottom: 0 !important;
    }
    .ndms-notice {
        padding: 11px 14px;
        border-radius: 12px;
        border: 1px solid rgba(245,158,11,0.35);
        background: rgba(245,158,11,0.08);
        font-size: 0.8rem;
        line-height: 1.45;
        color: var(--text-main, #0f172a);
    }
    .ndms-diff-wrap {
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px;
        overflow: auto;
        max-height: 42vh;
    }
    .ndms-diff-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.77rem;
        text-align: left;
    }
    .ndms-diff-table th {
        position: sticky;
        top: 0;
        z-index: 2;
        background: var(--bg-base, #f8fafc);
        padding: 9px 12px;
        font-size: 0.7rem;
        text-transform: uppercase;
        letter-spacing: 0.4px;
        color: var(--text-muted, #64748b);
        border-bottom: 1px solid var(--border, #e2e8f0);
    }
    .ndms-diff-table td {
        padding: 8px 12px;
        border-bottom: 1px solid var(--border, #e2e8f0);
    }
    .ndms-diff-table tbody tr:hover {
        background: rgba(42, 181, 165, 0.04);
    }
    .ndms-old { color: #dc2626; text-decoration: line-through; opacity: 0.85; }
    .ndms-new { color: #059669; font-weight: 800; }
    .ndms-kpi-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 10px;
    }
    .ndms-kpi-pill {
        background: var(--bg-base, #f8fafc);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 10px;
        padding: 6px 12px;
        font-size: 0.76rem;
        color: var(--text-muted, #64748b);
        display: inline-flex;
        align-items: center;
        gap: 6px;
    }
    .ndms-kpi-pill b {
        color: var(--text-main, #0f172a);
        font-weight: 800;
    }
    .ndms-st-badge {
        display: inline-block;
        padding: 2px 9px;
        border-radius: 999px;
        font-size: 0.71rem;
        font-weight: 800;
        white-space: nowrap;
    }
    .ndms-st-accept { background: rgba(6,182,212,0.14); color: #0e7490; border: 1px solid rgba(6,182,212,0.4); }
    .ndms-st-suspense { background: rgba(249,115,22,0.14); color: #c2410c; border: 1px solid rgba(249,115,22,0.4); }
    .ndms-st-denied { background: rgba(225,29,72,0.14); color: #be123c; border: 1px solid rgba(225,29,72,0.4); }
    .ndms-st-cancel { background: rgba(159,18,57,0.14); color: #9f1239; border: 1px solid rgba(159,18,57,0.4); }
    .ndms-st-return { background: rgba(168,85,247,0.14); color: #7e22ce; border: 1px solid rgba(168,85,247,0.4); }
    .ndms-st-submit { background: rgba(79,70,229,0.12); color: #4338ca; border: 1px solid rgba(79,70,229,0.35); }
    .ndms-st-pending { background: rgba(100,116,139,0.14); color: #475569; border: 1px solid rgba(100,116,139,0.35); }
    .ndms-st-other { background: rgba(100,116,139,0.12); color: #475569; border: 1px solid rgba(100,116,139,0.35); }
    .ndms-footer {
        background: var(--surface, #ffffff);
        padding: 12px 22px;
        border-top: 1px solid var(--border, #e2e8f0);
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
        flex-shrink: 0;
    }
    @media (max-width: 640px) {
        .ndms-backdrop { padding: 8px; }
        .ndms-sheet { max-height: 92dvh; border-radius: 16px; }
        .ndms-header { padding: 12px 14px; }
        .ndms-header-icon { width: 30px; height: 30px; border-radius: 8px; }
        .ndms-header h3 { font-size: 0.95rem; }
        .ndms-subtitle { font-size: 0.68rem; }
        .ndms-body { padding: 12px 14px; gap: 10px; }
        .ndms-status-grid { grid-template-columns: 1fr 1fr; gap: 6px; }
        .ndms-check-card { padding: 7px 9px; font-size: 0.72rem; border-radius: 10px; flex-direction: column; align-items: flex-start; gap: 4px; }
        .ndms-date-row { grid-template-columns: 1fr 1fr; gap: 8px; }
        .ndms-date-row .btn.primary { grid-column: 1 / -1; width: 100% !important; padding: 9px 12px !important; }
        .ndms-kpi-pill { padding: 4px 8px; font-size: 0.7rem; }
        .ndms-diff-table { font-size: 0.72rem; }
        .ndms-diff-table th, .ndms-diff-table td { padding: 6px 8px; }
        .ndms-footer { padding: 10px 14px; }
    }
    `;

    function injectStyles() {
        if (document.getElementById('ndms-sync-styles')) return;
        const s = document.createElement('style');
        s.id = 'ndms-sync-styles';
        s.textContent = styles;
        document.head.appendChild(s);
    }

    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function ensureModal() {
        let bd = document.getElementById('ndms-sync-backdrop');
        if (bd) return bd;
        bd = document.createElement('div');
        bd.id = 'ndms-sync-backdrop';
        bd.className = 'ndms-backdrop';
        bd.innerHTML = `
            <div class="ndms-sheet" role="dialog" aria-modal="true">
                <div class="ndms-header">
                    <div class="ndms-header-left">
                        <div class="ndms-header-icon">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                <polyline points="23 4 23 10 17 10"></polyline>
                                <polyline points="1 20 1 14 7 14"></polyline>
                                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
                            </svg>
                        </div>
                        <div>
                            <h3>NDMS Claim Sync</h3>
                            <div class="ndms-subtitle">Requires NDMS Desk extension</div>
                        </div>
                    </div>
                    <button type="button" class="ndms-close-x" id="ndms-close-btn" title="Close">&times;</button>
                </div>
                <div class="ndms-body">
                    <div class="ndms-status-grid">
                        <div class="ndms-check-card">
                            <span>NDMS Website</span>
                            <span class="ndms-pill wait" id="ndms-status-open">Checking...</span>
                        </div>
                        <div class="ndms-check-card">
                            <span>NDMS Account</span>
                            <span class="ndms-pill wait" id="ndms-status-login">Checking...</span>
                        </div>
                    </div>
                    <div>
                        <div style="font-size:0.72rem; font-weight:800; text-transform:uppercase; letter-spacing:0.5px; color:var(--text-muted, #64748b); margin-bottom:6px;">Audited Claims Date Range</div>
                        <div class="ndms-date-row">
                            <div class="ndms-date-field">
                                <label for="ndms-from-date">From</label>
                                <input type="date" id="ndms-from-date" class="input">
                            </div>
                            <div class="ndms-date-field">
                                <label for="ndms-to-date">To</label>
                                <input type="date" id="ndms-to-date" class="input">
                            </div>
                            <div class="ndms-date-field">
                                <label>Compare Field</label>
                                <div class="custom-select-wrapper ndms-compare-dropdown has-value" id="ndms-compare-mode-wrap">
                                    <input type="hidden" id="ndms-compare-mode" value="status">
                                    <div class="custom-select-trigger">
                                        <span class="trigger-text">Status</span>
                                        <svg class="arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
                                    </div>
                                    <div class="custom-options">
                                        <div class="custom-option selected" data-value="status"><span class="opt-text">Status</span></div>
                                        <div class="custom-option" data-value="amount"><span class="opt-text">Amount</span></div>
                                        <div class="custom-option" data-value="approved_amt"><span class="opt-text">Approved Amount</span></div>
                                        <div class="custom-option" data-value="claim_type"><span class="opt-text">Claim Type</span></div>
                                        <div class="custom-option" data-value="causal_part"><span class="opt-text">Causal Part &amp; Desc</span></div>
                                        <div class="custom-option" data-value="prod_date"><span class="opt-text">Production Date</span></div>
                                        <div class="custom-option" data-value="claim_date"><span class="opt-text">Claim Date</span></div>
                                        <div class="custom-option" data-value="invoice_no"><span class="opt-text">Invoice No</span></div>
                                        <div class="custom-option" data-value="all"><span class="opt-text">All</span></div>
                                    </div>
                                </div>
                            </div>
                            <button type="button" class="btn primary" style="width:auto; margin:0; padding:10px 16px;" id="ndms-fetch-btn">Fetch from NDMS Desk</button>
                        </div>
                    </div>
                    <div id="ndms-bridge-area"></div>
                    <div id="ndms-summary-area"></div>
                </div>
                <div class="ndms-footer">
                    <button type="button" class="btn" style="width:auto; margin:0;" id="ndms-cancel-btn">Cancel</button>
                    <button type="button" class="btn primary" style="width:auto; margin:0; display:none;" id="ndms-apply-btn">Update Claims</button>
                </div>
            </div>
        `;
        document.body.appendChild(bd);
        document.getElementById('ndms-close-btn').addEventListener('click', close);
        document.getElementById('ndms-cancel-btn').addEventListener('click', close);
        document.getElementById('ndms-apply-btn').addEventListener('click', confirmAndApplyWithPin);
        document.getElementById('ndms-fetch-btn').addEventListener('click', triggerBridgeFetch);
        const modeWrap = document.getElementById('ndms-compare-mode-wrap');
        if (modeWrap) {
            const trigger = modeWrap.querySelector('.custom-select-trigger');
            const optsEl = modeWrap.querySelector('.custom-options');
            if (trigger && optsEl) {
                trigger.addEventListener('click', function () {
                    setTimeout(() => {
                        if (modeWrap.classList.contains('open')) {
                            const r = trigger.getBoundingClientRect();
                            optsEl.style.left = r.left + 'px';
                            optsEl.style.width = r.width + 'px';
                            optsEl.style.top = (r.bottom + 4) + 'px';
                            optsEl.style.right = 'auto';
                        }
                    }, 0);
                });
            }
            modeWrap.querySelectorAll('.custom-option').forEach(opt => {
                opt.addEventListener('click', function () {
                    compareMode = this.getAttribute('data-value') || 'status';
                    if (latestRowsCache && latestRowsCache.length > 0) {
                        compareRowsAgainstDatabase(latestRowsCache);
                    }
                });
            });
        }
        bd.addEventListener('click', function (e) {
            if (e.target === bd) close();
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && bd.classList.contains('active')) close();
        });
        return bd;
    }

    function close() {
        const bd = document.getElementById('ndms-sync-backdrop');
        if (bd) bd.classList.remove('active');
    }

    function pingNdmsBridge(timeoutMs = 2500) {
        return new Promise(resolve => {
            const reqId = 'ndms_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
            let done = false;
            const onMsg = (e) => {
                if (!e || !e.data || e.data.type !== 'NDMS_BRIDGE_PONG' || e.data.requestId !== reqId) return;
                done = true;
                window.removeEventListener('message', onMsg);
                resolve({ connected: true, siteOpen: !!e.data.siteOpen, loggedIn: !!e.data.loggedIn, user: e.data.user || '' });
            };
            window.addEventListener('message', onMsg);
            window.postMessage({ type: 'NDMS_BRIDGE_PING', requestId: reqId }, '*');
            setTimeout(() => {
                if (done) return;
                window.removeEventListener('message', onMsg);
                resolve({ connected: false, siteOpen: false, loggedIn: false });
            }, timeoutMs);
        });
    }

    function fetchClaimsFromBridge(fromDate, toDate, timeoutMs = 20000) {
        return new Promise((resolve, reject) => {
            const reqId = 'ndms_fetch_' + Date.now();
            let done = false;
            const onMsg = (e) => {
                if (!e || !e.data || e.data.type !== 'NDMS_WARRANTY_CLAIMS_DATA' || e.data.requestId !== reqId) return;
                done = true;
                window.removeEventListener('message', onMsg);
                if (e.data.error) return reject(new Error(e.data.error));
                resolve(Array.isArray(e.data.rows) ? e.data.rows : []);
            };
            window.addEventListener('message', onMsg);
            window.postMessage({
                type: 'NDMS_FETCH_WARRANTY_CLAIMS',
                requestId: reqId,
                fromDate: fromDate || '',
                toDate: toDate || '',
                bypassRangeLimit: true
            }, '*');
            setTimeout(() => {
                if (done) return;
                window.removeEventListener('message', onMsg);
                reject(new Error('Timed out waiting for NDMS Desk response.'));
            }, timeoutMs);
        });
    }

    function normalizeNdmsJsonRows(rows) {
        if (!Array.isArray(rows) || !rows.length) return [];
        const first = rows[0];
        if (!first || first.cLClno === undefined) return rows; // Already Excel-formatted rows
        return rows.map(r => ({
            "Claim No": String(r.cLClno || '').trim(),
            "R/O No": String(r.cLRono || '').trim(),
            "Claim Type": String(r.cLCltp || '').trim(),
            "Causal Part": String(r.cLPart || '').trim(),
            "Part Description": String(r.cLPartDesc || '').trim(),
            "Production Date": String(r.cLPdctnDate || '').trim(),
            "Total Amount": r.cLTamt !== undefined && r.cLTamt !== null ? r.cLTamt : '',
            "Sublet Amount": r.cLSamt !== undefined && r.cLSamt !== null ? r.cLSamt : 0,
            "Status": String(r.cLStat || '').trim(),
            "Claim Date": String(r.cLCldt || '').trim(),
            "VIN": String(r.cLVin || '').trim(),
            "Approved Amount": r.cLAprAmt !== undefined && r.cLAprAmt !== null ? r.cLAprAmt : '',
            "Invoice No": String(r.cLInvcNo || '').trim()
        }));
    }

    function findRowCol(row, colMapObj, mapKey, fuzzyTerms) {
        if (colMapObj && colMapObj[mapKey]) return colMapObj[mapKey];
        if (!row) return '';
        const keys = Object.keys(row);
        const norm = k => k.toLowerCase().replace(/[\s_.\-/]/g, '');
        for (const t of fuzzyTerms) {
            const found = keys.find(k => norm(k).includes(t));
            if (found) return found;
        }
        return '';
    }

    async function compareRowsAgainstDatabase(rawRows) {
        const latestRows = normalizeNdmsJsonRows(rawRows);
        if (!latestRows || !latestRows.length) {
            throw new Error('No claim rows found in the latest NDMS data.');
        }
        const headers = Object.keys(latestRows[0]);
        const newColMap = typeof window.detectColumns === 'function' ? window.detectColumns(headers) : {};
        if (!newColMap.claim_no) {
            throw new Error('Could not detect Claim No column in latest NDMS data.');
        }

        latestRowsCache = latestRows;
        latestColMapCache = newColMap;

        const latestByClaim = new Map();
        for (const r of latestRows) {
            const cno = String(r[newColMap.claim_no] || '').trim().toUpperCase();
            if (cno) latestByClaim.set(cno, r);
        }

        const dbIdx = window.dbIndex || (await window.localforage.getItem('db_index')) || {};
        const diffs = [];
        let checkedClaimsCount = 0;
        const parseNum = v => {
            const n = parseFloat(String(v ?? 0).replace(/,/g, ''));
            return isNaN(n) ? 0 : n;
        };

        for (const sessionKey of Object.keys(dbIdx)) {
            const session = (window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[sessionKey])
                || await window.localforage.getItem(sessionKey);
            if (!session) continue;
            const cm = session.col_map || {};
            const rows = (session.filtered_data && session.filtered_data.length > 0)
                ? session.filtered_data
                : (session.raw_data && session.raw_data.length > 0 && typeof window.applyAuditFilter === 'function'
                    ? window.applyAuditFilter(session.raw_data, cm)
                    : []);
            if (!rows.length || !cm.claim_no) continue;

            const periodLabel = typeof window.formatSessionLabel === 'function'
                ? window.formatSessionLabel(sessionKey, { hideStatus: true })
                : (session.month || sessionKey);

            rows.forEach((oldRow, rowIndex) => {
                const rawClaim = oldRow[cm.claim_no];
                const normClaim = String(rawClaim || '').trim().toUpperCase();
                if (!normClaim) return;
                const newRow = latestByClaim.get(normClaim);
                if (!newRow) return;
                checkedClaimsCount++;

                const changes = [];
                const pushTextDiff = (key, label, oldCol, newCol, rawOld, rawNew) => {
                    const normOld = String(rawOld ?? '').trim();
                    const normNew = String(rawNew ?? '').trim();
                    if (normOld.toLowerCase() !== normNew.toLowerCase() && (normOld !== '' || normNew !== '')) {
                        changes.push({
                            key, label,
                            oldCol: oldCol || newCol,
                            newCol,
                            oldVal: normOld || '(empty)',
                            newVal: normNew || '(empty)',
                            rawNewVal: rawNew
                        });
                    }
                };
                const pushNumDiff = (key, label, oldCol, newCol, oldNum, rawNew) => {
                    const newNum = parseNum(rawNew);
                    if (Math.abs(oldNum - newNum) > 0.01) {
                        changes.push({
                            key, label,
                            oldCol: oldCol || newCol,
                            newCol,
                            oldVal: String(oldNum),
                            newVal: String(newNum),
                            rawNewVal: rawNew
                        });
                    }
                };

                const checkAll = compareMode === 'all';
                if (checkAll || compareMode === 'status') {
                    const newCol = newColMap.status;
                    if (newCol) {
                        const oldCol = cm.status;
                        pushTextDiff('status', 'Status', oldCol, newCol, oldCol ? oldRow[oldCol] : '', newRow[newCol]);
                    }
                }
                if (checkAll || compareMode === 'amount') {
                    const newAmtCol = newColMap.amount;
                    if (newAmtCol) {
                        const oldAmtCol = cm.amount;
                        pushNumDiff('amount', 'Claim Amount', oldAmtCol, newAmtCol, oldAmtCol ? parseNum(oldRow[oldAmtCol]) : 0, newRow[newAmtCol]);
                    }
                    const newSubCol = newColMap.sublet_amt;
                    if (newSubCol) {
                        const oldSubCol = cm.sublet_amt;
                        const oldSub = typeof window.getSubletAmount === 'function'
                            ? window.getSubletAmount(oldRow, cm)
                            : (oldSubCol ? parseNum(oldRow[oldSubCol]) : 0);
                        pushNumDiff('sublet_amt', 'Sublet Amount', oldSubCol, newSubCol, oldSub, newRow[newSubCol]);
                    }
                }
                if (checkAll || compareMode === 'approved_amt') {
                    const newCol = findRowCol(newRow, newColMap, 'approved_amt', ['approvedamt', 'approvedamount', 'apramt']);
                    if (newCol) {
                        const oldCol = findRowCol(oldRow, cm, 'approved_amt', ['approvedamt', 'approvedamount', 'apramt']);
                        pushNumDiff('approved_amt', 'Approved Amount', oldCol, newCol, oldCol ? parseNum(oldRow[oldCol]) : 0, newRow[newCol]);
                    }
                }
                if (checkAll || compareMode === 'claim_type') {
                    const newCol = newColMap.claim_type;
                    if (newCol) {
                        const oldCol = cm.claim_type;
                        pushTextDiff('claim_type', 'Claim Type', oldCol, newCol, oldCol ? oldRow[oldCol] : '', newRow[newCol]);
                    }
                }
                if (checkAll || compareMode === 'causal_part') {
                    const newPartCol = newColMap.causal_part;
                    if (newPartCol) {
                        const oldPartCol = cm.causal_part;
                        pushTextDiff('causal_part', 'Causal Part', oldPartCol, newPartCol, oldPartCol ? oldRow[oldPartCol] : '', newRow[newPartCol]);
                    }
                    const newDescCol = newColMap.part_desc;
                    if (newDescCol) {
                        const oldDescCol = cm.part_desc;
                        pushTextDiff('part_desc', 'Part Description', oldDescCol, newDescCol, oldDescCol ? oldRow[oldDescCol] : '', newRow[newDescCol]);
                    }
                }
                if (checkAll || compareMode === 'prod_date') {
                    const newCol = newColMap.prod_date;
                    if (newCol) {
                        const oldCol = cm.prod_date;
                        pushTextDiff('prod_date', 'Production Date', oldCol, newCol, oldCol ? oldRow[oldCol] : '', newRow[newCol]);
                    }
                }
                if (checkAll || compareMode === 'claim_date') {
                    const newCol = findRowCol(newRow, newColMap, 'claim_date', ['claimdate', 'clmdate', 'claimdt', 'clmdt']);
                    if (newCol) {
                        const oldCol = findRowCol(oldRow, cm, 'claim_date', ['claimdate', 'clmdate', 'claimdt', 'clmdt']);
                        pushTextDiff('claim_date', 'Claim Date', oldCol, newCol, oldCol ? oldRow[oldCol] : '', newRow[newCol]);
                    }
                }
                if (checkAll || compareMode === 'invoice_no') {
                    const newCol = findRowCol(newRow, newColMap, 'invoice_no', ['invoiceno', 'invcno', 'invno']);
                    if (newCol) {
                        const oldCol = findRowCol(oldRow, cm, 'invoice_no', ['invoiceno', 'invcno', 'invno']);
                        pushTextDiff('invoice_no', 'Invoice No', oldCol, newCol, oldCol ? oldRow[oldCol] : '', newRow[newCol]);
                    }
                }

                if (changes.length > 0) {
                    diffs.push({
                        sessionKey,
                        auditPeriod: periodLabel,
                        claimNo: String(rawClaim),
                        roNo: cm.ro_no ? String(oldRow[cm.ro_no] || '') : '',
                        partDesc: cm.part_desc ? String(oldRow[cm.part_desc] || '') : '',
                        rowIndex,
                        changes,
                        newRow,
                        newColMap
                    });
                }
            });
        }

        pendingDiffs = diffs;
        renderDiffSummary(checkedClaimsCount);
    }

    function statusBadgeClass(val) {
        const s = String(val || '').toLowerCase();
        if (s.includes('accept')) return 'ndms-st-badge ndms-st-accept';
        if (s.includes('suspense')) return 'ndms-st-badge ndms-st-suspense';
        if (s.includes('deni') || s.includes('reject')) return 'ndms-st-badge ndms-st-denied';
        if (s.includes('cancel')) return 'ndms-st-badge ndms-st-cancel';
        if (s.includes('return')) return 'ndms-st-badge ndms-st-return';
        if (s.includes('submit')) return 'ndms-st-badge ndms-st-submit';
        if (s.includes('pend')) return 'ndms-st-badge ndms-st-pending';
        return 'ndms-st-badge ndms-st-other';
    }

    function renderDiffSummary(checkedCount) {
        const area = document.getElementById('ndms-summary-area');
        const applyBtn = document.getElementById('ndms-apply-btn');
        if (!area) return;

        if (!pendingDiffs.length) {
            area.innerHTML = `<div class="ndms-notice" style="border-color:rgba(16,185,129,0.4); background:rgba(16,185,129,0.08);">Checked <b>${checkedCount || 0}</b> matching claim(s). No changes detected for <b>${escapeHtml(compareMode.replace(/_/g, ' '))}</b>.</div>`;
            if (applyBtn) applyBtn.style.display = 'none';
            return;
        }

        const statusCounts = new Map();
        let amountChangeCount = 0;
        let subletChangeCount = 0;
        let rowsHtml = '';
        let rowSeq = 0;

        pendingDiffs.forEach(d => {
            d.changes.forEach(ch => {
                rowSeq++;
                const isStatus = ch.key === 'status';
                if (isStatus) {
                    statusCounts.set(ch.newVal, (statusCounts.get(ch.newVal) || 0) + 1);
                } else if (ch.key === 'amount') {
                    amountChangeCount++;
                } else if (ch.key === 'sublet_amt') {
                    subletChangeCount++;
                }

                const oldCell = isStatus
                    ? `<span class="${statusBadgeClass(ch.oldVal)}">${escapeHtml(ch.oldVal)}</span>`
                    : `<span class="ndms-old">${escapeHtml(ch.oldVal)}</span>`;
                const newCell = isStatus
                    ? `<span class="${statusBadgeClass(ch.newVal)}">${escapeHtml(ch.newVal)}</span>`
                    : `<span class="ndms-new">${escapeHtml(ch.newVal)}</span>`;

                rowsHtml += `<tr>
                    <td style="color:var(--text-muted); font-weight:700;">${rowSeq}</td>
                    <td style="font-weight:800; color:var(--primary);">${escapeHtml(d.claimNo)}</td>
                    <td style="font-size:0.74rem; color:var(--accent); font-weight:600;">${escapeHtml(d.auditPeriod)}</td>
                    <td style="font-weight:700;">${escapeHtml(ch.label)}</td>
                    <td>${oldCell}</td>
                    <td style="text-align:center; color:var(--text-muted); font-weight:800;">&rarr;</td>
                    <td>${newCell}</td>
                </tr>`;
            });
        });

        const kpis = [
            `<div class="ndms-kpi-pill">Checked: <b>${checkedCount || pendingDiffs.length}</b></div>`,
            `<div class="ndms-kpi-pill">Updated Claims: <b style="color:var(--primary);">${pendingDiffs.length}</b></div>`
        ];
        statusCounts.forEach((cnt, stLabel) => {
            kpis.push(`<div class="ndms-kpi-pill"><span class="${statusBadgeClass(stLabel)}">${escapeHtml(stLabel)}</span> <b>${cnt}</b></div>`);
        });
        if (amountChangeCount > 0) kpis.push(`<div class="ndms-kpi-pill">Claim Amt Changes: <b style="color:#0284c7;">${amountChangeCount}</b></div>`);
        if (subletChangeCount > 0) kpis.push(`<div class="ndms-kpi-pill">Sublet Amt Changes: <b style="color:#059669;">${subletChangeCount}</b></div>`);

        area.innerHTML = `
            <div class="ndms-kpi-row">${kpis.join('')}</div>
            <div class="ndms-diff-wrap">
                <table class="ndms-diff-table">
                    <thead><tr><th>#</th><th>Claim No</th><th>Audit Period</th><th>Field</th><th>Old Value</th><th></th><th>New Value</th></tr></thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
        `;
        if (applyBtn) applyBtn.style.display = 'inline-flex';
    }

    function confirmAndApplyWithPin() {
        if (!pendingDiffs.length) return;
        const doPinCheck = () => {
            if (typeof window.verifyPasswordFlow === 'function') {
                window.verifyPasswordFlow(applyPendingUpdates);
            } else {
                applyPendingUpdates();
            }
        };

        if (typeof window.showAppConfirm === 'function') {
            window.showAppConfirm(
                `Apply ${pendingDiffs.length} updated claim(s) to the Audit Database?\n\nMaster PIN verification is required.`,
                doPinCheck
            );
        } else if (confirm(`Apply ${pendingDiffs.length} updated claim(s) to the Audit Database?`)) {
            doPinCheck();
        }
    }

    async function applyPendingUpdates() {
        if (typeof window.showLoader === 'function') window.showLoader(true);
        try {
            const bySession = new Map();
            for (const d of pendingDiffs) {
                if (!bySession.has(d.sessionKey)) bySession.set(d.sessionKey, []);
                bySession.get(d.sessionKey).push(d);
            }

            let updatedClaimsTotal = 0;
            for (const [sessionKey, items] of bySession.entries()) {
                const session = (window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[sessionKey])
                    || await window.localforage.getItem(sessionKey);
                if (!session) continue;
                if (!session.col_map) session.col_map = {};

                // Ensure filtered_data exists
                if (!session.filtered_data || session.filtered_data.length === 0) {
                    if (session.raw_data && session.raw_data.length > 0 && typeof window.applyAuditFilter === 'function') {
                        session.filtered_data = window.applyAuditFilter(session.raw_data, session.col_map);
                    } else {
                        session.filtered_data = [];
                    }
                }

                const claimCol = session.col_map.claim_no;
                const updateRowsList = (list) => {
                    if (!Array.isArray(list) || !claimCol) return;
                    const byClaim = new Map();
                    list.forEach(r => {
                        const k = String(r[claimCol] || '').trim().toUpperCase();
                        if (k) {
                            if (!byClaim.has(k)) byClaim.set(k, []);
                            byClaim.get(k).push(r);
                        }
                    });
                    for (const item of items) {
                        const normClaim = String(item.claimNo || '').trim().toUpperCase();
                        const matches = byClaim.get(normClaim) || [];
                        for (const targetRow of matches) {
                            for (const ch of item.changes) {
                                if (!session.col_map[ch.key]) {
                                    session.col_map[ch.key] = ch.newCol;
                                }
                                const destKey = session.col_map[ch.key] || ch.newCol;
                                targetRow[destKey] = ch.rawNewVal;
                            }
                        }
                    }
                };

                updateRowsList(session.filtered_data);
                if (Array.isArray(session.raw_data) && session.raw_data.length > 0) {
                    updateRowsList(session.raw_data);
                }

                for (const item of items) {
                    updatedClaimsTotal++;
                    // Sync audit_data suspense_pending if NDMS status is no longer Suspense
                    if (session.audit_data && session.audit_data[item.claimNo]) {
                        const statusChange = item.changes.find(c => c.key === 'status');
                        if (statusChange && !String(statusChange.newVal).toLowerCase().includes('suspense')) {
                            if (session.audit_data[item.claimNo].suspense_pending) {
                                session.audit_data[item.claimNo].suspense_pending = false;
                            }
                        }
                    }
                }

                session.last_saved = new Date().toLocaleString();
                if (window.FreightClaimsModule) {
                    if (typeof window.FreightClaimsModule.syncSession === 'function') {
                        window.FreightClaimsModule.syncSession(session, session.filtered_data, session.col_map);
                    } else if (session.finalized && typeof window.FreightClaimsModule.syncFinalizedSession === 'function') {
                        window.FreightClaimsModule.syncFinalizedSession(session, session.filtered_data, session.col_map);
                    }
                }
                if (typeof window.autoMarkTmaLabourClaims === 'function') {
                    window.autoMarkTmaLabourClaims(session, session.filtered_data, session.col_map);
                }
                if (typeof window.saveSessionToDB === 'function') {
                    await window.saveSessionToDB(session, sessionKey);
                } else {
                    await window.localforage.setItem(sessionKey, session);
                }

                // If this session is currently open in Workspace, refresh live in-memory state
                if (window.currentSessionKey === sessionKey) {
                    window.currentData = session.filtered_data;
                    window.currentAuditData = session.audit_data || {};
                    window.colMap = session.col_map;
                    if (typeof window.applyWorkspaceFilters === 'function') window.applyWorkspaceFilters(true);
                    if (typeof window.updateStats === 'function') window.updateStats();
                }
            }

            if (window.FreightClaimsModule && typeof window.FreightClaimsModule.syncFromNdmsUpdates === 'function') {
                const fcUpdates = {};
                for (const d of pendingDiffs) {
                    const k = String(d.claimNo || '').trim().toUpperCase();
                    if (!k) continue;
                    if (!fcUpdates[k]) fcUpdates[k] = {};
                    for (const ch of d.changes) {
                        if (ch.key === 'status') fcUpdates[k].status = ch.rawNewVal;
                        if (ch.key === 'part_desc') fcUpdates[k].partDesc = ch.rawNewVal;
                        if (ch.key === 'claim_date') fcUpdates[k].claimDate = ch.rawNewVal;
                    }
                }
                await window.FreightClaimsModule.syncFromNdmsUpdates(fcUpdates);
            }

            if (typeof window.loadDashboardNotifications === 'function') window.loadDashboardNotifications();
            const dashEl = document.getElementById('screen-dashboard');
            if (dashEl && dashEl.classList.contains('active') && typeof window.loadDashboardMonth === 'function') {
                window.loadDashboardMonth(sessionStorage.getItem('dash_last_key') || '__all__', true);
            }
            if (window.SubletClaimsModule && typeof window.SubletClaimsModule.refresh === 'function') {
                const scScreen = document.getElementById('screen-sublet-claims');
                if (scScreen && scScreen.classList.contains('active')) window.SubletClaimsModule.refresh();
            }

            close();
            if (typeof window.showToast === 'function') {
                window.showToast(`Updated ${updatedClaimsTotal} claim(s) across ${bySession.size} audit(s).`, 'success', 4000);
            }
        } catch (err) {
            if (typeof window.showAppAlert === 'function') window.showAppAlert('Update failed: ' + err.message);
        } finally {
            if (typeof window.showLoader === 'function') window.showLoader(false);
        }
    }

    function renderFallbackFileUpload(bridgeArea, message) {
        bridgeArea.innerHTML = `
            <div class="ndms-notice">
                <div>${escapeHtml(message)}</div>
                <div style="margin-top:8px; display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                    <input type="file" id="ndms-fallback-file" accept=".xlsx,.xls,.csv" style="font-size:0.76rem; max-width:100%;">
                </div>
            </div>
        `;
        const fileEl = document.getElementById('ndms-fallback-file');
        if (fileEl) {
            fileEl.addEventListener('change', function (e) {
                const file = e.target.files && e.target.files[0];
                if (!file || typeof window.XLSX === 'undefined') return;
                if (typeof window.showLoader === 'function') window.showLoader(true);
                const reader = new FileReader();
                reader.onload = async (ev) => {
                    try {
                        const wb = window.XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
                        const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
                        await compareRowsAgainstDatabase(rows);
                    } catch (err) {
                        if (typeof window.showAppAlert === 'function') window.showAppAlert(err.message);
                    } finally {
                        if (typeof window.showLoader === 'function') window.showLoader(false);
                    }
                };
                reader.readAsArrayBuffer(file);
            });
        }
    }

    function getDefaultDateRange() {
        const dbIdx = window.dbIndex || {};
        let minDate = '';
        let maxDate = '';
        for (const k of Object.keys(dbIdx)) {
            const m = String(k).match(/^audit_(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})/);
            if (m) {
                if (!minDate || m[1] < minDate) minDate = m[1];
                if (!maxDate || m[2] > maxDate) maxDate = m[2];
            }
        }
        const today = new Date().toISOString().slice(0, 10);
        return { fromDate: minDate || today, toDate: maxDate || today };
    }

    async function triggerBridgeFetch() {
        const fromDate = document.getElementById('ndms-from-date').value;
        const toDate = document.getElementById('ndms-to-date').value;
        const fetchBtn = document.getElementById('ndms-fetch-btn');
        const openEl = document.getElementById('ndms-status-open');
        const loginEl = document.getElementById('ndms-status-login');
        const bridgeArea = document.getElementById('ndms-bridge-area');
        const summaryArea = document.getElementById('ndms-summary-area');

        if (!fromDate || !toDate) {
            return typeof window.showAppAlert === 'function'
                ? window.showAppAlert('Please select both From Date and To Date.')
                : alert('Please select both From Date and To Date.');
        }

        if (fetchBtn) {
            fetchBtn.disabled = true;
            fetchBtn.textContent = 'Checking...';
        }
        if (summaryArea) summaryArea.innerHTML = '';
        document.getElementById('ndms-apply-btn').style.display = 'none';

        openEl.className = 'ndms-pill wait';
        openEl.textContent = 'Checking...';
        loginEl.className = 'ndms-pill wait';
        loginEl.textContent = 'Checking...';
        bridgeArea.innerHTML = `<div class="ndms-notice" style="border-color:rgba(14,165,233,0.35); background:rgba(14,165,233,0.08);">Connecting to <strong>NDMS Desk</strong>...</div>`;

        try {
            const status = await pingNdmsBridge();
            if (!status.connected) {
                openEl.className = 'ndms-pill fail';
                openEl.textContent = 'Unavailable';
                loginEl.className = 'ndms-pill fail';
                loginEl.textContent = 'Unavailable';
                renderFallbackFileUpload(bridgeArea, 'This sync only works through the NDMS Desk extension. Without NDMS Desk enabled, live sync cannot run. You can still select an exported claim list file below.');
                return;
            }

            openEl.className = status.siteOpen ? 'ndms-pill ok' : 'ndms-pill fail';
            openEl.textContent = status.siteOpen ? 'Open' : 'Not Open';
            loginEl.className = status.loggedIn ? 'ndms-pill ok' : 'ndms-pill fail';
            loginEl.textContent = status.loggedIn ? (status.user ? `Signed In (${status.user})` : 'Signed In') : 'Signed Out';

            if (!status.siteOpen || !status.loggedIn) {
                renderFallbackFileUpload(bridgeArea, 'Please open NDMS and sign in first, then tap Fetch from NDMS Desk.');
                return;
            }

            if (fetchBtn) fetchBtn.textContent = 'Fetching...';
            bridgeArea.innerHTML = `<div class="ndms-notice" style="border-color:rgba(14,165,233,0.35); background:rgba(14,165,233,0.08);">Fetching claims (${escapeHtml(fromDate)} to ${escapeHtml(toDate)})...</div>`;

            const rows = await fetchClaimsFromBridge(fromDate, toDate);
            bridgeArea.innerHTML = `<div class="ndms-notice" style="border-color:rgba(16,185,129,0.35); background:rgba(16,185,129,0.08);">Fetched <strong>${rows.length}</strong> claim(s). Comparing...</div>`;

            await compareRowsAgainstDatabase(rows);
            bridgeArea.innerHTML = '';
        } catch (err) {
            renderFallbackFileUpload(bridgeArea, 'Could not sync via NDMS Desk: ' + err.message);
        } finally {
            if (fetchBtn) {
                fetchBtn.disabled = false;
                fetchBtn.textContent = 'Fetch from NDMS Desk';
            }
        }
    }

    async function open() {
        injectStyles();
        const bd = ensureModal();
        pendingDiffs = [];
        document.getElementById('ndms-summary-area').innerHTML = '';
        document.getElementById('ndms-apply-btn').style.display = 'none';
        const defRange = getDefaultDateRange();
        document.getElementById('ndms-from-date').value = defRange.fromDate;
        document.getElementById('ndms-to-date').value = defRange.toDate;

        const openEl = document.getElementById('ndms-status-open');
        const loginEl = document.getElementById('ndms-status-login');
        const bridgeArea = document.getElementById('ndms-bridge-area');
        openEl.className = 'ndms-pill wait';
        openEl.textContent = 'Checking...';
        loginEl.className = 'ndms-pill wait';
        loginEl.textContent = 'Checking...';
        bridgeArea.innerHTML = '';
        bd.classList.add('active');

        const status = await pingNdmsBridge();
        if (!status.connected) {
            openEl.className = 'ndms-pill fail';
            openEl.textContent = 'Unavailable';
            loginEl.className = 'ndms-pill fail';
            loginEl.textContent = 'Unavailable';
            renderFallbackFileUpload(bridgeArea, 'This sync only works through the NDMS Desk extension. Without NDMS Desk enabled, live sync cannot run. You can still select an exported claim list file below.');
            return;
        }
        openEl.className = status.siteOpen ? 'ndms-pill ok' : 'ndms-pill fail';
        openEl.textContent = status.siteOpen ? 'Open' : 'Not Open';
        loginEl.className = status.loggedIn ? 'ndms-pill ok' : 'ndms-pill fail';
        loginEl.textContent = status.loggedIn ? (status.user ? `Signed In (${status.user})` : 'Signed In') : 'Signed Out';

        if (!status.siteOpen || !status.loggedIn) {
            renderFallbackFileUpload(bridgeArea, 'Please open NDMS and sign in first, then tap Fetch from NDMS Desk.');
        } else {
            bridgeArea.innerHTML = `<div class="ndms-notice" style="border-color:rgba(16,185,129,0.35); background:rgba(16,185,129,0.08);">Ready. Select date range and tap <strong>Fetch from NDMS Desk</strong>.</div>`;
        }
    }

    return {
        name: 'NdmsSyncModule',
        version: '1.0.0',
        open: open,
        close: close
    };
}));
