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
    const TEMP_DRAFT_KEY = 'freight_claims_temp_draft';
    const PAGE_SIZE = 50;

    // Priority display order for columns (any extra columns appear after these)
    const PREFERRED_COL_ORDER = [
        'Claim No',
        'Claim Date',
        'Part No',
        'Part Description',
        'Freight Claim No',
        'Freight Date',
        'POD / Consignment No',
        'Consignment Date',
        'Transporter No',
        'Freight Amount',
        'Freight Approval Amount',
        'Freight Claim Status',
        'Stage',
        'Invoice No',
        'Remarks'
    ];

    // Secondary/tax/hash columns hidden in Compact View (still stored & exported, visible via "All Columns")
    const SECONDARY_COLS = new Set([
        'Send To',
        'Package Count',
        'By Hand',
        'Invoice Date',
        'SAC Code',
        'Tax Rate',
        'Tax Amount',
        'CGST Amount',
        'SGST Amount',
        'IGST Amount',
        'IRN No'
    ]);

    let ledgerState = {
        claims: [],       // Array of { _entryKey, _claimKey, _addedAt, _sourceFile, data: { ... } }
        columns: [],      // Ordered list of all column names seen across uploads
        claimCol: '',     // Primary Claim No column name
        partCol: '',      // Primary Part No column name
        lastUpdated: null
    };

    let selectedFile = null;
    let searchQuery = '';
    let searchField = 'claim'; // 'claim' (Part Claim No, default) | 'freight' | 'part' | 'pod' | 'ro' | 'all'
    let dateFrom = '';
    let dateTo = '';
    let dateFilterActive = false;
    let hasSearched = false;
    let currentPage = 1;
    let showAllColumns = false;
    let expandedClaims = new Set(); // Multi-part claims collapsed by default
    let lastUploadSummary = null; // { added, duplicates, skippedEmpty, fileName }
    let initialized = false;
    let savedLedgerSnapshot = null;
    let pendingDelta = createEmptyDelta();
    let hasSavedTempDraft = false;

    function createEmptyDelta() {
        return { added: [], updated: [], columns: [], claimCol: '', partCol: '', fileName: '' };
    }

    function getPendingCount() {
        return (pendingDelta.added ? pendingDelta.added.length : 0) + (pendingDelta.updated ? pendingDelta.updated.length : 0);
    }

    function hasPendingChanges() {
        return getPendingCount() > 0;
    }

    function cloneObj(o) {
        return JSON.parse(JSON.stringify(o));
    }

    function getDefaultMonthRange() {
        const fmt = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const to = new Date();
        const from = new Date(to.getFullYear(), to.getMonth() - 6, 1);
        from.setDate(Math.min(to.getDate(), new Date(from.getFullYear(), from.getMonth() + 1, 0).getDate()));
        return { from: fmt(from), to: fmt(to) };
    }

    function applyDefaultDateInputs() {
        const def = getDefaultMonthRange();
        const fEl = document.getElementById('fc-date-from');
        const tEl = document.getElementById('fc-date-to');
        if (fEl) { fEl.value = def.from; dateFrom = def.from; }
        if (tEl) { tEl.value = def.to; dateTo = def.to; }
    }

    // ── 1. SCOPED STYLES ──
    const styles = `
    #screen-freight-claims .fc-upload-card {
        width: 100%;
        max-width: 100%;
        margin: 0 0 14px 0;
        padding: 14px 18px;
    }
    #screen-freight-claims .fc-upload-row {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 12px;
        align-items: center;
    }
    @media (max-width: 640px) {
        #screen-freight-claims .fc-upload-row {
            grid-template-columns: 1fr;
        }
    }
    #screen-freight-claims .fc-upload-card .file-upload-wrapper {
        margin-bottom: 0;
    }
    #screen-freight-claims .fc-upload-card .file-upload-btn {
        min-height: 54px;
        padding: 10px 16px;
        flex-direction: row;
        gap: 10px;
    }
    #screen-freight-claims .fc-upload-card .file-upload-btn svg {
        width: 20px;
        height: 20px;
        margin-bottom: 0;
    }
    #screen-freight-claims .fc-upload-actions {
        display: flex;
        gap: 8px;
        align-items: center;
    }
    #screen-freight-claims .fc-upload-actions .btn {
        margin: 0;
        width: auto;
        min-width: 110px;
        padding: 11px 18px;
    }
    #screen-freight-claims #fc-file-card {
        margin-top: 10px;
    }
    #screen-freight-claims .fc-ledger-card {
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
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        flex: 1 1 auto;
        min-width: 0;
    }
    .fc-ledger-title-group h4 {
        margin: 0;
        font-size: 1rem;
        font-weight: 800;
        color: var(--text-main, #0f172a);
    }
    .fc-count-badge {
        margin-left: auto;
        flex-shrink: 0;
        background: rgba(42, 181, 165, 0.14);
        color: var(--primary, #2ab5a5);
        font-size: 0.74rem;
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
    .fc-btn-sm:hover:not(:disabled) {
        border-color: var(--primary, #2ab5a5);
        color: var(--primary, #2ab5a5);
    }
    .fc-btn-sm.active {
        background: rgba(42, 181, 165, 0.12);
        border-color: var(--primary, #2ab5a5);
        color: var(--primary, #2ab5a5);
    }
    .fc-btn-sm.danger:hover:not(:disabled) {
        border-color: var(--danger, #ef4444);
        color: var(--danger, #ef4444);
    }
    .fc-btn-sm.fc-btn-danger-solid {
        background: var(--danger, #ef4444);
        border-color: var(--danger, #ef4444);
        color: #ffffff;
        box-shadow: 0 2px 6px rgba(239, 68, 68, 0.25);
    }
    .fc-btn-sm.fc-btn-danger-solid:hover:not(:disabled) {
        background: #dc2626;
        border-color: #dc2626;
        color: #ffffff;
    }
    .fc-btn-sm.fc-btn-resync {
        background: rgba(42, 181, 165, 0.1);
        border-color: rgba(42, 181, 165, 0.4);
        color: var(--primary, #2ab5a5);
    }
    .fc-btn-sm.fc-btn-resync:hover:not(:disabled) {
        background: var(--primary, #2ab5a5);
        border-color: var(--primary, #2ab5a5);
        color: #ffffff;
    }
    .fc-btn-sm.fc-btn-resync.syncing svg {
        animation: fcSpin 0.8s linear infinite;
    }
    @keyframes fcSpin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
    }
    .fc-btn-sm:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }
    /* Collapsible Source File Upload Card (collapsed by default) */
    .fc-upload-toggle {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        background: transparent;
        border: none;
        padding: 0;
        cursor: pointer;
        color: var(--text-main, #0f172a);
        text-align: left;
    }
    .fc-upload-toggle-title {
        font-size: 0.84rem;
        font-weight: 800;
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
    }
    .fc-upload-chevron {
        flex-shrink: 0;
        width: 14px;
        height: 14px;
        stroke: var(--text-muted, #64748b);
        stroke-width: 2.2;
        transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1), stroke 0.3s ease;
    }
    .fc-upload-card.open .fc-upload-chevron {
        transform: rotate(180deg);
        stroke: var(--primary, #2ab5a5);
    }
    .fc-upload-body {
        display: none;
        margin-top: 12px;
        padding-top: 12px;
        animation: waExpandIn 0.25s cubic-bezier(0.16, 1, 0.3, 1);
        border-top: 1px solid var(--border, #e2e8f0);
    }
    .fc-upload-card.open .fc-upload-body {
        display: block;
    }
    .fc-ledger-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: nowrap;
        position: relative;
        flex-shrink: 0;
    }
    .fc-more-wrap {
        position: relative;
    }
    .fc-more-menu {
        display: none;
        position: absolute;
        right: 0;
        top: calc(100% + 6px);
        min-width: 175px;
        background: var(--surface, #ffffff);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px;
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
        padding: 6px;
        z-index: 60;
        flex-direction: column;
        gap: 4px;
    }
    .fc-more-menu.open {
        display: flex;
        transform-origin: top right;
        animation: uiPopIn 0.18s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .fc-more-menu .fc-btn-sm {
        width: 100%;
        justify-content: flex-start;
        border: none;
        background: transparent;
        padding: 8px 10px;
        border-radius: 8px;
        font-size: 0.76rem;
    }
    .fc-more-menu .fc-btn-sm:hover:not(:disabled) {
        background: var(--bg-base, #f1f5f9);
    }
    .fc-more-menu .fc-btn-danger-solid {
        background: transparent;
        color: var(--danger, #ef4444);
    }
    .fc-more-menu .fc-btn-danger-solid:hover:not(:disabled) {
        background: rgba(239, 68, 68, 0.1);
        color: var(--danger, #ef4444);
    }
    .fc-ledger-actions .fc-btn-sm {
        width: auto;
        min-width: 0;
        justify-content: center;
        white-space: nowrap;
        padding: 6px 11px;
        font-size: 0.74rem;
        gap: 5px;
        box-sizing: border-box;
    }
    @media (max-width: 640px) {
        #screen-freight-claims .fc-ledger-card { padding: 12px; border-radius: 12px; overflow: hidden; }
        #screen-freight-claims .fc-table-wrap { width: 100%; max-width: 100%; min-width: 0; overflow-x: auto; -webkit-overflow-scrolling: touch; }
        #screen-freight-claims .fc-table { width: 100%; font-size: 0.72rem; }
        #screen-freight-claims .fc-table th,
        #screen-freight-claims .fc-table td { padding: 6px 8px; }
    }
    .fc-toolbar-row {
        display: flex;
        flex-direction: column;
        gap: 10px;
        width: 100%;
        min-width: 0;
        box-sizing: border-box;
    }
    .fc-filter-box {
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
    .fc-date-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
        width: 100%;
    }
    .fc-date-field {
        min-width: 0;
    }
    .fc-date-field label {
        font-size: 0.66rem;
        font-weight: 700;
        color: var(--text-muted, #64748b);
        display: block;
        margin-bottom: 3px;
    }
    .fc-date-input {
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
    .fc-date-input:focus {
        border-color: var(--primary, #1a73e8);
    }
    .fc-stats-row {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 6px;
        width: 100%;
    }
    .fc-stat-pill {
        background: var(--bg-base, #f8fafc);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 9999px;
        padding: 6px 8px;
        font-size: 0.72rem;
        color: var(--text-muted, #64748b);
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        white-space: nowrap;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .fc-stat-pill b {
        color: var(--text-main, #0f172a);
        font-weight: 800;
    }
    @media (max-width: 480px) {
        .fc-stats-row {
            gap: 4px;
        }
        .fc-stat-pill {
            padding: 5px 5px;
            font-size: 0.63rem;
            gap: 3px;
        }
    }
    .fc-modify-bar {
        display: none;
        flex-direction: column;
        gap: 6px;
        width: 100%;
    }
    .fc-modify-bar.visible {
        display: flex;
    }
    #screen-freight-claims .fc-modify-btn {
        width: 100%;
        height: 44px;
        margin: 0;
        padding: 0 20px;
        border-radius: 9999px !important;
        background: #10b981 !important;
        border: 1px solid #10b981 !important;
        color: #ffffff !important;
        font-size: 0.9rem;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        box-shadow: 0 4px 12px rgba(16, 185, 129, 0.28);
        cursor: pointer;
    }
    #screen-freight-claims .fc-modify-btn:hover:not(:disabled) {
        background: #059669 !important;
        border-color: #059669 !important;
    }
    #screen-freight-claims .fc-modify-btn:disabled {
        opacity: 0.65;
        cursor: not-allowed;
    }
    #screen-freight-claims .fc-temp-btn {
        width: 100%;
        height: 38px;
        margin: 0;
        border-radius: 9999px !important;
        color: #b45309 !important;
        border: 1px solid rgba(245, 158, 11, 0.5) !important;
        background: rgba(245, 158, 11, 0.08) !important;
        font-size: 0.8rem;
        font-weight: 700;
        cursor: pointer;
    }
    .fc-search-group {
        display: grid;
        grid-template-columns: 140px minmax(0, 1fr) auto;
        gap: 8px;
        align-items: center;
        width: 100%;
        min-width: 0;
        box-sizing: border-box;
    }
    .fc-search-input,
    #screen-freight-claims #fc-search {
        width: 100%;
        min-width: 0;
        max-width: 100% !important;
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
    .fc-search-input:focus,
    #screen-freight-claims #fc-search:focus {
        border-color: var(--primary, #1a73e8);
    }
    .fc-search-input-wrap {
        position: relative;
        width: 100%;
        min-width: 0;
        overflow: hidden;
        box-sizing: border-box;
    }
    .fc-search-dropdown {
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        margin-bottom: 0 !important;
        position: relative;
        z-index: 25;
        box-sizing: border-box;
    }
    .fc-search-dropdown .custom-select-trigger {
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
    html[data-compact="4"] .fc-search-dropdown .custom-select-trigger {
        margin-bottom: 0 !important;
        padding: 0 8px !important;
    }
    .fc-search-dropdown .custom-options {
        top: calc(100% + 4px) !important;
        left: 0 !important;
        right: auto !important;
        min-width: 175px;
        z-index: 9999 !important;
    }
    .fc-filter-actions {
        display: flex;
        gap: 6px;
        justify-content: flex-end;
        align-items: center;
    }
    .fc-filter-actions .btn {
        width: auto !important;
        margin: 0 !important;
        height: 36px;
        padding: 0 14px;
        font-size: 0.78rem;
        border-radius: 10px;
    }
    /* Keep the field selector and input inside the ledger on narrow phones. */
    @media (max-width: 760px) {
        #screen-freight-claims .fc-ledger-card,
        #screen-freight-claims .fc-toolbar-row,
        #screen-freight-claims .fc-table-wrap {
            min-width: 0;
            max-width: 100%;
            box-sizing: border-box;
        }
        #screen-freight-claims .fc-search-group {
            display: grid;
            grid-template-columns: minmax(0, min(42%, 155px)) minmax(0, 1fr);
            align-items: center;
            gap: 6px;
            width: 100%;
            max-width: 100%;
            min-width: 0;
        }
        #screen-freight-claims .fc-filter-actions {
            grid-column: 1 / -1;
            justify-content: flex-end;
        }
        #screen-freight-claims .fc-search-dropdown {
            width: 100% !important;
            min-width: 0;
            max-width: 100%;
        }
        #screen-freight-claims .fc-search-dropdown .custom-select-trigger {
            min-width: 0;
            gap: 5px;
            padding-inline: 8px;
        }
        #screen-freight-claims .fc-search-dropdown .trigger-text {
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        #screen-freight-claims .fc-search-dropdown .arrow {
            flex-shrink: 0;
        }
        #screen-freight-claims .fc-search-input-wrap {
            width: 100%;
            min-width: 0;
            max-width: 100%;
        }
        #screen-freight-claims #fc-search {
            width: 100%;
            min-width: 0;
            max-width: 100% !important;
            box-sizing: border-box;
        }
    }
    .fc-table-wrap {
        width: 100%;
        flex: 1;
        overflow-x: auto;
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px;
        max-height: 58vh;
        overflow-y: auto;
    }
    .fc-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.78rem;
        text-align: left;
    }
    .fc-table thead th {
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
    .fc-table thead th:first-child {
        position: sticky;
        left: 0;
        z-index: 4;
        background: var(--bg-base, #f8fafc);
        border-right: 1px solid var(--border, #e2e8f0);
    }
    .fc-table tbody td {
        padding: 8px 12px;
        border-bottom: 1px solid var(--border, #e2e8f0);
        color: var(--text-main, #0f172a);
        white-space: nowrap;
        max-width: 240px;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .fc-table tbody td:first-child {
        position: sticky;
        left: 0;
        z-index: 1;
        background: var(--surface, #ffffff);
        border-right: 1px solid var(--border, #e2e8f0);
        font-weight: 700;
        color: var(--text-muted, #64748b);
    }
    #screen-freight-claims .fc-table input[type="checkbox"],
    #screen-freight-claims .fc-table .fc-claim-chk,
    #screen-freight-claims .fc-table #fc-select-all-page {
        width: 18px !important;
        height: 18px !important;
        min-width: 18px !important;
        min-height: 18px !important;
        max-width: 18px !important;
        max-height: 18px !important;
        aspect-ratio: 1 / 1 !important;
        padding: 0 !important;
        margin: 0 auto !important;
        border-radius: 5px !important;
        box-sizing: border-box !important;
        flex: 0 0 18px !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        vertical-align: middle !important;
    }
    .fc-table tbody tr:hover {
        background: rgba(42, 181, 165, 0.05);
    }
    .fc-table tbody tr:hover td:first-child {
        background: var(--bg-base, #f8fafc);
    }
    .fc-table tbody tr:last-child td {
        border-bottom: none;
    }
    .fc-claim-cell {
        font-weight: 800;
        color: var(--primary, #2ab5a5);
    }
    .fc-multipart-tag {
        display: inline-block;
        margin-left: 6px;
        padding: 1px 6px;
        font-size: 0.66rem;
        font-weight: 700;
        border-radius: 999px;
        background: rgba(14, 165, 233, 0.14);
        color: var(--accent, #0ea5e9);
        vertical-align: middle;
    }
    .fc-group-row {
        cursor: pointer;
    }
    .fc-expand-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 18px;
        height: 18px;
        margin-right: 4px;
        border-radius: 4px;
        background: rgba(42, 181, 165, 0.12);
        color: var(--primary, #2ab5a5);
        font-size: 0.72rem;
        font-weight: 800;
        vertical-align: middle;
        transition: transform 0.15s ease;
    }
    .fc-group-row.expanded .fc-expand-icon {
        transform: rotate(90deg);
        background: var(--primary, #2ab5a5);
        color: #ffffff;
    }
    .fc-child-row {
        background: rgba(42, 181, 165, 0.035);
    }
    .fc-child-row td:first-child {
        background: var(--bg-base, #f8fafc);
        font-size: 0.72rem;
        padding-left: 16px;
    }
    .fc-summary-hint {
        color: var(--text-muted, #64748b);
        font-style: italic;
        font-size: 0.74rem;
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
        padding-top: 2px;
    }
    /* Workspace non-clickable status badge for claims found in Freight Claims Ledger */
    .fc-ws-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        margin-left: 5px;
        padding: 2px 7px;
        font-size: 0.68rem;
        font-weight: 800;
        border-radius: 999px;
        border: 1px solid rgba(14, 165, 233, 0.45);
        background: rgba(14, 165, 233, 0.14);
        color: #0284c7;
        vertical-align: middle;
        pointer-events: none;
    }
    .fc-ws-badge.fc-badge-send {
        border-color: rgba(245, 158, 11, 0.55);
        background: rgba(245, 158, 11, 0.14);
        color: #d97706;
    }
    .fc-modal-ledger-banner {
        margin-bottom: 12px;
        padding: 10px 12px;
        border-radius: 10px;
        background: rgba(14, 165, 233, 0.08);
        border: 1px solid rgba(14, 165, 233, 0.3);
        font-size: 0.78rem;
        color: var(--text-main, #0f172a);
        display: flex;
        flex-wrap: wrap;
        gap: 8px 14px;
        align-items: center;
    }
    .fc-modal-ledger-banner b {
        color: #0284c7;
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
        for (const t of exactTerms) {
            const idx = headers.findIndex(h => norm(h) === t);
            if (idx !== -1) return headers[idx];
        }
        for (const t of exactTerms) {
            const idx = headers.findIndex(h => {
                const n = norm(h);
                return !n.includes('freight') && n.includes(t);
            });
            if (idx !== -1) return headers[idx];
        }
        return '';
    }

    function detectPartColumn(headers) {
        if (!headers || !headers.length) return '';
        const norm = h => String(h).toLowerCase().replace(/[\s_.\-]/g, '');
        const exactTerms = ['partno', 'partnumber', 'causalpart', 'causalpartno', 'causalpartnumber', 'itemno', 'partcode'];
        for (const t of exactTerms) {
            const idx = headers.findIndex(h => norm(h) === t);
            if (idx !== -1) return headers[idx];
        }
        for (const t of exactTerms) {
            const idx = headers.findIndex(h => norm(h).includes(t));
            if (idx !== -1) return headers[idx];
        }
        return '';
    }

    function buildEntryKey(claimKey, row, partCol) {
        if (!claimKey) return '';
        if (partCol && row && row[partCol] !== undefined && row[partCol] !== null) {
            const partKey = normalizeClaimKey(row[partCol]);
            if (partKey) return `${claimKey}||${partKey}`;
        }
        return claimKey;
    }

    function getOrderedVisibleColumns() {
        const all = ledgerState.columns || [];
        const preferred = PREFERRED_COL_ORDER.filter(c => all.includes(c));
        const others = all.filter(c => !PREFERRED_COL_ORDER.includes(c));
        const ordered = [...preferred, ...others];
        if (showAllColumns) return ordered;
        const compact = ordered.filter(c => !SECONDARY_COLS.has(c));
        return compact.length > 0 ? compact : ordered;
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

        let targetTable = tables[0];
        tables.forEach(t => {
            if (t.querySelectorAll('tr').length > targetTable.querySelectorAll('tr').length) {
                targetTable = t;
            }
        });

        const trs = Array.from(targetTable.querySelectorAll('tr'));
        const grid = [];
        const occupied = [];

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

    function formatFileSize(bytes) {
        if (bytes > 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
        return (bytes / 1024).toFixed(2) + ' KB';
    }

    // ── 3. MERGE ENGINE & PERSISTENCE ──
    function mergeRowsIntoLedger(rows, sourceFileName, options) {
        const trackDelta = !(options && options.trackDelta === false);
        if (!rows || rows.length === 0) {
            throw new Error('The uploaded file is empty.');
        }

        const headers = Object.keys(rows[0]);
        const detectedClaimCol = detectClaimColumn(headers);
        if (!detectedClaimCol) {
            throw new Error('Could not detect a Claim No column in this file.');
        }
        const detectedPartCol = detectPartColumn(headers);

        const colSet = new Set(ledgerState.columns);
        headers.forEach(h => colSet.add(h));
        ledgerState.columns = Array.from(colSet);
        if (!ledgerState.claimCol) ledgerState.claimCol = detectedClaimCol;
        if (!ledgerState.partCol && detectedPartCol) ledgerState.partCol = detectedPartCol;

        const partColToUse = detectedPartCol || ledgerState.partCol || '';
        const existingByKey = new Map();
        ledgerState.claims.forEach(c => {
            const k = c._entryKey || buildEntryKey(c._claimKey, c.data, partColToUse);
            if (!c._entryKey) c._entryKey = k;
            existingByKey.set(k, c);
        });

        let addedCount = 0;
        let updatedCount = 0;
        let duplicateCount = 0;
        let skippedEmpty = 0;
        const nowStr = new Date().toLocaleString();

        const addedMap = new Map();
        const updatedMap = new Map();
        if (trackDelta) {
            pendingDelta.added.forEach(a => addedMap.set(a._entryKey, a));
            pendingDelta.updated.forEach(u => updatedMap.set(u._entryKey, u));
            const dColSet = new Set(pendingDelta.columns || []);
            headers.forEach(h => dColSet.add(h));
            pendingDelta.columns = Array.from(dColSet);
            if (!pendingDelta.claimCol) pendingDelta.claimCol = detectedClaimCol;
            if (!pendingDelta.partCol && detectedPartCol) pendingDelta.partCol = detectedPartCol;
            pendingDelta.fileName = sourceFileName || 'Upload';
        }

        for (const row of rows) {
            const rawClaim = row[detectedClaimCol];
            const normClaim = normalizeClaimKey(rawClaim);
            if (!normClaim) {
                skippedEmpty++;
                continue;
            }
            const entryKey = buildEntryKey(normClaim, row, partColToUse);
            const existingEntry = existingByKey.get(entryKey);
            if (existingEntry) {
                let changed = false;
                const changedFields = {};
                if (!existingEntry.data) existingEntry.data = {};
                for (const [col, val] of Object.entries(row)) {
                    const nextStr = val !== undefined && val !== null ? String(val).trim() : '';
                    const prevStr = existingEntry.data[col] !== undefined && existingEntry.data[col] !== null
                        ? String(existingEntry.data[col]).trim()
                        : '';
                    if (nextStr && nextStr !== prevStr) {
                        existingEntry.data[col] = val;
                        changedFields[col] = val;
                        changed = true;
                    }
                }
                if (changed) {
                    existingEntry._updatedAt = nowStr;
                    existingEntry._sourceFile = sourceFileName || existingEntry._sourceFile || 'Upload';
                    if (trackDelta) {
                        if (addedMap.has(entryKey)) {
                            Object.assign(addedMap.get(entryKey).data, changedFields);
                        } else if (updatedMap.has(entryKey)) {
                            const u = updatedMap.get(entryKey);
                            Object.assign(u.fields, changedFields);
                            u._updatedAt = nowStr;
                            u._sourceFile = sourceFileName || u._sourceFile || 'Upload';
                        } else {
                            const u = { _entryKey: entryKey, _claimKey: normClaim, _updatedAt: nowStr, _sourceFile: sourceFileName || 'Upload', fields: changedFields };
                            updatedMap.set(entryKey, u);
                            pendingDelta.updated.push(u);
                        }
                    }
                    updatedCount++;
                } else {
                    duplicateCount++;
                }
                continue;
            }
            const newEntry = {
                _entryKey: entryKey,
                _claimKey: normClaim,
                _addedAt: nowStr,
                _sourceFile: sourceFileName || 'Upload',
                data: { ...row }
            };
            existingByKey.set(entryKey, newEntry);
            ledgerState.claims.push(newEntry);
            if (trackDelta) {
                const copy = cloneObj(newEntry);
                addedMap.set(entryKey, copy);
                pendingDelta.added.push(copy);
            }
            addedCount++;
        }

        lastUploadSummary = {
            added: addedCount,
            updated: updatedCount,
            duplicates: duplicateCount,
            skippedEmpty: skippedEmpty,
            fileName: sourceFileName || 'Upload'
        };

        return lastUploadSummary;
    }

    function applyDeltaToState(baseState, delta) {
        const target = cloneObj(baseState || { claims: [], columns: [], claimCol: '', partCol: '', lastUpdated: null });
        if (!Array.isArray(target.claims)) target.claims = [];
        if (!Array.isArray(target.columns)) target.columns = [];
        const colSet = new Set(target.columns);
        (delta.columns || []).forEach(c => colSet.add(c));
        target.columns = Array.from(colSet);
        if (!target.claimCol && delta.claimCol) target.claimCol = delta.claimCol;
        if (!target.partCol && delta.partCol) target.partCol = delta.partCol;

        const partCol = target.partCol || delta.partCol || '';
        const byKey = new Map();
        target.claims.forEach(c => {
            const k = c._entryKey || buildEntryKey(c._claimKey, c.data, partCol);
            if (!c._entryKey) c._entryKey = k;
            byKey.set(k, c);
        });

        let appliedAdded = 0;
        let appliedUpdated = 0;

        (delta.added || []).forEach(newEntry => {
            const k = newEntry._entryKey || buildEntryKey(newEntry._claimKey, newEntry.data, partCol);
            if (!byKey.has(k)) {
                const copy = cloneObj(newEntry);
                copy._entryKey = k;
                byKey.set(k, copy);
                target.claims.push(copy);
                appliedAdded++;
            } else {
                const ex = byKey.get(k);
                if (!ex.data) ex.data = {};
                let ch = false;
                Object.entries(newEntry.data || {}).forEach(([col, val]) => {
                    const ns = val !== undefined && val !== null ? String(val).trim() : '';
                    const ps = ex.data[col] !== undefined && ex.data[col] !== null ? String(ex.data[col]).trim() : '';
                    if (ns && ns !== ps) {
                        ex.data[col] = val;
                        ch = true;
                    }
                });
                if (ch) {
                    ex._updatedAt = newEntry._addedAt || new Date().toLocaleString();
                    ex._sourceFile = newEntry._sourceFile || ex._sourceFile || 'Upload';
                    appliedUpdated++;
                }
            }
        });

        (delta.updated || []).forEach(u => {
            const ex = byKey.get(u._entryKey);
            if (!ex) return;
            if (!ex.data) ex.data = {};
            let ch = false;
            Object.entries(u.fields || {}).forEach(([col, val]) => {
                const ns = val !== undefined && val !== null ? String(val).trim() : '';
                const ps = ex.data[col] !== undefined && ex.data[col] !== null ? String(ex.data[col]).trim() : '';
                if (ns !== ps) {
                    ex.data[col] = val;
                    ch = true;
                }
            });
            if (ch) {
                ex._updatedAt = u._updatedAt || new Date().toLocaleString();
                ex._sourceFile = u._sourceFile || ex._sourceFile || 'Upload';
                appliedUpdated++;
            }
        });

        target.lastUpdated = new Date().toISOString();
        return { merged: target, appliedAdded, appliedUpdated };
    }

    async function saveTempDraft() {
        if (!hasPendingChanges()) return false;
        const draft = {
            pendingDelta: cloneObj(pendingDelta),
            lastUploadSummary: lastUploadSummary ? cloneObj(lastUploadSummary) : null,
            savedAt: new Date().toISOString(),
            savedAtLabel: new Date().toLocaleString()
        };
        try {
            if (typeof window.localforage !== 'undefined') {
                await window.localforage.setItem(TEMP_DRAFT_KEY, draft);
            } else {
                localStorage.setItem(TEMP_DRAFT_KEY, JSON.stringify(draft));
            }
            hasSavedTempDraft = true;
            return true;
        } catch (err) {
            console.warn('FreightClaimsModule: Failed to save temp draft:', err);
            return false;
        }
    }

    async function clearTempDraft() {
        hasSavedTempDraft = false;
        try {
            if (typeof window.localforage !== 'undefined') {
                await window.localforage.removeItem(TEMP_DRAFT_KEY);
            } else {
                localStorage.removeItem(TEMP_DRAFT_KEY);
            }
        } catch (_) {}
    }

    async function loadTempDraftIfAny() {
        try {
            let draft = null;
            if (typeof window.localforage !== 'undefined') {
                draft = await window.localforage.getItem(TEMP_DRAFT_KEY);
            } else {
                const raw = localStorage.getItem(TEMP_DRAFT_KEY);
                if (raw) draft = JSON.parse(raw);
            }
            if (!draft || !draft.pendingDelta) return;
            const d = draft.pendingDelta;
            const cnt = (Array.isArray(d.added) ? d.added.length : 0) + (Array.isArray(d.updated) ? d.updated.length : 0);
            if (cnt <= 0) return;
            savedLedgerSnapshot = cloneObj(ledgerState);
            pendingDelta = {
                added: Array.isArray(d.added) ? d.added : [],
                updated: Array.isArray(d.updated) ? d.updated : [],
                columns: Array.isArray(d.columns) ? d.columns : [],
                claimCol: d.claimCol || '',
                partCol: d.partCol || '',
                fileName: d.fileName || 'Draft'
            };
            if (draft.lastUploadSummary) lastUploadSummary = draft.lastUploadSummary;
            const res = applyDeltaToState(ledgerState, pendingDelta);
            ledgerState = res.merged;
            hasSavedTempDraft = true;
            hasSearched = true;
        } catch (err) {
            console.warn('FreightClaimsModule: Failed to load temp draft:', err);
        }
    }

    async function loadLedgerFromStorage() {
        try {
            let saved = null;
            if (typeof window.localforage !== 'undefined') {
                saved = await window.localforage.getItem(STORAGE_KEY);
            } else {
                const lsRaw = localStorage.getItem(STORAGE_KEY);
                if (lsRaw) saved = JSON.parse(lsRaw);
            }

            if (saved && Array.isArray(saved.claims)) {
                const savedPartCol = saved.partCol || detectPartColumn(saved.columns || []);
                // If upgrading from older single-part-only cache (claims < seed rows and same sourceFile), re-seed missing parts
                ledgerState = {
                    claims: saved.claims.map(c => ({
                        ...c,
                        _entryKey: c._entryKey || buildEntryKey(c._claimKey, c.data, savedPartCol)
                    })),
                    columns: Array.isArray(saved.columns) ? saved.columns : [],
                    claimCol: saved.claimCol || '',
                    partCol: savedPartCol,
                    lastUpdated: saved.lastUpdated || null,
                    updatedAtMs: Number(saved.updatedAtMs || saved.updated_at_ms || 0)
                };
                // Keep saved claims exactly as they are — never re-seed deleted claims back from FREIGHT_CLAIMS_SEED!
                await loadTempDraftIfAny();
                return;
            }

            // Never auto-reseed or overwrite cloud data with bundled seed rows on fresh devices
            await loadTempDraftIfAny();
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
            if (typeof window.loadDashboardNotifications === 'function') {
                window.loadDashboardNotifications();
            }
            if (window.CloudSyncModule && typeof window.CloudSyncModule.queueLedgerSync === 'function') {
                window.CloudSyncModule.queueLedgerSync('freight_claims');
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
                <h3>Freight Claims</h3>
                <button class="btn" id="fc-back-btn" style="width:auto;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg> Back</button>
            </div>

            <div class="card fc-upload-card" id="fc-upload-card">
                <button type="button" class="fc-upload-toggle" id="fc-upload-toggle-btn" aria-expanded="false">
                    <span class="fc-upload-toggle-title">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--primary, #1a73e8)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                            <polyline points="17 8 12 3 7 8"></polyline>
                            <line x1="12" y1="3" x2="12" y2="15"></line>
                        </svg>
                        <span>Upload Excel</span>
                    </span>
                    <svg class="fc-upload-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="6 9 12 15 18 9"></polyline>
                    </svg>
                </button>
                <div class="fc-upload-body" id="fc-upload-body">
                    <label style="margin-bottom:8px; display:block; font-size:0.78rem; color:var(--text-muted);">Select Excel / CSV file</label>
                    <div class="fc-upload-row">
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
                        <div class="fc-upload-actions">
                            <button class="btn primary" id="fc-load-btn">Import Data</button>
                            <button class="btn" id="fc-upload-cancel-btn" type="button">Close</button>
                        </div>
                    </div>
                    <div id="fc-file-card" style="display: none;"></div>
                </div>
            </div>

            <div class="fc-ledger-card">
                <div class="fc-ledger-header">
                    <div class="fc-ledger-title-group">
                        <h4>Freight Claims</h4>
                        <span class="fc-count-badge" id="fc-total-badge">0 Claims</span>
                    </div>
                    <div class="fc-ledger-actions" style="flex-wrap:wrap;justify-content:flex-end;">
                        <button type="button" class="fc-btn-sm fc-btn-resync" id="fc-resync-btn" title="Save freight changes and sync matching audit claims as Clean / HMIL" disabled>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                                <polyline points="23 4 23 10 17 10"></polyline>
                                <polyline points="1 20 1 14 7 14"></polyline>
                                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
                            </svg>
                            <span id="fc-resync-label">Save Changes</span>
                        </button>
                        <button class="fc-btn-sm" id="fc-export-btn" disabled>Export Excel</button>
                        <div class="fc-more-wrap">
                            <button type="button" class="fc-btn-sm" id="fc-more-btn" aria-expanded="false" title="More options">More ▾</button>
                            <div class="fc-more-menu" id="fc-more-menu">
                                <button type="button" class="fc-btn-sm" id="fc-cols-toggle-btn" disabled>All Columns</button>
                                <button type="button" class="fc-btn-sm fc-btn-danger-solid" id="fc-clear-btn" disabled>Clear Ledger</button>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="fc-toolbar-row">
                    <div class="fc-filter-box">
                        <div class="fc-date-grid">
                            <div class="fc-date-field">
                                <label for="fc-date-from">From</label>
                                <input type="date" id="fc-date-from" class="fc-date-input">
                            </div>
                            <div class="fc-date-field">
                                <label for="fc-date-to">To</label>
                                <input type="date" id="fc-date-to" class="fc-date-input">
                            </div>
                        </div>
                        <div class="fc-search-group">
                            <div class="fc-search-pill">
                            <div class="custom-select-wrapper fc-search-dropdown has-value" id="fc-search-by-wrap">
                                <input type="hidden" id="fc-search-by" value="claim">
                                <div class="custom-select-trigger" title="Select field to search">
                                    <span class="trigger-text">Part Claim No</span>
                                    <svg class="arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
                                </div>
                                <div class="custom-options">
                                    <div class="custom-option selected" data-value="claim"><span class="opt-text">Part Claim No</span></div>
                                    <div class="custom-option" data-value="freight"><span class="opt-text">Freight Claim No</span></div>
                                    <div class="custom-option" data-value="pod"><span class="opt-text">POD / Consignment</span></div>
                                    <div class="custom-option" data-value="ro"><span class="opt-text">RO No</span></div>
                                    <div class="custom-option" data-value="part"><span class="opt-text">Part No / Desc</span></div>
                                    <div class="custom-option" data-value="all"><span class="opt-text">All Fields</span></div>
                                </div>
                            </div>
                            <div class="fc-search-input-wrap">
                                <svg style="position:absolute; left:12px; top:50%; transform:translateY(-50%); width:16px; height:16px; stroke:var(--text-muted); stroke-width:2; fill:none; z-index:5; pointer-events:none;" viewBox="0 0 24 24">
                                    <circle cx="11" cy="11" r="8"></circle>
                                    <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                                </svg>
                                <input type="text" id="fc-search" inputmode="numeric" class="fc-search-input" placeholder="Search Part Claim No...">
                                <button type="button" id="fc-kb-toggle" onclick="if(typeof toggleKeyboardMode==='function') toggleKeyboardMode('fc-search', this)"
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
                            <div class="fc-filter-actions">
                                <button type="button" class="btn" id="fc-clear-filters-btn">Clear</button>
                                <button type="button" class="btn primary" id="fc-search-apply-btn">Search</button>
                            </div>
                        </div>
                    </div>

                    <div class="fc-stats-row" id="fc-stats-row"></div>
                    <div class="fc-modify-bar" id="fc-modify-bar">
                        <button type="button" class="btn fc-modify-btn" id="fc-modify-btn">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><polyline points="17 21 17 13 7 13 7 21"></polyline><polyline points="7 3 7 8 15 8"></polyline></svg>
                            <span id="fc-modify-label">Save Changes</span>
                        </button>
                        <button type="button" class="btn fc-temp-btn" id="fc-temp-save-btn" style="display:none;">
                            Save Temporary Draft on Device
                        </button>
                    </div>
                </div>

                <div class="fc-table-wrap" id="fc-table-wrap"></div>

                <div class="fc-pagination" id="fc-pagination" style="display:flex;">
                    <button class="fc-btn-sm" id="fc-prev-btn" disabled>Prev</button>
                    <span id="fc-page-indicator" style="font-size:0.78rem; color:var(--text-muted); font-weight:700;">Page 1 / 1 · 50 / page</span>
                    <button class="fc-btn-sm" id="fc-next-btn" disabled>Next</button>
                </div>
            </div>
        `;

        bindEvents();
        if (typeof window.restoreSavedKeyboardModes === 'function') {
            window.restoreSavedKeyboardModes(container);
        }
    }

    function bindEvents() {
        const fileInput = document.getElementById('fc-file');
        const loadBtn = document.getElementById('fc-load-btn');
        const searchInput = document.getElementById('fc-search');
        const searchByWrap = document.getElementById('fc-search-by-wrap');
        const colsBtn = document.getElementById('fc-cols-toggle-btn');
        const resyncBtn = document.getElementById('fc-resync-btn');
        const exportBtn = document.getElementById('fc-export-btn');
        const clearBtn = document.getElementById('fc-clear-btn');
        const prevBtn = document.getElementById('fc-prev-btn');
        const nextBtn = document.getElementById('fc-next-btn');
        const searchApplyBtn = document.getElementById('fc-search-apply-btn');
        const clearFiltersBtn = document.getElementById('fc-clear-filters-btn');
        const dateFromEl = document.getElementById('fc-date-from');
        const dateToEl = document.getElementById('fc-date-to');

        if (fileInput) fileInput.addEventListener('change', handleFileChange);
        if (loadBtn) loadBtn.addEventListener('click', handleUploadAndMerge);
        const backBtn = document.getElementById('fc-back-btn');
        const modifyBtn = document.getElementById('fc-modify-btn');
        const tempSaveBtn = document.getElementById('fc-temp-save-btn');
        if (backBtn) backBtn.addEventListener('click', handleBackClick);
        if (modifyBtn) modifyBtn.addEventListener('click', () => commitPendingChanges());
        if (tempSaveBtn) {
            tempSaveBtn.addEventListener('click', async () => {
                const ok = await saveTempDraft();
                if (ok && typeof window.showToast === 'function') {
                    window.showToast('Saved temporary draft on this device.', 'warning', 3000);
                }
            });
        }
        if (!window._fcNetBound) {
            window._fcNetBound = true;
            window.addEventListener('online', updateModifyBarUI);
            window.addEventListener('offline', updateModifyBarUI);
        }
        const uploadCard = document.getElementById('fc-upload-card');
        const uploadToggleBtn = document.getElementById('fc-upload-toggle-btn');
        const uploadCancelBtn = document.getElementById('fc-upload-cancel-btn');
        const fcMoreBtn = document.getElementById('fc-more-btn');
        const fcMoreMenu = document.getElementById('fc-more-menu');
        if (fcMoreBtn && fcMoreMenu) {
            fcMoreBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                const open = fcMoreMenu.classList.toggle('open');
                fcMoreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
            });
            document.addEventListener('click', function () {
                fcMoreMenu.classList.remove('open');
                fcMoreBtn.setAttribute('aria-expanded', 'false');
            });
        }
        if (uploadToggleBtn && uploadCard) {
            uploadToggleBtn.addEventListener('click', function () {
                const isOpen = uploadCard.classList.toggle('open');
                this.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
            });
        }
        if (uploadCancelBtn && uploadCard && uploadToggleBtn) {
            uploadCancelBtn.addEventListener('click', function () {
                uploadCard.classList.remove('open');
                uploadToggleBtn.setAttribute('aria-expanded', 'false');
            });
        }
        if (searchApplyBtn) {
            searchApplyBtn.addEventListener('click', async function () {
                hasSearched = true;
                dateFrom = dateFromEl ? dateFromEl.value : '';
                dateTo = dateToEl ? dateToEl.value : '';
                dateFilterActive = !!(dateFrom || dateTo);
                searchQuery = searchInput ? searchInput.value.trim().toLowerCase() : '';
                currentPage = 1;
                const reqSeq = (window._fcSearchSeq = (window._fcSearchSeq || 0) + 1);
                const tableWrap = document.getElementById('fc-table-wrap');
                const isOnline = typeof navigator !== 'undefined' && navigator.onLine;
                if (tableWrap) {
                    const msg = isOnline ? 'Checking latest freight claims from cloud...' : 'Searching saved freight claims...';
                    tableWrap.innerHTML = `<div class="wa-table-loading"><span class="wa-table-spinner"></span><span>${msg}</span></div>`;
                }
                if (isOnline && window.CloudSyncModule && typeof window.CloudSyncModule.fetchRemoteLedgerPayload === 'function') {
                    try {
                        const remote = await window.CloudSyncModule.fetchRemoteLedgerPayload('freight_claims');
                        if (reqSeq !== window._fcSearchSeq) return;
                        const remotePayload = (remote && remote.payload && Array.isArray(remote.payload.claims))
                            ? remote.payload
                            : (remote && Array.isArray(remote.claims) ? remote : null);
                        const remoteMeta = (remote && remote.meta) ? remote.meta : null;
                        if (remotePayload) {
                            const remoteTs = Number((remoteMeta && remoteMeta.updatedAtMs) || remotePayload.updatedAtMs || remotePayload.updated_at_ms || 0);
                            const localTs = Number((ledgerState && (ledgerState.updatedAtMs || ledgerState.updated_at_ms)) || 0);
                            if (remoteTs === 0 || remoteTs > localTs || !Array.isArray(ledgerState.claims) || ledgerState.claims.length === 0) {
                                const partCol = remotePayload.partCol || detectPartColumn(remotePayload.columns || []);
                                ledgerState = {
                                    ...remotePayload,
                                    claims: remotePayload.claims.map(c => {
                                        const ck = c._claimKey || normalizeClaimKey((c.data && (c.data[remotePayload.claimCol] || c.data['Claim No'] || c.data['Claim Number'])) || c.claimNo || '');
                                        return {
                                            ...c,
                                            _claimKey: ck,
                                            _entryKey: c._entryKey || buildEntryKey(ck, c.data, partCol)
                                        };
                                    }),
                                    columns: Array.isArray(remotePayload.columns) ? remotePayload.columns : [],
                                    claimCol: remotePayload.claimCol || '',
                                    partCol,
                                    lastUpdated: remotePayload.lastUpdated || null,
                                    updatedAtMs: remoteTs > 0 ? remoteTs : (remotePayload.updatedAtMs || Date.now())
                                };
                                savedLedgerSnapshot = cloneObj(ledgerState);
                                if (typeof window.localforage !== 'undefined') {
                                    await window.localforage.setItem(STORAGE_KEY, ledgerState);
                                } else {
                                    localStorage.setItem(STORAGE_KEY, JSON.stringify(ledgerState));
                                }
                                if (typeof window.loadDashboardNotifications === 'function') {
                                    window.loadDashboardNotifications();
                                }
                            }
                        }
                    } catch (fetchErr) {
                        console.warn('FreightClaimsModule: Online search fetch failed, keeping local copy:', fetchErr);
                    }
                }
                if (reqSeq !== window._fcSearchSeq) return;
                renderLedger();
                if (typeof window.showToast === 'function' && getFilteredClaims().length === 0) {
                    window.showToast(
                        searchQuery ? `No freight claims found matching "${searchQuery}".` : 'No freight claims found in this date range.',
                        'warning',
                        3000
                    );
                }
            });
        }
        if (clearFiltersBtn) {
            clearFiltersBtn.addEventListener('click', function () {
                searchQuery = '';
                dateFilterActive = false;
                hasSearched = false;
                if (searchInput) searchInput.value = '';
                applyDefaultDateInputs();
                currentPage = 1;
                renderLedger();
            });
        }
        if (searchInput) {
            searchInput.addEventListener('input', function (e) {
                searchQuery = e.target.value.trim().toLowerCase();
                currentPage = 1;
                renderLedger();
            });
        }
        if (searchByWrap) {
            const placeholders = {
                claim: 'Search Part Claim No...',
                freight: 'Search Freight Claim No...',
                pod: 'Search POD / Consignment No...',
                ro: 'Search RO No...',
                part: 'Search Part No or Description...',
                all: 'Search across all fields...'
            };
            searchByWrap.querySelectorAll('.custom-option').forEach(opt => {
                opt.addEventListener('click', function () {
                    const val = this.getAttribute('data-value') || 'claim';
                    searchField = val;
                    if (searchInput) {
                        searchInput.placeholder = placeholders[searchField] || 'Search...';
                        setTimeout(() => searchInput.focus(), 0);
                    }
                    currentPage = 1;
                    renderLedger();
                });
            });
        }
        if (colsBtn) {
            colsBtn.addEventListener('click', function () {
                showAllColumns = !showAllColumns;
                this.classList.toggle('active', showAllColumns);
                this.textContent = showAllColumns ? 'Compact View' : 'All Columns';
                renderLedger();
            });
        }
        if (resyncBtn) {
            resyncBtn.addEventListener('click', () => {
                if (hasPendingChanges()) {
                    commitPendingChanges();
                } else {
                    resyncWithAudits();
                }
            });
        }
        if (exportBtn) exportBtn.addEventListener('click', exportLedgerToExcel);
        if (clearBtn) clearBtn.addEventListener('click', confirmClearLedger);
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
                    const uniqueGroupCount = new Set(filtered.map(c => c._claimKey)).size;
                    const maxPage = Math.ceil(uniqueGroupCount / PAGE_SIZE) || 1;
                    if (currentPage < maxPage) {
                        currentPage++;
                        renderLedger();
                    }
                });
            }

        // Auto-focus search on typing (matching Audit Workspace behavior)
        if (!window._fcKeydownBound) {
            window._fcKeydownBound = true;
            document.addEventListener('keydown', function (e) {
                const screenEl = document.getElementById('screen-freight-claims');
                if (!screenEl || !screenEl.classList.contains('active')) return;
                if (document.querySelector('.modal-backdrop.active, .dialog-backdrop.active, #app-dialog[style*="flex"]')) return;

                const tag = document.activeElement && document.activeElement.tagName;
                const searchEl = document.getElementById('fc-search');
                const isTypingInSearch = document.activeElement === searchEl;
                if (!isTypingInSearch && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')) return;

                if (e.key === 'ArrowLeft' && !isTypingInSearch) {
                    e.preventDefault();
                    if (currentPage > 1) { currentPage--; renderLedger(); }
                    return;
                }
                if (e.key === 'ArrowRight' && !isTypingInSearch) {
                    e.preventDefault();
                    const uniqueGroupCount = new Set(getFilteredClaims().map(c => c._claimKey)).size;
                    const maxPage = Math.ceil(uniqueGroupCount / PAGE_SIZE) || 1;
                    if (currentPage < maxPage) { currentPage++; renderLedger(); }
                    return;
                }
                if (!isTypingInSearch && searchEl) {
                    if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
                        e.preventDefault();
                        searchEl.focus();
                        searchEl.value += e.key;
                        searchQuery = searchEl.value.trim().toLowerCase();
                        currentPage = 1;
                        renderLedger();
                    } else if (e.key === 'Backspace') {
                        e.preventDefault();
                        searchEl.focus();
                    }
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

                // Always pull latest online freight ledger first so comparison is against true live records
                if (typeof navigator !== 'undefined' && navigator.onLine && window.CloudSyncModule && typeof window.CloudSyncModule.fetchRemoteLedgerPayload === 'function') {
                    try {
                        const remote = await window.CloudSyncModule.fetchRemoteLedgerPayload('freight_claims');
                        if (remote && remote.payload && Array.isArray(remote.payload.claims)) {
                            ledgerState = remote.payload;
                        } else if (remote && Array.isArray(remote.claims)) {
                            ledgerState = remote;
                        }
                    } catch (fetchErr) {
                        console.warn('FreightClaimsModule: Online fetch before import failed, using local copy:', fetchErr);
                    }
                }
                if (!savedLedgerSnapshot) {
                    savedLedgerSnapshot = cloneObj(ledgerState);
                }
                const summary = mergeRowsIntoLedger(jsonData, file.name, { trackDelta: true });
                clearSelectedFile();
                hasSearched = true;
                currentPage = 1;
                renderLedger();

                if (typeof window.showLoader === 'function') window.showLoader(false);

                const parts = [];
                if (summary.added > 0) parts.push(`+${summary.added} new row(s)`);
                if (summary.updated > 0) parts.push(`~${summary.updated} updated row(s)`);
                if (parts.length > 0) {
                    const rb = document.getElementById('fc-resync-btn');
                    const rl = document.getElementById('fc-resync-label');
                    if (rb) rb.disabled = false;
                    if (rl) rl.textContent = `Save Changes (${summary.added + summary.updated})`;
                    if (typeof window.showToast === 'function') {
                        window.showToast(`Staged ${parts.join(', ')}. Tap Save Changes to update ledger & audits.${summary.duplicates > 0 ? ` (${summary.duplicates} unchanged)` : ''}`, 'info', 4500);
                    }
                } else {
                    const noChangeMsg = `All imported freight claims already match the existing table (${summary.duplicates} unchanged).`;
                    if (typeof window.showSaveResultDialog === 'function') {
                        window.showSaveResultDialog('info', 'No Changes Found', noChangeMsg);
                    } else if (typeof window.showAppAlert === 'function') {
                        window.showAppAlert(noChangeMsg);
                    }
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
    function findMatchingKeys(data, patterns) {
        if (!data) return [];
        return Object.keys(data).filter(k => {
            const nk = k.toLowerCase().replace(/[\s_.\-/]/g, '');
            return patterns.some(p => nk.includes(p));
        });
    }

    function parseRowIsoDate(raw) {
        if (!raw) return '';
        const s = String(raw).trim();
        let m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
        if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
        m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
        if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
        const d = new Date(s);
        if (!isNaN(d.getTime())) {
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        }
        return '';
    }

    function getFilteredClaims() {
        return ledgerState.claims.filter(entry => {
            const d = entry.data || {};
            if (dateFilterActive && (dateFrom || dateTo)) {
                const rawDt = d['Claim Date'] || d['Freight Date'] || d['Consignment Date'] || '';
                const iso = parseRowIsoDate(rawDt);
                if (iso) {
                    if (dateFrom && iso < dateFrom) return false;
                    if (dateTo && iso > dateTo) return false;
                }
            }
            if (!searchQuery) return true;
            if (searchField === 'claim') {
                return entry._claimKey.toLowerCase().includes(searchQuery);
            }
            if (searchField === 'freight') {
                const keys = findMatchingKeys(d, ['freightclaim']);
                return keys.some(k => String(d[k] || '').toLowerCase().includes(searchQuery));
            }
            if (searchField === 'pod') {
                const keys = findMatchingKeys(d, ['pod', 'consignment']);
                return keys.some(k => String(d[k] || '').toLowerCase().includes(searchQuery));
            }
            if (searchField === 'ro') {
                const keys = findMatchingKeys(d, ['rono', 'repairorder']);
                return keys.some(k => String(d[k] || '').toLowerCase().includes(searchQuery));
            }
            if (searchField === 'part') {
                const keys = findMatchingKeys(d, ['partno', 'partnumber', 'partdesc', 'causalpart']);
                return keys.some(k => String(d[k] || '').toLowerCase().includes(searchQuery));
            }
            if (entry._claimKey.toLowerCase().includes(searchQuery)) return true;
            for (const val of Object.values(d)) {
                if (String(val).toLowerCase().includes(searchQuery)) return true;
            }
            return false;
        });
    }

    function updateModifyBarUI() {
        const bar = document.getElementById('fc-modify-bar');
        const label = document.getElementById('fc-modify-label');
        const tempBtn = document.getElementById('fc-temp-save-btn');
        if (!bar) return;
        const count = getPendingCount();
        const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
        if (count > 0) {
            bar.classList.add('visible');
            if (label) {
                const a = pendingDelta.added.length;
                const u = pendingDelta.updated.length;
                const detail = [a ? `+${a} new` : '', u ? `~${u} upd` : ''].filter(Boolean).join(', ');
                label.textContent = `Modify (${detail || count})`;
            }
            if (tempBtn) tempBtn.style.display = isOnline ? 'none' : 'inline-flex';
        } else {
            bar.classList.remove('visible');
            if (tempBtn) tempBtn.style.display = 'none';
        }
    }

    async function discardPendingChanges() {
        if (savedLedgerSnapshot) {
            ledgerState = cloneObj(savedLedgerSnapshot);
        }
        savedLedgerSnapshot = null;
        pendingDelta = createEmptyDelta();
        lastUploadSummary = null;
        await clearTempDraft();
        renderLedger();
    }

    async function commitPendingChanges(onSuccess) {
        if (!hasPendingChanges()) {
            if (typeof onSuccess === 'function') onSuccess();
            return true;
        }
        const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
        if (!isOnline) {
            showUnsavedDialog({ offlineOnly: true, onSuccess });
            return false;
        }
        const modifyBtn = document.getElementById('fc-modify-btn');
        if (modifyBtn) modifyBtn.disabled = true;
        if (typeof window.showLoader === 'function') window.showLoader(true);
        try {
            let baseState = savedLedgerSnapshot ? cloneObj(savedLedgerSnapshot) : cloneObj(ledgerState);
            let mergedInfo = null;
            const cs = window.CloudSyncModule;
            if (cs && typeof cs.fetchRemoteLedgerPayload === 'function') {
                try {
                    const remote = await cs.fetchRemoteLedgerPayload('freight_claims');
                    if (remote && remote.payload && Array.isArray(remote.payload.claims)) {
                        baseState = remote.payload;
                    }
                } catch (fetchErr) {
                    console.warn('FreightClaimsModule: Remote fetch failed before merge:', fetchErr);
                }
            }
            mergedInfo = applyDeltaToState(baseState, pendingDelta);
            ledgerState = mergedInfo.merged;

            if (typeof window.localforage !== 'undefined') {
                await window.localforage.setItem(STORAGE_KEY, ledgerState);
            } else {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(ledgerState));
            }
            if (typeof window.loadDashboardNotifications === 'function') {
                window.loadDashboardNotifications();
            }

            if (cs && typeof cs.commitLedgerPayload === 'function') {
                const res = await cs.commitLedgerPayload('freight_claims', ledgerState, ledgerState.claims.length);
                if (!res || !res.ok) {
                    if (res && res.offline) {
                        if (typeof window.showLoader === 'function') window.showLoader(false);
                        if (modifyBtn) modifyBtn.disabled = false;
                        showUnsavedDialog({ offlineOnly: true, onSuccess });
                        return false;
                    }
                    throw new Error((res && res.error) || 'Failed to save changes.');
                }
            }

            const aCount = pendingDelta.added.length;
            const uCount = pendingDelta.updated.length;
            savedLedgerSnapshot = null;
            pendingDelta = createEmptyDelta();
            await clearTempDraft();
            const syncRes = await resyncWithAudits({ silent: true });
            const rl = document.getElementById('fc-resync-label');
            if (rl) rl.textContent = 'Save Changes';
            renderLedger();
            if (typeof window.showLoader === 'function') window.showLoader(false);
            const parts = [];
            if (aCount > 0) parts.push(`+${aCount} new`);
            if (uCount > 0) parts.push(`~${uCount} updated`);
            const auditNote = (syncRes && syncRes.claimsUpdatedInAudits > 0)
                ? ` Also synced ${syncRes.claimsUpdatedInAudits} claim(s) across ${syncRes.auditsUpdated} audit(s) as Clean / HMIL.`
                : '';
            const okMsg = `Freight changes saved (${parts.join(', ')}).${auditNote}`;
            if (typeof window.showSaveResultDialog === 'function') {
                window.showSaveResultDialog('success', 'Freight Claims Saved', okMsg);
            } else if (typeof window.showToast === 'function') {
                window.showToast(okMsg, 'success', 4000);
            }
            if (typeof onSuccess === 'function') onSuccess();
            return true;
        } catch (err) {
            if (typeof window.showLoader === 'function') window.showLoader(false);
            if (typeof window.showAppAlert === 'function') {
                window.showAppAlert(err.message || 'Failed to save changes.');
            } else {
                alert(err.message || 'Failed to save changes.');
            }
            return false;
        } finally {
            if (modifyBtn) modifyBtn.disabled = false;
        }
    }

    function showUnsavedDialog(opts) {
        const offlineOnly = !!(opts && opts.offlineOnly);
        const onLeave = (opts && typeof opts.onSuccess === 'function') ? opts.onSuccess : () => {
            if (typeof window.showScreen === 'function') window.showScreen('screen-menu');
        };
        const existing = document.getElementById('fc-unsaved-modal');
        if (existing) existing.remove();
        const a = pendingDelta.added.length;
        const u = pendingDelta.updated.length;
        const total = a + u;
        const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
        const showModify = isOnline && !offlineOnly;
        const showTemp = !isOnline || offlineOnly;

        const modal = document.createElement('div');
        modal.id = 'fc-unsaved-modal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:10060;background:rgba(15,23,42,0.58);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;';
        modal.innerHTML = `
            <div style="background:var(--surface,#fff);color:var(--text-main,#0f172a);border:1px solid var(--border,#e2e8f0);border-radius:20px;padding:20px;width:100%;max-width:360px;box-shadow:0 24px 48px rgba(0,0,0,0.28);">
                <div style="font-size:1.02rem;font-weight:800;margin-bottom:6px;">Unsaved Freight Changes (${total})</div>
                <p style="font-size:0.84rem;color:var(--text-muted,#64748b);line-height:1.45;margin:0 0 16px;">
                    You have <b>${total}</b> pending change${total === 1 ? '' : 's'} (${[a ? `+${a} new` : '', u ? `~${u} updated` : ''].filter(Boolean).join(', ')}) not yet updated on server.
                </p>
                <div style="display:flex;flex-direction:column;gap:8px;">
                    ${showModify ? `<button type="button" id="fc-exit-modify" class="btn primary" style="margin:0;width:100%;background:#10b981;border-color:#10b981;color:#fff;border-radius:9999px;">Save Changes &amp; Exit</button>` : ''}
                    ${showTemp ? `<button type="button" id="fc-exit-temp" class="btn" style="margin:0;width:100%;color:#b45309;border-color:rgba(245,158,11,0.5);border-radius:9999px;font-weight:700;">Save Temporary Draft on Device</button>` : ''}
                    <button type="button" id="fc-exit-discard" class="btn danger" style="margin:0;width:100%;border-radius:9999px;">Discard Changes (${total})</button>
                    <button type="button" id="fc-exit-cancel" class="btn" style="margin:0;width:100%;border-radius:9999px;">Stay Here</button>
                </div>
            </div>`;
        document.body.appendChild(modal);

        const modBtn = document.getElementById('fc-exit-modify');
        if (modBtn) modBtn.onclick = () => { modal.remove(); commitPendingChanges(onLeave); };
        const tmpBtn = document.getElementById('fc-exit-temp');
        if (tmpBtn) tmpBtn.onclick = async () => {
            modal.remove();
            const ok = await saveTempDraft();
            if (ok && typeof window.showToast === 'function') {
                window.showToast('Saved temporary draft on this device.', 'warning', 3000);
            }
            onLeave();
        };
        document.getElementById('fc-exit-discard').onclick = () => {
            modal.remove();
            const doDiscard = async () => {
                await discardPendingChanges();
                onLeave();
            };
            if (typeof window.showAppConfirm === 'function') {
                window.showAppConfirm(`Discard all ${total} unsaved freight change${total === 1 ? '' : 's'}?\n\nThey will be lost forever.`, doDiscard);
            } else if (confirm(`Discard all ${total} unsaved freight changes?`)) {
                doDiscard();
            }
        };
        document.getElementById('fc-exit-cancel').onclick = () => modal.remove();
    }

    function handleBackClick() {
        if (!hasPendingChanges()) {
            if (typeof window.showScreen === 'function') window.showScreen('screen-menu');
            return;
        }
        showUnsavedDialog({});
    }

    function renderLedger() {
        const badgeEl = document.getElementById('fc-total-badge');
        const statsEl = document.getElementById('fc-stats-row');
        const tableWrap = document.getElementById('fc-table-wrap');
        const resyncBtn = document.getElementById('fc-resync-btn');
        const colsBtn = document.getElementById('fc-cols-toggle-btn');
        const exportBtn = document.getElementById('fc-export-btn');
        const clearBtn = document.getElementById('fc-clear-btn');
        const pagEl = document.getElementById('fc-pagination');
        const pageInd = document.getElementById('fc-page-indicator');
        const prevBtn = document.getElementById('fc-prev-btn');
        const nextBtn = document.getElementById('fc-next-btn');

        if (!hasSearched) {
            if (badgeEl) badgeEl.textContent = 'Ready to Search';
            if (resyncBtn) resyncBtn.disabled = true;
            const rl = document.getElementById('fc-resync-label');
            if (rl && getPendingCount() === 0) rl.textContent = 'Save Changes';
            if (colsBtn) colsBtn.disabled = true;
            if (exportBtn) exportBtn.disabled = true;
            if (clearBtn) clearBtn.disabled = true;
            if (statsEl) {
                statsEl.innerHTML = [
                    '<div class="fc-stat-pill">Unique: <b>—</b></div>',
                    '<div class="fc-stat-pill">Parts: <b>—</b></div>',
                    '<div class="fc-stat-pill">Freight: <b>—</b></div>'
                ].join('');
            }
            updateModifyBarUI();
            if (pagEl) {
                pagEl.style.display = 'flex';
                if (pageInd) pageInd.textContent = 'Page 1 / 1 · 50 / page';
                if (prevBtn) prevBtn.disabled = true;
                if (nextBtn) nextBtn.disabled = true;
            }
            if (tableWrap) {
                tableWrap.innerHTML = `<table class="fc-table"><thead><tr><th>Claim No</th><th>Freight Claim No</th><th>Stage</th><th>POD / Consignment</th><th>Part No</th><th>Part Description</th><th>Audits</th></tr></thead><tbody><tr><td colspan="7" class="wa-table-empty-cell"><div class="wa-table-empty-inner">Choose a date range above and tap <b>Search</b> to view freight claims.</div></td></tr></tbody></table>`;
            }
            return;
        }

        const total = ledgerState.claims.length;
        const claimCounts = {};
        const freightSet = new Set();
        ledgerState.claims.forEach(c => {
            claimCounts[c._claimKey] = (claimCounts[c._claimKey] || 0) + 1;
            const fcNo = c.data && c.data['Freight Claim No'];
            if (fcNo) freightSet.add(String(fcNo).trim());
        });
        const uniqueClaims = Object.keys(claimCounts).length;

        if (badgeEl) badgeEl.textContent = `${uniqueClaims} Claim${uniqueClaims === 1 ? '' : 's'} · ${total} Part${total === 1 ? '' : 's'}`;
        const pendingCount = getPendingCount();
        if (resyncBtn) resyncBtn.disabled = pendingCount === 0;
        const rl = document.getElementById('fc-resync-label');
        if (rl) rl.textContent = pendingCount > 0 ? `Save Changes (${pendingCount})` : 'Save Changes';
        if (colsBtn) colsBtn.disabled = total === 0;
        if (exportBtn) exportBtn.disabled = total === 0;
        if (clearBtn) clearBtn.disabled = total === 0;

        if (statsEl) {
            const pills = [
                `<div class="fc-stat-pill">Unique: <b>${uniqueClaims}</b></div>`,
                `<div class="fc-stat-pill">Parts: <b>${total}</b></div>`,
                `<div class="fc-stat-pill">Freight: <b>${freightSet.size}</b></div>`
            ];
            statsEl.innerHTML = pills.join('');
        }
        updateModifyBarUI();

        if (!tableWrap) return;

        if (total === 0) {
            tableWrap.innerHTML = `<table class="fc-table"><thead><tr><th>Claim No</th><th>Freight Claim No</th><th>Stage</th><th>POD / Consignment</th><th>Part No</th><th>Part Description</th><th>Audits</th></tr></thead><tbody><tr><td colspan="7" style="text-align:center; padding:26px 14px; color:var(--danger, #ef4444); font-weight:700; font-size:0.84rem;">No freight claim entries yet. Upload an Excel file above to populate the Suspense (P) ledger.</td></tr></tbody></table>`;
            if (pagEl) {
                pagEl.style.display = 'flex';
                if (pageInd) pageInd.textContent = 'Page 1 / 1 · 50 / page';
                if (prevBtn) prevBtn.disabled = true;
                if (nextBtn) nextBtn.disabled = true;
            }
            return;
        }

        const filtered = getFilteredClaims();
        if (filtered.length === 0) {
            const msg = searchQuery
                ? `Not Found in Freight Ledger — No sent parts match "${escapeHtml(searchQuery)}".`
                : 'No freight claims found for the selected date range.';
            tableWrap.innerHTML = `<table class="fc-table"><thead><tr><th>Claim No</th><th>Freight Claim No</th><th>Stage</th><th>POD / Consignment</th><th>Part No</th><th>Part Description</th><th>Audits</th></tr></thead><tbody><tr><td colspan="7" style="text-align:center; padding:26px 14px; color:var(--danger, #ef4444); font-weight:700; font-size:0.84rem;">${msg}</td></tr></tbody></table>`;
            if (pagEl) {
                pagEl.style.display = 'flex';
                if (pageInd) pageInd.textContent = 'Page 1 / 1 · 50 / page';
                if (prevBtn) prevBtn.disabled = true;
                if (nextBtn) nextBtn.disabled = true;
            }
            return;
        }

        // Group filtered rows by Claim No so multi-part claims can collapse/expand
        const groupMap = new Map();
        filtered.forEach(entry => {
            if (!groupMap.has(entry._claimKey)) groupMap.set(entry._claimKey, []);
            groupMap.get(entry._claimKey).push(entry);
        });
        const groups = Array.from(groupMap.entries()).map(([claimKey, entries]) => ({ claimKey, entries }));

        const maxPage = Math.ceil(groups.length / PAGE_SIZE) || 1;
        if (currentPage > maxPage) currentPage = maxPage;
        const startIdx = (currentPage - 1) * PAGE_SIZE;
        const pageGroups = groups.slice(startIdx, startIdx + PAGE_SIZE);

        const cols = getOrderedVisibleColumns();
        const claimCol = ledgerState.claimCol;
        const partCol = ledgerState.partCol || 'Part No';

        let html = `<div id="fc-bulk-del-bar" style="display:none;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;margin-bottom:8px;border-radius:10px;border:1px solid rgba(220,38,38,0.3);background:rgba(220,38,38,0.08);font-size:0.78rem;font-weight:700;">
            <span id="fc-bulk-del-count">0 selected</span>
            <span style="display:flex;gap:6px;">
                <button type="button" class="btn" id="fc-bulk-del-clear" style="width:auto;margin:0;padding:4px 10px;font-size:0.72rem;">Clear</button>
                <button type="button" class="btn" id="fc-bulk-del-btn" style="width:auto;margin:0;padding:4px 10px;font-size:0.72rem;background:#dc2626;color:#fff;border-color:#dc2626;">Delete Selected</button>
            </span>
        </div>`;
        html += `<table class="fc-table"><thead><tr><th style="width:42px;min-width:42px;padding:6px 4px;text-align:center;"><input type="checkbox" id="fc-select-all-page" title="Select all on page"></th><th>#</th>`;
        for (const col of cols) {
            html += `<th>${escapeHtml(col)}</th>`;
        }
        html += `<th></th></tr></thead><tbody>`;

        pageGroups.forEach((grp, i) => {
            const rowNum = startIdx + i + 1;
            const entries = grp.entries;
            const totalPartsForClaim = claimCounts[grp.claimKey] || entries.length;

            if (entries.length === 1) {
                const entry = entries[0];
                html += `<tr><td style="width:42px;min-width:42px;padding:6px 4px;text-align:center;"><input type="checkbox" class="fc-claim-chk" data-claim-key="${escapeHtml(grp.claimKey)}" title="Select claim"></td><td>${rowNum}</td>`;
                for (const col of cols) {
                    const val = entry.data && entry.data[col] !== undefined ? entry.data[col] : '';
                    const safeVal = escapeHtml(val);
                    if (col === claimCol) {
                        const tag = totalPartsForClaim > 1 ? `<span class="fc-multipart-tag">${totalPartsForClaim} parts</span>` : '';
                        html += `<td class="fc-claim-cell" title="${safeVal}">${safeVal}${tag}</td>`;
                    } else {
                        html += `<td title="${safeVal}">${safeVal}</td>`;
                    }
                }
                html += `<td><button class="fc-del-row-btn" data-entry-key="${escapeHtml(entry._entryKey || entry._claimKey)}" data-claim-key="${escapeHtml(entry._claimKey)}" title="Remove entry">&#10005;</button></td>`;
                html += `</tr>`;
                return;
            }

            // Multi-part claim group (collapsed by default)
            const isExpanded = expandedClaims.has(grp.claimKey);
            const first = entries[0];
            html += `<tr class="fc-group-row${isExpanded ? ' expanded' : ''}" data-group-claim="${escapeHtml(grp.claimKey)}" title="Click to ${isExpanded ? 'collapse' : 'expand'} ${entries.length} parts">`;
            html += `<td style="width:42px;min-width:42px;padding:6px 4px;text-align:center;"><input type="checkbox" class="fc-claim-chk" data-claim-key="${escapeHtml(grp.claimKey)}" title="Select claim"></td><td>${rowNum}</td>`;
            for (const col of cols) {
                if (col === claimCol) {
                    const safeVal = escapeHtml(first.data && first.data[col] !== undefined ? first.data[col] : grp.claimKey);
                    html += `<td class="fc-claim-cell" title="${safeVal}"><span class="fc-expand-icon">&#9654;</span>${safeVal}<span class="fc-multipart-tag">${entries.length} parts</span></td>`;
                } else if (col === partCol) {
                    const firstPart = escapeHtml((first.data && first.data[col]) || '');
                    html += `<td title="${firstPart} (+${entries.length - 1} more)">${firstPart} <span class="fc-summary-hint">(+${entries.length - 1} more)</span></td>`;
                } else if (col === 'Part Description') {
                    const allDescs = entries.map(e => (e.data && e.data[col]) || '').filter(Boolean).join(', ');
                    const safeDescs = escapeHtml(allDescs);
                    html += `<td title="${safeDescs}">${escapeHtml((first.data && first.data[col]) || '')} <span class="fc-summary-hint">(+${entries.length - 1})</span></td>`;
                } else {
                    const val = first.data && first.data[col] !== undefined ? first.data[col] : '';
                    const safeVal = escapeHtml(val);
                    html += `<td title="${safeVal}">${safeVal}</td>`;
                }
            }
            html += `<td><button class="fc-del-group-btn" data-claim-key="${escapeHtml(grp.claimKey)}" title="Remove all ${entries.length} parts of this claim">&#10005;</button></td></tr>`;

            if (isExpanded) {
                entries.forEach((entry, subIdx) => {
                    html += `<tr class="fc-child-row"><td>${rowNum}.${subIdx + 1}</td>`;
                    for (const col of cols) {
                        const val = entry.data && entry.data[col] !== undefined ? entry.data[col] : '';
                        const safeVal = escapeHtml(val);
                        if (col === claimCol) {
                            html += `<td class="fc-claim-cell" style="opacity:0.75; padding-left:28px;" title="${safeVal}">&#8627; ${safeVal}</td>`;
                        } else {
                            html += `<td title="${safeVal}">${safeVal}</td>`;
                        }
                    }
                    html += `<td><button class="fc-del-row-btn" data-entry-key="${escapeHtml(entry._entryKey || entry._claimKey)}" data-claim-key="${escapeHtml(entry._claimKey)}" title="Remove part entry">&#10005;</button></td>`;
                    html += `</tr>`;
                });
            }
        });

        html += `</tbody></table>`;
        tableWrap.innerHTML = html;

        tableWrap.querySelectorAll('.fc-group-row').forEach(tr => {
            tr.addEventListener('click', function () {
                const key = this.getAttribute('data-group-claim');
                if (!key) return;
                if (expandedClaims.has(key)) expandedClaims.delete(key);
                else expandedClaims.add(key);
                renderLedger();
            });
        });

        tableWrap.querySelectorAll('.fc-del-row-btn').forEach(btn => {
            btn.addEventListener('click', function (e) {
                e.stopPropagation();
                const entryKey = this.getAttribute('data-entry-key');
                const claimKey = this.getAttribute('data-claim-key');
                removeEntryByKey(entryKey, claimKey);
            });
        });

        tableWrap.querySelectorAll('.fc-del-group-btn').forEach(btn => {
            btn.addEventListener('click', function (e) {
                e.stopPropagation();
                const claimKey = this.getAttribute('data-claim-key');
                removeMultipleClaims([claimKey]);
            });
        });

        // Bulk multi-claim selection bar
        const bulkBar = tableWrap.querySelector('#fc-bulk-del-bar');
        const bulkCount = tableWrap.querySelector('#fc-bulk-del-count');
        const bulkBtn = tableWrap.querySelector('#fc-bulk-del-btn');
        const bulkClear = tableWrap.querySelector('#fc-bulk-del-clear');
        const selectAll = tableWrap.querySelector('#fc-select-all-page');
        const chks = Array.from(tableWrap.querySelectorAll('.fc-claim-chk'));
        const updateBulkUI = () => {
            const chosen = chks.filter(c => c.checked).map(c => c.getAttribute('data-claim-key')).filter(Boolean);
            if (bulkBar) bulkBar.style.display = chosen.length ? 'flex' : 'none';
            if (bulkCount) bulkCount.textContent = `${chosen.length} claim(s) selected`;
            if (selectAll) selectAll.checked = chks.length > 0 && chosen.length === chks.length;
        };
        chks.forEach(c => {
            c.addEventListener('click', e => e.stopPropagation());
            c.addEventListener('change', updateBulkUI);
        });
        if (selectAll) {
            selectAll.addEventListener('change', () => {
                chks.forEach(c => { c.checked = selectAll.checked; });
                updateBulkUI();
            });
        }
        if (bulkClear) {
            bulkClear.addEventListener('click', () => {
                chks.forEach(c => { c.checked = false; });
                updateBulkUI();
            });
        }
        if (bulkBtn) {
            bulkBtn.addEventListener('click', () => {
                const chosen = chks.filter(c => c.checked).map(c => c.getAttribute('data-claim-key')).filter(Boolean);
                if (chosen.length) removeMultipleClaims(chosen);
            });
        }

        if (pagEl) {
            pagEl.style.display = 'flex';
            if (pageInd) pageInd.textContent = `Page ${currentPage} / ${maxPage} (${groups.length} claims · ${filtered.length} parts · ${PAGE_SIZE}/page)`;
            if (prevBtn) prevBtn.disabled = currentPage <= 1;
            if (nextBtn) nextBtn.disabled = currentPage >= maxPage;
        }
    }

    function requireMasterPin(onVerified) {
        if (typeof window.verifyPasswordFlow === 'function') {
            window.verifyPasswordFlow(onVerified);
        } else if (typeof window.showAppAlert === 'function') {
            window.showAppAlert('Master PIN verification service is unavailable.');
        }
    }

    async function syncFreightDeleteToServer() {
        await saveLedgerToStorage();
        if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
        if (!window.CloudSyncModule) return false;
        if (ledgerState.claims.length === 0 && typeof window.CloudSyncModule.deleteLedger === 'function') {
            return await window.CloudSyncModule.deleteLedger('freight_claims');
        }
        if (typeof window.CloudSyncModule.commitLedgerPayload === 'function') {
            const res = await window.CloudSyncModule.commitLedgerPayload('freight_claims', ledgerState, ledgerState.claims.length);
            return !!(res && res.ok);
        }
        return false;
    }

    async function removeEntryByKey(entryKey, claimKey) {
        const doDelete = async () => {
            ledgerState.claims = ledgerState.claims.filter(c => (c._entryKey || c._claimKey) !== entryKey);
            const synced = await syncFreightDeleteToServer();
            renderLedger();
            if (typeof window.showToast === 'function') {
                window.showToast(
                    synced ? `Removed entry for ${claimKey} from ledger.` : `Removed entry for ${claimKey} locally.`,
                    'info',
                    2500
                );
            }
        };

        const proceedWithPin = () => requireMasterPin(doDelete);

        if (typeof window.showAppConfirm === 'function') {
            window.showAppConfirm(`Remove this part entry for claim "${claimKey}" from the Freight Claims Ledger?`, proceedWithPin);
        } else if (confirm(`Remove this part entry for claim "${claimKey}" from the Freight Claims Ledger?`)) {
            proceedWithPin();
        }
    }

    async function removeMultipleClaims(claimKeys) {
        const uniqueKeys = Array.from(new Set((claimKeys || []).filter(Boolean)));
        if (!uniqueKeys.length) return;
        const keySet = new Set(uniqueKeys);
        const doDelete = async () => {
            const before = ledgerState.claims.length;
            ledgerState.claims = ledgerState.claims.filter(c => !keySet.has(c._claimKey));
            const removedCount = before - ledgerState.claims.length;
            const synced = await syncFreightDeleteToServer();
            renderLedger();
            if (typeof window.showToast === 'function') {
                window.showToast(
                    synced
                        ? `Deleted ${uniqueKeys.length} claim(s) (${removedCount} part row(s)) from ledger.`
                        : `Deleted ${uniqueKeys.length} claim(s) locally.`,
                    'info',
                    3000
                );
            }
        };

        const proceedWithPin = () => requireMasterPin(doDelete);
        const msg = uniqueKeys.length === 1
            ? `Delete claim "${uniqueKeys[0]}" (all parts) from the Freight Claims Ledger?`
            : `Delete ${uniqueKeys.length} selected claims from the Freight Claims Ledger?`;

        if (typeof window.showAppConfirm === 'function') {
            window.showAppConfirm(msg, proceedWithPin);
        } else if (confirm(msg)) {
            proceedWithPin();
        }
    }

    function confirmClearLedger() {
        const doClear = async () => {
            ledgerState = { claims: [], columns: [], claimCol: '', partCol: '', lastUpdated: null };
            lastUploadSummary = null;
            searchQuery = '';
            currentPage = 1;
            const searchEl = document.getElementById('fc-search');
            if (searchEl) searchEl.value = '';
            try {
                if (typeof window.localforage !== 'undefined') {
                    await window.localforage.setItem(STORAGE_KEY, ledgerState);
                } else {
                    localStorage.removeItem(STORAGE_KEY);
                }
                if (typeof window.loadDashboardNotifications === 'function') {
                    window.loadDashboardNotifications();
                }
            } catch (_) {}
            let deletedCloud = false;
            if (window.CloudSyncModule && typeof window.CloudSyncModule.deleteLedger === 'function') {
                deletedCloud = await window.CloudSyncModule.deleteLedger('freight_claims');
            }
            renderLedger();
            if (typeof window.showToast === 'function') {
                window.showToast(
                    deletedCloud ? 'Freight Claims Ledger cleared locally and online.' : 'Freight Claims Ledger cleared locally.',
                    'info',
                    3000
                );
            }
        };

        const proceedWithPin = () => requireMasterPin(doClear);

        if (typeof window.showAppConfirm === 'function') {
            window.showAppConfirm('Clear all entries from the Freight Claims Ledger? This cannot be undone.', proceedWithPin);
        } else if (confirm('Clear all entries from the Freight Claims Ledger? This cannot be undone.')) {
            proceedWithPin();
        }
    }

    function exportLedgerToExcel() {
        if (!ledgerState.claims.length) return;
        const uniqueCount = new Set(ledgerState.claims.map(c => c._claimKey)).size;
        const doExport = () => {
            _performExportLedgerToExcel();
        };
        if (typeof window.showAppConfirm === 'function') {
            window.showAppConfirm(`Export Freight Claims Ledger (${uniqueCount} claims, ${ledgerState.claims.length} part rows) to Excel?`, doExport);
        } else if (confirm(`Export Freight Claims Ledger (${uniqueCount} claims, ${ledgerState.claims.length} part rows) to Excel?`)) {
            doExport();
        }
    }

    function _performExportLedgerToExcel() {
        if (!ledgerState.claims.length) return;

        const allCols = [...ledgerState.columns, 'Added On', 'Source File'];
        const textColPatterns = ['claim', 'partno', 'pod', 'consignment', 'invoice', 'transporter', 'sac', 'irn', 'rono', 'ro'];
        const isTextCol = col => {
            const n = col.toLowerCase().replace(/[\s_.\-/]/g, '');
            return textColPatterns.some(p => n.includes(p)) && !n.includes('date') && !n.includes('amount') && !n.includes('status');
        };

        // Columns that belong to the Freight Claim batch (eligible for rowspan grouping)
        const freightBatchCols = new Set([
            'Freight Claim No', 'Freight Date', 'Freight Claim Status', 'Stage', 'Send To',
            'Transporter No', 'POD / Consignment No', 'Consignment Date', 'Package Count',
            'By Hand', 'Freight Amount', 'Freight Approval Amount', 'Invoice No', 'Invoice Date',
            'SAC Code', 'Tax Rate', 'Tax Amount', 'CGST Amount', 'SGST Amount', 'IGST Amount',
            'IRN No', 'Remarks'
        ]);

        // Build flat row objects
        const flatRows = ledgerState.claims.map(entry => {
            const out = {};
            for (const col of ledgerState.columns) {
                out[col] = entry.data && entry.data[col] !== undefined ? String(entry.data[col]) : '';
            }
            out['Added On'] = entry._addedAt || '';
            out['Source File'] = entry._sourceFile || '';
            return out;
        });

        // Compute optimal column widths in px
        const colWidths = allCols.map(col => {
            let maxLen = col.length;
            for (const r of flatRows) {
                const len = (r[col] || '').length;
                if (len > maxLen) maxLen = len;
            }
            return Math.min(Math.max(maxLen * 8 + 26, 95), 420);
        });

        const colgroupHtml = '<colgroup>' + colWidths.map(w => `<col width="${w}" style="width:${w}px;mso-width-source:userset;">`).join('') + '</colgroup>';

        const uniqueClaimsCount = new Set(ledgerState.claims.map(c => c._claimKey)).size;
        const summaryRow = `<tr><td class="dr" colspan="2">Freight Claims Ledger</td><td class="dr" colspan="${Math.max(allCols.length - 2, 1)}" style="text-align:left;">Exported: ${escapeHtml(new Date().toLocaleString())} &nbsp;|&nbsp; ${uniqueClaimsCount} Unique Claims &nbsp;|&nbsp; ${flatRows.length} Part Rows</td></tr>`;
        const headerRow = '<tr>' + allCols.map(c => `<th>${escapeHtml(c)}</th>`).join('') + '</tr>';

        // Group consecutive rows by Freight Claim No for clean rowspan formatting
        const hasFreightCol = allCols.includes('Freight Claim No');
        const bodyRowsHtml = [];
        let i = 0;
        let groupIdx = 0;

        while (i < flatRows.length) {
            const fcNo = hasFreightCol ? flatRows[i]['Freight Claim No'] : '';
            let span = 1;
            if (hasFreightCol && fcNo) {
                while (i + span < flatRows.length && flatRows[i + span]['Freight Claim No'] === fcNo) {
                    span++;
                }
            }
            const altClass = (groupIdx % 2 === 1) ? 'alt' : '';
            groupIdx++;

            for (let k = 0; k < span; k++) {
                const row = flatRows[i + k];
                let tr = '<tr>';
                for (const col of allCols) {
                    const isBatchCol = span > 1 && freightBatchCols.has(col);
                    if (isBatchCol && k > 0) continue; // covered by rowspan from k === 0

                    const classes = [];
                    if (altClass) classes.push(altClass);
                    if (isTextCol(col)) classes.push('txt');
                    const classAttr = classes.length ? ` class="${classes.join(' ')}"` : '';
                    const spanAttr = (isBatchCol && k === 0) ? ` rowspan="${span}"` : '';
                    tr += `<td${spanAttr}${classAttr}>${escapeHtml(row[col])}</td>`;
                }
                tr += '</tr>';
                bodyRowsHtml.push(tr);
            }
            i += span;
        }

        const htmlDoc = `\ufeff<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="UTF-8">
<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Freight Claims Ledger</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
<style>
    table { border-collapse: collapse; font-family: Calibri, Arial, sans-serif; font-size: 11pt; }
    th, td { border: .5pt solid #000000; text-align: center; vertical-align: middle; padding: 5px 8px; white-space: nowrap; }
    th { background-color: #0072c6; color: #ffffff; font-weight: bold; height: 28px; }
    td { height: 22px; }
    .alt { background-color: #f5f8fc; }
    .dr { background-color: #e8f1fa; font-weight: bold; }
    .txt { mso-number-format: "\\@"; }
</style>
</head>
<body>
<table>
${colgroupHtml}
${summaryRow}
${headerRow}
${bodyRowsHtml.join('')}
</table>
</body>
</html>`;

        const blob = new Blob([htmlDoc], { type: 'application/vnd.ms-excel;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const stamp = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = `Freight_Claims_Ledger_${stamp}.xls`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 15000);
    }

    function syncSessionEntries(api, session, rows, colMapObj) {
        if (!session || !Array.isArray(rows) || rows.length === 0) {
            return 0;
        }
        const claimCol = (colMapObj && colMapObj.claim_no) || detectClaimColumn(Object.keys(rows[0] || {}));
        if (!claimCol) return 0;
        if (!session.audit_data) session.audit_data = {};
        let updatedCount = 0;

        // Build normalized lookup so entries saved under slightly different whitespace/casing still match
        const normAuditKeyMap = {};
        for (const k of Object.keys(session.audit_data)) {
            const nk = normalizeClaimKey(k);
            if (nk && !normAuditKeyMap[nk]) normAuditKeyMap[nk] = k;
        }

        for (const row of rows) {
            const claimNo = row[claimCol];
            if (!claimNo) continue;
            const summary = api.getClaimSummary(claimNo);
            if (!summary) continue;

            const stageNorm = (summary.stage || '').trim().toLowerCase();
            const statusNorm = (summary.status || '').trim().toUpperCase();
            const isSentOrPrepare =
                stageNorm === 'finished' ||
                stageNorm === 'part prepare' ||
                (stageNorm === 'claim opened' && !!summary.pod) ||
                (statusNorm === 'A' && !stageNorm);
            if (!isSentOrPrepare) continue;

            const existingKey = session.audit_data[claimNo] !== undefined
                ? claimNo
                : (normAuditKeyMap[normalizeClaimKey(claimNo)] || claimNo);
            const existing = session.audit_data[existingKey];
            const podVal = summary.pod || (existing && (existing.pod_number || existing.suspense_pod)) || '';
            const freightClaimNo = summary.freightClaimNo || (existing && existing.freight_claim_no) || '';
            const freightDate = summary.freightDate || (existing && existing.freight_date) || '';
            const freightStatus = summary.freightStatus || (existing && existing.freight_status) || '';
            const freightStage = summary.stage || (existing && existing.freight_stage) || '';
            const freightSendTo = summary.sendTo || (existing && existing.freight_send_to) || '';
            const consignmentDate = summary.consignmentDate || (existing && existing.consignment_date) || '';

            const isAlreadyCode1 = existing && existing.audited && (
                existing.discrepancy_code === '1' ||
                (existing.findings && existing.findings[0] && existing.findings[0].includes('Sent HMIL Suspense'))
            );
            const isSuspenseNotSent = existing && (existing.suspense_pending || existing.suspense_sent === 'no');
            const needsPodFill = podVal && (!existing || existing.pod_number !== podVal || existing.suspense_pod !== podVal);
            const needsFreightDetailUpdate = !existing
                || (freightClaimNo && existing.freight_claim_no !== freightClaimNo)
                || (freightDate && existing.freight_date !== freightDate)
                || (freightStatus && existing.freight_status !== freightStatus)
                || (freightStage && existing.freight_stage !== freightStage)
                || (freightSendTo && existing.freight_send_to !== freightSendTo)
                || (consignmentDate && existing.consignment_date !== consignmentDate);
            const needsMarkSent = !existing || !existing.audited || isSuspenseNotSent || !isAlreadyCode1;

            if (!needsMarkSent && !needsPodFill && !needsFreightDetailUpdate) continue;

            const findingStr = 'Part is clean (Sent HMIL Suspense)' + (podVal ? ` [POD: ${podVal}]` : '');
            const autoRemarkParts = [];
            if (freightClaimNo) autoRemarkParts.push(`Freight: ${freightClaimNo}`);
            if (consignmentDate) autoRemarkParts.push(`Sent: ${consignmentDate}`);
            else if (freightDate) autoRemarkParts.push(`Dt: ${freightDate}`);
            if (freightStage) autoRemarkParts.push(`Stage: ${freightStage}`);
            if (freightSendTo) autoRemarkParts.push(`To: ${freightSendTo}`);

            const nextEntry = {
                ...(existing || {}),
                audited: true,
                timestamp: new Date().toISOString(),
                discrepancy_code: '1',
                pod_number: podVal,
                remarks: 'Sent to Hmil Suspense (P)',
                courier_provider: (existing && existing.courier_provider) || 'Track-On Couriers',
                findings: [findingStr],
                suspense_sent: 'done',
                suspense_pending: false,
                freight_claim_no: freightClaimNo,
                freight_date: freightDate,
                freight_status: freightStatus,
                freight_stage: freightStage,
                freight_send_to: freightSendTo,
                consignment_date: consignmentDate
            };
            if (podVal) nextEntry.suspense_pod = podVal;
            if (autoRemarkParts.length) {
                nextEntry.optional_remark = autoRemarkParts.join(' | ');
            }

            session.audit_data[claimNo] = nextEntry;
            if (existingKey !== claimNo) {
                delete session.audit_data[existingKey];
            }
            updatedCount++;
        }

        return updatedCount;
    }

    async function resyncWithAudits(opts) {
        const silent = !!(opts && opts.silent);
        if (ledgerState.claims.length === 0) {
            await loadLedgerFromStorage();
        }
        if (ledgerState.claims.length === 0) {
            if (!silent && typeof window.showToast === 'function') {
                window.showToast('Freight Ledger is empty. Upload a file first.', 'warning', 3000);
            }
            return { sessionsScanned: 0, auditsUpdated: 0, claimsUpdatedInAudits: 0, ledgerUpdated: 0 };
        }

        const resyncBtn = document.getElementById('fc-resync-btn');
        if (resyncBtn) {
            resyncBtn.disabled = true;
            resyncBtn.classList.add('syncing');
        }
        const _fcWrap = document.getElementById('fc-table-wrap');
        if (!silent && _fcWrap) {
            _fcWrap.innerHTML = '<div class="wa-table-loading"><span class="wa-table-spinner"></span><span>Syncing freight claims with audits...</span></div>';
        }

        try {
            if (typeof window.localforage === 'undefined') {
                throw new Error('Local storage (localforage) is not available.');
            }

            const storedIndex = (await window.localforage.getItem('db_index')) || {};
            const memIndex = window.dbIndex || {};
            const dbIndex = { ...storedIndex, ...memIndex };
            const allLfKeys = await window.localforage.keys();
            const keySet = new Set(Object.keys(dbIndex));
            allLfKeys.forEach(k => {
                if (typeof k === 'string' && k.startsWith('audit_') && k !== 'audit_index') keySet.add(k);
            });
            const keys = Array.from(keySet).sort((a, b) => {
                const ta = new Date((dbIndex[a] && (dbIndex[a].created_at || dbIndex[a].last_saved)) || 0).getTime() || 0;
                const tb = new Date((dbIndex[b] && (dbIndex[b].created_at || dbIndex[b].last_saved)) || 0).getTime() || 0;
                return ta - tb;
            });

            const api = window.FreightClaimsModule;
            const updatesByClaim = {};
            let sessionsScanned = 0;
            let auditsUpdated = 0;
            let claimsUpdatedInAudits = 0;

            for (const key of keys) {
                const session = (window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[key])
                    || await window.localforage.getItem(key);
                if (!session || typeof session !== 'object') continue;
                const cm = { ...(session.col_map || {}) };
                const rows = session.filtered_data && session.filtered_data.length > 0
                    ? session.filtered_data
                    : (session.raw_data && session.raw_data.length > 0 && typeof window.applyAuditFilter === 'function'
                        ? window.applyAuditFilter(session.raw_data, cm)
                        : []);
                if (!rows.length) continue;
                if (!cm.claim_no) {
                    cm.claim_no = detectClaimColumn(Object.keys(rows[0] || {}));
                }
                if (!cm.claim_no) continue;

                sessionsScanned++;

                // 1. Push Freight Ledger Sent/POD status & auto-mark rules into this audit (both current/draft and finalized)
                let updatedInSession = syncSessionEntries(api, session, rows, cm);
                if (typeof window.autoMarkTmaLabourClaims === 'function') {
                    updatedInSession += window.autoMarkTmaLabourClaims(session, rows, cm);
                }
                if (updatedInSession > 0) {
                    session.last_saved = new Date().toLocaleString();
                    if (typeof window.saveSessionToDB === 'function') {
                        await window.saveSessionToDB(session, key);
                    } else {
                        await window.localforage.setItem(key, session);
                    }
                    auditsUpdated++;
                    claimsUpdatedInAudits += updatedInSession;
                }
                if (typeof window.syncActiveWorkspaceFromDB === 'function') {
                    window.syncActiveWorkspaceFromDB(key, session);
                }

                // 2. Collect latest claim status / metadata from this audit for the Freight Ledger
                for (const row of rows) {
                    const normClaim = normalizeClaimKey(row[cm.claim_no]);
                    if (!normClaim) continue;
                    const statusVal = cm.status ? String(row[cm.status] || '').trim() : '';
                    const partDescVal = cm.part_desc ? String(row[cm.part_desc] || '').trim() : '';
                    const claimDateVal = cm.claim_date ? String(row[cm.claim_date] || '').trim() : '';
                    if (!statusVal && !partDescVal && !claimDateVal) continue;
                    if (!updatesByClaim[normClaim]) updatesByClaim[normClaim] = {};
                    if (statusVal) updatesByClaim[normClaim].status = statusVal;
                    if (partDescVal) updatesByClaim[normClaim].partDesc = partDescVal;
                    if (claimDateVal) updatesByClaim[normClaim].claimDate = claimDateVal;
                }
            }

            // Apply collected audit updates to Freight Ledger rows (only when values actually change)
            let ledgerUpdated = 0;
            const colSet = new Set(ledgerState.columns);
            for (const entry of ledgerState.claims) {
                const upd = updatesByClaim[entry._claimKey];
                if (!upd) continue;
                let rowChanged = false;
                if (upd.status) {
                    if (!colSet.has('NDMS Status')) colSet.add('NDMS Status');
                    if (entry.data['NDMS Status'] !== upd.status) {
                        entry.data['NDMS Status'] = upd.status;
                        rowChanged = true;
                    }
                }
                if (upd.partDesc && entry.data['Part Description'] !== undefined && entry.data['Part Description'] !== upd.partDesc) {
                    entry.data['Part Description'] = upd.partDesc;
                    rowChanged = true;
                }
                if (upd.claimDate && entry.data['Claim Date'] !== undefined && entry.data['Claim Date'] !== upd.claimDate) {
                    entry.data['Claim Date'] = upd.claimDate;
                    rowChanged = true;
                }
                if (rowChanged) ledgerUpdated++;
            }

            if (ledgerUpdated > 0) {
                ledgerState.columns = Array.from(colSet);
                await saveLedgerToStorage();
                renderLedger();
            }

            if (typeof window.loadDashboardNotifications === 'function') {
                window.loadDashboardNotifications();
            }
            const dashEl = document.getElementById('screen-dashboard');
            const dashTbody = document.getElementById('dash-tbody');
            const dashLastKey = sessionStorage.getItem('dash_last_key');
            if (((dashEl && dashEl.classList.contains('active')) || (dashTbody && dashTbody.children.length > 0) || dashLastKey) && typeof window.loadDashboardMonth === 'function') {
                window.loadDashboardMonth(dashLastKey || '__all__', true);
            }
            if (window.SubletClaimsModule && typeof window.SubletClaimsModule.refresh === 'function') {
                const scScreen = document.getElementById('screen-sublet-claims');
                if (scScreen && scScreen.classList.contains('active')) window.SubletClaimsModule.refresh();
            }

            if (!silent && typeof window.showToast === 'function') {
                if (sessionsScanned === 0) {
                    window.showToast('No audits found to sync.', 'warning', 3000);
                } else if (claimsUpdatedInAudits > 0 || ledgerUpdated > 0) {
                    const parts = [];
                    if (claimsUpdatedInAudits > 0) parts.push(`${claimsUpdatedInAudits} claim(s) updated in ${auditsUpdated} audit(s)`);
                    if (ledgerUpdated > 0) parts.push(`${ledgerUpdated} ledger row(s) updated`);
                    window.showToast(`Re-synced across ${sessionsScanned} audit(s): ${parts.join(', ')}.`, 'success', 4000);
                } else {
                    window.showToast(`Freight Ledger is already in sync with all ${sessionsScanned} audit(s).`, 'info', 3000);
                }
            }

            return { sessionsScanned, auditsUpdated, claimsUpdatedInAudits, ledgerUpdated };
        } catch (err) {
            if (!silent) {
                if (typeof window.showAppAlert === 'function') {
                    window.showAppAlert(err.message || 'Failed to re-sync with audits.');
                } else {
                    alert(err.message || 'Failed to re-sync with audits.');
                }
            }
            return { sessionsScanned: 0, auditsUpdated: 0, claimsUpdatedInAudits: 0, ledgerUpdated: 0 };
        } finally {
            if (resyncBtn) {
                resyncBtn.classList.remove('syncing');
                const pendingCount = getPendingCount();
                resyncBtn.disabled = pendingCount === 0;
                const rl = document.getElementById('fc-resync-label');
                if (rl) rl.textContent = pendingCount > 0 ? `Save Changes (${pendingCount})` : 'Save Changes';
            }
        }
    }

    // ── 7. PUBLIC LIFECYCLE & API ──
    let initPromise = null;
    function init() {
        if (initPromise) return initPromise;
        initialized = true;
        initPromise = (async () => {
            injectStyles();
            await loadLedgerFromStorage();
            renderScreenShell();
            applyDefaultDateInputs();
            renderLedger();
        })();
        return initPromise;
    }

    function whenReady() {
        return init();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        name: 'FreightClaimsModule',
        version: '1.1.1',
        init: init,
        whenReady: whenReady,
        getLedger: function () {
            return {
                claims: ledgerState.claims.slice(),
                columns: ledgerState.columns.slice(),
                claimCol: ledgerState.claimCol,
                lastUpdated: ledgerState.lastUpdated
            };
        },
        getClaimNumbers: function () {
            return Array.from(new Set(ledgerState.claims.map(c => c._claimKey)));
        },
        hasClaim: function (claimNo) {
            const key = normalizeClaimKey(claimNo);
            return key ? ledgerState.claims.some(c => c._claimKey === key) : false;
        },
        getClaim: function (claimNo) {
            const key = normalizeClaimKey(claimNo);
            return key ? (ledgerState.claims.find(c => c._claimKey === key) || null) : null;
        },
        getClaims: function (claimNo) {
            const key = normalizeClaimKey(claimNo);
            return key ? ledgerState.claims.filter(c => c._claimKey === key) : [];
        },
        getClaimSummary: function (claimNo) {
            const key = normalizeClaimKey(claimNo);
            if (!key) return null;
            const rows = ledgerState.claims.filter(c => c._claimKey === key);
            if (!rows.length) return null;
            const pick = (patterns) => {
                for (const row of rows) {
                    const d = row.data || {};
                    for (const k of Object.keys(d)) {
                        const nk = k.toLowerCase().replace(/[\s_.\-/]/g, '');
                        if (patterns.some(p => nk.includes(p)) && d[k]) return String(d[k]).trim();
                    }
                }
                return '';
            };
            const stageRank = (s) => {
                const n = String(s || '').trim().toLowerCase();
                if (n === 'finished') return 3;
                if (n === 'part prepare') return 2;
                if (n === 'claim opened') return 1;
                return n ? 0 : -1;
            };
            let bestStage = '';
            for (const row of rows) {
                const d = row.data || {};
                for (const k of Object.keys(d)) {
                    const nk = k.toLowerCase().replace(/[\s_.\-/]/g, '');
                    if (nk.includes('stage') && d[k]) {
                        const val = String(d[k]).trim();
                        if (stageRank(val) > stageRank(bestStage)) bestStage = val;
                    }
                }
            }
            return {
                found: true,
                claimNo: key,
                partsCount: rows.length,
                pod: pick(['pod', 'consignmentno']),
                freightClaimNo: pick(['freightclaimno']),
                freightDate: pick(['freightdate']),
                consignmentDate: pick(['consignmentdate']),
                transporterNo: pick(['transporterno']),
                stage: bestStage,
                status: pick(['freightclaimstatus']),
                parts: rows.map(r => ({
                    partNo: (r.data && (r.data['Part No'] || r.data[ledgerState.partCol])) || '',
                    partDesc: (r.data && r.data['Part Description']) || ''
                }))
            };
        },
        isSendToHmi: function (claimNo) {
            const summary = this.getClaimSummary(claimNo);
            if (!summary) return false;
            const st = (summary.stage || '').trim().toLowerCase();
            return st === 'part prepare' || (st === 'claim opened' && !summary.pod);
        },
        renderBadgeHtml: function (claimNo, isAlreadyCode1) {
            if (isAlreadyCode1) return '';
            const summary = this.getClaimSummary(claimNo);
            if (!summary) return '';
            const stageNorm = (summary.stage || '').trim().toLowerCase();
            const statusNorm = (summary.status || '').trim().toUpperCase();
            const isFinished = stageNorm === 'finished' || (stageNorm === 'claim opened' && !!summary.pod) || (statusNorm === 'A' && !stageNorm);
            const isPartPrepare = stageNorm === 'part prepare' || (stageNorm === 'claim opened' && !summary.pod);

            if (!isFinished && !isPartPrepare) return '';

            const label = isFinished ? 'Sent HMIL' : 'Send to HMI';
            const cls = isFinished ? 'fc-ws-badge' : 'fc-ws-badge fc-badge-send';
            const title = isFinished
                ? `Sent to HMIL (${summary.stage || 'Finished'}) — Open row to auto-fill Clean (Sent HMIL Suspense)`
                : `Send to HMI (${summary.stage || 'Part Prepare'}) — Open row to auto-fill Clean (Sent HMIL Suspense)`;
            return `<span class="${cls}" title="${escapeHtml(title)}">${label}</span>`;
        },
        applyModalAutofill: function (claimNo, forceOverride) {
            const summary = this.getClaimSummary(claimNo);
            if (!summary) return;

            // Always show Freight Ledger info banner inside the marking modal
            const modalDetails = document.getElementById('modal-all-details');
            if (modalDetails && modalDetails.parentNode) {
                let banner = document.getElementById('fc-modal-ledger-banner');
                if (!banner) {
                    banner = document.createElement('div');
                    banner.id = 'fc-modal-ledger-banner';
                    banner.className = 'fc-modal-ledger-banner';
                    modalDetails.parentNode.insertBefore(banner, modalDetails.nextSibling);
                }
                banner.innerHTML = [
                    `<span><b>Freight Ledger Match</b> (${summary.partsCount} part${summary.partsCount > 1 ? 's' : ''})</span>`,
                    summary.freightClaimNo ? `<span>Freight No: <b>${escapeHtml(summary.freightClaimNo)}</b></span>` : '',
                    summary.pod ? `<span>POD: <b>${escapeHtml(summary.pod)}</b></span>` : '',
                    summary.consignmentDate ? `<span>Consignment: <b>${escapeHtml(summary.consignmentDate)}</b></span>` : '',
                    summary.stage ? `<span>Stage: <b>${escapeHtml(summary.stage)}</b></span>` : ''
                ].filter(Boolean).join('');
            }

            if (!forceOverride) return;

            // 1. Set Discrepancy Status to '1' — Part is clean (Sent HMIL Suspense)
            if (typeof window.setCustomSelectValue === 'function') {
                window.setCustomSelectValue('wrap-modal-disc', '1');
            }

            // 2. Fill POD Number in Discrepancy extra box
            const extraInput = document.getElementById('modal-extra-text');
            if (extraInput && summary.pod) {
                extraInput.value = summary.pod;
            }

            // 3. If Suspense(P) box is visible, mark as Sent ('done') and fill Suspense POD
            const suspenseBox = document.getElementById('modal-suspense-box');
            if (suspenseBox && suspenseBox.style.display !== 'none') {
                if (typeof window.selectSuspenseStatus === 'function') {
                    window.selectSuspenseStatus('done');
                }
                const suspensePod = document.getElementById('suspense-pod');
                if (suspensePod && summary.pod) {
                    suspensePod.value = summary.pod;
                }
            }

            // 4. Pre-fill remark with Freight Claim reference if remark is empty
            const remarkInput = document.getElementById('modal-remark');
            if (remarkInput && !remarkInput.value.trim()) {
                const parts = [];
                if (summary.freightClaimNo) parts.push(`Freight: ${summary.freightClaimNo}`);
                if (summary.consignmentDate) parts.push(`Sent: ${summary.consignmentDate}`);
                else if (summary.freightDate) parts.push(`Dt: ${summary.freightDate}`);
                if (parts.length) remarkInput.value = parts.join(' | ');
            }
        },
        onAuditModalOpened: function (claimNo, existingEntry) {
            const shouldAutofill = !existingEntry || !existingEntry.audited;
            this.applyModalAutofill(claimNo, shouldAutofill);
        },
        syncSession: function (session, rows, colMapObj) {
            return syncSessionEntries(this, session, rows, colMapObj);
        },
        syncFinalizedSession: function (session, rows, colMapObj) {
            if (!session || !session.finalized) return 0;
            return syncSessionEntries(this, session, rows, colMapObj);
        },
        resyncWithAudits: resyncWithAudits,
        syncFromNdmsUpdates: async function (updatesByClaim) {
            if (!updatesByClaim || typeof updatesByClaim !== 'object') return 0;
            let changed = 0;
            const colSet = new Set(ledgerState.columns);
            for (const entry of ledgerState.claims) {
                const upd = updatesByClaim[entry._claimKey];
                if (!upd) continue;
                if (upd.status) {
                    if (!colSet.has('NDMS Status')) {
                        colSet.add('NDMS Status');
                    }
                    entry.data['NDMS Status'] = upd.status;
                    changed++;
                }
                if (upd.partDesc && entry.data['Part Description'] !== undefined) {
                    entry.data['Part Description'] = upd.partDesc;
                }
                if (upd.claimDate && entry.data['Claim Date'] !== undefined) {
                    entry.data['Claim Date'] = upd.claimDate;
                }
            }
            if (changed > 0) {
                ledgerState.columns = Array.from(colSet);
                await saveLedgerToStorage();
                renderLedger();
            }
            return changed;
        },
        reloadFromStorage: async function () {
            await loadLedgerFromStorage();
            renderLedger();
        },
        resetSessionCache: function () {
            hasSearched = false;
            searchQuery = '';
            dateFrom = '';
            dateTo = '';
            currentPage = 1;
            const sEl = document.getElementById('fc-search');
            if (sEl) sEl.value = '';
        },
        openMarkingForClaim: function (rowIndex, claimNoArg) {
            const wsActive = document.getElementById('screen-workspace') && document.getElementById('screen-workspace').classList.contains('active');
            if (!wsActive) {
                const summary = this.getClaimSummary(claimNoArg);
                if (summary && typeof window.showAppAlert === 'function') {
                    window.showAppAlert(
                        `Freight Claims Ledger — ${summary.claimNo}\n\n` +
                        `Stage: ${summary.stage || 'N/A'}\n` +
                        `Freight Claim No: ${summary.freightClaimNo || 'N/A'}\n` +
                        `POD / Consignment: ${summary.pod || 'N/A'}\n` +
                        `Consignment Date: ${summary.consignmentDate || 'N/A'}\n` +
                        `Parts: ${summary.partsCount}`
                    );
                }
                return;
            }
            if (typeof window._doOpenAuditModal !== 'function') return;
            window._doOpenAuditModal(rowIndex);

            const claimNo = claimNoArg || (document.getElementById('modal-claim-no') ? document.getElementById('modal-claim-no').innerText : '');
            this.applyModalAutofill(claimNo, true);

            if (typeof window.showToast === 'function') {
                window.showToast(`Pre-filled Clean (Sent HMIL Suspense) from Freight Ledger for ${claimNo}.`, 'info', 2500);
            }
        }
    };
}));
