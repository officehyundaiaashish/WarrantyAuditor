/**
 * Warranty Auditor — Sublet Claims Screen Module
 * Aggregates all claims with Sublet Amount > 0 across all audits (sorted New -> Old),
 * with full details, custom search selector, keypad toggle, autofocus, and Excel export.
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.SubletClaimsModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const PAGE_SIZE = 50;

    let allSubletRows = []; // Array of { claimNo, auditPeriod, sessionKey, sortTs, statusHtml, subletAmt, totalAmt, row, colMap, entry, extraCols }
    let extraColumnNames = [];
    let searchQuery = '';
    let searchField = 'claim'; // 'claim' | 'ro' | 'part' | 'period' | 'all'
    let dateFrom = '';
    let dateTo = '';
    let hasSearched = false;
    let currentPage = 1;
    let showAllColumns = false;
    let initialized = false;

    function getDefaultMonthRange() {
        const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const to = new Date();
        const from = new Date(to.getFullYear(), to.getMonth() - 6, 1);
        from.setDate(Math.min(to.getDate(), new Date(from.getFullYear(), from.getMonth() + 1, 0).getDate()));
        return { from: iso(from), to: iso(to) };
    }

    function applyDefaultDateInputs() {
        const def = getDefaultMonthRange();
        const fEl = document.getElementById('sc-date-from');
        const tEl = document.getElementById('sc-date-to');
        if (fEl) { fEl.value = def.from; dateFrom = def.from; }
        if (tEl) { tEl.value = def.to; dateTo = def.to; }
    }

    const styles = `
    #screen-sublet-claims .sc-card {
        width: 100%;
        flex: 1;
        min-height: 0;
        background: var(--surface, #ffffff);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 16px;
        padding: 16px 18px;
        box-shadow: var(--shadow, 0 4px 12px rgba(0,0,0,0.06));
        display: flex;
        flex-direction: column;
        gap: 12px;
    }
    .sc-header-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
    }
    .sc-title-group {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        flex: 1 1 auto;
        min-width: 0;
    }
    .sc-title-group h4 {
        margin: 0;
        font-size: 1rem;
        font-weight: 800;
        color: var(--text-main, #0f172a);
    }
    .sc-badge-green {
        margin-left: auto;
        flex-shrink: 0;
        background: rgba(16, 185, 129, 0.14);
        color: #059669;
        border: 1px solid rgba(16, 185, 129, 0.4);
        font-size: 0.74rem;
        font-weight: 800;
        padding: 3px 10px;
        border-radius: 999px;
    }
    .sc-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: nowrap;
        position: relative;
    }
    .sc-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        justify-content: flex-end;
    }
    .sc-btn-sync {
        background: var(--surface, #fff);
        color: var(--primary, #1a73e8);
        border: 1.5px solid color-mix(in srgb, var(--primary, #1a73e8) 38%, var(--border, #cbd5e1));
        font-weight: 700;
    }
    .sc-btn-sync:hover:not(:disabled) {
        background: color-mix(in srgb, var(--primary, #1a73e8) 8%, var(--surface, #fff));
    }
    .sc-btn-sync.syncing svg {
        animation: scSpin 0.8s linear infinite;
    }
    @keyframes scSpin { to { transform: rotate(360deg); } }
    .sc-btn-save {
        background: var(--primary, #1a73e8);
        color: #fff;
        border: 1px solid transparent;
        font-weight: 700;
        box-shadow: 0 3px 10px color-mix(in srgb, var(--primary, #1a73e8) 28%, transparent);
    }
    .sc-btn-save:disabled {
        background: var(--bg-base, #e2e8f0);
        color: var(--text-muted, #94a3b8);
        box-shadow: none;
        cursor: not-allowed;
        opacity: 0.72;
    }
    .sc-more-wrap {
        position: relative;
    }
    .sc-more-menu {
        display: none;
        position: absolute;
        right: 0;
        top: calc(100% + 6px);
        min-width: 165px;
        background: var(--surface, #ffffff);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px;
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
        padding: 6px;
        z-index: 60;
        flex-direction: column;
        gap: 4px;
    }
    .sc-more-menu.open {
        display: flex;
        transform-origin: top right;
        animation: uiPopIn 0.18s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .sc-more-menu .sc-btn-sm {
        width: 100%;
        justify-content: flex-start;
        border: none;
        background: transparent;
        padding: 8px 10px;
        border-radius: 8px;
    }
    .sc-more-menu .sc-btn-sm:hover:not(:disabled) {
        background: var(--bg-base, #f1f5f9);
    }
    @media (max-width: 640px) {
        #screen-sublet-claims .sc-card { padding: 12px; border-radius: 12px; overflow: hidden; }
        #screen-sublet-claims .sc-table-wrap { width: 100%; max-width: 100%; min-width: 0; overflow-x: auto; -webkit-overflow-scrolling: touch; }
        #screen-sublet-claims .sc-table { width: 100%; font-size: 0.72rem; }
        #screen-sublet-claims .sc-table th,
        #screen-sublet-claims .sc-table td { padding: 6px 8px; }
    }
    .sc-btn-sm {
        padding: 6px 12px;
        font-size: 0.76rem;
        font-weight: 700;
        border-radius: 8px;
        border: 1px solid var(--border, #e2e8f0);
        background: var(--bg-base, #f8fafc);
        color: var(--text-main, #0f172a);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        transition: all 0.15s ease;
    }
    .sc-btn-sm:hover:not(:disabled) {
        border-color: var(--primary, #2ab5a5);
        color: var(--primary, #2ab5a5);
    }
    .sc-btn-sm.active {
        background: rgba(42, 181, 165, 0.12);
        border-color: var(--primary, #2ab5a5);
        color: var(--primary, #2ab5a5);
    }
    .sc-btn-sm:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }
    .sc-toolbar-row {
        display: flex;
        flex-direction: column;
        gap: 10px;
        width: 100%;
        min-width: 0;
        box-sizing: border-box;
    }
    .sc-filter-box {
        background: var(--bg-base, #f8fafc);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        width: 100%;
        min-width: 0;
        box-sizing: border-box;
    }
    .sc-date-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
        width: 100%;
    }
    .sc-date-field {
        min-width: 0;
    }
    .sc-date-field label {
        font-size: 0.66rem;
        font-weight: 700;
        color: var(--text-muted, #64748b);
        display: block;
        margin-bottom: 3px;
    }
    .sc-date-input {
        width: 100%;
        min-width: 0;
        max-width: 100%;
        height: 36px;
        padding: 0 14px;
        border-radius: 9999px;
        border: 1px solid var(--border, #e2e8f0);
        background: var(--surface, #ffffff);
        color: var(--text-main, #0f172a);
        font-size: 0.8rem;
        font-family: inherit;
        box-sizing: border-box;
        outline: none;
    }
    .sc-date-input:focus {
        border-color: var(--primary, #1a73e8);
    }
    .sc-stats-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
    }
    .sc-stat-pill {
        background: var(--bg-base, #f8fafc);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 8px;
        padding: 5px 10px;
        font-size: 0.75rem;
        color: var(--text-muted, #64748b);
        display: flex;
        align-items: center;
        gap: 5px;
    }
    .sc-stat-pill b {
        color: var(--text-main, #0f172a);
        font-weight: 800;
    }
    .sc-search-row {
        display: grid;
        grid-template-columns: 128px minmax(0, 1fr) auto;
        gap: 8px;
        align-items: center;
        width: 100%;
        min-width: 0;
        box-sizing: border-box;
    }
    .sc-search-dropdown {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        margin-bottom: 0 !important;
        position: relative;
        z-index: 25;
        box-sizing: border-box;
    }
    .sc-search-dropdown .custom-select-trigger {
        width: 100%;
        min-width: 0;
        margin: 0 !important;
        padding: 0 8px 0 10px !important;
        font-size: 0.74rem !important;
        font-weight: 700;
        border-radius: 10px !important;
        height: 38px !important;
        min-height: 38px !important;
        max-height: 38px !important;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 4px;
        box-sizing: border-box;
        border: 1px solid var(--border, #e2e8f0) !important;
        background: var(--surface, #ffffff) !important;
        overflow: hidden;
    }
    html[data-compact="4"] .sc-search-dropdown .custom-select-trigger {
        margin-bottom: 0 !important;
        padding: 0 8px !important;
    }
    .sc-search-dropdown .trigger-text {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-width: 0;
    }
    .sc-search-dropdown .arrow {
        flex-shrink: 0;
    }
    .sc-search-dropdown .custom-options {
        top: calc(100% + 4px) !important;
        left: 0 !important;
        right: auto !important;
        min-width: 165px;
        z-index: 9999 !important;
    }
    .sc-search-input-wrap {
        position: relative;
        width: 100%;
        min-width: 0;
        overflow: hidden;
        box-sizing: border-box;
    }
    .sc-search-input,
    #screen-sublet-claims #sc-search {
        width: 100%;
        min-width: 0;
        max-width: 100%;
        height: 38px;
        padding: 0 40px 0 36px !important;
        border-radius: 10px;
        border: 1px solid var(--border, #e2e8f0);
        background: var(--surface, #ffffff);
        color: var(--text-main, #0f172a);
        font-size: 0.82rem;
        outline: none;
        margin-bottom: 0;
        box-sizing: border-box;
    }
    .sc-search-input:focus,
    #screen-sublet-claims #sc-search:focus {
        border-color: var(--primary, #1a73e8);
    }
    .sc-filter-actions {
        display: flex;
        gap: 6px;
        justify-content: flex-end;
        align-items: center;
    }
    .sc-filter-actions .btn {
        width: auto !important;
        margin: 0 !important;
        height: 36px;
        padding: 0 14px;
        font-size: 0.78rem;
        border-radius: 10px;
    }
    @media (max-width: 760px) {
        .sc-search-row {
            grid-template-columns: minmax(0, 108px) minmax(0, 1fr);
            gap: 6px;
        }
        .sc-filter-actions {
            grid-column: 1 / -1;
            justify-content: flex-end;
        }
        .sc-search-dropdown .custom-select-trigger {
            padding: 0 6px 0 8px !important;
            font-size: 0.7rem !important;
            gap: 3px;
            min-width: 0;
        }
    }
    .sc-table-wrap {
        width: 100%;
        flex: 1;
        overflow-x: auto;
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px;
        max-height: 64vh;
        overflow-y: auto;
    }
    .sc-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.78rem;
        text-align: left;
    }
    .sc-table thead th {
        position: sticky;
        top: 0;
        background: var(--bg-base, #f8fafc);
        color: var(--text-muted, #64748b);
        font-weight: 700;
        font-size: 0.7rem;
        text-transform: uppercase;
        letter-spacing: 0.4px;
        padding: 10px 12px;
        border-bottom: 1px solid var(--border, #e2e8f0);
        white-space: nowrap;
        z-index: 2;
    }
    .sc-table thead th:first-child {
        position: sticky;
        left: 0;
        z-index: 4;
        background: var(--bg-base, #f8fafc);
        border-right: 1px solid var(--border, #e2e8f0);
    }
    .sc-table tbody td {
        padding: 8px 12px;
        border-bottom: 1px solid var(--border, #e2e8f0);
        color: var(--text-main, #0f172a);
        white-space: nowrap;
        max-width: 240px;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .sc-table tbody td:first-child {
        position: sticky;
        left: 0;
        z-index: 1;
        background: var(--surface, #ffffff);
        border-right: 1px solid var(--border, #e2e8f0);
        font-weight: 700;
        color: var(--text-muted, #64748b);
    }
    .sc-table tbody tr:hover {
        background: rgba(16, 185, 129, 0.05);
    }
    .sc-table tbody tr:hover td:first-child {
        background: var(--bg-base, #f8fafc);
    }
    .sc-table tbody tr:last-child td {
        border-bottom: none;
    }
    .sc-sublet-amt {
        font-weight: 800;
        color: #059669;
    }
    .sc-empty-state {
        text-align: center;
        padding: 36px 16px;
        color: var(--text-muted, #64748b);
        font-size: 0.85rem;
    }
    .sc-pagination {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding-top: 2px;
    }
    `;

    function injectStyles() {
        if (document.getElementById('sc-module-styles')) return;
        const styleEl = document.createElement('style');
        styleEl.id = 'sc-module-styles';
        styleEl.textContent = styles;
        document.head.appendChild(styleEl);
    }

    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function parseAmtLocal(val) {
        if (typeof window.parseAmt === 'function') return window.parseAmt(val);
        const n = parseFloat(String(val || 0).replace(/,/g, ''));
        return isNaN(n) ? 0 : n;
    }

    function fmtAmtLocal(val) {
        if (typeof window.fmtAmt === 'function') return window.fmtAmt(val);
        return '₹' + Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
    }

    function parseSessionSortTime(key, meta) {
        const km = String(key || '').match(/^audit_(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})/);
        if (km) {
            const dt = new Date(km[2] || km[1]);
            if (!isNaN(dt)) return dt.getTime();
        }
        if (meta && meta.created_at) {
            const dt = new Date(meta.created_at);
            if (!isNaN(dt)) return dt.getTime();
        }
        return 0;
    }

    function renderScreenShell() {
        const container = document.getElementById('screen-sublet-claims');
        if (!container) return;

        container.innerHTML = `
            <div class="flex-between">
                <h3>Sublet Claims</h3>
                <button class="btn" style="width:auto;" onclick="showScreen('screen-menu')"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg> Back</button>
            </div>

            <div class="sc-card">
                <div class="sc-header-row">
                    <div class="sc-title-group">
                        <h4>Sublet Claims</h4>
                        <span class="sc-badge-green" id="sc-total-badge">0 Sublet Claims</span>
                    </div>
                    <div class="sc-actions">
                        <button type="button" class="sc-btn-sm sc-btn-sync" id="sc-refresh-btn" title="Check all audits for new or updated sublet claims">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="margin-right:4px;vertical-align:middle;"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
                            <span>Sync Audits</span>
                        </button>
                        <button type="button" class="sc-btn-sm sc-btn-save" id="sc-save-btn" disabled title="Save new or changed sublet claims to server">
                            <span>Save Changes</span>
                        </button>
                        <button class="sc-btn-sm" id="sc-export-btn" disabled>Export Excel</button>
                        <div class="sc-more-wrap">
                            <button type="button" class="sc-btn-sm" id="sc-more-btn" aria-expanded="false" title="More options">More ▾</button>
                            <div class="sc-more-menu" id="sc-more-menu">
                                <button type="button" class="sc-btn-sm" id="sc-cols-toggle-btn">All Columns</button>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="sc-toolbar-row">
                    <div class="sc-filter-box">
                        <div class="sc-date-grid">
                            <div class="sc-date-field">
                                <label for="sc-date-from">From</label>
                                <input type="date" id="sc-date-from" class="sc-date-input">
                            </div>
                            <div class="sc-date-field">
                                <label for="sc-date-to">To</label>
                                <input type="date" id="sc-date-to" class="sc-date-input">
                            </div>
                        </div>
                        <div class="sc-search-row">
                            <div class="sc-search-pill">
                            <div class="custom-select-wrapper sc-search-dropdown has-value" id="sc-search-by-wrap">
                                <input type="hidden" id="sc-search-by" value="claim">
                                <div class="custom-select-trigger" title="Select field to search">
                                    <span class="trigger-text">Claim No</span>
                                    <svg class="arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
                                </div>
                                <div class="custom-options">
                                    <div class="custom-option selected" data-value="claim"><span class="opt-text">Claim No</span></div>
                                    <div class="custom-option" data-value="ro"><span class="opt-text">R/O No</span></div>
                                    <div class="custom-option" data-value="part"><span class="opt-text">Part No / Desc</span></div>
                                    <div class="custom-option" data-value="period"><span class="opt-text">Audit Period</span></div>
                                    <div class="custom-option" data-value="all"><span class="opt-text">All Fields</span></div>
                                </div>
                            </div>
                            <div class="sc-search-input-wrap">
                                <svg style="position:absolute; left:12px; top:50%; transform:translateY(-50%); width:16px; height:16px; stroke:var(--text-muted); stroke-width:2; fill:none; z-index:5; pointer-events:none;" viewBox="0 0 24 24">
                                    <circle cx="11" cy="11" r="8"></circle>
                                    <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                                </svg>
                                <input type="text" id="sc-search" inputmode="numeric" class="sc-search-input" placeholder="Search Claim No...">
                                <button type="button" id="sc-kb-toggle" onclick="if(typeof toggleKeyboardMode==='function') toggleKeyboardMode('sc-search', this)"
                                    style="position:absolute; right:6px; top:50%; transform:translateY(-50%); background:var(--bg-base); border:1px solid var(--border); border-radius:50%; width:26px; height:26px; display:flex; align-items:center; justify-content:center; cursor:pointer; color:var(--text-muted); transition:0.2s; padding:0; z-index:5;"
                                    title="Numpad (tap for Textpad / Floating Numpad)">
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                        <rect x="2" y="3" width="20" height="14" rx="2" />
                                        <line x1="8" y1="21" x2="16" y2="21" />
                                        <line x1="12" y1="17" x2="12" y2="21" />
                                    </svg>
                                </button>
                            </div>
                            </div>
                            <div class="sc-filter-actions">
                                <button type="button" class="btn" id="sc-clear-filters-btn">Clear</button>
                                <button type="button" class="btn primary" id="sc-search-apply-btn">Search</button>
                            </div>
                        </div>
                    </div>
                    <div class="sc-stats-row" id="sc-stats-row"></div>
                </div>

                <div class="sc-table-wrap" id="sc-table-wrap"></div>

                <div class="sc-pagination" id="sc-pagination" style="display:flex;">
                    <button class="sc-btn-sm" id="sc-prev-btn" disabled>Prev</button>
                    <span id="sc-page-indicator" style="font-size:0.78rem; color:var(--text-muted); font-weight:700;">Page 1 / 1 · 50 / page</span>
                    <button class="sc-btn-sm" id="sc-next-btn" disabled>Next</button>
                </div>
            </div>
        `;

        bindEvents();
        if (typeof window.restoreSavedKeyboardModes === 'function') {
            window.restoreSavedKeyboardModes(container);
        }
    }

    function bindEvents() {
        const searchInput = document.getElementById('sc-search');
        const searchByWrap = document.getElementById('sc-search-by-wrap');
        const colsBtn = document.getElementById('sc-cols-toggle-btn');
        const refreshBtn = document.getElementById('sc-refresh-btn');
        const saveBtn = document.getElementById('sc-save-btn');
        const exportBtn = document.getElementById('sc-export-btn');
        const moreBtn = document.getElementById('sc-more-btn');
        const moreMenu = document.getElementById('sc-more-menu');
        if (moreBtn && moreMenu) {
            moreBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                const open = moreMenu.classList.toggle('open');
                moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
            });
            document.addEventListener('click', function () {
                moreMenu.classList.remove('open');
                moreBtn.setAttribute('aria-expanded', 'false');
            });
        }
        const prevBtn = document.getElementById('sc-prev-btn');
        const nextBtn = document.getElementById('sc-next-btn');
        const searchApplyBtn = document.getElementById('sc-search-apply-btn');
        const clearFiltersBtn = document.getElementById('sc-clear-filters-btn');
        const dateFromEl = document.getElementById('sc-date-from');
        const dateToEl = document.getElementById('sc-date-to');

        if (searchInput) {
            searchInput.addEventListener('input', function (e) {
                searchQuery = e.target.value.trim().toLowerCase();
                if (hasSearched) {
                    currentPage = 1;
                    renderTable();
                }
            });
            searchInput.addEventListener('keydown', function (e) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    hasSearched = true;
                    dateFrom = dateFromEl ? dateFromEl.value : '';
                    dateTo = dateToEl ? dateToEl.value : '';
                    searchQuery = searchInput.value.trim().toLowerCase();
                    loadSubletData();
                }
            });
        }
        if (searchApplyBtn) {
            searchApplyBtn.addEventListener('click', function () {
                hasSearched = true;
                dateFrom = dateFromEl ? dateFromEl.value : '';
                dateTo = dateToEl ? dateToEl.value : '';
                searchQuery = searchInput ? searchInput.value.trim().toLowerCase() : '';
                loadSubletData();
            });
        }
        if (clearFiltersBtn) {
            clearFiltersBtn.addEventListener('click', function () {
                searchQuery = '';
                hasSearched = false;
                if (searchInput) searchInput.value = '';
                applyDefaultDateInputs();
                currentPage = 1;
                renderTable();
            });
        }
        if (searchByWrap) {
            const placeholders = {
                claim: 'Search Claim No...',
                ro: 'Search R/O No...',
                part: 'Search Part No or Description...',
                period: 'Search Audit Period...',
                all: 'Search across all fields...'
            };
            searchByWrap.querySelectorAll('.custom-option').forEach(opt => {
                opt.addEventListener('click', function () {
                    searchField = this.getAttribute('data-value') || 'claim';
                    if (searchInput) {
                        searchInput.placeholder = placeholders[searchField] || 'Search...';
                        setTimeout(() => searchInput.focus(), 0);
                    }
                    currentPage = 1;
                    renderTable();
                });
            });
        }
        if (colsBtn) {
            colsBtn.addEventListener('click', function () {
                showAllColumns = !showAllColumns;
                this.classList.toggle('active', showAllColumns);
                this.textContent = showAllColumns ? 'Compact View' : 'All Columns';
                renderTable();
            });
        }
        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => {
                hasSearched = true;
                loadSubletData(true);
            });
        }
        if (saveBtn) {
            saveBtn.addEventListener('click', saveSubletChanges);
        }
        if (exportBtn) {
            exportBtn.addEventListener('click', exportToExcel);
        }
        if (prevBtn) {
            prevBtn.addEventListener('click', function () {
                if (currentPage > 1) { currentPage--; renderTable(); }
            });
        }
        if (nextBtn) {
            nextBtn.addEventListener('click', function () {
                const maxPage = Math.ceil(getFilteredRows().length / PAGE_SIZE) || 1;
                if (currentPage < maxPage) { currentPage++; renderTable(); }
            });
        }

        if (!window._scKeydownBound) {
            window._scKeydownBound = true;
            document.addEventListener('keydown', function (e) {
                const screenEl = document.getElementById('screen-sublet-claims');
                if (!screenEl || !screenEl.classList.contains('active')) return;
                if (document.querySelector('.modal-backdrop.active, .dialog-backdrop.active, #app-dialog[style*="flex"]')) return;

                const tag = document.activeElement && document.activeElement.tagName;
                const searchEl = document.getElementById('sc-search');
                const isTypingInSearch = document.activeElement === searchEl;
                if (!isTypingInSearch && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')) return;

                if (e.key === 'ArrowLeft' && !isTypingInSearch) {
                    e.preventDefault();
                    if (currentPage > 1) { currentPage--; renderTable(); }
                    return;
                }
                if (e.key === 'ArrowRight' && !isTypingInSearch) {
                    e.preventDefault();
                    const maxPage = Math.ceil(getFilteredRows().length / PAGE_SIZE) || 1;
                    if (currentPage < maxPage) { currentPage++; renderTable(); }
                    return;
                }
                if (!isTypingInSearch && searchEl) {
                    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
                        e.preventDefault();
                        searchEl.focus();
                        searchEl.value += e.key;
                        searchQuery = searchEl.value.trim().toLowerCase();
                        currentPage = 1;
                        renderTable();
                    } else if (e.key === 'Backspace') {
                        e.preventDefault();
                        searchEl.focus();
                    }
                }
            });
        }
    }

    let pendingSubletPayload = null;
    let pendingSubletChangeCount = 0;
    let hasPendingSubletChanges = false;

    function _rowSig(x) {
        const subletAmt = Number(x.subletAmt || 0);
        const totalAmt = Number(x.totalAmt || 0);
        const status = (x.entry && x.entry.status) || x.status || '';
        const remark = (x.entry && x.entry.remark) || x.remark || '';
        return `${subletAmt}|${totalAmt}|${status}|${remark}`;
    }

    function _setSaveBtnState(enabled, label) {
        hasPendingSubletChanges = !!enabled;
        const btn = document.getElementById('sc-save-btn');
        if (!btn) return;
        btn.disabled = !enabled;
        const span = btn.querySelector('span');
        if (span) span.textContent = label || 'Save Changes';
    }

    function _buildSubletPayload(rows) {
        return {
            rows: rows.map(x => ({
                claimNo: x.claimNo,
                auditPeriod: x.auditPeriod,
                sessionKey: x.sessionKey,
                subletAmt: Number(x.subletAmt || 0),
                totalAmt: Number(x.totalAmt || 0),
                status: (x.entry && x.entry.status) || '',
                remark: (x.entry && x.entry.remark) || ''
            })),
            lastUpdated: new Date().toISOString()
        };
    }

    async function _loadSavedBaselineRows() {
        let localLedger = null;
        if (window.localforage) {
            localLedger = await window.localforage.getItem('sublet_claims_ledger');
        }
        let baselineLedger = localLedger;
        if (navigator.onLine && window.CloudSyncModule && typeof window.CloudSyncModule.fetchRemoteLedgerPayload === 'function') {
            try {
                const remote = await window.CloudSyncModule.fetchRemoteLedgerPayload('sublet_claims');
                if (remote && remote.payload && Array.isArray(remote.payload.rows)) {
                    const localTs = localLedger && localLedger.lastUpdated ? Date.parse(localLedger.lastUpdated) || 0 : 0;
                    const remoteTs = remote.payload.lastUpdated ? Date.parse(remote.payload.lastUpdated) || 0 : Number((remote.meta && remote.meta.updatedAtMs) || 0);
                    if (!localLedger || !Array.isArray(localLedger.rows) || remoteTs >= localTs) {
                        baselineLedger = remote.payload;
                        if (window.localforage) {
                            await window.localforage.setItem('sublet_claims_ledger', remote.payload);
                        }
                    }
                }
            } catch (err) {
                console.warn('SubletClaimsModule: could not fetch remote baseline ledger:', err);
            }
        }
        if (baselineLedger && Array.isArray(baselineLedger.rows)) {
            return baselineLedger.rows.map(r => ({
                claimNo: String(r.claimNo || ''),
                sessionKey: String(r.sessionKey || ''),
                subletAmt: Number(r.subletAmt || 0),
                totalAmt: Number(r.totalAmt || 0),
                entry: { status: r.status || '', remark: r.remark || '' }
            }));
        }
        return [];
    }

    async function saveSubletChanges() {
        if (!hasPendingSubletChanges || !pendingSubletPayload || pendingSubletChangeCount <= 0) return;
        const saveBtn = document.getElementById('sc-save-btn');
        if (saveBtn) saveBtn.disabled = true;
        if (typeof window.showLoader === 'function') window.showLoader(true);
        try {
            if (window.localforage) {
                await window.localforage.setItem('sublet_claims_ledger', pendingSubletPayload);
            }
            if (typeof navigator !== 'undefined' && navigator.onLine && window.CloudSyncModule) {
                if (typeof window.CloudSyncModule.commitLedgerPayload === 'function') {
                    const res = await window.CloudSyncModule.commitLedgerPayload('sublet_claims', pendingSubletPayload, pendingSubletPayload.rows.length);
                    if (res && res.ok === false && !res.offline) {
                        throw new Error(res.error || 'Could not save sublet claims to server.');
                    }
                } else if (typeof window.CloudSyncModule.queueLedgerSync === 'function') {
                    window.CloudSyncModule.queueLedgerSync('sublet_claims');
                }
            }
            const savedCount = pendingSubletChangeCount;
            pendingSubletPayload = null;
            pendingSubletChangeCount = 0;
            _setSaveBtnState(false, 'Save Changes');
            if (typeof window.showLoader === 'function') window.showLoader(false);
            if (typeof window.showSaveResultDialog === 'function') {
                window.showSaveResultDialog('success', 'Sublet Claims Saved', `Saved ${savedCount} sublet claim change(s) successfully.`);
            } else if (typeof window.showAppAlert === 'function') {
                window.showAppAlert(`Saved ${savedCount} sublet claim change(s) successfully.`);
            }
        } catch (err) {
            if (typeof window.showLoader === 'function') window.showLoader(false);
            _setSaveBtnState(true, `Save Changes (${pendingSubletChangeCount})`);
            if (typeof window.showAppAlert === 'function') {
                window.showAppAlert((err && err.message) || 'Could not save sublet claims. Please try again.');
            }
        }
    }

    async function loadSubletData(isExplicitSync = false) {
        const tableWrap = document.getElementById('sc-table-wrap');
        const syncBtn = document.getElementById('sc-refresh-btn');
        if (syncBtn && isExplicitSync) {
            syncBtn.classList.add('syncing');
            syncBtn.disabled = true;
        }
        if (tableWrap) {
            tableWrap.innerHTML = '<div class="wa-table-loading"><span class="wa-table-spinner"></span><span>'
                + (isExplicitSync ? 'Syncing all audits for sublet claims...' : 'Loading sublet claims...')
                + '</span></div>';
        }
        try {
            // Only Sync Audits checks for diffs against the saved ledger baseline.
            // Plain Search only fetches and displays rows; it must never enable Save Changes.
            const prevMap = new Map();
            if (isExplicitSync) {
                const baselineRows = await _loadSavedBaselineRows();
                baselineRows.forEach(r => {
                    prevMap.set(`${r.claimNo}|${r.sessionKey}`, _rowSig(r));
                });
            }
            const dbIdx = window.dbIndex || (await window.localforage.getItem('db_index')) || {};
            const keys = typeof window.getSortedKeys === 'function'
                ? window.getSortedKeys(undefined, true)
                : Object.keys(dbIdx);

            // Ensure strictly sorted New -> Old
            keys.sort((a, b) => parseSessionSortTime(b, dbIdx[b]) - parseSessionSortTime(a, dbIdx[a]));

            const collected = [];
            const extraSet = new Set();

            for (const key of keys) {
                let session = (window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[key]) || null;
                if (hasSearched && navigator.onLine && window.CloudSyncModule && typeof window.CloudSyncModule.fetchFreshAuditSession === 'function') {
                    // 1-read version gate: skips /entries download if updatedAtMs is unchanged on server
                    const fresh = await window.CloudSyncModule.fetchFreshAuditSession(key);
                    if (fresh) {
                        session = fresh;
                        if (window._sessionRamCache && window._sessionRamCache.audits) {
                            window._sessionRamCache.audits[key] = fresh;
                        }
                    }
                }
                if (!session && window.localforage) {
                    session = await window.localforage.getItem(key);
                }
                if (!session) continue;
                const cm = session.col_map || {};
                const rows = (session.filtered_data && session.filtered_data.length > 0)
                    ? session.filtered_data
                    : (session.raw_data && session.raw_data.length > 0 && typeof window.applyAuditFilter === 'function'
                        ? window.applyAuditFilter(session.raw_data, cm)
                        : []);

                const periodLabel = typeof window.formatSessionLabel === 'function'
                    ? window.formatSessionLabel(key, { hideStatus: true })
                    : (session.month || key);

                const mappedKeys = new Set(Object.values(cm).filter(Boolean));

                // Reverse within session too if needed or keep newest-first order
                for (let idx = 0; idx < rows.length; idx++) {
                    const row = rows[idx];
                    const subletAmt = typeof window.getSubletAmount === 'function' ? window.getSubletAmount(row, cm) : 0;
                    if (subletAmt <= 0) continue;

                    const claimNo = cm.claim_no ? (row[cm.claim_no] || '') : '';
                    const entry = (session.audit_data && session.audit_data[claimNo]) || {};
                    const totalAmt = cm.amount ? parseAmtLocal(row[cm.amount]) : 0;

                    Object.keys(row).forEach(k => {
                        if (!mappedKeys.has(k)) extraSet.add(k);
                    });

                    collected.push({
                        claimNo: String(claimNo),
                        auditPeriod: periodLabel,
                        sessionKey: key,
                        sortTs: parseSessionSortTime(key, dbIdx[key]),
                        subletAmt,
                        totalAmt,
                        row,
                        colMap: cm,
                        entry
                    });
                }
            }

            allSubletRows = collected;
            extraColumnNames = Array.from(extraSet);

            currentPage = 1;
            renderTable();

            if (isExplicitSync) {
                // Detect added, updated, or removed sublet claims against the saved ledger baseline
                let addedCount = 0;
                let updatedCount = 0;
                const nextKeys = new Set();
                collected.forEach(x => {
                    const k = `${x.claimNo}|${x.sessionKey}`;
                    nextKeys.add(k);
                    if (!prevMap.has(k)) addedCount++;
                    else if (prevMap.get(k) !== _rowSig(x)) updatedCount++;
                });
                let removedCount = 0;
                prevMap.forEach((_, k) => { if (!nextKeys.has(k)) removedCount++; });
                const changeCount = addedCount + updatedCount + removedCount;

                if (changeCount > 0) {
                    pendingSubletPayload = _buildSubletPayload(collected);
                    pendingSubletChangeCount = changeCount;
                    _setSaveBtnState(true, `Save Changes (${changeCount})`);
                    if (typeof window.showToast === 'function') {
                        const parts = [];
                        if (addedCount > 0) parts.push(`${addedCount} new`);
                        if (updatedCount > 0) parts.push(`${updatedCount} updated`);
                        if (removedCount > 0) parts.push(`${removedCount} removed`);
                        window.showToast(`Sublet sync found ${parts.join(', ')}. Tap Save Changes to save changes.`, 'success', 4500);
                    }
                } else {
                    pendingSubletPayload = null;
                    pendingSubletChangeCount = 0;
                    _setSaveBtnState(false, 'Save Changes');
                    if (typeof window.showSaveResultDialog === 'function') {
                        window.showSaveResultDialog('info', 'No Changes Found', 'All sublet claims are already up to date with your cloud records.');
                    } else if (typeof window.showAppAlert === 'function') {
                        window.showAppAlert('No changes found. All sublet claims are already up to date with your cloud records.');
                    }
                }
            } else {
                // Search / background refresh only displays data — never enable Save Changes automatically
                pendingSubletPayload = null;
                pendingSubletChangeCount = 0;
                _setSaveBtnState(false, 'Save Changes');
            }

            if (typeof window.showToast === 'function' && hasSearched && getFilteredRows().length === 0) {
                window.showToast(
                    searchQuery ? `No Sublet claims match "${searchQuery}".` : 'No Sublet claims found in this date range.',
                    'warning',
                    3000
                );
            }
        } catch (err) {
            console.error('SubletClaimsModule: loadSubletData failed:', err);
        } finally {
            if (syncBtn && isExplicitSync) {
                syncBtn.classList.remove('syncing');
                syncBtn.disabled = false;
            }
        }
    }

    function getFilteredRows() {
        return allSubletRows.filter(item => {
            if (!searchQuery && (dateFrom || dateTo)) {
                const km = String(item.sessionKey || '').match(/^audit_(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})/);
                if (km) {
                    if (dateFrom && km[2] < dateFrom) return false;
                    if (dateTo && km[1] > dateTo) return false;
                }
            }
            if (!searchQuery) return true;
            const cm = item.colMap || {};
            const r = item.row || {};
            if (searchField === 'claim') {
                return item.claimNo.toLowerCase().includes(searchQuery);
            }
            if (searchField === 'ro') {
                return String(r[cm.ro_no] || '').toLowerCase().includes(searchQuery);
            }
            if (searchField === 'part') {
                const p1 = String(r[cm.causal_part] || '').toLowerCase();
                const p2 = String(r[cm.part_desc] || '').toLowerCase();
                return p1.includes(searchQuery) || p2.includes(searchQuery);
            }
            if (searchField === 'period') {
                return item.auditPeriod.toLowerCase().includes(searchQuery);
            }
            if (item.claimNo.toLowerCase().includes(searchQuery)) return true;
            if (item.auditPeriod.toLowerCase().includes(searchQuery)) return true;
            for (const v of Object.values(r)) {
                if (String(v || '').toLowerCase().includes(searchQuery)) return true;
            }
            return false;
        });
    }

    function buildStatusHtml(item) {
        const entry = item.entry || {};
        const isClear = entry.audited && typeof window.isClaimClean === 'function' && window.isClaimClean(entry.findings);
        const isCode1 = typeof window.isCode1Claim === 'function' && window.isCode1Claim(entry);
        const isSuspensePending = entry.suspense_pending && entry.suspense_sent === 'no';

        let html = '<span class="status-pending">Pen</span>';
        if (isCode1) {
            html = '<span class="status-clear" style="background:rgba(99,102,241,0.15); color:#6366f1; border:1px solid rgba(99,102,241,0.35);">Cln (HMIL)</span>';
        } else if (isClear) {
            html = '<span class="status-clear">Cln</span>';
        } else if (entry.audited) {
            html = '<span class="status-unclear">Unc</span>';
        }
        if (isSuspensePending) {
            html += ' <span style="background:var(--danger); color:white; padding:2px 6px; border-radius:4px; font-size:0.7rem; font-weight:700; margin-left:4px;">URGENT</span>';
        }
        if (window.FreightClaimsModule && typeof window.FreightClaimsModule.renderBadgeHtml === 'function') {
            html += window.FreightClaimsModule.renderBadgeHtml(item.claimNo, isCode1);
        }
        html += ` <span style="display:inline-flex;align-items:center;margin-left:5px;padding:2px 8px;font-size:0.68rem;font-weight:800;border-radius:999px;background:rgba(16,185,129,0.14);color:#059669;border:1px solid rgba(16,185,129,0.4);vertical-align:middle;">Sublet</span>`;
        return html;
    }

    function buildClaimStatusHtml(item) {
        const cm = item.colMap || {};
        const r = item.row || {};
        const ndmsSt = cm.status ? String(r[cm.status] || '').trim() : '';
        if (typeof window.renderClaimStatusPill === 'function') {
            return window.renderClaimStatusPill(ndmsSt);
        }
        return ndmsSt ? escapeHtml(ndmsSt) : '<span style="color:var(--text-muted);">-</span>';
    }

    function renderTable() {
        const badgeEl = document.getElementById('sc-total-badge');
        const statsEl = document.getElementById('sc-stats-row');
        const tableWrap = document.getElementById('sc-table-wrap');
        const exportBtn = document.getElementById('sc-export-btn');
        const colsBtn = document.getElementById('sc-cols-toggle-btn');
        const pagEl = document.getElementById('sc-pagination');
        const pageInd = document.getElementById('sc-page-indicator');
        const prevBtn = document.getElementById('sc-prev-btn');
        const nextBtn = document.getElementById('sc-next-btn');

        if (!hasSearched) {
            if (badgeEl) badgeEl.textContent = 'Ready to Search';
            if (exportBtn) exportBtn.disabled = true;
            if (colsBtn) colsBtn.disabled = true;
            if (statsEl) {
                statsEl.innerHTML = [
                    '<div class="sc-stat-pill">Sublet Claims: <b>—</b></div>',
                    '<div class="sc-stat-pill">Sublet Total: <b style="color:#059669;">—</b></div>',
                    '<div class="sc-stat-pill">Claim Total: <b>—</b></div>',
                    '<div class="sc-stat-pill">Audits: <b>—</b></div>'
                ].join('');
            }
            if (pagEl) {
                pagEl.style.display = 'flex';
                if (pageInd) pageInd.textContent = 'Page 1 / 1 · 50 / page';
                if (prevBtn) prevBtn.disabled = true;
                if (nextBtn) nextBtn.disabled = true;
            }
            if (tableWrap) {
                tableWrap.innerHTML = `<table class="sc-table"><thead><tr><th>Claim No</th><th>R/O No</th><th>Audit Period</th><th>Sublet Amt</th><th>Total Amt</th><th>Status</th><th>Remark</th></tr></thead><tbody><tr><td colspan="7" class="wa-table-empty-cell"><div class="wa-table-empty-inner">Choose a date range above and tap <b>Search</b> to view sublet claims.</div></td></tr></tbody></table>`;
            }
            return;
        }

        const filtered = getFilteredRows();
        const totalSubletAmt = filtered.reduce((acc, x) => acc + x.subletAmt, 0);
        const totalClaimAmt = filtered.reduce((acc, x) => acc + x.totalAmt, 0);
        const auditCount = new Set(filtered.map(x => x.sessionKey)).size;

        if (badgeEl) badgeEl.textContent = `${filtered.length} Sublet Claim${filtered.length === 1 ? '' : 's'}`;
        if (exportBtn) exportBtn.disabled = filtered.length === 0;
        if (colsBtn) colsBtn.disabled = filtered.length === 0;

        if (statsEl) {
            statsEl.innerHTML = [
                `<div class="sc-stat-pill">Sublet Claims: <b>${filtered.length}</b></div>`,
                `<div class="sc-stat-pill">Sublet Total: <b style="color:#059669;">${fmtAmtLocal(totalSubletAmt)}</b></div>`,
                `<div class="sc-stat-pill">Claim Total: <b>${fmtAmtLocal(totalClaimAmt)}</b></div>`,
                `<div class="sc-stat-pill">Audits: <b>${auditCount}</b></div>`
            ].join('');
        }

        if (!tableWrap) return;

        if (allSubletRows.length === 0) {
            tableWrap.innerHTML = `<table class="sc-table"><thead><tr><th>Claim No</th><th>R/O No</th><th>Audit Period</th><th>Sublet Amt</th><th>Total Amt</th><th>Status</th><th>Remark</th></tr></thead><tbody><tr><td colspan="7" style="text-align:center; padding:26px 14px; color:var(--danger, #ef4444); font-weight:700; font-size:0.84rem;">No Sublet claims found across your audits yet.</td></tr></tbody></table>`;
            if (pagEl) {
                pagEl.style.display = 'flex';
                if (pageInd) pageInd.textContent = 'Page 1 / 1 · 50 / page';
                if (prevBtn) prevBtn.disabled = true;
                if (nextBtn) nextBtn.disabled = true;
            }
            return;
        }
        if (filtered.length === 0) {
            const msg = searchQuery
                ? `No Sublet claims match "${escapeHtml(searchQuery)}".`
                : 'No Sublet claims found for the selected date range.';
            tableWrap.innerHTML = `<table class="sc-table"><thead><tr><th>Claim No</th><th>R/O No</th><th>Audit Period</th><th>Sublet Amt</th><th>Total Amt</th><th>Status</th><th>Remark</th></tr></thead><tbody><tr><td colspan="7" style="text-align:center; padding:26px 14px; color:var(--danger, #ef4444); font-weight:700; font-size:0.84rem;">${msg}</td></tr></tbody></table>`;
            if (pagEl) {
                pagEl.style.display = 'flex';
                if (pageInd) pageInd.textContent = 'Page 1 / 1 · 50 / page';
                if (prevBtn) prevBtn.disabled = true;
                if (nextBtn) nextBtn.disabled = true;
            }
            return;
        }

        const maxPage = Math.ceil(filtered.length / PAGE_SIZE) || 1;
        if (currentPage > maxPage) currentPage = maxPage;
        const startIdx = (currentPage - 1) * PAGE_SIZE;
        const pageRows = filtered.slice(startIdx, startIdx + PAGE_SIZE);

        let html = `<table class="sc-table"><thead><tr>
            <th>#</th>
            <th>Claim No</th>
            <th>Audit Period</th>
            <th>Audit Status</th>
            <th>Claim Status</th>
            <th>Sublet Amount</th>
            <th>Total Amount</th>
            <th>R/O No</th>
            <th>Claim Type</th>
            <th>Causal Part</th>
            <th>Part Description</th>
            <th>Prod Date</th>
            <th>Findings</th>
            <th>POD</th>
            <th>Remark</th>`;

        if (showAllColumns) {
            for (const col of extraColumnNames) {
                html += `<th>${escapeHtml(col)}</th>`;
            }
        }
        html += `</tr></thead><tbody>`;

        pageRows.forEach((item, i) => {
            const cm = item.colMap || {};
            const r = item.row || {};
            const e = item.entry || {};
            const findingsStr = e.findings ? e.findings.join('; ') : '';
            const podStr = e.pod_number || e.suspense_pod || '';
            const remStr = e.optional_remark || '';

            html += `<tr>
                <td>${startIdx + i + 1}</td>
                <td style="font-weight:800; color:var(--primary);">${escapeHtml(item.claimNo)}</td>
                <td style="font-size:0.74rem; color:var(--accent); font-weight:600;">${escapeHtml(item.auditPeriod)}</td>
                <td>${buildStatusHtml(item)}</td>
                <td>${buildClaimStatusHtml(item)}</td>
                <td class="sc-sublet-amt">${escapeHtml(fmtAmtLocal(item.subletAmt))}</td>
                <td>${escapeHtml(r[cm.amount] || '-')}</td>
                <td>${escapeHtml(r[cm.ro_no] || '-')}</td>
                <td>${escapeHtml(r[cm.claim_type] || '-')}</td>
                <td>${escapeHtml(r[cm.causal_part] || '-')}</td>
                <td title="${escapeHtml(r[cm.part_desc] || '')}">${escapeHtml(r[cm.part_desc] || '-')}</td>
                <td>${escapeHtml(r[cm.prod_date] || '-')}</td>
                <td title="${escapeHtml(findingsStr)}">${escapeHtml(findingsStr || '-')}</td>
                <td>${escapeHtml(podStr || '-')}</td>
                <td title="${escapeHtml(remStr)}">${escapeHtml(remStr || '-')}</td>`;

            if (showAllColumns) {
                for (const col of extraColumnNames) {
                    const v = r[col] !== undefined && r[col] !== '' ? r[col] : '-';
                    html += `<td title="${escapeHtml(v)}">${escapeHtml(v)}</td>`;
                }
            }
            html += `</tr>`;
        });

        html += `</tbody></table>`;
        tableWrap.innerHTML = html;

        if (pagEl) {
            pagEl.style.display = 'flex';
            if (pageInd) pageInd.textContent = `Page ${currentPage} / ${maxPage} (${filtered.length} claims · ${PAGE_SIZE}/page)`;
            if (prevBtn) prevBtn.disabled = currentPage <= 1;
            if (nextBtn) nextBtn.disabled = currentPage >= maxPage;
        }
    }

    function exportToExcel() {
        const rows = getFilteredRows();
        if (!rows.length) return;
        const doExport = () => {
            _performExportToExcel(rows);
        };
        if (typeof window.showAppConfirm === 'function') {
            window.showAppConfirm(`Export ${rows.length} Sublet Claim(s) to Excel?`, doExport);
        } else if (confirm(`Export ${rows.length} Sublet Claim(s) to Excel?`)) {
            doExport();
        }
    }

    function _performExportToExcel(rows) {
        if (!rows || !rows.length) return;

        const baseCols = ['Claim No', 'Audit Period', 'Audit Status', 'Claim Status', 'Sublet Amount', 'Total Amount', 'R/O No', 'Claim Type', 'Causal Part', 'Part Description', 'Prod Date', 'Findings', 'POD', 'Remark'];
        const allCols = [...baseCols, ...extraColumnNames];

        const headerRow = '<tr>' + allCols.map(c => `<th>${escapeHtml(c)}</th>`).join('') + '</tr>';
        const bodyRows = rows.map((item, idx) => {
            const cm = item.colMap || {};
            const r = item.row || {};
            const e = item.entry || {};
            const statusText = e.audited
                ? (typeof window.isClaimClean === 'function' && window.isClaimClean(e.findings) ? 'Clean' : 'Unclear')
                : 'Pending';
            const claimStatusText = cm.status ? String(r[cm.status] || '') : '';
            const vals = [
                item.claimNo,
                item.auditPeriod,
                statusText,
                claimStatusText,
                item.subletAmt,
                r[cm.amount] || '',
                r[cm.ro_no] || '',
                r[cm.claim_type] || '',
                r[cm.causal_part] || '',
                r[cm.part_desc] || '',
                r[cm.prod_date] || '',
                e.findings ? e.findings.join('; ') : '',
                e.pod_number || e.suspense_pod || '',
                e.optional_remark || '',
                ...extraColumnNames.map(c => r[c] !== undefined ? r[c] : '')
            ];
            const alt = idx % 2 === 1 ? ' class="alt"' : '';
            return '<tr>' + vals.map((v, cIdx) => `<td${alt}${cIdx === 0 || cIdx === 5 ? ' class="txt"' : ''}>${escapeHtml(v)}</td>`).join('') + '</tr>';
        }).join('');

        const htmlDoc = `\ufeff<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="UTF-8"><style>
table { border-collapse: collapse; font-family: Calibri, Arial, sans-serif; font-size: 11pt; }
th, td { border: .5pt solid #000000; text-align: center; vertical-align: middle; padding: 5px 8px; white-space: nowrap; }
th { background-color: #059669; color: #ffffff; font-weight: bold; height: 28px; }
.alt { background-color: #f0fdf4; }
.txt { mso-number-format: "\\@"; }
</style></head><body><table>${headerRow}${bodyRows}</table></body></html>`;

        const blob = new Blob([htmlDoc], { type: 'application/vnd.ms-excel;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Sublet_Claims_${new Date().toISOString().slice(0, 10)}.xls`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 15000);
    }

    function init() {
        if (initialized) return;
        initialized = true;
        injectStyles();
        renderScreenShell();
    }

    function open() {
        init();
        if (typeof window.showScreen === 'function') {
            window.showScreen('screen-sublet-claims');
        }
        if (!dateFrom && !dateTo) applyDefaultDateInputs();
        // Keep last search state & results in RAM until logout or full page refresh
        renderTable();
    }

    function resetSessionCache() {
        hasSearched = false;
        searchQuery = '';
        dateFrom = '';
        dateTo = '';
        currentPage = 1;
        allSubletRows = [];
        pendingSubletPayload = null;
        pendingSubletChangeCount = 0;
        _setSaveBtnState(false, 'Save Changes');
        const sEl = document.getElementById('sc-search');
        if (sEl) sEl.value = '';
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        name: 'SubletClaimsModule',
        version: '1.0.0',
        init: init,
        open: open,
        refresh: loadSubletData,
        resetSessionCache: resetSessionCache
    };
}));
