/**
 * Warranty Auditor — Freight Claim Entries & Ledger Module
 * Self-contained module for uploading Suspense (P) Freight Claim lists
 * into a deduplicated, persistent ledger.
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.FreightClaimsModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const STORAGE_KEY = 'freight_claims_ledger';
    const PAGE_SIZE = 50;

    let ledgerState = {
        claims: [],       // Array of { _claimKey, _addedAt, _sourceFile, data: { ... } }
        columns: [],      // Ordered list of all column names seen across uploads
        claimCol: '',     // Primary Claim No column name
        lastUpdated: null
    };

    let selectedFile = null;
    let searchQuery = '';
    let currentPage = 1;
    let lastUploadSummary = null; // { added, duplicates, skippedEmpty, fileName }
    let initialized = false;

    // ── 1. SCOPED STYLES ──
    const styles = `
    #screen-freight-claims .fc-upload-card {
        max-width: 440px;
        margin: 0 auto 20px auto;
        width: 100%;
    }
    #screen-freight-claims .fc-ledger-card {
        width: 100%;
        background: var(--surface, #ffffff);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 16px;
        padding: 18px 20px;
        box-shadow: var(--shadow, 0 4px 12px rgba(0,0,0,0.06));
        display: flex;
        flex-direction: column;
        gap: 14px;
    }
    .fc-ledger-header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
    }
    .fc-ledger-title-group {
        display: flex;
        align-items: center;
        gap: 10px;
    }
    .fc-ledger-title-group h4 {
        margin: 0;
        font-size: 1rem;
        font-weight: 800;
        color: var(--text-main, #0f172a);
    }
    .fc-count-badge {
        background: rgba(42, 181, 165, 0.14);
        color: var(--primary, #2ab5a5);
        font-size: 0.75rem;
        font-weight: 800;
        padding: 3px 10px;
        border-radius: 999px;
    }
    .fc-ledger-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
    }
    .fc-btn-sm {
        padding: 6px 12px;
        font-size: 0.78rem;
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
    .fc-btn-sm:hover:not(:disabled) {
        border-color: var(--primary, #2ab5a5);
        color: var(--primary, #2ab5a5);
    }
    .fc-btn-sm.danger:hover:not(:disabled) {
        border-color: var(--danger, #ef4444);
        color: var(--danger, #ef4444);
    }
    .fc-btn-sm:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }
    .fc-stats-row {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
    }
    .fc-stat-pill {
        background: var(--bg-base, #f8fafc);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 10px;
        padding: 8px 12px;
        font-size: 0.78rem;
        color: var(--text-muted, #64748b);
        display: flex;
        align-items: center;
        gap: 6px;
    }
    .fc-stat-pill b {
        color: var(--text-main, #0f172a);
        font-weight: 800;
    }
    .fc-search-row {
        display: flex;
        align-items: center;
        gap: 10px;
    }
    .fc-search-input {
        flex: 1;
        padding: 9px 12px;
        border-radius: 10px;
        border: 1px solid var(--border, #e2e8f0);
        background: var(--bg-base, #f8fafc);
        color: var(--text-main, #0f172a);
        font-size: 0.85rem;
        outline: none;
    }
    .fc-search-input:focus {
        border-color: var(--primary, #2ab5a5);
    }
    .fc-table-wrap {
        width: 100%;
        overflow-x: auto;
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px;
        max-height: 55vh;
        overflow-y: auto;
    }
    .fc-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.8rem;
        text-align: left;
    }
    .fc-table thead th {
        position: sticky;
        top: 0;
        background: var(--bg-base, #f8fafc);
        color: var(--text-muted, #64748b);
        font-weight: 700;
        font-size: 0.72rem;
        text-transform: uppercase;
        letter-spacing: 0.4px;
        padding: 10px 12px;
        border-bottom: 1px solid var(--border, #e2e8f0);
        white-space: nowrap;
        z-index: 2;
    }
    .fc-table tbody td {
        padding: 9px 12px;
        border-bottom: 1px solid var(--border, #e2e8f0);
        color: var(--text-main, #0f172a);
        white-space: nowrap;
    }
    .fc-table tbody tr:hover {
        background: rgba(42, 181, 165, 0.05);
    }
    .fc-table tbody tr:last-child td {
        border-bottom: none;
    }
    .fc-claim-cell {
        font-weight: 700;
        color: var(--primary, #2ab5a5);
    }
    .fc-del-row-btn {
        background: transparent;
        border: none;
        color: var(--text-muted, #64748b);
        cursor: pointer;
        padding: 4px 6px;
        border-radius: 6px;
        font-size: 0.8rem;
        transition: all 0.15s ease;
    }
    .fc-del-row-btn:hover {
        color: var(--danger, #ef4444);
        background: rgba(239, 68, 68, 0.1);
    }
    .fc-empty-state {
        text-align: center;
        padding: 36px 16px;
        color: var(--text-muted, #64748b);
        font-size: 0.85rem;
    }
    .fc-pagination {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding-top: 4px;
    }
    `;

    function injectStyles() {
        if (document.getElementById('fc-module-styles')) return;
        const styleEl = document.createElement('style');
        styleEl.id = 'fc-module-styles';
        styleEl.textContent = styles;
        document.head.appendChild(styleEl);
    }

    // ── 2. HELPERS ──
    function normalizeClaimKey(val) {
        if (val === null || val === undefined) return '';
        return String(val).trim().toUpperCase();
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

    function detectClaimColumn(headers) {
        if (!headers || !headers.length) return '';
        const norm = h => String(h).toLowerCase().replace(/[\s_.\-]/g, '');
        const exactTerms = ['claimno', 'claimnumber', 'clmno', 'clm#', 'claimid', 'claim'];
        // 1. Prefer exact match (so 'Claim No' always wins over 'Freight Claim No')
        for (const t of exactTerms) {
            const idx = headers.findIndex(h => norm(h) === t);
            if (idx !== -1) return headers[idx];
        }
        // 2. Fallback substring match, explicitly excluding freight claim number columns
        for (const t of exactTerms) {
            const idx = headers.findIndex(h => {
                const n = norm(h);
                return !n.includes('freight') && n.includes(t);
            });
            if (idx !== -1) return headers[idx];
        }
        return '';
    }

    function isHtmlSpreadsheet(uint8) {
        const len = Math.min(uint8.length, 512);
        let prefix = '';
        for (let i = 0; i < len; i++) {
            prefix += String.fromCharCode(uint8[i]);
        }
        const trimmed = prefix.replace(/^\xef\xbb\xbf/, '').trim().toLowerCase();
        return trimmed.startsWith('<html') || trimmed.startsWith('<!doctype') || trimmed.startsWith('<table') || trimmed.includes('<tr');
    }

    function parseHtmlTableToRows(htmlText) {
        const doc = new DOMParser().parseFromString(htmlText, 'text/html');
        const tables = doc.querySelectorAll('table');
        if (!tables.length) throw new Error('No table found in HTML Excel file.');

        // Pick the table with the most rows
        let targetTable = tables[0];
        tables.forEach(t => {
            if (t.querySelectorAll('tr').length > targetTable.querySelectorAll('tr').length) {
                targetTable = t;
            }
        });

        const trs = Array.from(targetTable.querySelectorAll('tr'));
        const grid = [];
        const occupied = []; // occupied[r][c] = true if filled by a rowspan

        for (let r = 0; r < trs.length; r++) {
            if (!grid[r]) grid[r] = [];
            if (!occupied[r]) occupied[r] = [];
            const cells = Array.from(trs[r].children).filter(el => el.tagName === 'TD' || el.tagName === 'TH');
            let c = 0;
            for (const cell of cells) {
                while (occupied[r][c]) c++;
                const rowspan = parseInt(cell.getAttribute('rowspan') || '1', 10) || 1;
                const colspan = parseInt(cell.getAttribute('colspan') || '1', 10) || 1;
                const text = (cell.textContent || '').replace(/\s+/g, ' ').trim();

                for (let dr = 0; dr < rowspan; dr++) {
                    if (!grid[r + dr]) grid[r + dr] = [];
                    if (!occupied[r + dr]) occupied[r + dr] = [];
                    for (let dc = 0; dc < colspan; dc++) {
                        grid[r + dr][c + dc] = text;
                        occupied[r + dr][c + dc] = true;
                    }
                }
                c += colspan;
            }
        }

        return extractObjectsFromGrid(grid, trs);
    }

    function parseSheetJsToRows(uint8) {
        const workbook = window.XLSX.read(uint8, { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const grid = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

        // Expand merged cells so parent freight claim values propagate to all child rows
        const merges = sheet['!merges'] || [];
        for (const m of merges) {
            const topVal = (grid[m.s.r] && grid[m.s.r][m.s.c] !== undefined) ? grid[m.s.r][m.s.c] : '';
            for (let r = m.s.r; r <= m.e.r; r++) {
                if (!grid[r]) grid[r] = [];
                for (let c = m.s.c; c <= m.e.c; c++) {
                    if (grid[r][c] === '' || grid[r][c] === undefined) {
                        grid[r][c] = topVal;
                    }
                }
            }
        }

        return extractObjectsFromGrid(grid, null);
    }

    function extractObjectsFromGrid(grid, trs) {
        if (!grid || grid.length === 0) return [];

        // Find the header row: prefer a row with <th> cells (if HTML) or a row containing a Claim No header
        let headerIdx = -1;
        for (let r = 0; r < Math.min(grid.length, 25); r++) {
            const row = grid[r] || [];
            if (trs && trs[r] && trs[r].querySelectorAll('th').length >= 2) {
                headerIdx = r;
                break;
            }
            if (row.length >= 2 && detectClaimColumn(row.map(v => String(v || '').trim()))) {
                headerIdx = r;
                break;
            }
        }
        if (headerIdx === -1) headerIdx = 0;

        const rawHeaders = (grid[headerIdx] || []).map((h, idx) => {
            const clean = String(h || '').trim();
            return clean || `Column_${idx + 1}`;
        });

        const objects = [];
        for (let r = headerIdx + 1; r < grid.length; r++) {
            const row = grid[r] || [];
            if (row.every(cell => cell === '' || cell === null || cell === undefined)) continue;
            const obj = {};
            for (let c = 0; c < rawHeaders.length; c++) {
                obj[rawHeaders[c]] = row[c] !== undefined && row[c] !== null ? row[c] : '';
            }
            objects.push(obj);
        }
        return objects;
    }

    function detectAmountColumn(columns) {
        if (!columns || !columns.length) return '';
        const lower = columns.map(h => String(h).toLowerCase().replace(/[\s_]/g, ''));
        const terms = ['totalamt', 'totalamount', 'claimamount', 'netamount', 'netamt', 'amount', 'amt'];
        for (const t of terms) {
            const idx = lower.findIndex(h => h.includes(t));
            if (idx !== -1) return columns[idx];
        }
        return '';
    }

    function formatFileSize(bytes) {
        if (bytes > 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
        return (bytes / 1024).toFixed(2) + ' KB';
    }

    // ── 3. PERSISTENCE ──
    async function loadLedgerFromStorage() {
        try {
            if (typeof window.localforage !== 'undefined') {
                const saved = await window.localforage.getItem(STORAGE_KEY);
                if (saved && Array.isArray(saved.claims)) {
                    ledgerState = {
                        claims: saved.claims,
                        columns: Array.isArray(saved.columns) ? saved.columns : [],
                        claimCol: saved.claimCol || '',
                        lastUpdated: saved.lastUpdated || null
                    };
                    return;
                }
            }
            const lsRaw = localStorage.getItem(STORAGE_KEY);
            if (lsRaw) {
                const parsed = JSON.parse(lsRaw);
                if (parsed && Array.isArray(parsed.claims)) {
                    ledgerState = parsed;
                }
            }
        } catch (err) {
            console.warn('FreightClaimsModule: Failed to load ledger:', err);
        }
    }

    async function saveLedgerToStorage() {
        ledgerState.lastUpdated = new Date().toISOString();
        try {
            if (typeof window.localforage !== 'undefined') {
                await window.localforage.setItem(STORAGE_KEY, ledgerState);
            } else {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(ledgerState));
            }
        } catch (err) {
            console.error('FreightClaimsModule: Failed to save ledger:', err);
        }
    }

    // ── 4. SCREEN RENDERING ──
    function renderScreenShell() {
        const container = document.getElementById('screen-freight-claims');
        if (!container) return;

        container.innerHTML = `
            <div class="flex-between">
                <h3>Freight Claim Entries</h3>
                <button class="btn" style="width:auto;" onclick="showScreen('screen-menu')">Back</button>
            </div>

            <div class="card fc-upload-card">
                <label>Source Excel File (Freight Claim List)</label>
                <div class="file-upload-wrapper">
                    <input type="file" id="fc-file" accept=".xlsx, .xls, .csv">
                    <label for="fc-file" class="file-upload-btn">
                        <svg viewBox="0 0 24 24">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                            <polyline points="17 8 12 3 7 8"></polyline>
                            <line x1="12" y1="3" x2="12" y2="15"></line>
                        </svg>
                        <span>Browse File</span>
                    </label>
                </div>
                <div id="fc-file-card" style="display: none;"></div>
                <div class="grid-2" style="margin-top: 12px;">
                    <button class="btn primary" style="margin:0;" id="fc-load-btn">Load Data</button>
                    <button class="btn" style="margin:0;" onclick="showScreen('screen-menu')">Cancel</button>
                </div>
            </div>

            <div class="fc-ledger-card">
                <div class="fc-ledger-header">
                    <div class="fc-ledger-title-group">
                        <h4>Suspense (P) Freight Claims Ledger</h4>
                        <span class="fc-count-badge" id="fc-total-badge">0 Claims</span>
                    </div>
                    <div class="fc-ledger-actions">
                        <button class="fc-btn-sm" id="fc-export-btn" disabled>Export Excel</button>
                        <button class="fc-btn-sm danger" id="fc-clear-btn" disabled>Clear Ledger</button>
                    </div>
                </div>

                <div class="fc-stats-row" id="fc-stats-row"></div>

                <div class="fc-search-row">
                    <input type="text" id="fc-search" class="fc-search-input" placeholder="Search ledger by Claim No or any column...">
                </div>

                <div class="fc-table-wrap" id="fc-table-wrap"></div>

                <div class="fc-pagination" id="fc-pagination" style="display:none;">
                    <button class="fc-btn-sm" id="fc-prev-btn">Prev</button>
                    <span id="fc-page-indicator" style="font-size:0.8rem; color:var(--text-muted); font-weight:700;">Page 1 / 1</span>
                    <button class="fc-btn-sm" id="fc-next-btn">Next</button>
                </div>
            </div>
        `;

        bindEvents();
    }

    function bindEvents() {
        const fileInput = document.getElementById('fc-file');
        const loadBtn = document.getElementById('fc-load-btn');
        const searchInput = document.getElementById('fc-search');
        const exportBtn = document.getElementById('fc-export-btn');
        const clearBtn = document.getElementById('fc-clear-btn');
        const prevBtn = document.getElementById('fc-prev-btn');
        const nextBtn = document.getElementById('fc-next-btn');

        if (fileInput) {
            fileInput.addEventListener('change', handleFileChange);
        }
        if (loadBtn) {
            loadBtn.addEventListener('click', handleUploadAndMerge);
        }
        if (searchInput) {
            searchInput.addEventListener('input', function (e) {
                searchQuery = e.target.value.trim().toLowerCase();
                currentPage = 1;
                renderLedger();
            });
        }
        if (exportBtn) {
            exportBtn.addEventListener('click', exportLedgerToExcel);
        }
        if (clearBtn) {
            clearBtn.addEventListener('click', confirmClearLedger);
        }
        if (prevBtn) {
            prevBtn.addEventListener('click', function () {
                if (currentPage > 1) {
                    currentPage--;
                    renderLedger();
                }
            });
        }
        if (nextBtn) {
            nextBtn.addEventListener('click', function () {
                const filtered = getFilteredClaims();
                const maxPage = Math.ceil(filtered.length / PAGE_SIZE) || 1;
                if (currentPage < maxPage) {
                    currentPage++;
                    renderLedger();
                }
            });
        }
    }

    function handleFileChange(event) {
        const file = event.target.files && event.target.files[0];
        if (!file) return;
        selectedFile = file;

        const cardEl = document.getElementById('fc-file-card');
        if (!cardEl) return;

        cardEl.innerHTML = `
            <div class="file-card">
                <div class="file-card-icon">
                    <svg viewBox="0 0 24 24"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>
                </div>
                <div class="file-card-info">
                    <div class="file-card-name">${escapeHtml(file.name)}</div>
                    <div class="file-card-size"><span style="color:var(--accent); font-weight:700;">&#10003; Ready</span> &middot; ${formatFileSize(file.size)}</div>
                </div>
                <div class="file-card-remove" id="fc-file-remove" title="Change file">
                    <svg viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                </div>
            </div>
        `;
        cardEl.style.display = 'block';

        const removeBtn = document.getElementById('fc-file-remove');
        if (removeBtn) {
            removeBtn.addEventListener('click', clearSelectedFile);
        }
    }

    function clearSelectedFile() {
        selectedFile = null;
        const inputEl = document.getElementById('fc-file');
        const cardEl = document.getElementById('fc-file-card');
        if (inputEl) inputEl.value = '';
        if (cardEl) {
            cardEl.style.display = 'none';
            cardEl.innerHTML = '';
        }
    }

    // ── 5. UPLOAD, PARSE & DEDUPLICATE ──
    function handleUploadAndMerge() {
        const fileInput = document.getElementById('fc-file');
        const file = selectedFile || (fileInput && fileInput.files[0]);

        if (!file) {
            if (typeof window.highlightError === 'function' && fileInput) {
                window.highlightError(fileInput);
            }
            if (typeof window.showAppAlert === 'function') {
                return window.showAppAlert('Please select an Excel file to upload.');
            }
            return alert('Please select an Excel file to upload.');
        }

        if (typeof window.showLoader === 'function') window.showLoader(true);

        const reader = new FileReader();
        reader.onload = async function (e) {
            try {
                const data = new Uint8Array(e.target.result);
                let jsonData;
                if (isHtmlSpreadsheet(data)) {
                    const htmlText = new TextDecoder('utf-8').decode(data);
                    jsonData = parseHtmlTableToRows(htmlText);
                } else {
                    if (typeof window.XLSX === 'undefined') {
                        throw new Error('Excel parser (XLSX) is not loaded.');
                    }
                    jsonData = parseSheetJsToRows(data);
                }

                if (!jsonData || jsonData.length === 0) {
                    throw new Error('The uploaded file is empty.');
                }

                const headers = Object.keys(jsonData[0]);
                const detectedClaimCol = detectClaimColumn(headers);
                if (!detectedClaimCol) {
                    throw new Error('Could not detect a Claim No column in this file.');
                }

                // Merge column headers without duplicating column names
                const colSet = new Set(ledgerState.columns);
                headers.forEach(h => colSet.add(h));
                ledgerState.columns = Array.from(colSet);
                if (!ledgerState.claimCol) {
                    ledgerState.claimCol = detectedClaimCol;
                }

                // Build Set of existing normalized Claim Nos for strict deduplication
                const existingKeys = new Set(ledgerState.claims.map(c => c._claimKey));

                let addedCount = 0;
                let duplicateCount = 0;
                let skippedEmpty = 0;
                const nowStr = new Date().toLocaleString();

                for (const row of jsonData) {
                    const rawClaim = row[detectedClaimCol];
                    const normKey = normalizeClaimKey(rawClaim);
                    if (!normKey) {
                        skippedEmpty++;
                        continue;
                    }
                    if (existingKeys.has(normKey)) {
                        duplicateCount++;
                        continue;
                    }
                    existingKeys.add(normKey);
                    ledgerState.claims.push({
                        _claimKey: normKey,
                        _addedAt: nowStr,
                        _sourceFile: file.name,
                        data: { ...row }
                    });
                    addedCount++;
                }

                lastUploadSummary = {
                    added: addedCount,
                    duplicates: duplicateCount,
                    skippedEmpty: skippedEmpty,
                    fileName: file.name
                };

                await saveLedgerToStorage();
                clearSelectedFile();
                currentPage = 1;
                renderLedger();

                if (typeof window.showLoader === 'function') window.showLoader(false);

                const msg = addedCount > 0
                    ? `Added ${addedCount} claim(s) to ledger.${duplicateCount > 0 ? ` ${duplicateCount} duplicate(s) skipped.` : ''}`
                    : `No new claims added (${duplicateCount} duplicate(s) skipped).`;
                if (typeof window.showToast === 'function') {
                    window.showToast(msg, addedCount > 0 ? 'success' : 'warning', 4000);
                }
            } catch (err) {
                if (typeof window.showLoader === 'function') window.showLoader(false);
                if (typeof window.showAppAlert === 'function') {
                    window.showAppAlert(err.message || 'Failed to read file.');
                } else {
                    alert(err.message || 'Failed to read file.');
                }
            }
        };

        setTimeout(() => reader.readAsArrayBuffer(file), 40);
    }

    // ── 6. LEDGER RENDERING & ACTIONS ──
    function getFilteredClaims() {
        if (!searchQuery) return ledgerState.claims;
        return ledgerState.claims.filter(entry => {
            if (entry._claimKey.toLowerCase().includes(searchQuery)) return true;
            for (const val of Object.values(entry.data || {})) {
                if (String(val).toLowerCase().includes(searchQuery)) return true;
            }
            return false;
        });
    }

    function renderLedger() {
        const badgeEl = document.getElementById('fc-total-badge');
        const statsEl = document.getElementById('fc-stats-row');
        const tableWrap = document.getElementById('fc-table-wrap');
        const exportBtn = document.getElementById('fc-export-btn');
        const clearBtn = document.getElementById('fc-clear-btn');
        const pagEl = document.getElementById('fc-pagination');
        const pageInd = document.getElementById('fc-page-indicator');
        const prevBtn = document.getElementById('fc-prev-btn');
        const nextBtn = document.getElementById('fc-next-btn');

        const total = ledgerState.claims.length;
        if (badgeEl) badgeEl.textContent = `${total} Claim${total === 1 ? '' : 's'}`;
        if (exportBtn) exportBtn.disabled = total === 0;
        if (clearBtn) clearBtn.disabled = total === 0;

        // Stats row
        if (statsEl) {
            const pills = [];
            pills.push(`<div class="fc-stat-pill">Total Ledger Entries: <b>${total}</b></div>`);

            const amtCol = detectAmountColumn(ledgerState.columns);
            if (amtCol && total > 0) {
                const sumAmt = ledgerState.claims.reduce((acc, c) => {
                    const n = parseFloat(String(c.data[amtCol] || 0).replace(/,/g, ''));
                    return acc + (isNaN(n) ? 0 : n);
                }, 0);
                pills.push(`<div class="fc-stat-pill">Total Amount: <b>${sumAmt.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</b></div>`);
            }

            if (lastUploadSummary) {
                pills.push(`<div class="fc-stat-pill">Last Upload (${escapeHtml(lastUploadSummary.fileName)}): <b>+${lastUploadSummary.added} added</b>, ${lastUploadSummary.duplicates} duplicate(s) skipped</div>`);
            } else if (ledgerState.lastUpdated) {
                pills.push(`<div class="fc-stat-pill">Last Updated: <b>${new Date(ledgerState.lastUpdated).toLocaleString()}</b></div>`);
            }
            statsEl.innerHTML = pills.join('');
        }

        if (!tableWrap) return;

        if (total === 0) {
            tableWrap.innerHTML = `<div class="fc-empty-state">No freight claim entries yet. Upload an Excel file above to populate the Suspense (P) ledger.</div>`;
            if (pagEl) pagEl.style.display = 'none';
            return;
        }

        const filtered = getFilteredClaims();
        if (filtered.length === 0) {
            tableWrap.innerHTML = `<div class="fc-empty-state">No claims match "${escapeHtml(searchQuery)}".</div>`;
            if (pagEl) pagEl.style.display = 'none';
            return;
        }

        const maxPage = Math.ceil(filtered.length / PAGE_SIZE) || 1;
        if (currentPage > maxPage) currentPage = maxPage;
        const startIdx = (currentPage - 1) * PAGE_SIZE;
        const pageRows = filtered.slice(startIdx, startIdx + PAGE_SIZE);

        const cols = ledgerState.columns;
        const claimCol = ledgerState.claimCol;

        let html = `<table class="fc-table"><thead><tr><th>#</th>`;
        for (const col of cols) {
            html += `<th>${escapeHtml(col)}</th>`;
        }
        html += `<th>Added On</th><th></th></tr></thead><tbody>`;

        pageRows.forEach((entry, i) => {
            const rowNum = startIdx + i + 1;
            html += `<tr><td>${rowNum}</td>`;
            for (const col of cols) {
                const val = entry.data && entry.data[col] !== undefined ? entry.data[col] : '';
                const cls = col === claimCol ? ' class="fc-claim-cell"' : '';
                html += `<td${cls}>${escapeHtml(val)}</td>`;
            }
            html += `<td>${escapeHtml(entry._addedAt || '')}</td>`;
            html += `<td><button class="fc-del-row-btn" data-claim-key="${escapeHtml(entry._claimKey)}" title="Remove claim">&#10005;</button></td>`;
            html += `</tr>`;
        });

        html += `</tbody></table>`;
        tableWrap.innerHTML = html;

        // Bind row delete buttons
        tableWrap.querySelectorAll('.fc-del-row-btn').forEach(btn => {
            btn.addEventListener('click', function () {
                const key = this.getAttribute('data-claim-key');
                removeClaimByKey(key);
            });
        });

        // Pagination
        if (pagEl) {
            pagEl.style.display = filtered.length > PAGE_SIZE ? 'flex' : 'none';
            if (pageInd) pageInd.textContent = `Page ${currentPage} / ${maxPage} (${filtered.length} rows)`;
            if (prevBtn) prevBtn.disabled = currentPage <= 1;
            if (nextBtn) nextBtn.disabled = currentPage >= maxPage;
        }
    }

    async function removeClaimByKey(claimKey) {
        const doDelete = async () => {
            ledgerState.claims = ledgerState.claims.filter(c => c._claimKey !== claimKey);
            await saveLedgerToStorage();
            renderLedger();
            if (typeof window.showToast === 'function') {
                window.showToast(`Removed claim ${claimKey} from ledger.`, 'info', 2500);
            }
        };

        if (typeof window.showAppConfirm === 'function') {
            window.showAppConfirm(`Remove claim "${claimKey}" from the Freight Claims Ledger?`, doDelete);
        } else if (confirm(`Remove claim "${claimKey}" from the Freight Claims Ledger?`)) {
            await doDelete();
        }
    }

    function confirmClearLedger() {
        const doClear = async () => {
            ledgerState = { claims: [], columns: [], claimCol: '', lastUpdated: null };
            lastUploadSummary = null;
            searchQuery = '';
            currentPage = 1;
            const searchEl = document.getElementById('fc-search');
            if (searchEl) searchEl.value = '';
            await saveLedgerToStorage();
            renderLedger();
            if (typeof window.showToast === 'function') {
                window.showToast('Freight Claims Ledger cleared.', 'info', 2500);
            }
        };

        if (typeof window.showAppConfirm === 'function') {
            window.showAppConfirm('Clear all entries from the Freight Claims Ledger? This cannot be undone.', doClear);
        } else if (confirm('Clear all entries from the Freight Claims Ledger? This cannot be undone.')) {
            doClear();
        }
    }

    function exportLedgerToExcel() {
        if (!ledgerState.claims.length || typeof window.XLSX === 'undefined') return;
        const rows = ledgerState.claims.map(entry => {
            const out = {};
            for (const col of ledgerState.columns) {
                out[col] = entry.data && entry.data[col] !== undefined ? entry.data[col] : '';
            }
            out['Added On'] = entry._addedAt || '';
            out['Source File'] = entry._sourceFile || '';
            return out;
        });
        const ws = window.XLSX.utils.json_to_sheet(rows);
        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, 'Freight Claims Ledger');
        const stamp = new Date().toISOString().slice(0, 10);
        window.XLSX.writeFile(wb, `Freight_Claims_Ledger_${stamp}.xlsx`);
    }

    // ── 7. PUBLIC LIFECYCLE & API ──
    async function init() {
        if (initialized) return;
        initialized = true;
        injectStyles();
        await loadLedgerFromStorage();
        renderScreenShell();
        renderLedger();
    }

    // Auto-init when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        name: 'FreightClaimsModule',
        version: '1.0.0',
        init: init,
        getLedger: function () {
            return {
                claims: ledgerState.claims.slice(),
                columns: ledgerState.columns.slice(),
                claimCol: ledgerState.claimCol,
                lastUpdated: ledgerState.lastUpdated
            };
        },
        getClaimNumbers: function () {
            return ledgerState.claims.map(c => c._claimKey);
        },
        hasClaim: function (claimNo) {
            const key = normalizeClaimKey(claimNo);
            return key ? ledgerState.claims.some(c => c._claimKey === key) : false;
        },
        getClaim: function (claimNo) {
            const key = normalizeClaimKey(claimNo);
            return key ? (ledgerState.claims.find(c => c._claimKey === key) || null) : null;
        }
    };
}));
