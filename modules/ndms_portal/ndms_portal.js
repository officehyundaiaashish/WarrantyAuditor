/**
 * Audit-it — NDMS Remote Portal Module (modules/ndms_portal/ndms_portal.js)
 *
 * Full remote access to all 8 NDMS screens via Supabase + NDMS Desk extension:
 * Vehicle Mgmt, Repair Order, RO History, Warranty Claim, Freight Claim,
 * PWA Request, ACL, Repair Billing.
 *
 * Responsive across Desktop & Mobile and all 4 UI densities (data-compact="1..4")
 * with zero clipping/overflow.
 */
(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define(['./supabase_client.js', './ndms_codes.js', './ndms_portal_screens.js', './ndms_portal_search.js', './ndms_portal_ui.js'], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./supabase_client.js'), require('./ndms_codes.js'), require('./ndms_portal_screens.js'), require('./ndms_portal_search.js'), require('./ndms_portal_ui.js'));
    } else {
        root.NdmsPortalModule = factory(root.NdmsSupabaseClient, root.NdmsCodes, root.NdmsPortalScreens, root.NdmsPortalSearch, root.NdmsPortalUI);
    }
}(typeof self !== 'undefined' ? self : this, function (Supa, C, S, Search, UI) {
    'use strict';

    const esc = C.esc;
    let initialized = false;
    let activeKey = 'vehicle_manage';
    let listModes = {}; // screenKey -> modeKey
    let filtersState = {}; // screenKey -> obj
    let resultsState = {}; // screenKey -> { rows, total, page, loading, error, fetched }
    let drawerOpen = false;
    let modalOpen = false;
    let statusUnsub = null;
    let currentDetailCtx = null;
    let currentWtyDetail = null;
    let settingsView = null;
    let drawerTrigger = null;
    let modalTrigger = null;
    let writePending = false;
    let modalSequence = 0;

    const STYLES = `
    /* ─── NDMS PORTAL SHELL & ZERO-CLIP GUARANTEES ─── */
    #screen-ndms-portal.screen.active {
        min-width: 0; min-height: 0; padding: 0 !important;
        overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch; animation: none;
    }
    #screen-ndms-portal.screen.active.np-scroll-locked { overflow: hidden; }
    #screen-ndms-portal, #screen-ndms-portal *, .np-drawer-bg, .np-drawer-bg *, .np-modal-bg, .np-modal-bg * {
        box-sizing: border-box;
    }
    .np-wrap {
        display: flex; flex-direction: column; gap: 12px; width: 100%; max-width: 1400px;
        margin: 0 auto; min-width: 0; flex: 0 0 auto;
        padding: 14px 14px calc(28px + env(safe-area-inset-bottom, 0px));
    }
    .np-wrap > * { flex-shrink: 0; min-width: 0; }
    #npResultsMount { display: flex; flex-direction: column; gap: inherit; }
    .np-topbar {
        display: grid; grid-template-columns: minmax(0,1fr) auto auto; align-items: center; gap: 8px;
        background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0);
        border-radius: 16px; padding: 11px 14px; box-shadow: var(--shadow, 0 2px 10px rgba(0,0,0,0.04));
        min-width: 0;
    }
    .np-title { margin: 0; font-size: 1.05rem; font-weight: 800; color: var(--text-main, #0f172a); overflow-wrap: anywhere; }
    .np-top-right { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); align-items: stretch; gap: 5px; min-width: 0; }
    #screen-ndms-portal .np-back-btn { width: auto; margin: 0; padding: 7px 12px; justify-self: end; white-space: nowrap; }
    #screen-ndms-portal .np-top-right > :is(.np-status-pill,.np-icon-btn) { box-sizing: border-box; height: 34px; min-height:34px; min-width: 0; width: 100%; padding: 5px 12px; border-radius: 9999px; justify-content: center; white-space: nowrap; font-size: 0.72rem; }
    .np-toolbar-icon { width: 15px; height: 15px; flex-shrink: 0; transform-origin: center; }
    #npSupaBtn .np-toolbar-icon { color: var(--primary,#2ab5a5); }
    #npRefreshStatusBtn:active .np-toolbar-icon { transform: scale(0.88); }
    #npRefreshStatusBtn[aria-busy="true"] .np-toolbar-icon { animation: npSpin 0.75s linear infinite !important; }
    @keyframes npStatusPulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(16,185,129,0.45); } 50% { box-shadow: 0 0 0 4px rgba(16,185,129,0); } }
    .np-status-pill {
        display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px; border-radius: 9999px;
        font-size: 0.72rem; font-weight: 800; overflow-wrap: anywhere; max-width: 100%; min-width: 0;
        border: 1px solid var(--border, #cbd5e1); background: var(--bg-base, #f8fafc); color: var(--text-muted, #64748b);
        transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease;
    }
    .np-status-pill::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: currentColor; flex-shrink: 0; }
    .np-status-pill.ok::before { animation: npStatusPulse 2s ease-in-out infinite; }
    .np-status-copy { display:grid; min-width:0; line-height:1; gap:2px; }
    .np-status-copy small { font-size:.62rem; font-weight:650; white-space:normal; overflow-wrap:anywhere; }
    .np-status-pill.ok { background: rgba(16,185,129,0.13); color: #059669; border-color: rgba(16,185,129,0.35); }
    .np-status-pill.warn { background: rgba(245,158,11,0.13); color: #b45309; border-color: rgba(245,158,11,0.35); }
    .np-status-pill.err { background: rgba(239,68,68,0.13); color: #dc2626; border-color: rgba(239,68,68,0.35); }
    .np-icon-btn {
        display: inline-flex; align-items: center; justify-content: center; gap: 5px;
        padding: 6px 12px; border-radius: 9999px; border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-base, #f8fafc); color: var(--text-main, #0f172a);
        font-size: 0.74rem; font-weight: 700; cursor: pointer; max-width: 100%; overflow-wrap: anywhere; transition: .15s ease;
    }
    .np-icon-btn:hover { border-color: var(--primary, #2ab5a5); color: var(--primary, #2ab5a5); }
    .np-icon-btn.primary { background: var(--primary, #2ab5a5); color: #fff; border-color: var(--primary, #2ab5a5); }
    .np-icon-btn.primary:hover { filter: brightness(0.95); color: #fff; }
    .np-icon-btn.np-clear-btn, body:has(#screen-ndms-portal.active) #floating-numpad .np-clear {
        color: #b76a70; background: rgba(180,83,91,.08); border-color: rgba(180,83,91,.25);
    }
    .np-icon-btn.np-clear-btn:hover { color: #b34c55; background: rgba(180,83,91,.14); border-color: rgba(180,83,91,.45); }
    [data-theme="dark"] .np-icon-btn.np-clear-btn { color: #e1a2a8; }

    /* 8-Screen Persistent Tabs */
    .np-nav {
        display: flex; flex-wrap: nowrap; gap: 5px; padding: 6px;
        overflow-x: auto; scrollbar-width: thin;
        background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0);
        border-radius: 14px; min-width: 0;
    }
    .np-nav-btn {
        flex: 0 0 auto; padding: 7px 12px; border-radius: 10px;
        border: 1px solid transparent; background: transparent;
        color: var(--text-muted, #64748b); font-size: 0.75rem; font-weight: 700;
        cursor: pointer; text-align: center; white-space: nowrap; transition: .15s ease;
    }
    .np-nav-btn:hover { background: var(--bg-base, #f1f5f9); color: var(--text-main, #0f172a); }
    .np-nav-btn.active {
        background: var(--primary, #2ab5a5); color: #fff; border-color: var(--primary, #2ab5a5);
        box-shadow: 0 2px 8px rgba(42,181,165,0.28);
    }
    .np-nav-short { display:none; }

    /* Cards & Filters */
    .np-card {
        background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0);
        border-radius: 16px; padding: 14px; box-shadow: var(--shadow, 0 2px 10px rgba(0,0,0,0.03));
        min-width: 0; width: 100%;
    }
    .np-mode-bar { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
    .np-mode-btn {
        padding: 5px 11px; border-radius: 999px; border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-base, #f8fafc); color: var(--text-muted, #64748b);
        font-size: 0.73rem; font-weight: 700; cursor: pointer; white-space: nowrap;
    }
    .np-mode-btn.active { background: rgba(42,181,165,0.14); color: var(--primary, #0f766e); border-color: var(--primary, #2ab5a5); }
    .np-filter-toggle {
        display: flex; align-items: center; justify-content: flex-start; gap: 7px;
        font-size: 0.78rem; font-weight: 800; color: var(--text-main, #0f172a); cursor: pointer;
        list-style: none; user-select: none; min-height: 34px; width:calc(100% - 150px); padding: 0 2px;
    }
    .np-filter-toggle::-webkit-details-marker { display: none; }
    .np-filter-grid {
        display: grid; grid-template-columns: repeat(auto-fill, minmax(min(168px, 100%), 1fr));
        gap: 9px; margin-top: 10px; min-width: 0;
    }
    .np-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    .np-field label { font-size: 0.69rem; font-weight: 700; color: var(--text-muted, #64748b); overflow-wrap: anywhere; }
    .np-input {
        width: 100%; max-width: 100%; min-width: 0; padding: 7px 9px; border-radius: 9px;
        border: 1px solid var(--border, #cbd5e1); background: var(--bg-base, #f8fafc);
        color: var(--text-main, #0f172a); font-size: 0.78rem; font-family: inherit;
    }
    .np-input:focus { outline: none; border-color: var(--primary, #2ab5a5); background: var(--surface, #fff); }
    .np-check-label {
        display: inline-flex; align-items: center; gap: 6px; padding: 7px 9px; border-radius: 9px;
        border: 1px solid var(--border, #cbd5e1); background: var(--bg-base, #f8fafc);
        color: var(--text-main, #0f172a); font-size: 0.75rem; font-weight: 600; cursor: pointer;
        min-width: 0; align-self: end;
    }
    .np-check-label input { width: 14px; height: 14px; accent-color: var(--primary, #2ab5a5); flex-shrink: 0; }
    .np-filter-form { position:relative; min-width:0; }
    .np-filter-actions { position:absolute; inset-inline-end:0; top:0; display:flex; align-items:center; gap:5px; }
    .np-filter-actions .np-icon-btn { flex:0 0 auto; width:64px; height:32px; padding:3px 5px; white-space:nowrap; }
    .np-filter-actions .np-icon-btn.primary { width:75px; }
    .np-filter-card .np-mode-bar { margin-bottom:7px; }
    .np-extra-action { margin-top:7px; }
    #npResultsMount { scroll-margin-top: 8px; }

    /* Banner / Status / Pager */
    .np-banner {
        padding: 10px 13px; border-radius: 12px; font-size: 0.78rem; line-height: 1.45;
        display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
        border: 1px solid rgba(245,158,11,0.35); background: rgba(245,158,11,0.09); color: var(--text-main, #0f172a);
    }
    .np-banner.err { border-color: rgba(239,68,68,0.35); background: rgba(239,68,68,0.08); color: #b91c1c; }
    .np-banner > span { min-width: 0; overflow-wrap: anywhere; }
    [data-theme="dark"] .np-banner.err { color: #fca5a5; }
    .np-res-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        margin-bottom: 10px; font-size: 0.76rem; color: var(--text-muted, #64748b); font-weight: 700;
    }
    .np-pager { display: flex; align-items: center; justify-content: center; gap: 8px; flex-wrap: wrap; margin-top: 12px; }

    /* Badges & Clickable Chips */
    .np-badge {
        display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px;
        font-size: 0.68rem; font-weight: 800; overflow-wrap: anywhere; max-width: 100%;
    }
    .np-badge.ok { background: rgba(16,185,129,0.14); color: #059669; border: 1px solid rgba(16,185,129,0.32); }
    .np-badge.info { background: rgba(14,165,233,0.14); color: #0284c7; border: 1px solid rgba(14,165,233,0.32); }
    .np-badge.warn { background: rgba(245,158,11,0.14); color: #b45309; border: 1px solid rgba(245,158,11,0.32); }
    .np-badge.err { background: rgba(239,68,68,0.14); color: #dc2626; border: 1px solid rgba(239,68,68,0.32); }
    .np-badge.idle { background: rgba(100,116,139,0.12); color: var(--text-muted, #64748b); border: 1px solid var(--border, #cbd5e1); }
    .np-link-chip {
        background: transparent; color: var(--primary, #1a73e8); border: 0;
        border-radius: 0; padding: 0; font-size: inherit; font-weight: 700; cursor: pointer;
        font-family: inherit; max-width: 100%; overflow-wrap: anywhere; text-align: left;
        text-decoration: none;
    }
    .np-link-chip:hover { text-decoration: underline; opacity: 0.85; }

    /* Shared NDMS data tables — desktop and mobile */
    .np-table-wrap { width: 100%; min-width: 0; max-width: 100%; box-sizing: border-box; overflow: auto; -webkit-overflow-scrolling: touch; overscroll-behavior-inline: contain; border: 1px solid var(--border, #e2e8f0); border-radius: 12px; background: var(--surface, #fff); scrollbar-width: thin; scrollbar-color: var(--text-muted, #94a3b8) transparent; }
    .np-table-wrap::-webkit-scrollbar { height: 6px; width: 6px; }
    .np-table-wrap::-webkit-scrollbar-thumb { border-radius: 8px; background: var(--text-muted, #94a3b8); }
    .np-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 0.76rem; min-width: 100%; font-variant-numeric: tabular-nums; }
    .np-table th {
        position: sticky; top: 0; z-index: 2; background: var(--bg-base, #f8fafc);
        background: color-mix(in srgb, var(--primary, #2ab5a5) 10%, var(--surface, #fff));
        color: var(--text-main, #0f172a); font-size: 0.68rem; font-weight: 750;
        letter-spacing: 0.2px; padding: 11px 12px; border-bottom: 2px solid var(--primary, #2ab5a5);
        text-align: left; white-space: nowrap;
    }
    .np-table td {
        padding: 10px 12px; border-bottom: 1px solid var(--border, #e2e8f0);
        color: var(--text-main, #0f172a); vertical-align: middle;
        white-space: normal; overflow-wrap: anywhere; min-width: 82px; max-width: 240px; line-height: 1.45;
    }
    .np-table tbody tr:nth-child(even) td { background: var(--bg-base, #f8fafc); }
    .np-table tbody tr:last-child td { border-bottom: 0; }
    .np-table th.np-row-no, .np-table td.np-row-no { text-align: center; min-width: 32px; width: 32px; color: var(--text-muted, #64748b); white-space: nowrap; }
    .np-table td:nth-child(2) { font-weight: 700; }
    .np-table th.r, .np-table td.r { text-align: right; white-space: nowrap; max-width: none; }
    .np-table tbody tr[data-row-idx] { cursor: pointer; }
    .np-table tbody tr[data-row-idx] td { transition: background .18s ease; }
    .np-table tbody tr[data-row-idx]:is(:hover,:focus-visible) td { background: color-mix(in srgb, var(--primary, #2ab5a5) 12%, var(--surface, #fff)); }
    .np-mcard-list { display: none; flex-direction: column; gap: 8px; }
    .np-mcard {
        background: var(--bg-base, #f8fafc); border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px; padding: 10px 11px; display: flex; flex-direction: column; gap: 7px; min-width: 0;
    }
    .np-mcard[data-row-idx] { cursor: pointer; }
    .np-mcard[data-row-idx]:active { border-color: var(--primary, #2ab5a5); }
    .np-mcard-top { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px; min-width: 0; }
    .np-mcard-title { font-size: 0.84rem; font-weight: 800; color: var(--text-main, #0f172a); min-width: 0; overflow-wrap: anywhere; }
    .np-mcard-badge { min-width: 0; max-width: 100%; }
    .np-mcard-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px 10px; min-width: 0; }
    .np-mcard-kv { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
    .np-mcard-kv span { font-size: 0.64rem; color: var(--text-muted, #64748b); font-weight: 600; }
    .np-mcard-kv b { font-size: 0.74rem; color: var(--text-main, #0f172a); font-weight: 700; overflow-wrap: anywhere; }

    .np-empty, .np-empty-mini {
        text-align: center; color: var(--text-muted, #64748b); padding: 24px 12px; font-size: 0.8rem;
    }
    .np-empty-mini { padding: 14px 10px; font-size: 0.74rem; }
    .np-loading {
        display: flex; align-items: center; justify-content: center; gap: 10px;
        padding: 32px 12px; color: var(--text-muted, #64748b); font-size: 0.82rem; font-weight: 700;
    }
    .np-spinner {
        width: 18px; height: 18px; border-radius: 50%; border: 2.5px solid var(--border, #cbd5e1);
        border-top-color: var(--primary, #2ab5a5); animation: npSpin .7s linear infinite; flex-shrink: 0;
    }
    @keyframes npSpin { to { transform: rotate(360deg); } }

    /* ─── DETAIL DRAWER (body-portaled, escapes header z-index & screen transform!) ─── */
    .np-drawer-bg {
        position: fixed; inset: 0; z-index: 10020; background: rgba(11,17,32,0.58);
        display: flex; justify-content: flex-end; visibility: hidden; opacity: 0; pointer-events: none; transition: opacity .2s ease;
    }
    .np-drawer-bg.open { visibility: visible; opacity: 1; pointer-events: auto; }
    .np-drawer {
        width: min(920px, 100%); height: 100%; max-height: 100dvh; min-width: 0; background: var(--surface, #fff);
        display: flex; flex-direction: column; min-height: 0; box-shadow: -12px 0 40px rgba(0,0,0,0.28);
        transform: translateX(100%); transition: transform .24s cubic-bezier(.22,.8,.22,1);
    }
    .np-drawer-bg.open .np-drawer { transform: translateX(0); }
    .np-d-head {
        flex: 0 0 auto; display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;
        padding: calc(13px + env(safe-area-inset-top, 0px)) 16px 13px; border-bottom: 1px solid var(--border, #e2e8f0); background: var(--surface, #fff);
    }
    .np-d-title-wrap { min-width: 0; flex: 1 1 auto; }
    .np-d-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .np-d-title { margin: 0; font-size: 1rem; font-weight: 800; color: var(--text-main, #0f172a); overflow-wrap: anywhere; }
    .np-d-sub { font-size: 0.74rem; color: var(--text-muted, #64748b); margin-top: 2px; overflow-wrap: anywhere; }
    .np-d-close {
        flex: 0 0 auto; width: 30px; height: 30px; border-radius: 50%; border: 1px solid transparent;
        background: transparent; color: var(--text-muted, #64748b);
        cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
        transition: background .16s ease, color .16s ease, transform .12s ease;
    }
    .np-d-close:hover { background: rgba(100,116,139,0.14); color: var(--text-main, #0f172a); }
    .np-d-close:active { transform: scale(0.92); }
    .np-d-actions {
        flex: 0 0 auto; display: flex; flex-wrap: wrap; gap: 6px; padding: 9px 16px;
        border-bottom: 1px solid var(--border, #e2e8f0); background: var(--bg-base, #f8fafc);
    }
    .np-act-btn {
        padding: 5px 10px; border-radius: 8px; border: 1px solid var(--border, #cbd5e1);
        background: var(--surface, #fff); color: var(--text-main, #0f172a); font-size: 0.72rem;
        font-weight: 700; cursor: pointer; max-width: 100%; overflow-wrap: anywhere;
    }
    .np-act-btn.primary { background: var(--primary, #2ab5a5); color: #fff; border-color: var(--primary, #2ab5a5); }
    .np-act-btn.danger { background: rgba(239,68,68,0.1); color: #dc2626; border-color: rgba(239,68,68,0.35); }
    .np-d-body {
        flex: 1 1 0%; min-height: 0; min-width: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
        padding: 14px 16px calc(28px + env(safe-area-inset-bottom, 0px)); display: flex; flex-direction: column; gap: 11px;
    }
    .np-d-body > * { flex-shrink: 0; min-width: 0; }

    /* Drawer KPIs, Sections, KV Grid, Flags, Subtabs */
    .np-kpi-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(125px, 100%), 1fr)); gap: 8px; }
    .np-kpi {
        background: var(--bg-base, #f8fafc); border: 1px solid var(--border, #e2e8f0);
        border-radius: 11px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; min-width: 0;
    }
    .np-kpi span { font-size: 0.65rem; font-weight: 700; color: var(--text-muted, #64748b); }
    .np-kpi b { font-size: 0.86rem; font-weight: 800; color: var(--text-main, #0f172a); overflow-wrap: anywhere; }
    .np-kpi small { font-size: 0.64rem; color: var(--text-muted, #64748b); }
    .np-kpi.accent { background: rgba(42,181,165,0.1); border-color: rgba(42,181,165,0.4); }
    .np-kpi.accent b { color: var(--primary, #0f766e); }

    .np-sec { border: 1px solid var(--border, #e2e8f0); border-radius: 12px; background: var(--surface, #fff); flex: 0 0 auto; }
    .np-sec-head {
        padding: 9px 12px; font-size: 0.78rem; font-weight: 800; color: var(--text-main, #0f172a);
        cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
        background: var(--bg-base, #f8fafc); border-radius: 11px; list-style: none; user-select: none;
    }
    .np-sec-head-left { display: inline-flex; align-items: center; gap: 6px; flex: 0 1 auto; white-space: nowrap; }
    .np-sec-head-actions { display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; margin-left: auto; max-width: 100%; }
    .np-sec-btn {
        height: 28px; padding: 0 12px; border-radius: 999px;
        border: 1px solid var(--border, #cbd5e1); background: var(--surface, #fff);
        color: var(--text-main, #0f172a); font-size: 0.71rem; font-weight: 700;
        cursor: pointer; white-space: nowrap; transition: transform .14s ease, border-color .16s ease, color .16s ease, background .16s ease;
    }
    .np-sec-btn:hover { border-color: var(--primary, #2ab5a5); color: var(--primary, #0f766e); }
    .np-sec-btn:active { transform: scale(0.96); }
    .np-sec-btn.primary { background: var(--primary, #2ab5a5); border-color: var(--primary, #2ab5a5); color: #fff; }
    .np-sec-btn.primary:hover { filter: brightness(1.06); color: #fff; }
    .np-vin-combo { display: inline-flex; align-items: stretch; border-radius: 999px; overflow: hidden; border: 1px solid var(--border, #cbd5e1); background: var(--surface, #fff); max-width: 100%; }
    .np-vin-combo .np-veh-vin-input {
        border: 0; border-radius: 0; height: 28px; width: 155px; max-width: 44vw; padding: 0 12px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 0.72rem; font-weight: 700; text-transform: uppercase; background: transparent;
    }
    .np-vin-combo .np-sec-btn { border: 0; border-radius: 0 999px 999px 0; height: 28px; }
    .np-veh-inline-inp { font-family: Arial, verdana, AppleGothic, sans-serif; height: 26px; padding: 0 6px; font-size: 11.5px; font-weight: 500; color: var(--text-main, #303030); width: 100%; }
    .np-veh-inline-inp:disabled { background: transparent; border-color: transparent; padding-left: 0; color: var(--text-main, #0f172a); opacity: 1; cursor: default; appearance: none; -webkit-appearance: none; }
    .np-veh-inline-inp:not(:disabled) { background: var(--surface, #fff); border-color: var(--primary, #2ab5a5); box-shadow: 0 0 0 2px rgba(42,181,165,.15); }
    .np-sec-head::-webkit-details-marker { display: none; }
    .np-sec[open] .np-sec-head { border-bottom: 1px solid var(--border, #e2e8f0); border-radius: 11px 11px 0 0; }
    .np-sec-cnt { background: rgba(42,181,165,0.15); color: var(--primary, #0f766e); padding: 1px 7px; border-radius: 999px; font-size: 0.68rem; font-weight: 800; }
    .np-sec-body { padding: 11px 12px; min-width: 0; }

    .np-kv-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(175px, 100%), 1fr)); gap: 7px 10px; min-width: 0; }
    .np-kv { display: flex; flex-direction: column; gap: 1px; padding: 6px 8px; border-radius: 8px; background: var(--bg-base, #f8fafc); border: 1px solid var(--border, #e2e8f0); min-width: 0; }
    .np-kv.full { grid-column: 1 / -1; }
    .np-kv-k { font-family: Arial, verdana, AppleGothic, sans-serif; font-size: 11px; font-weight: 600; color: var(--text-muted, #64748b); }
    .np-kv-v { font-family: Arial, verdana, AppleGothic, sans-serif; font-size: 11.5px; font-weight: 500; line-height: 1.35; color: var(--text-main, #303030); overflow-wrap: anywhere; }
    .np-kv.mono .np-kv-v { font-family: Arial, verdana, AppleGothic, sans-serif; font-size: 11.5px; font-weight: 500; }

    .np-flag-strip { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 9px; }
    .np-flag { padding: 2px 8px; border-radius: 999px; font-size: 0.66rem; font-weight: 700; border: 1px solid var(--border, #cbd5e1); color: var(--text-muted, #94a3b8); }
    .np-flag.on { background: rgba(16,185,129,0.12); color: #059669; border-color: rgba(16,185,129,0.35); }

    .np-subtabs {
        display: flex; flex-wrap: nowrap; align-items: center; gap: 4px;
        margin-bottom: 8px; overflow-x: auto; -webkit-overflow-scrolling: touch;
        scrollbar-width: none; padding: 2px 1px;
    }
    .np-subtabs::-webkit-scrollbar { display: none; }
    /* NDMS Desk Warranty Status & Scheme Strip */
    .np-wty-card { border-radius: 12px; padding: 12px 14px; border: 1px solid var(--border, #e2e8f0); background: var(--surface, #fff); margin-bottom: 10px; }
    .np-wty-card.ok { background: linear-gradient(135deg, rgba(16,185,129,.10), rgba(42,181,165,.05)); border-color: rgba(16,185,129,.35); }
    .np-wty-card.info { background: linear-gradient(135deg, rgba(59,130,246,.10), rgba(42,181,165,.05)); border-color: rgba(59,130,246,.35); }
    .np-wty-card.bad { background: linear-gradient(135deg, rgba(239,68,68,.10), rgba(245,158,11,.05)); border-color: rgba(239,68,68,.35); }
    .np-wty-card.warn { background: linear-gradient(135deg, rgba(245,158,11,.10), rgba(245,158,11,.03)); border-color: rgba(245,158,11,.35); }
    .np-wty-top { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px; }
    .np-wty-main { min-width: 180px; flex: 1 1 220px; }
    .np-wty-kicker { font-size: .64rem; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: var(--text-muted, #64748b); }
    .np-wty-headline { font-size: 1rem; font-weight: 800; color: var(--text-main, #0f172a); margin: 2px 0; }
    .np-wty-card.ok .np-wty-headline { color: #047857; }
    .np-wty-card.bad .np-wty-headline { color: #b91c1c; }
    .np-wty-card.info .np-wty-headline { color: #1d4ed8; }
    .np-wty-card.warn .np-wty-headline { color: #b45309; }
    .np-wty-sub { font-size: .74rem; font-weight: 600; color: var(--text-main, #334155); }
    .np-wty-meta { display: grid; grid-template-columns: repeat(2, minmax(120px, 1fr)); gap: 5px 12px; font-size: .71rem; }
    .np-wty-meta > div { display: flex; flex-direction: column; }
    .np-wty-meta span { font-size: .61rem; font-weight: 700; color: var(--text-muted, #64748b); text-transform: uppercase; }
    .np-wty-meta b { font-weight: 700; color: var(--text-main, #0f172a); }
    .np-wty-note { margin-top: 7px; font-size: .71rem; font-weight: 700; color: #0f766e; }
    .np-pkg-strip { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 9px; padding-top: 8px; border-top: 1px dashed rgba(100,116,139,.25); }
    .np-pkg-pill { font-size: .67rem; font-weight: 700; padding: 3px 8px; border-radius: 999px; border: 1px solid var(--border, #cbd5e1); background: var(--surface, #fff); color: var(--text-muted, #475569); }
    .np-pkg-pill.active { background: rgba(16,185,129,.12); border-color: rgba(16,185,129,.4); color: #047857; }
    .np-pkg-pill.expired { background: rgba(100,116,139,.1); border-color: rgba(100,116,139,.28); color: var(--text-muted, #64748b); }
    .np-scheme-desc { display: inline-block; min-width: 180px; white-space: normal; overflow-wrap: anywhere; line-height: 1.35; }
    /* Individual bordered cards inside each Vehicle tab */
    .np-tab-card { border: 1px solid var(--border, #e2e8f0); border-radius: 10px; background: var(--surface, #fff); overflow: hidden; margin-bottom: 10px; }
    .np-tab-card:last-child { margin-bottom: 0; }
    .np-tab-card-head { padding: 7px 11px; font-size: 0.72rem; font-weight: 800; color: var(--text-main, #0f172a); background: var(--bg-base, #f8fafc); border-bottom: 1px solid var(--border, #e2e8f0); }
    .np-tab-card-body { padding: 10px; min-width: 0; }
    .np-ro-inline-inp { font-family: Arial, verdana, AppleGothic, sans-serif; height: 26px; padding: 0 6px; font-size: 11.5px; font-weight: 500; color: var(--text-main, #303030); width: 100%; }
    .np-ro-inline-inp:disabled { background: transparent; border-color: transparent; padding-left: 0; color: var(--text-main, #303030); opacity: 1; cursor: default; appearance: none; -webkit-appearance: none; resize: none; }
    .np-ro-inline-inp:not(:disabled) { background: var(--surface, #fff); border-color: var(--primary, #2ab5a5); box-shadow: 0 0 0 2px rgba(42,181,165,.15); }
    .np-sec-btn:disabled { opacity: .42; cursor: not-allowed; }
    .np-sec-btn.danger { color: #b91c1c; border-color: rgba(239,68,68,.4); }
    .np-sec-btn.danger:hover:not(:disabled) { background: #ef4444; border-color: #ef4444; color: #fff; }
    .np-tab-table-card .np-tab-card-body { padding: 6px; }
    .np-table-foot { display: flex; justify-content: flex-end; padding: 8px 6px 4px; border-top: 1px solid var(--border, #e2e8f0); margin-top: 6px; }
    /* Compact Warranty Status Summary pinned inside Drawer Header */
    .np-wty-inline { width: 100%; display: flex; flex-direction: column; gap: 4px; padding: 7px 10px; border-radius: 9px; border: 1px solid var(--border, #e2e8f0); background: var(--surface, #fff); }
    .np-wty-inline.ok { background: linear-gradient(135deg, rgba(16,185,129,.10), rgba(42,181,165,.04)); border-color: rgba(16,185,129,.35); }
    .np-wty-inline.info { background: linear-gradient(135deg, rgba(59,130,246,.10), rgba(42,181,165,.04)); border-color: rgba(59,130,246,.35); }
    .np-wty-inline.bad { background: linear-gradient(135deg, rgba(239,68,68,.10), rgba(245,158,11,.04)); border-color: rgba(239,68,68,.35); }
    .np-wty-inline.warn { background: linear-gradient(135deg, rgba(245,158,11,.10), rgba(245,158,11,.03)); border-color: rgba(245,158,11,.35); }
    .np-wty-inline-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .np-wty-inline-detail { font-size: 11px; font-weight: 600; color: var(--text-main, #303030); }
    .np-wty-inline-meta { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 10.5px; color: var(--text-muted, #64748b); }
    .np-wty-inline-meta b { color: var(--text-main, #0f172a); font-weight: 700; }
    .np-wty-ev { color: #0f766e; font-weight: 700; }
    .np-wty-inline-pkgs { display: flex; flex-wrap: wrap; gap: 4px; padding-top: 2px; }
    .np-subtab {
        flex: 0 0 auto; padding: 3px 9px; min-height: 24px; line-height: 1.2;
        border-radius: 999px; border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-base, #f8fafc); color: var(--text-muted, #64748b);
        font-size: 0.66rem; font-weight: 700; cursor: pointer; white-space: nowrap;
        display: inline-flex; align-items: center; gap: 4px;
    }
    .np-subtab.active { background: var(--primary, #2ab5a5); color: #fff; border-color: var(--primary, #2ab5a5); }
    .np-st-cnt { opacity: 0.85; font-size: 0.62rem; }
    .np-subpanel { display: none; min-width: 0; }
    .np-subpanel.active { display: block; }

    /* Custom Modal (Settings / Edit Forms / Confirm) */
    .np-modal-bg {
        position: fixed; inset: 0; z-index: 10040; background: rgba(11,17,32,0.62);
        display: none; align-items: center; justify-content: center;
        padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
    }
    .np-modal-bg.open { display: flex; }
    .np-modal {
        width: min(560px, 100%); max-height: 100%; min-width: 0; background: var(--surface, #fff);
        border: 1px solid var(--border, #e2e8f0); border-radius: 16px; display: flex;
        flex-direction: column; overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,0.32);
    }
    .np-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 15px; border-bottom: 1px solid var(--border, #e2e8f0); flex: 0 0 auto; }
    .np-modal-head h4 { margin: 0; min-width: 0; overflow-wrap: anywhere; font-size: 0.94rem; font-weight: 800; color: var(--text-main, #0f172a); }
    .np-modal-body { padding: 13px 15px; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; flex: 1 1 auto; min-height: 0; min-width: 0; }
    .np-modal-foot { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; padding: 10px 15px; border-top: 1px solid var(--border, #e2e8f0); background: var(--bg-base, #f8fafc); flex: 0 0 auto; }
    .np-modal .np-filter-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .np-modal .supa-actions .btn { white-space: normal; overflow-wrap: anywhere; }
    .np-icon-btn:disabled, .np-act-btn:disabled { opacity: .55; cursor: default; }
    :is(#screen-ndms-portal, .np-drawer-bg, .np-modal-bg) :is(button, summary, input, select, [tabindex]):focus-visible {
        outline: 2px solid var(--primary, #2ab5a5); outline-offset: -2px;
    }

    /* ─── MOBILE LAYOUT (<= 768px) — ZERO HORIZONTAL OVERFLOW, ZERO CLIP ─── */
    @media (max-width: 768px) {
        .np-wrap { gap: 8px; padding: 8px 8px calc(32px + env(safe-area-inset-bottom, 0px)); }
        .np-topbar { grid-template-columns:minmax(0,1fr) auto; padding: 7px 8px; border-radius: 12px; gap: 5px; }
        .np-top-right { grid-column:1/-1; grid-row:2; }
        #screen-ndms-portal .np-back-btn { grid-column:2; grid-row:1; padding:5px 9px; }
        .np-title { font-size: 0.94rem; }
        .np-nav { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); padding:4px; gap:3px; border-radius:10px; }
        .np-nav-btn { padding:4px 3px; font-size:0.68rem; white-space:normal; line-height:1.15; }
        .np-nav-long { display:none; }
        .np-nav-short { display:inline; }
        .np-card { padding: 10px; border-radius: 13px; }
        .np-filter-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px 6px; margin-top:6px; }
        .np-table-wrap { display: block; }
        .np-table th, .np-table td { padding: 8px 9px; }
        .np-drawer { width: 100%; max-width: 100%; height: 100%; }
        .np-d-head { padding: calc(10px + env(safe-area-inset-top, 0px)) 12px 10px; }
        .np-d-actions { padding: 7px 12px; }
        .np-d-body { padding: 10px 12px calc(32px + env(safe-area-inset-bottom, 0px)); gap: 8px; }
        .np-kpi-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
        .np-kv-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; }
        .np-subtab { font-size: 0.63rem; padding: 3px 8px; min-height: 23px; }
        .np-modal-bg { padding: max(8px, env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left)); }
        .np-modal { border-radius: 14px; }
    }
    @media (max-width: 390px) {
        .np-kv-grid { grid-template-columns: 1fr; }
        .np-mcard-grid { grid-template-columns: 1fr; }
        .np-modal .np-filter-grid { grid-template-columns: 1fr; }
    }

    /* ─── ALL 4 AUDIT-IT UI DENSITIES (data-compact="1..4") — PC & MOBILE ─── */
    html[data-compact="1"] .np-wrap { gap: 12px; padding-bottom: calc(36px + env(safe-area-inset-bottom, 0px)); }
    html[data-compact="1"] .np-input { padding: 8px 10px; font-size: 0.82rem; }

    html[data-compact="2"] .np-wrap { padding-inline: 10px; padding-top: 10px; }
    html[data-compact="2"] .np-card { padding: 11px; border-radius: 13px; }
    html[data-compact="2"] .np-nav-btn { padding: 6px 8px; }
    html[data-compact="2"] .np-input { padding: 6px 8px; }
    html[data-compact="2"] .np-kv { padding: 5px 7px; }
    html[data-compact="2"] .np-mcard { padding: 8px 9px; gap: 5px; }

    html[data-compact="3"] .np-wrap { padding-inline: 7px; padding-top: 7px; }
    html[data-compact="3"] .np-wrap { gap: 7px; }
    html[data-compact="3"] .np-topbar { padding: 7px 10px; border-radius: 11px; }
    html[data-compact="3"] .np-card { padding: 8px; border-radius: 11px; }
    html[data-compact="3"] .np-nav { padding: 5px; gap: 4px; }
    html[data-compact="3"] .np-nav-btn { padding: 5px 6px; font-size: 0.72rem; }
    html[data-compact="3"] .np-input { padding: 5px 7px; font-size: 0.75rem; }
    html[data-compact="3"] .np-table th, html[data-compact="3"] .np-table td { padding: 5px 7px; }
    html[data-compact="3"] .np-kv { padding: 4px 6px; }
    html[data-compact="3"] .np-mcard { padding: 7px 8px; gap: 4px; }

    html[data-compact="4"] .np-wrap { padding-inline: 5px; padding-top: 5px; }
    html[data-compact="4"] .np-wrap { gap: 5px; padding-bottom: calc(24px + env(safe-area-inset-bottom, 0px)); }
    html[data-compact="4"] .np-topbar { padding: 6px 8px; border-radius: 9px; gap: 5px; }
    html[data-compact="4"] .np-card { padding: 7px; border-radius: 9px; }
    html[data-compact="4"] .np-nav { padding: 4px; gap: 3px; border-radius: 9px; }
    html[data-compact="4"] .np-nav-btn { padding: 4px 5px; font-size: 0.68rem; border-radius: 7px; }
    html[data-compact="4"] .np-filter-grid { gap: 5px; }
    html[data-compact="4"] .np-input { padding: 4px 6px; font-size: 0.72rem; border-radius: 9999px; }
    html[data-compact="4"] .np-table th, html[data-compact="4"] .np-table td { padding: 4px 5px; font-size: 0.72rem; }
    html[data-compact="4"] .np-kv { padding: 3px 5px; border-radius: 6px; }
    html[data-compact="4"] .np-mcard { padding: 6px 7px; border-radius: 9px; gap: 3px; }
    html[data-compact="4"] .np-d-head { padding: calc(8px + env(safe-area-inset-top, 0px)) 10px 8px; }
    html[data-compact="4"] .np-d-body { padding: 8px 10px calc(24px + env(safe-area-inset-bottom, 0px)); gap: 6px; }
    @media (pointer: coarse) {
        :is(#screen-ndms-portal, .np-drawer-bg, .np-modal-bg) :is(button, summary, .np-input, .np-check-label) { min-height: 40px; touch-action: manipulation; }
        .np-d-close { min-width: 40px; }
    }
    /* Compact mobile controls override the global density without changing desktop. */
    @media (max-width:768px) {
        #screen-ndms-portal .np-wrap { gap:5px; padding:5px 6px calc(24px + env(safe-area-inset-bottom,0px)); }
        #screen-ndms-portal :is(.np-topbar,.np-card) { padding:7px; border-radius:10px; }
        #screen-ndms-portal .np-nav { padding:3px; gap:3px; }
        #screen-ndms-portal .np-nav-btn { min-height:29px; padding:4px 2px; font-size:.67rem; }
        #screen-ndms-portal .np-top-right > :is(.np-status-pill,.np-icon-btn) { height:31px; min-height:31px; padding:3px 4px; font-size:.67rem; gap:3px; }
        #screen-ndms-portal .np-back-btn { min-height:29px; }
        #screen-ndms-portal .np-mode-btn { min-height:26px; padding:3px 7px; font-size:.66rem; }
        #npFilterForm .np-field { gap:2px; }
        #npFilterForm .np-field label { font-size:.65rem; line-height:1.1; }
        #npFilterForm .np-input { height:30px; min-height:30px; padding:4px 10px; font-size:.73rem; border-radius:9999px; }
        #npFilterForm .np-check-label { min-height:29px; padding:4px 5px; font-size:.65rem; line-height:1.15; }
        #npFilterForm .np-filter-toggle { min-height:30px; font-size:.75rem; }
        #npFilterForm .np-filter-actions .np-icon-btn { height:29px; min-height:29px; font-size:.68rem; }
        #screen-ndms-portal .np-res-head { margin-bottom:6px; font-size:.69rem; gap:3px; }
        #screen-ndms-portal .np-empty { padding:13px 6px; }
    }
    @media (max-height: 480px) {
        .np-drawer, .np-modal { overflow-y: auto; overscroll-behavior: contain; }
        .np-d-body, .np-modal-body { flex: 0 0 auto; overflow: visible; }
    }
    @media (prefers-reduced-motion: reduce) {
        .np-drawer-bg, .np-drawer { transition: none; }
    }
    /* ─── GLOBAL ROUNDED UI & ZERO CLIPPING POLISH (NDMS PORTAL) ─── */
    :is(#screen-ndms-portal, #npDrawerBg, #npModalBg) :is(input.np-input, select.np-input, .np-input, .np-act-btn, .np-nav-btn, .np-icon-btn, .np-subtab, .np-mode-btn, .np-sec-btn, .np-chip, .np-btn) {
        border-radius: 999px !important;
    }
    :is(#screen-ndms-portal, #npDrawerBg, #npModalBg) textarea.np-input {
        border-radius: 14px !important;
    }
    :is(#screen-ndms-portal, #npDrawerBg, #npModalBg) .np-sec-head-left > span:first-child {
        white-space: nowrap;
        word-break: normal;
        overflow-wrap: normal;
    }
    :is(#screen-ndms-portal, #npDrawerBg, #npModalBg) :is(.np-kv-v, .np-kv-k, .np-file-lbl, .np-d-sub, .np-d-title) {
        white-space: normal !important;
        overflow: visible !important;
        text-overflow: unset !important;
        overflow-wrap: break-word !important;
    }
    `;

    function injectStyles() {
        if (document.getElementById('ndms-portal-styles')) return;
        const st = document.createElement('style');
        st.id = 'ndms-portal-styles';
        st.textContent = STYLES;
        document.head.appendChild(st);
    }

    function ensureFilters(key) {
        if (!filtersState[key]) filtersState[key] = S.getScreen(key).defaultFilters();
        return filtersState[key];
    }

    function ensureResult(key) {
        if (!resultsState[key]) resultsState[key] = { rows: [], total: 0, page: 1, loading: false, error: '', fetched: false };
        return resultsState[key];
    }

    function isPortalActive() {
        return !!document.getElementById('screen-ndms-portal')?.classList.contains('active');
    }

    function syncOverlayState() {
        const host = document.getElementById('screen-ndms-portal');
        const drawer = document.getElementById('npDrawerBg');
        const modal = document.getElementById('npModalBg');
        if (host) {
            host.inert = drawerOpen || modalOpen;
            host.classList.toggle('np-scroll-locked', drawerOpen || modalOpen);
        }
        if (drawer) drawer.inert = !drawerOpen || modalOpen;
        if (modal) modal.inert = !modalOpen;
    }

    function bindBackdrop(bg, close) {
        let startedOnBackdrop = false;
        bg.addEventListener('pointerdown', e => { startedOnBackdrop = e.target === bg; });
        bg.addEventListener('click', e => {
            if (e.target === bg && (startedOnBackdrop || e.detail === 0)) close();
            startedOnBackdrop = false;
        });
    }

    function ensurePortals() {
        if (!document.getElementById('npDrawerBg')) {
            const bg = document.createElement('div');
            bg.id = 'npDrawerBg';
            bg.className = 'np-drawer-bg';
            bg.inert = true;
            bg.innerHTML = `<div class="np-drawer" role="dialog" aria-modal="true" aria-labelledby="npDTitle">
                <div class="np-d-head">
                    <div class="np-d-title-wrap">
                        <div class="np-d-title-row"><h4 class="np-d-title" id="npDTitle"></h4><span id="npDBadge"></span></div>
                        <div class="np-d-sub" id="npDSub"></div>
                    </div>
                    <button type="button" class="np-d-close" id="npDClose" title="Close" aria-label="Close details"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
                </div>
                <div class="np-d-actions" id="npDActions" style="display:none;"></div>
                <div class="np-d-body" id="npDBody"></div>
            </div>`;
            document.body.appendChild(bg);
            bindBackdrop(bg, closeDrawer);
            bg.querySelector('#npDClose').onclick = () => closeDrawer();
            bg.addEventListener('click', handleDelegatedClick);
            bg.addEventListener('keydown', e => {
                if (e.key === 'Enter' && e.target && e.target.id === 'npVehVinInput') {
                    e.preventDefault();
                    const vin = e.target.value.trim().toUpperCase();
                    if (vin) openDetail('vehicle_manage', { vinNo: vin });
                } else if (e.key === 'Enter' && e.target && e.target.id === 'npRoNoInput') {
                    e.preventDefault();
                    const inqBtn = document.querySelector('[data-ro-act="inquire"]');
                    if (inqBtn) inqBtn.click();
                }
            });
        }
        if (!document.getElementById('npModalBg')) {
            const mb = document.createElement('div');
            mb.id = 'npModalBg';
            mb.className = 'np-modal-bg';
            mb.inert = true;
            mb.innerHTML = `<div class="np-modal" role="dialog" aria-modal="true" aria-labelledby="npMTitle">
                <div class="np-modal-head"><h4 id="npMTitle"></h4><button type="button" class="np-d-close" id="npMClose" aria-label="Close dialog"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button></div>
                <div class="np-modal-body" id="npMBody"></div>
                <div class="np-modal-foot" id="npMFoot"></div>
            </div>`;
            document.body.appendChild(mb);
            bindBackdrop(mb, closeModal);
            mb.querySelector('#npMClose').onclick = () => closeModal();
        }
    }

    function openDrawerShell(title, subtitle, badgeHtml, actionsHtml, bodyHtml) {
        ensurePortals();
        UI.closeKeypad(drawerOpen ? document.getElementById('npDBody') : document.getElementById('screen-ndms-portal'));
        document.getElementById('npDTitle').textContent = title || '';
        document.getElementById('npDSub').textContent = subtitle || '';
        document.getElementById('npDBadge').innerHTML = badgeHtml || '';
        const actEl = document.getElementById('npDActions');
        if (actionsHtml) { actEl.innerHTML = actionsHtml; actEl.style.display = 'flex'; }
        else { actEl.innerHTML = ''; actEl.style.display = 'none'; }
        const bodyEl = document.getElementById('npDBody');
        bodyEl.innerHTML = bodyHtml || '';
        UI.restoreDetails(bodyEl, 'detail:' + (currentDetailCtx?.screenKey || activeKey));
        UI.mountInputs(bodyEl);
        bodyEl.scrollTop = 0;
        const bg = document.getElementById('npDrawerBg');
        bg.classList.add('open');
        if (!drawerOpen) {
            drawerTrigger = document.activeElement;
            drawerOpen = true;
            syncOverlayState();
            document.getElementById('npDClose').focus({ preventScroll: true });
        }
        bg.querySelector('.np-drawer').scrollTop = 0;
    }

    function closeDrawer() {
        if (modalOpen) closeModal();
        const bg = document.getElementById('npDrawerBg');
        UI.closeDropdown(bg, false);
        UI.closeKeypad(bg);
        if (bg) bg.classList.remove('open');
        const wasOpen = drawerOpen;
        drawerOpen = false;
        currentDetailCtx = null;
        syncOverlayState();
        // The drawer belongs to the current screen. Dismiss it synchronously;
        // normalize legacy history entries without triggering a browser navigation.
        if (history.state?.npDrawer && isPortalActive()) {
            try { history.replaceState({ screen: 'screen-ndms-portal' }, '', window.location.href); } catch (_) {}
        }
        if (wasOpen && isPortalActive()) {
            const trigger = drawerTrigger?.isConnected ? drawerTrigger : document.querySelector('.np-nav-btn.active');
            trigger?.focus({ preventScroll: true });
        }
        drawerTrigger = null;
    }

    function openModal(title, bodyHtml, footButtons) {
        ensurePortals();
        UI.closeDropdown(undefined, false);
        UI.closeKeypad();
        modalSequence++;
        if (settingsView) { settingsView.destroy(); settingsView = null; }
        if (!modalOpen) modalTrigger = document.activeElement;
        document.getElementById('npMTitle').textContent = title || '';
        document.getElementById('npMBody').innerHTML = bodyHtml || '';
        UI.restoreDetails(document.getElementById('npMBody'), 'modal:' + title);
        document.querySelectorAll('#npMBody .np-field').forEach(field => {
            const label = field.querySelector('label');
            const input = field.querySelector('input, select');
            if (label && input?.id) label.htmlFor = input.id;
        });
        const foot = document.getElementById('npMFoot');
        foot.innerHTML = '';
        (footButtons || []).forEach(b => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'np-icon-btn' + (b.kind === 'primary' ? ' primary' : '');
            if (b.kind === 'danger') { btn.style.color = '#dc2626'; btn.style.borderColor = 'rgba(239,68,68,0.4)'; }
            btn.textContent = b.label;
            btn.onclick = () => {
                if (b.kind === 'primary' && !UI.normalizeDates(document.getElementById('npMBody'))) return;
                (b.onClick || closeModal)();
            };
            foot.appendChild(btn);
        });
        const bg = document.getElementById('npModalBg');
        bg.classList.add('open');
        modalOpen = true;
        syncOverlayState();
        UI.mountInputs(document.getElementById('npMBody'));
        if (roDropdownCache) {
            document.querySelectorAll('#npMBody select[data-dd-src]').forEach(sel => {
                const src = sel.getAttribute('data-dd-src');
                const list = roDropdownCache[src];
                if (!Array.isArray(list) || !list.length) return;
                const val = sel.value;
                sel.innerHTML = '<option value="">Select</option>' + list.map(([c, n]) => `<option value="${esc(c)}"${c === val ? ' selected' : ''}>${esc(n)}</option>`).join('');
                if (typeof sel._npRebuildDropdown === 'function') sel._npRebuildDropdown();
            });
        }
        document.getElementById('npMBody').scrollTop = 0;
        bg.querySelector('.np-modal').scrollTop = 0;
        document.getElementById('npMClose').focus({ preventScroll: true });
    }

    function closeModal() {
        if (!modalOpen) return;
        modalSequence++;
        const mb = document.getElementById('npModalBg');
        UI.closeDropdown(mb, false);
        UI.closeKeypad(mb);
        if (mb) mb.classList.remove('open');
        modalOpen = false;
        if (settingsView) { settingsView.destroy(); settingsView = null; }
        syncOverlayState();
        if (modalTrigger?.isConnected) modalTrigger.focus({ preventScroll: true });
        modalTrigger = null;
    }

    function openSupabaseModal() {
        openModal('Supabase Remote Bridge Settings', '<div id="npSupaModalMount"></div>', []);
        settingsView = Supa.renderSettingsCard(document.getElementById('npSupaModalMount'), { bare: true });
        UI.mountInputs(document.getElementById('npSupaModalMount'));
    }

    // ─── RENDERING ────────────────────────────────────────────────────────────
    function parseNdmsDateTs(val) {
        if (val == null || val === '') return 0;
        const s = String(val).trim();
        if (!s) return 0;
        let m = s.match(/^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2}))?/);
        if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
        m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
        if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
        m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
        if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
        const t = Date.parse(s);
        return Number.isFinite(t) ? t : 0;
    }

    const _NP_DATE_KEYS = [
        'clmDate', 'roDate', 'repmRoDate', 'saleDate', 'dlvryDate', 'invcDate',
        'irnDate', 'rgstnDate', 'regDate', 'blkRegDate', 'ucSaleDate',
        'applyStrtDate', 'bsFromDate', 'applStrtDate', 'validFromDate', 'errLogdate'
    ];

    function sortRowsNewestFirst(rows) {
        if (!Array.isArray(rows) || rows.length < 2) return Array.isArray(rows) ? rows : [];
        return rows.slice().sort((a, b) => {
            if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return 0;
            let ta = 0, tb = 0;
            for (const k of _NP_DATE_KEYS) {
                if (a[k] || b[k]) {
                    ta = parseNdmsDateTs(a[k]);
                    tb = parseNdmsDateTs(b[k]);
                    if (ta !== tb) return tb - ta;
                }
            }
            const ka = String(a.clmNo || a.roNo || a.repmRoNo || '');
            const kb = String(b.clmNo || b.roNo || b.repmRoNo || '');
            return kb.localeCompare(ka, undefined, { numeric: true });
        });
    }

    function paintStatusPill(st) {
        const el = document.getElementById('npStatusPill');
        if (!el) return;
        let label, tone, description;
        if (!st.configured) {
            if (st.transport === 'local') { label = 'Local'; tone = 'ok'; description = 'Local Bridge'; }
            else { label = 'Set up'; tone = 'warn'; description = 'Set up Supabase'; }
        } else if (!st.enabled) {
            label = 'Paused'; tone = 'warn';
        } else if (st.pcOnline && st.loggedIn) {
            label = 'Online'; tone = 'ok'; description = 'PC Online' + (st.dealerCode ? ' · ' + st.dealerCode : '');
        } else if (st.pcOnline) {
            label = 'Logged out'; tone = 'warn'; description = 'NDMS Logged Out';
        } else if (st.error) {
            label = 'Error'; tone = 'err'; description = 'Bridge Error';
        } else {
            label = 'Offline'; tone = 'err'; description = 'PC Offline';
        }
        const dealer = label === 'Online' ? st.dealerCode : '';
        el.innerHTML = dealer ? `<span class="np-status-copy"><span>${esc(label)}</span><small>${esc(dealer)}</small></span>` : esc(label);
        el.className = 'np-status-pill ' + tone;
        el.title = description || label;
        el.setAttribute('aria-label', description || label);
    }

    function renderFiltersHtml(def) {
        const f = ensureFilters(def.key);
        const modeBar = def.listModes ? `<div class="np-mode-bar">${def.listModes.map(m => {
            const cur = listModes[def.key] || def.listModes[0].key;
            return `<button type="button" class="np-mode-btn${m.key === cur ? ' active' : ''}" data-list-mode="${esc(m.key)}" aria-pressed="${m.key === cur}">${esc(m.label)}</button>`;
        }).join('')}</div>` : '';

        const inputs = Search.orderedFilters(def, listModes[def.key]).map(ctrl => {
            if (ctrl.type === 'check') {
                const checked = f[ctrl.name] === 'Y' || f[ctrl.name] === true;
                return `<label class="np-check-label"><input type="checkbox" data-f="${esc(ctrl.name)}"${checked ? ' checked' : ''}><span>${esc(ctrl.label)}</span></label>`;
            }
            const id = 'np-filter-' + ctrl.name;
            if (ctrl.type === 'select') {
                return `<div class="np-field"><label for="${esc(id)}">${esc(ctrl.label)}</label><select id="${esc(id)}" class="np-input" data-f="${esc(ctrl.name)}">${C.optionsHtml(ctrl.options, f[ctrl.name], ctrl.allLabel !== undefined ? ctrl.allLabel : 'All')}</select></div>`;
            }
            return `<div class="np-field"><label for="${esc(id)}">${esc(ctrl.label)}</label><input id="${esc(id)}" type="${ctrl.type === 'date' ? 'date' : 'text'}" class="np-input" data-f="${esc(ctrl.name)}" value="${esc(f[ctrl.name] || '')}" placeholder="${esc(Search.filterPlaceholder(ctrl))}"${ctrl.upper ? ' autocapitalize="characters" autocorrect="off" spellcheck="false" style="text-transform:uppercase;"' : ''}></div>`;
        }).join('');

        return `<div class="np-card np-filter-card">
            ${modeBar}
            <form id="npFilterForm" class="np-filter-form">
                <details data-np-collapse-key="filters" open>
                    <summary class="np-filter-toggle"><span>Filters</span></summary>
                    <div class="np-filter-body">
                    <div class="np-filter-grid">${inputs}</div>
                    ${def.key === 'freight_claim' ? '<button type="button" class="np-icon-btn np-extra-action" data-remote-act="ui.freightEdit" data-remote-payload="{}">+ New Freight Claim</button>' : ''}
                    </div>
                </details>
                <div class="np-filter-actions">
                    <button type="submit" class="np-icon-btn primary">Search</button>
                    <button type="button" class="np-icon-btn np-clear-btn" id="npClearBtn">Clear</button>
                </div>
            </form>
        </div>`;
    }

    function renderResultsHtml(def) {
        const res = ensureResult(def.key);
        const st = Supa.getStatus();
        let banner = '';
        if (res.error) {
            banner = `<div class="np-banner err"><span>${esc(res.error)}</span><button type="button" class="np-icon-btn" id="npRetryBtn">Retry</button></div>`;
        }

        let body = '';
        if (res.loading) {
            body = `<div class="np-loading"><div class="np-spinner"></div><span>Querying NDMS in real time via Supabase...</span></div>`;
        } else if (!res.fetched) {
            body = `<div class="np-empty">Choose filters and tap <b>Search</b>.</div>`;
        } else if (!res.rows.length) {
            body = `<div class="np-empty">No records matched your query.</div>`;
        } else {
            const head = `<div class="np-res-head"><span>${res.rows.length} of ${res.total} records</span><span>Page ${res.page}</span></div>`;
            const modeDef = def.listModes ? def.listModes.find(m => m.key === (listModes[def.key] || def.listModes[0].key)) : null;
            const cols = (modeDef && modeDef.columns) || def.columns;
            const tbl = S.adaptiveTable(cols, res.rows, {
                rowOffset: (res.page - 1) * Search.PAGE_SIZE,
                rowAttr: (r, idx) => `data-row-idx="${idx}" tabindex="0"`
            });
            const maxPage = Math.max(1, Math.ceil((res.total || res.rows.length) / Search.PAGE_SIZE));
            const pager = maxPage > 1 ? `<div class="np-pager">
                <button type="button" class="np-icon-btn" id="npPrevPage"${res.page <= 1 ? ' disabled' : ''}>← Prev</button>
                <span style="font-size:0.75rem;font-weight:700;color:var(--text-muted,#64748b);">Page ${res.page} / ${maxPage}</span>
                <button type="button" class="np-icon-btn" id="npNextPage"${res.page >= maxPage ? ' disabled' : ''}>Next →</button>
            </div>` : '';
            body = head + tbl + pager;
        }
        return `${banner}<div class="np-card" id="npResultsCard">${body}</div>`;
    }

    function render() {
        const host = document.getElementById('screen-ndms-portal');
        if (!host) return;
        UI.closeDropdown(host, false);
        UI.closeKeypad(host);
        const def = S.getScreen(activeKey);
        const navHtml = S.SCREEN_DEFS.map(s => `<button type="button" class="np-nav-btn${s.key === activeKey ? ' active' : ''}" data-screen-tab="${esc(s.key)}" aria-label="${esc(s.label)}" aria-pressed="${s.key === activeKey}" title="${esc(s.label)}"><span class="np-nav-long">${esc(s.label)}</span><span class="np-nav-short">${esc(s.short || s.label)}</span></button>`).join('')
            + `<button type="button" class="np-nav-btn" id="npOpenNdmsClaimsTab" aria-label="NDMS Claims" title="Open dedicated NDMS Claims screen"><span class="np-nav-long">NDMS Claims</span><span class="np-nav-short">Claims</span></button>`;

        const stTop = Supa.getStatus();
        const topSupaBanner = (!stTop.configured && stTop.transport !== 'local')
            ? `<div class="np-banner" style="margin-top:8px;"><span><b>Supabase is not configured yet.</b> Connect once to access NDMS remotely from any phone or PC.</span><button type="button" class="np-icon-btn primary" id="npBannerSupaBtn">Connect Supabase</button></div>`
            : '';

        host.innerHTML = `<div class="np-wrap">
            <div class="np-topbar">
                <h3 class="np-title">NDMS Portal</h3>
                <div class="np-top-right">
                    <span class="np-status-pill" id="npStatusPill" role="status">Checking</span>
                    <button type="button" class="np-icon-btn" id="npRefreshStatusBtn" title="Refresh Connection" aria-busy="false"><svg class="np-toolbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>Refresh</button>
                    <button type="button" class="np-icon-btn" id="npSupaBtn" title="Supabase Settings"><svg class="np-toolbar-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 13h7l-1 9 10-12h-8l1-8Z"/></svg>Supabase</button>
                </div>
                <button type="button" class="btn np-back-btn" id="npBackBtn"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg> Back</button>
            </div>
            ${topSupaBanner}
            <div class="np-nav" role="tablist" aria-label="NDMS Screens">${navHtml}</div>
            ${renderFiltersHtml(def)}
            <div id="npResultsMount" aria-live="polite">${renderResultsHtml(def)}</div>
        </div>`;

        paintStatusPill(Supa.getStatus());
        bindEvents(host, def);
        UI.restoreDetails(host, 'screen:' + def.key);
        UI.mountInputs(host);
    }

    function collectFiltersFromDom(host, def) {
        const f = ensureFilters(def.key);
        host.querySelectorAll('[data-f]').forEach(el => {
            const k = el.getAttribute('data-f');
            if (el.type === 'checkbox') f[k] = el.checked ? 'Y' : 'N';
            else f[k] = el.value.trim();
        });
        return f;
    }

    function bindEvents(host, def) {
        host.querySelector('#npBackBtn')?.addEventListener('click', () => window.showScreen('screen-menu'));
        host.querySelector('#npRefreshStatusBtn')?.addEventListener('click', async (event) => {
            const button = event.currentTarget;
            const startedAt = Date.now();
            button.disabled = true;
            button.setAttribute('aria-busy', 'true');
            try {
                await Supa.refreshStatus();
                paintStatusPill(Supa.getStatus());
            } catch (err) {
                window.showToast?.('Connection refresh failed.', 'error', 2000);
            } finally {
                const elapsed = Date.now() - startedAt;
                const remaining = Math.max(0, 600 - elapsed);
                setTimeout(() => {
                    button.disabled = false;
                    button.setAttribute('aria-busy', 'false');
                }, remaining);
            }
        });
        host.querySelector('#npSupaBtn')?.addEventListener('click', openSupabaseModal);
        host.querySelector('#npOpenNdmsClaimsTab')?.addEventListener('click', () => {
            if (window.NdmsClaimsModule && typeof window.NdmsClaimsModule.open === 'function') {
                window.NdmsClaimsModule.open();
            } else if (typeof window.showScreen === 'function') {
                window.showScreen('screen-ndms-claims');
            }
        });
        host.querySelectorAll('[data-screen-tab]').forEach(btn => {
            btn.onclick = () => {
                if (activeKey === btn.getAttribute('data-screen-tab')) return;
                collectFiltersFromDom(host, def);
                activeKey = btn.getAttribute('data-screen-tab');
                render();
            };
        });
        host.querySelectorAll('[data-list-mode]').forEach(btn => {
            btn.onclick = () => {
                if (listModes[def.key] === btn.getAttribute('data-list-mode')) return;
                collectFiltersFromDom(host, def);
                listModes[def.key] = btn.getAttribute('data-list-mode');
                render();
                runSearch(def.key, 1);
            };
        });

        const form = host.querySelector('#npFilterForm');
        form?.addEventListener('input', () => collectFiltersFromDom(host, def));
        form?.addEventListener('change', () => collectFiltersFromDom(host, def));
        form?.addEventListener('submit', (e) => {
            e.preventDefault();
            if (!UI.normalizeDates(form)) return;
            collectFiltersFromDom(host, def);
            UI.closeKeypad(host);
            runSearch(def.key, 1, undefined, true);
        });
        host.querySelector('#npClearBtn')?.addEventListener('click', () => {
            filtersState[def.key] = def.defaultFilters();
            resultsState[def.key] = { rows: [], total: 0, page: 1, loading: false, error: '', fetched: false };
            render();
        });
        bindResultEvents(host, def);
    }

    function bindResultEvents(host, def) {
        host.querySelector('#npBannerSupaBtn')?.addEventListener('click', openSupabaseModal);
        host.querySelector('#npRetryBtn')?.addEventListener('click', () => {
            const res = ensureResult(def.key);
            runSearch(def.key, res.page, res.queryFilters);
        });
        host.querySelector('#npPrevPage')?.addEventListener('click', () => {
            const r = ensureResult(def.key);
            if (r.page > 1) runSearch(def.key, r.page - 1, r.queryFilters);
        });
        host.querySelector('#npNextPage')?.addEventListener('click', () => {
            const r = ensureResult(def.key);
            runSearch(def.key, r.page + 1, r.queryFilters);
        });
        host.querySelectorAll('[data-row-idx]').forEach(el => {
            const openRow = () => {
                const idx = Number(el.getAttribute('data-row-idx'));
                const row = ensureResult(def.key).rows[idx];
                if (row) openDetail(def.key, def.detailPayload(row));
            };
            el.onclick = e => {
                if (!e.target.closest('button, a, input, select') && !window.getSelection()?.toString()) openRow();
            };
            el.onkeydown = e => {
                if (e.target === el && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    openRow();
                }
            };
        });
    }

    function renderResults(screenKey) {
        if (activeKey !== screenKey || !isPortalActive()) return;
        const mount = document.getElementById('npResultsMount');
        if (!mount) return;
        const def = S.getScreen(screenKey);
        mount.innerHTML = renderResultsHtml(def);
        bindResultEvents(mount, def);
    }

    function handleDelegatedClick(e) {
        // Clicking the VIN input inside <summary> must NOT toggle <details> collapse/expand
        if (e.target.closest('summary .np-vin-combo input, summary .np-sec-head-actions input, summary .np-sec-head-actions select')) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        // Download Vehicle Management R/O History table as CSV
        const dlBtn = e.target.closest('[data-veh-dl-rohist]');
        if (dlBtn) {
            e.preventDefault();
            e.stopPropagation();
            const card = dlBtn.closest('.np-tab-card');
            const tbl = card ? card.querySelector('table.np-table') : null;
            if (!tbl) return;
            const csvCell = s => '"' + String(s || '').replace(/\s+/g, ' ').trim().replace(/"/g, '""') + '"';
            const lines = [];
            tbl.querySelectorAll('tr').forEach(tr => {
                const cells = Array.from(tr.querySelectorAll('th, td')).map(c => csvCell(c.textContent));
                if (cells.length) lines.push(cells.join(','));
            });
            const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            const vin = (dlBtn.getAttribute('data-vin') || 'vehicle').replace(/[^A-Z0-9_-]/gi, '');
            a.href = url;
            a.download = `RO_History_${vin}.csv`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            return;
        }
        // ─── SHARED INQUIRE / CLEAR / INLINE MODIFY / SAVE / UPLOAD FOR ALL 5 SCREENS ───
        const scrInq = e.target.closest('[data-scr-inquire]');
        if (scrInq) {
            e.preventDefault(); e.stopPropagation();
            const sk = scrInq.getAttribute('data-scr-inquire');
            const inp = document.getElementById(scrInq.getAttribute('data-scr-inp') || '');
            const fld = scrInq.getAttribute('data-scr-field') || '';
            const val = (inp ? inp.value : '').trim().toUpperCase();
            if (!val) { window.showToast?.('Please enter a number to inquire.', 'info', 2200); inp?.focus(); return; }
            const p = {};
            if (sk === 'repair_billing') {
                if (/^R/i.test(val)) { p.sCondition = 'sRoNo'; p.roNo = val; p.sKeyword = val; }
                else { p.sCondition = 'sBillNo'; p.bilngNo = val; p.sKeyword = val; }
            } else {
                p[fld] = val;
            }
            openDetail(sk, p);
            return;
        }
        const scrClr = e.target.closest('[data-scr-clear]');
        if (scrClr) {
            e.preventDefault(); e.stopPropagation();
            const inp = document.getElementById(scrClr.getAttribute('data-scr-clear') || '');
            if (inp) { inp.value = ''; inp.focus(); }
            return;
        }
        const setGrpEdit = (grp, editing) => {
            document.querySelectorAll(`#npDBody [data-edit-grp="${grp}"]`).forEach(el => {
                el.disabled = !editing;
                if (typeof el._npSyncDropdown === 'function') el._npSyncDropdown();
            });
            const map = { wty: ['npWtyModifyBtn', 'npWtySaveBtn', 'npWtyCancelEditBtn'], fr: ['npFrModifyBtn', 'npFrSaveBtn', 'npFrCancelEditBtn'], pwa: ['npPwaModifyBtn', 'npPwaSaveBtn', 'npPwaCancelEditBtn'], acl: ['npAclModifyBtn', 'npAclSaveBtn', 'npAclCancelEditBtn'] }[grp];
            if (map) {
                const [mId, sId, cId] = map;
                const m = document.getElementById(mId), s = document.getElementById(sId), c = document.getElementById(cId);
                if (m) m.style.display = editing ? 'none' : '';
                if (s) s.style.display = editing ? '' : 'none';
                if (c) c.style.display = editing ? '' : 'none';
            }
        };
        const scrEditOn = e.target.closest('[data-scr-edit-on]');
        if (scrEditOn) {
            e.preventDefault(); e.stopPropagation();
            setGrpEdit(scrEditOn.getAttribute('data-scr-edit-on'), true);
            return;
        }
        const scrEditOff = e.target.closest('[data-scr-edit-off]');
        if (scrEditOff) {
            e.preventDefault(); e.stopPropagation();
            const grp = scrEditOff.getAttribute('data-scr-edit-off');
            document.querySelectorAll(`#npDBody [data-edit-grp="${grp}"]`).forEach(el => {
                el.value = el.getAttribute('data-orig') || '';
                if (typeof el._npSyncDropdown === 'function') el._npSyncDropdown();
            });
            setGrpEdit(grp, false);
            return;
        }
        const wtySave = e.target.closest('[data-wty-save]');
        if (wtySave) {
            e.preventDefault(); e.stopPropagation();
            let p = {}; try { p = JSON.parse(wtySave.getAttribute('data-wty-save') || '{}'); } catch (_) {}
            const g = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
            const detail = currentDetailCtx, sourceKey = activeKey;
            execWrite('wty.modify', {
                clmNo: p.clmNo, dlrNo: p.dlrNo, clmVer: p.clmVer,
                formSaveData: {
                    batchNo: g('npWtyBatch'), subltCode: g('npWtySublt'), vndrNo: g('npWtyVndr'),
                    ntrCode: g('npWtyNtrCode'), ntrCodeName: g('npWtyNtrCodeName'),
                    causeCode: g('npWtyCauseCode'), causeCodeName: g('npWtyCauseCodeName'),
                    dtcCode1: g('npWtyDtc1'), dtcCode2: g('npWtyDtc2'), dtcCode3: g('npWtyDtc3'),
                    prblmRmrks: g('npWtyPrblm'), custComplaints: g('npWtyCustCmp'),
                    techDiagnosis: g('npWtyTechDiag'), repairDescription: g('npWtyRepDesc')
                }
            }, 'Warranty Claim updated on NDMS!', () => {
                setGrpEdit('wty', false);
                if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                const r = ensureResult(sourceKey); if (activeKey === sourceKey && r.fetched) runSearch(sourceKey, r.page, r.queryFilters);
            });
            return;
        }
        const wtyPickNature = e.target.closest('[data-wty-pick-nature]');
        if (wtyPickNature) {
            e.preventDefault(); e.stopPropagation();
            let partNoHint = '';
            const cParts = (currentWtyDetail && currentWtyDetail.parts) || [];
            document.querySelectorAll('#npDBody select[data-wty-causal-part]').forEach(sel => {
                if (!partNoHint && sel.value === 'Y') {
                    const idx = Number(sel.getAttribute('data-wty-causal-part'));
                    if (cParts[idx] && cParts[idx].partNo) partNoHint = String(cParts[idx].partNo).trim();
                }
            });
            if (!partNoHint && currentWtyDetail && currentWtyDetail.clmInfo && currentWtyDetail.clmInfo.causePartNo) {
                partNoHint = String(currentWtyDetail.clmInfo.causePartNo).trim();
            }
            openModal('Select Nature Code (L → M → S)', `
                <div class="np-filter-grid" style="margin-bottom:8px;">
                    <div class="np-field" style="grid-column:1/-1;"><label>Level 1 (Large)</label><select class="np-input" id="npNtrL"><option value="">Loading...</option></select></div>
                    <div class="np-field" style="grid-column:1/-1;"><label>Level 2 (Medium)</label><select class="np-input" id="npNtrM"><option value="">Select Level 1 first</option></select></div>
                    <div class="np-field" style="grid-column:1/-1;"><label>Level 3 (Small)</label><select class="np-input" id="npNtrS"><option value="">Select Level 2 first</option></select></div>
                </div>
                <div id="npNtrStatus" style="font-size:11px;color:var(--text-muted,#64748b);"></div>`, [
                { label: 'Cancel', onClick: closeModal },
                { label: 'Apply Nature Code', kind: 'primary', onClick: () => {
                    const sEl = document.getElementById('npNtrS');
                    const mEl = document.getElementById('npNtrM');
                    const lEl = document.getElementById('npNtrL');
                    const chosen = (sEl && sEl.value) ? sEl : ((mEl && mEl.value) ? mEl : lEl);
                    if (!chosen || !chosen.value) { window.showToast?.('Please select a Nature Code.', 'info', 2200); return; }
                    const codeEl = document.getElementById('npWtyNtrCode');
                    const nameEl = document.getElementById('npWtyNtrCodeName');
                    if (codeEl) codeEl.value = chosen.value;
                    if (nameEl) nameEl.value = chosen.options[chosen.selectedIndex]?.textContent || '';
                    closeModal();
                } }
            ]);
            (async () => {
                const lSel = document.getElementById('npNtrL');
                const mSel = document.getElementById('npNtrM');
                const sSel = document.getElementById('npNtrS');
                const fillSel = (sel, rows, placeholder) => {
                    sel.innerHTML = `<option value="">${esc(placeholder)}</option>` + rows.map(x => `<option value="${esc(x.natureCode || x.code || '')}">${esc(x.natureCode || '')} — ${esc(x.natureDesc || x.desc || '')}</option>`).join('');
                    if (typeof sel._npRebuildDropdown === 'function') sel._npRebuildDropdown();
                };
                try {
                    const resL = await Supa.exec('wty.searchNatureL', {});
                    fillSel(lSel, (resL && resL.data) || [], 'Select Level 1');
                    lSel.onchange = async () => {
                        fillSel(mSel, [], 'Loading...');
                        fillSel(sSel, [], 'Select Level 2 first');
                        if (!lSel.value) { fillSel(mSel, [], 'Select Level 1 first'); return; }
                        const resM = await Supa.exec('wty.searchNatureM', { natureCode: lSel.value, sCausalPartNo: partNoHint });
                        fillSel(mSel, (resM && resM.data) || [], 'Select Level 2');
                    };
                    mSel.onchange = async () => {
                        fillSel(sSel, [], 'Loading...');
                        if (!mSel.value) { fillSel(sSel, [], 'Select Level 2 first'); return; }
                        const resS = await Supa.exec('wty.searchNatureS', { natureCode: mSel.value, sCausalPartNo: partNoHint });
                        fillSel(sSel, (resS && resS.data) || [], 'Select Level 3');
                    };
                } catch (err) {
                    const st = document.getElementById('npNtrStatus');
                    if (st) st.textContent = 'Failed to load Nature Codes: ' + ((err && err.message) || err);
                }
            })();
            return;
        }
        const wtyPickCause = e.target.closest('[data-wty-pick-cause]');
        if (wtyPickCause) {
            e.preventDefault(); e.stopPropagation();
            openModal('Select Cause Code', `
                <div class="np-field" style="margin-bottom:8px;"><label>Search Cause Code / Description</label><input class="np-input" id="npCauseSearch" placeholder="Type to filter..."></div>
                <div id="npCauseList" style="max-height:300px;overflow:auto;"><div class="np-empty-mini">Loading Cause Codes from NDMS...</div></div>`, [{ label: 'Close', onClick: closeModal }]);
            (async () => {
                const box = document.getElementById('npCauseList');
                const inp = document.getElementById('npCauseSearch');
                try {
                    const res = await Supa.exec('wty.searchCausalCodes', {});
                    const all = (res && res.data) || [];
                    const paint = () => {
                        const q = (inp?.value || '').trim().toLowerCase();
                        const view = q ? all.filter(x => ((x.causCd || '') + ' ' + (x.occuCausScnEnNm || '')).toLowerCase().includes(q)) : all;
                        if (!view.length) { box.innerHTML = '<div class="np-empty-mini">No matching Cause Codes.</div>'; return; }
                        box.innerHTML = view.map((x, i) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px;border-bottom:1px solid var(--border,#e2e8f0);font-size:11.5px;"><div><b>${esc(x.causCd || '')}</b> — ${esc(x.occuCausScnEnNm || '')}</div><button type="button" class="np-sec-btn primary" data-pick-cause="${i}">Select</button></div>`).join('');
                        box.querySelectorAll('[data-pick-cause]').forEach(b => {
                            b.onclick = () => {
                                const picked = view[Number(b.getAttribute('data-pick-cause'))];
                                const codeEl = document.getElementById('npWtyCauseCode');
                                const nameEl = document.getElementById('npWtyCauseCodeName');
                                if (codeEl) codeEl.value = picked.causCd || '';
                                if (nameEl) nameEl.value = picked.occuCausScnEnNm || '';
                                closeModal();
                            };
                        });
                    };
                    inp?.addEventListener('input', paint);
                    paint();
                } catch (err) {
                    if (box) box.innerHTML = `<div class="np-banner err">${esc((err && err.message) || err)}</div>`;
                }
            })();
            return;
        }
        const wtyClearPrevRo = e.target.closest('[data-wty-clear-prev-ro]');
        if (wtyClearPrevRo) {
            e.preventDefault(); e.stopPropagation();
            ['npWtyPrvsRoNo', 'npWtyPrvRoDt', 'npWtyPrvRoMilg'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.value = '';
            });
            window.showToast?.('Previous R/O cleared.', 'info', 1800);
            return;
        }
        const wtyPickPrevRo = e.target.closest('[data-wty-pick-prev-ro]');
        if (wtyPickPrevRo) {
            e.preventDefault(); e.stopPropagation();
            const info = (currentWtyDetail && currentWtyDetail.clmInfo) || {};
            const cParts = (currentWtyDetail && currentWtyDetail.parts) || [];
            let causalPartNo = info.causePartNo || '';
            document.querySelectorAll('#npDBody select[data-wty-causal-part]').forEach(sel => {
                if (sel.value === 'Y') {
                    const idx = Number(sel.getAttribute('data-wty-causal-part'));
                    if (cParts[idx] && cParts[idx].partNo) causalPartNo = String(cParts[idx].partNo).trim();
                }
            });
            openModal('Select Previous R/O (Spares Warranty)', `
                <div class="np-filter-grid" style="margin-bottom:8px;">
                    <div class="np-field"><label>VIN</label><input class="np-input" id="npPrevRoVin" value="${esc(info.vinNo || '')}" placeholder="VIN No"></div>
                    <div class="np-field"><label>Part No</label><input class="np-input" id="npPrevRoPart" value="${esc(causalPartNo)}" placeholder="Causal Part No"></div>
                    <div class="np-field"><label>R/O No</label><input class="np-input" id="npPrevRoNo" placeholder="Optional R/O No"></div>
                    <div class="np-field"><label>Current Mileage</label><input class="np-input" id="npPrevRoMilg" value="${esc(info.milg || '')}" placeholder="Mileage"></div>
                </div>
                <button type="button" class="np-sec-btn primary" id="npPrevRoSearchBtn">Search Previous R/O</button>
                <div id="npPrevRoRes" style="margin-top:10px;max-height:280px;overflow:auto;"></div>`, [{ label: 'Close', onClick: closeModal }]);
            const doPrevSearch = async () => {
                const box = document.getElementById('npPrevRoRes');
                if (!box) return;
                box.innerHTML = '<div class="np-empty-mini">Searching NDMS Previous R/O records...</div>';
                try {
                    const out = await Supa.exec('wty.searchPrevRo', {
                        sRepmVin: (document.getElementById('npPrevRoVin')?.value || '').trim().toUpperCase(),
                        sPartNo: (document.getElementById('npPrevRoPart')?.value || '').trim().toUpperCase(),
                        sRoNo: (document.getElementById('npPrevRoNo')?.value || '').trim().toUpperCase(),
                        sMilg: (document.getElementById('npPrevRoMilg')?.value || '').trim(),
                        sScrnId: 'PRE'
                    });
                    const rows = (out && out.data) || [];
                    if (!rows.length) { box.innerHTML = '<div class="np-empty-mini">No matching previous R/O records found on NDMS.</div>'; return; }
                    box.innerHTML = rows.map((row, idx) => {
                        const dt = row.repmRoDtime ? C.fmtDate(row.repmRoDtime) : '—';
                        const wt = C.codeLabel(C.WORK_TYPES, row.repmWorkType);
                        return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px;border-bottom:1px solid var(--border,#e2e8f0);font-size:11.5px;"><div><b>${esc(row.repmRoNo || '')}</b> · ${esc(dt)} · ${esc(wt)}<div style="font-size:10.5px;color:var(--text-muted,#64748b);">Mileage: ${esc(row.repmMilg ?? '—')} km · Amt: ${esc(C.fmtAmt(row.repmEstmtAmt))}</div></div><button type="button" class="np-sec-btn primary" data-pick-prev-ro="${idx}">Select</button></div>`;
                    }).join('');
                    box.querySelectorAll('[data-pick-prev-ro]').forEach(b => {
                        b.onclick = () => {
                            const picked = rows[Number(b.getAttribute('data-pick-prev-ro'))];
                            const roEl = document.getElementById('npWtyPrvsRoNo');
                            const dtEl = document.getElementById('npWtyPrvRoDt');
                            const milgEl = document.getElementById('npWtyPrvRoMilg');
                            if (roEl) roEl.value = picked.repmRoNo || '';
                            if (dtEl) {
                                const rawDt = String(picked.repmRoDtime || '');
                                const dm = rawDt.match(/^(\d{4}-\d{2}-\d{2})/);
                                const sl = rawDt.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
                                const dot = rawDt.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
                                dtEl.value = dm ? dm[1] : (sl ? `${sl[3]}-${sl[2]}-${sl[1]}` : (dot ? `${dot[3]}-${dot[2]}-${dot[1]}` : ''));
                            }
                            if (milgEl) milgEl.value = picked.repmMilg != null ? String(picked.repmMilg) : '';
                            window.showToast?.(`Selected Previous R/O: ${picked.repmRoNo || ''}`, 'success', 2200);
                            closeModal();
                        };
                    });
                } catch (err) {
                    box.innerHTML = `<div class="np-banner err">${esc((err && err.message) || err)}</div>`;
                }
            };
            document.getElementById('npPrevRoSearchBtn')?.addEventListener('click', doPrevSearch);
            ['npPrevRoVin', 'npPrevRoPart', 'npPrevRoNo'].forEach(id => {
                document.getElementById(id)?.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); doPrevSearch(); } });
            });
            doPrevSearch();
            return;
        }
        const wtyReg = e.target.closest('[data-wty-register]');
        if (wtyReg) {
            e.preventDefault(); e.stopPropagation();
            const d = currentWtyDetail || {};
            const info = d.clmInfo || {};
            const roNo = info.roNo || '';
            const dlrNo = info.clmDlrNo || '';
            const clmType = info.clmType || '';
            const g = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
            const ntrCode = g('npWtyNtrCode');
            const causeCode = g('npWtyCauseCode');
            const prblmRmrks = g('npWtyPrblm');
            const prvsRoNo = g('npWtyPrvsRoNo');
            const fileDocNo = g('npWtyFileDocNo');
            const errs = [];
            if (!roNo) errs.push('R/O number is missing. Please reload the YTP record.');
            if (!ntrCode) errs.push('Nature Code is required.');
            if (!causeCode) errs.push('Cause Code is required.');
            if (!prblmRmrks) errs.push('Problem Description is required.');
            if (clmType === 'S' && !prvsRoNo) errs.push('Previous R/O is required for Spares Warranty claims.');
            const subltAmt = Number(info.subltAmt || 0);
            const roDateStr = String(info.roDate || '');
            const roYearOk = (() => {
                const dm = roDateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
                if (dm) return (dm[1] + dm[2] + dm[3]) >= '20210101';
                const dot = roDateStr.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
                if (dot) return (dot[3] + dot[2] + dot[1]) >= '20210101';
                return false;
            })();
            if (((subltAmt > 0 && roYearOk) || info.saleCode === 'AA') && !fileDocNo) {
                errs.push('Attachment file is required (Sublet amount > 0 or Sale Code AA). Please upload a file first.');
            }
            const labrList = (d.labor || []).map((l, i) => {
                const sel = document.querySelector(`#npDBody select[data-wty-main-labr="${i}"]`);
                const val = sel ? sel.value : (l.mainYn || 'N');
                return Object.assign({}, l, { mainYn: val || 'N' });
            });
            const partList = (d.parts || []).map((pt, i) => {
                const sel = document.querySelector(`#npDBody select[data-wty-causal-part="${i}"]`);
                const val = sel ? sel.value : (pt.causeYn || 'N');
                return Object.assign({}, pt, { causeYn: val || 'N' });
            });
            const mainLabr = labrList.find(l => l.mainYn === 'Y');
            const causalPart = partList.find(pt => pt.causeYn === 'Y');
            if (labrList.length && !mainLabr) errs.push('Please select at least one Labor row as "Main".');
            if (partList.length && !causalPart) errs.push('Please select at least one Part row as "Causal".');
            if (errs.length) {
                const msg = 'Cannot register claim yet:\n\n• ' + errs.join('\n• ');
                if (typeof window.showAppAlert === 'function') window.showAppAlert(msg);
                else window.showToast?.(errs[0], 'error', 3600);
                return;
            }
            const detail = currentDetailCtx, sourceKey = activeKey;
            openModal('Register Warranty Claim — ' + roNo, `<div style="font-size:0.82rem;line-height:1.5;">Punch new Warranty Claim for R/O <b>${esc(roNo)}</b>?<br><br><b>Nature:</b> ${esc(ntrCode)}<br><b>Cause:</b> ${esc(causeCode)}${mainLabr ? `<br><b>Main Labor:</b> ${esc(mainLabr.labrOrgCode || mainLabr.labrCode || '')}` : ''}${causalPart ? `<br><b>Causal Part:</b> ${esc(causalPart.partNo || '')}` : ''}${prvsRoNo ? `<br><b>Previous R/O:</b> ${esc(prvsRoNo)}` : ''}${fileDocNo ? `<br><b>Attachment:</b> ${esc(g('npWtyFileName') || 'Attached')}` : ''}</div>`, [
                { label: 'Cancel', onClick: closeModal },
                { label: 'Register Claim', kind: 'primary', onClick: () => execWrite('wty.register', {
                    dlrNo,
                    formSaveData: Object.assign({}, info, {
                        roNo, clmType,
                        ntrCode, ntrCodeName: g('npWtyNtrCodeName'),
                        causeCode, causeCodeName: g('npWtyCauseCodeName'),
                        causePartNo: causalPart ? (causalPart.partNo || info.causePartNo || '') : (info.causePartNo || ''),
                        causePartQty: causalPart ? (causalPart.partQty || info.causePartQty || 0) : (info.causePartQty || 0),
                        mainLabrCode: mainLabr ? (mainLabr.labrCode || info.mainLabrCode || '') : (info.mainLabrCode || ''),
                        mainLabrOrgCode: mainLabr ? (mainLabr.labrOrgCode || mainLabr.labrCode || info.mainLabrOrgCode || '') : (info.mainLabrOrgCode || ''),
                        mainLabrQty: mainLabr ? (mainLabr.labrQty || info.mainLabrQty || 0) : (info.mainLabrQty || 0),
                        subltCode: g('npWtySublt'), vndrNo: g('npWtyVndr'), batchNo: g('npWtyBatch'),
                        dtcCode1: g('npWtyDtc1'), dtcCode2: g('npWtyDtc2'), dtcCode3: g('npWtyDtc3'),
                        prblmRmrks, custComplaints: g('npWtyCustCmp'),
                        techDiagnosis: g('npWtyTechDiag'), repairDescription: g('npWtyRepDesc'),
                        prvsRoNo: prvsRoNo || '',
                        prvRoDt: g('npWtyPrvRoDt') || '',
                        prvRoMilg: g('npWtyPrvRoMilg') || '',
                        fileDocNo: fileDocNo || '',
                        fileNo: g('npWtyFileNo') || '1',
                        fileName: g('npWtyFileName') || '',
                        vinImgDocId: g('npWtyVinImgDocId') || '',
                        milgImgDocId: g('npWtyMilgImgDocId') || ''
                    }),
                    gridLabrData: { insertList: labrList, updateList: [], deleteList: [] },
                    gridPartData: { insertList: partList, updateList: [], deleteList: [] }
                }, 'Warranty Claim registered on NDMS!', () => {
                    if (detail && currentDetailCtx === detail && drawerOpen) closeDrawer();
                    const r = ensureResult(sourceKey); if (activeKey === sourceKey && r.fetched) runSearch(sourceKey, r.page, r.queryFilters);
                }) }
            ]);
            return;
        }
        const frSave = e.target.closest('[data-fr-save]');
        if (frSave) {
            e.preventDefault(); e.stopPropagation();
            let p = {}; try { p = JSON.parse(frSave.getAttribute('data-fr-save') || '{}'); } catch (_) {}
            const g = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
            const detail = currentDetailCtx, sourceKey = activeKey;
            execWrite('freight.save', {
                frghtClmNo: p.frghtClmNo,
                formSaveData: {
                    trntrNo: g('npFrTrn'), sendToCode: g('npFrSend'), cnsmtNo: g('npFrCns'),
                    cnsmtDate: g('npFrCnsDt') || null, pcgkCnt: g('npFrPkg'), frghtAmt: g('npFrAmt'),
                    byHandYn: g('npFrByHand'), rmrks: g('npFrRmk')
                }
            }, 'Freight Claim updated on NDMS!', () => {
                setGrpEdit('fr', false);
                if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                const r = ensureResult(sourceKey); if (activeKey === sourceKey && r.fetched) runSearch(sourceKey, r.page, r.queryFilters);
            });
            return;
        }
        const pwaSave = e.target.closest('[data-pwa-save]');
        if (pwaSave) {
            e.preventDefault(); e.stopPropagation();
            let p = {}; try { p = JSON.parse(pwaSave.getAttribute('data-pwa-save') || '{}'); } catch (_) {}
            const g = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
            const detail = currentDetailCtx, sourceKey = activeKey;
            execWrite('pwa.save', {
                pwaRqstNo: p.pwaRqstNo,
                formSaveData: {
                    ispctDate: g('npPwaInspDt') || null,
                    dlrRqstPartAmt: g('npPwaDlrPart'), dlrRqstLabrAmt: g('npPwaDlrLabr'), dlrRqstSubltAmt: g('npPwaDlrSublt'),
                    condDsctn: g('npPwaCond'), causeDsctn: g('npPwaCause'),
                    prvsSvcHstrDsctn: g('npPwaPrevSvc'), dlrRmrks: g('npPwaDlrRmk')
                }
            }, 'PWA Request updated on NDMS!', () => {
                setGrpEdit('pwa', false);
                if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                const r = ensureResult(sourceKey); if (activeKey === sourceKey && r.fetched) runSearch(sourceKey, r.page, r.queryFilters);
            });
            return;
        }
        const pwaSubmit = e.target.closest('[data-pwa-submit]');
        if (pwaSubmit) {
            e.preventDefault(); e.stopPropagation();
            let p = {}; try { p = JSON.parse(pwaSubmit.getAttribute('data-pwa-submit') || '{}'); } catch (_) {}
            const detail = currentDetailCtx, sourceKey = activeKey;
            openModal('Submit PWA Request — ' + (p.pwaRqstNo || ''), `<div style="font-size:0.82rem;line-height:1.5;">Submit PWA <b>${esc(p.pwaRqstNo || '')}</b> to HMIL on live NDMS?</div>`, [
                { label: 'Cancel', onClick: closeModal },
                { label: 'Submit Now', kind: 'primary', onClick: () => execWrite('pwa.save', { pwaRqstNo: p.pwaRqstNo, formSaveData: { pwaStat: 'S' } }, 'PWA submitted on NDMS!', () => {
                    if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                    const r = ensureResult(sourceKey); if (activeKey === sourceKey && r.fetched) runSearch(sourceKey, r.page, r.queryFilters);
                }) }
            ]);
            return;
        }
        const aclSave = e.target.closest('[data-acl-save]');
        if (aclSave) {
            e.preventDefault(); e.stopPropagation();
            let p = {}; try { p = JSON.parse(aclSave.getAttribute('data-acl-save') || '{}'); } catch (_) {}
            const g = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
            const detail = currentDetailCtx, sourceKey = activeKey;
            execWrite('acl.save', { aclNo: p.aclNo, formSaveData: { rmrks: g('npAclRmk') } }, 'ACL updated on NDMS!', () => {
                setGrpEdit('acl', false);
                if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                const r = ensureResult(sourceKey); if (activeKey === sourceKey && r.fetched) runSearch(sourceKey, r.page, r.queryFilters);
            });
            return;
        }
        const billCancel = e.target.closest('[data-bill-cancel]');
        if (billCancel) {
            e.preventDefault(); e.stopPropagation();
            let p = {}; try { p = JSON.parse(billCancel.getAttribute('data-bill-cancel') || '{}'); } catch (_) {}
            const detail = currentDetailCtx, sourceKey = activeKey;
            openModal('Cancel Repair Bill — ' + (p.bilngNo || p.roNo || ''), `
                <div class="np-filter-grid">
                    <div class="np-field" style="grid-column:1/-1;"><label>Cancel Reason*</label><input class="np-input" id="npBillCnclRsn" placeholder="Enter cancel reason"></div>
                    <div class="np-field" style="grid-column:1/-1;"><label>Password*</label><input type="password" class="np-input" id="npBillCnclPwd" placeholder="NDMS cancel password"></div>
                </div>`, [
                { label: 'Keep Bill', onClick: closeModal },
                { label: 'Cancel Bill', kind: 'danger', onClick: () => {
                    const cancelReason = document.getElementById('npBillCnclRsn').value.trim();
                    const cancelPwd = document.getElementById('npBillCnclPwd').value;
                    if (!cancelReason || !cancelPwd) { window.showToast?.('Cancel Reason and Password are required.', 'error', 2800); return; }
                    execWrite('billing.cancel', { roNo: p.roNo, bilngNo: p.bilngNo, cancelReason, cancelPwd }, 'Bill cancelled on NDMS.', () => {
                        if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                        const r = ensureResult(sourceKey); if (activeKey === sourceKey && r.fetched) runSearch(sourceKey, r.page, r.queryFilters);
                    });
                } }
            ]);
            return;
        }
        const scrUp = e.target.closest('[data-scr-upload-img]');
        if (scrUp) {
            e.preventDefault(); e.stopPropagation();
            let meta = {}; try { meta = JSON.parse(scrUp.getAttribute('data-scr-upload-img') || '{}'); } catch (_) {}
            const detail = currentDetailCtx, sourceKey = activeKey;
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.accept = 'image/jpeg,image/png,image/bmp,image/gif,application/pdf,.xls,.xlsx,.doc,.docx';
            inp.onchange = async () => {
                const file = inp.files && inp.files[0];
                if (!file) return;
                if (file.size > 3145728) { window.showToast?.('File must be 3 MB or less (NDMS limit).', 'error', 2800); return; }
                if (!/\.(jpg|jpeg|png|bmp|gif|pdf|xls|xlsx|doc|docx)$/i.test(file.name)) {
                    window.showToast?.('Unsupported file type for NDMS upload.', 'error', 2800);
                    return;
                }
                scrUp.disabled = true;
                try {
                    const base64 = await new Promise((resolve, reject) => {
                        const r = new FileReader();
                        r.onerror = () => reject(new Error('Failed to read file.'));
                        r.onload = () => resolve(String(r.result || ''));
                        r.readAsDataURL(file);
                    });
                    const upRes = await Supa.exec('ro.uploadImage', {
                        slot: meta.slot, fileSection: meta.fileSection, fileName: file.name,
                        mimeType: file.type || 'image/jpeg', base64
                    });
                    if (!upRes || !upRes.fileDocNo) throw new Error('Upload succeeded without fileDocNo.');
                    if (meta.screen === 'wty' && meta.isYtp) {
                        const docId = upRes.fileDocNo;
                        const fileNo = upRes.fileNo || '1';
                        if (meta.slot === 'vin') {
                            const el = document.getElementById('npWtyVinImgDocId'); if (el) el.value = docId;
                        } else if (meta.slot === 'milg') {
                            const el = document.getElementById('npWtyMilgImgDocId'); if (el) el.value = docId;
                        } else {
                            const e1 = document.getElementById('npWtyFileDocNo'); if (e1) e1.value = docId;
                            const e2 = document.getElementById('npWtyFileNo'); if (e2) e2.value = fileNo;
                            const e3 = document.getElementById('npWtyFileName'); if (e3) e3.value = file.name;
                        }
                        const rowEl = document.getElementById('npFileRow_' + meta.slot);
                        if (rowEl) {
                            const lbl = rowEl.querySelector('.np-file-lbl');
                            if (lbl) lbl.textContent = file.name;
                            const btnsEl = rowEl.querySelector('.np-file-btns');
                            if (btnsEl) {
                                const pStr = esc(JSON.stringify({ fileDocNo: docId, fileSection: meta.fileSection, fileNo, fileName: file.name }));
                                const upStr = esc(JSON.stringify(meta));
                                const delStr = esc(JSON.stringify(Object.assign({ fileDocNo: docId, fileNo, fileName: file.name }, meta)));
                                btnsEl.innerHTML = `<button type="button" class="np-sec-btn" data-ro-preview-img='${pStr}' style="height:22px;padding:0 6px;font-size:10.5px;">Preview</button><button type="button" class="np-sec-btn" data-ro-dl-img='${pStr}' style="height:22px;padding:0 6px;font-size:10.5px;">Download</button><button type="button" class="np-sec-btn danger" data-scr-del-img='${delStr}' style="height:22px;padding:0 6px;font-size:10.5px;">Delete</button><button type="button" class="np-sec-btn" data-scr-upload-img='${upStr}' style="height:22px;padding:0 7px;font-size:10.5px;">Upload</button>`;
                            }
                        }
                        window.showToast?.(`Uploaded ${file.name} — ready to Register Claim!`, 'success', 2800);
                        return;
                    }
                    if (meta.screen === 'wty') {
                        const fd = {};
                        if (meta.slot === 'vin') fd.vinImgDocId = upRes.fileDocNo;
                        else if (meta.slot === 'milg') fd.milgImgDocId = upRes.fileDocNo;
                        else { fd.fileDocNo = upRes.fileDocNo; fd.fileDocId = upRes.fileDocNo; }
                        await Supa.exec('wty.modify', { clmNo: meta.clmNo, dlrNo: meta.dlrNo, clmVer: meta.clmVer, formSaveData: fd });
                    } else if (meta.screen === 'freight') {
                        await Supa.exec('freight.save', { frghtClmNo: meta.frghtClmNo, formSaveData: { fileDocId: upRes.fileDocNo } });
                    } else if (meta.screen === 'pwa') {
                        await Supa.exec('pwa.save', { pwaRqstNo: meta.pwaRqstNo, formSaveData: { fileDocId: upRes.fileDocNo } });
                    }
                    window.showToast?.(`Uploaded ${file.name} to NDMS!`, 'success', 2600);
                    if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                    const r = ensureResult(sourceKey); if (activeKey === sourceKey && r.fetched) runSearch(sourceKey, r.page, r.queryFilters);
                } catch (err) {
                    const msg = String((err && err.message) || err);
                    if (typeof window.showAppAlert === 'function') window.showAppAlert('NDMS upload failed:\n\n' + msg);
                    else window.showToast?.(msg, 'error', 3600);
                } finally {
                    scrUp.disabled = false;
                }
            };
            inp.click();
            return;
        }
        const scrDel = e.target.closest('[data-scr-del-img]');
        if (scrDel) {
            e.preventDefault(); e.stopPropagation();
            let p = {}; try { p = JSON.parse(scrDel.getAttribute('data-scr-del-img') || '{}'); } catch (_) {}
            const detail = currentDetailCtx, sourceKey = activeKey;
            openModal('Delete Attached Document', `<div style="font-size:0.82rem;line-height:1.5;">Remove <b>${esc(p.fileName || 'attached file')}</b> from live NDMS?</div>`, [
                { label: 'Keep', onClick: closeModal },
                { label: 'Delete', kind: 'danger', onClick: () => execWrite('ro.deleteImage', { fileDocNo: p.fileDocNo, fileSection: p.fileSection, fileNo: p.fileNo || '1' }, 'File deleted from NDMS.', async () => {
                    if (p.screen === 'wty' && p.isYtp) {
                        if (p.slot === 'vin') {
                            const el = document.getElementById('npWtyVinImgDocId'); if (el) el.value = '';
                        } else if (p.slot === 'milg') {
                            const el = document.getElementById('npWtyMilgImgDocId'); if (el) el.value = '';
                        } else {
                            const e1 = document.getElementById('npWtyFileDocNo'); if (e1) e1.value = '';
                            const e2 = document.getElementById('npWtyFileNo'); if (e2) e2.value = '1';
                            const e3 = document.getElementById('npWtyFileName'); if (e3) e3.value = '';
                        }
                        const rowEl = document.getElementById('npFileRow_' + p.slot);
                        if (rowEl) {
                            const lbl = rowEl.querySelector('.np-file-lbl');
                            if (lbl) lbl.textContent = 'No file';
                            const btnsEl = rowEl.querySelector('.np-file-btns');
                            if (btnsEl) {
                                const metaOnly = { fileSection: p.fileSection, slot: p.slot, screen: p.screen, isYtp: 1, clmNo: p.clmNo, roNo: p.roNo, dlrNo: p.dlrNo, clmVer: p.clmVer };
                                btnsEl.innerHTML = `<button type="button" class="np-sec-btn" data-scr-upload-img='${esc(JSON.stringify(metaOnly))}' style="height:22px;padding:0 7px;font-size:10.5px;">Upload</button>`;
                            }
                        }
                        return;
                    }
                    if (p.screen === 'wty') {
                        const fd = {};
                        if (p.slot === 'vin') fd.vinImgDocId = '';
                        else if (p.slot === 'milg') fd.milgImgDocId = '';
                        else { fd.fileDocNo = ''; fd.fileDocId = ''; }
                        await Supa.exec('wty.modify', { clmNo: p.clmNo, dlrNo: p.dlrNo, clmVer: p.clmVer, formSaveData: fd }).catch(() => {});
                    } else if (p.screen === 'freight') {
                        await Supa.exec('freight.save', { frghtClmNo: p.frghtClmNo, formSaveData: { fileDocId: '' } }).catch(() => {});
                    } else if (p.screen === 'pwa') {
                        await Supa.exec('pwa.save', { pwaRqstNo: p.pwaRqstNo, formSaveData: { fileDocId: '' } }).catch(() => {});
                    }
                    if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                    const r = ensureResult(sourceKey); if (activeKey === sourceKey && r.fetched) runSearch(sourceKey, r.page, r.queryFilters);
                }) }
            ]);
            return;
        }
        // Repair Order: Add scheme (Campaign / TMA / AMC / Free Service) directly to Labor
        const schemeBtn = e.target.closest('[data-ro-add-scheme]');
        if (schemeBtn) {
            e.preventDefault();
            e.stopPropagation();
            let p = {};
            try { p = JSON.parse(schemeBtn.getAttribute('data-ro-add-scheme') || '{}'); } catch (_) {}
            const detail = currentDetailCtx;
            const sourceKey = activeKey;
            const refreshRo = () => {
                if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                const result = ensureResult(sourceKey);
                if (activeKey === sourceKey && result.fetched) runSearch(sourceKey, result.page, result.queryFilters);
            };
            const r = p.row || {};
            if (p.srcType === 'FSV') {
                (async () => {
                    try {
                        const out = await Supa.exec('ro.getFreeSvcLabor', { svcType: r.svcType, roNo: p.roNo });
                        const list = (out && out.freeSvcList) || [];
                        if (!list.length) { window.showToast?.('No free service labor lines returned by NDMS.', 'info', 2500); return; }
                        await execWrite('ro.modify', { roNo: p.roNo, dlrNo: p.dlrNo, gridLabrData: { insertList: list, updateList: [], deleteList: [] } }, 'Free Service labor added.', refreshRo);
                    } catch (err) {
                        window.showToast?.(String((err && err.message) || err), 'error', 3500);
                    }
                })();
            } else {
                const labrRow = Object.assign({}, r, {
                    labrCode: r.labrCode || r.campnNo || r.schmNo || r.amcNo || '',
                    labrOrgCode: r.labrOrgCode || r.campnNo || r.schmNo || r.amcNo || '',
                    labrName: r.labrName || r.campnDesc || r.amcDesc || '',
                    campnNo: r.campnNo || '',
                    tmaSchmNo: r.schmNo || '',
                    issTypeCode: 'C',
                    clmTypeCode: p.srcType === 'TMA' ? 'M' : (p.srcType === 'AMC' ? 'A' : 'C')
                });
                const defIss = labrRow.issTypeCode || 'C';
                const defClm = labrRow.clmTypeCode || 'C';
                openModal(`Add ${p.srcType === 'TMA' ? 'TMA' : (p.srcType === 'AMC' ? 'AMC' : 'Campaign')} to Labor — ${p.roNo || ''}`, `
                    <div class="np-filter-grid">
                        <div class="np-field"><label>Labor / Campaign Code</label><input class="np-input" id="npCmpnCode" value="${esc(labrRow.labrOrgCode)}"></div>
                        <div class="np-field"><label>Description</label><input class="np-input" id="npCmpnName" value="${esc(labrRow.labrName)}"></div>
                        <div class="np-field"><label>Issue Type</label><select class="np-input" id="npCmpnIss">
                            <option value="C"${defIss==='C'?' selected':''}>Claimable</option>
                            <option value="B"${defIss==='B'?' selected':''}>Billable</option>
                            <option value="S"${defIss==='S'?' selected':''}>Free Service</option>
                            <option value="G"${defIss==='G'?' selected':''}>Goodwill</option>
                            <option value="F"${defIss==='F'?' selected':''}>FOC</option>
                        </select></div>
                        <div class="np-field"><label>Claim Type</label><select class="np-input" id="npCmpnClm">
                            <option value="C"${defClm==='C'?' selected':''}>Campaign</option>
                            <option value="W"${defClm==='W'?' selected':''}>Regular</option>
                            <option value="M"${defClm==='M'?' selected':''}>TMA</option>
                            <option value="G"${defClm==='G'?' selected':''}>Goodwill</option>
                            <option value="D"${defClm==='D'?' selected':''}>Free Service Labor Claim</option>
                        </select></div>
                    </div>`, [
                    { label: 'Cancel', onClick: closeModal },
                    { label: 'Add to Labor', kind: 'primary', onClick: () => {
                        const code = document.getElementById('npCmpnCode').value.trim();
                        const name = document.getElementById('npCmpnName').value.trim();
                        const picked = Object.assign({}, labrRow, {
                            roNo: p.roNo || '',
                            dlrNo: p.dlrNo || '',
                            labrCode: code,
                            labrOrgCode: code,
                            labrName: name,
                            issTypeCode: document.getElementById('npCmpnIss').value,
                            clmTypeCode: document.getElementById('npCmpnClm').value,
                            labrQty: 1,
                            labrAmt: Number(labrRow.labrFlatAmt || labrRow.billLabrAmt || labrRow.labrAmt || 0) || 0,
                            labrTotAmt: Number(labrRow.billLabrAmt || labrRow.labrFlatAmt || labrRow.labrTotAmt || 0) || 0
                        });
                        delete picked.rnum; delete picked.regDt; delete picked.updtDt; delete picked.lastUpdtDt;
                        execWrite('ro.modify', { roNo: p.roNo, dlrNo: p.dlrNo, gridLabrData: { insertList: [picked], updateList: [], deleteList: [] } }, 'Added to RO Labor!', refreshRo);
                    } }
                ]);
            }
            return;
        }
        // Repair Order: Remove line (Demand / Labor / Consumable / Deferred)
        const delRow = e.target.closest('[data-ro-del-row]');
        if (delRow) {
            e.preventDefault();
            e.stopPropagation();
            let p = {};
            try { p = JSON.parse(delRow.getAttribute('data-ro-del-row') || '{}'); } catch (_) {}
            const keyMap = { dmnd: 'gridDmndData', labr: 'gridLabrData', consum: 'gridConsumPartData', dfed: 'gridDfedJobData' };
            const gridKey = keyMap[p.kind];
            if (!gridKey) return;
            const detail = currentDetailCtx;
            const sourceKey = activeKey;
            const refreshRo = () => {
                if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                const result = ensureResult(sourceKey);
                if (activeKey === sourceKey && result.fetched) runSearch(sourceKey, result.page, result.queryFilters);
            };
            const body = { roNo: p.roNo, dlrNo: p.dlrNo };
            body[gridKey] = { insertList: [], updateList: [], deleteList: [p.row] };
            openModal('Remove Line', `<div style="font-size:0.82rem;">Remove this <b>${esc(p.kind.toUpperCase())}</b> line from <b>${esc(p.roNo)}</b>?</div>`, [
                { label: 'Keep', onClick: closeModal },
                { label: 'Remove', kind: 'danger', onClick: () => execWrite('ro.modify', body, 'Line removed on NDMS.', refreshRo) }
            ]);
            return;
        }
        // Repair Order: + Add modal (Labor / Cust. Demand / Deferred Job / Consumable)
        const openAddBtn = e.target.closest('[data-ro-open-add]');
        if (openAddBtn) {
            e.preventDefault();
            e.stopPropagation();
            const kind = openAddBtn.getAttribute('data-ro-open-add');
            let ctx = {};
            try { ctx = JSON.parse(openAddBtn.getAttribute('data-ro-ctx') || '{}'); } catch (_) {}
            const detail = currentDetailCtx;
            const sourceKey = activeKey;
            const refreshRo = () => {
                if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                const result = ensureResult(sourceKey);
                if (activeKey === sourceKey && result.fetched) runSearch(sourceKey, result.page, result.queryFilters);
            };
            if (kind === 'labr') {
                openModal('Add Labor — ' + (ctx.roNo || ''), `
                    <div class="np-filter-grid" style="margin-bottom:8px;">
                        <div class="np-field"><label>Labor Code</label><input class="np-input" id="npPopLabrCode" placeholder="Code"></div>
                        <div class="np-field"><label>Description</label><input class="np-input" id="npPopLabrName" placeholder="Name"></div>
                        <div class="np-field" style="grid-column:1/-1;"><label>Issue Type*</label>
                            <select class="np-input" id="npPopLabrIssue">
                                <option value="B">Billable</option>
                                <option value="C">Claimable</option>
                                <option value="S">Free Service</option>
                                <option value="G">Goodwill</option>
                                <option value="F">FOC</option>
                            </select>
                        </div>
                    </div>
                    <button type="button" class="np-sec-btn primary" id="npPopLabrSearch">Search Labor Master</button>
                    <div id="npPopLabrRes" style="margin-top:10px;max-height:280px;overflow:auto;"></div>`, [{ label: 'Close', onClick: closeModal }]);
                const doLabrSearch = async () => {
                    const box = document.getElementById('npPopLabrRes');
                    if (!box) return;
                    box.innerHTML = '<div class="np-empty-mini">Searching NDMS Labor Master...</div>';
                    try {
                        const out = await Supa.exec('ro.searchLabor', {
                            sLabrCode: document.getElementById('npPopLabrCode').value.trim(),
                            sLabrName: document.getElementById('npPopLabrName').value.trim(),
                            sModelCode: ctx.modelCode || '', sVinNo: ctx.vinNo || '', sWorkType: ctx.workType || ''
                        });
                        const rows = (out && out.data) || [];
                        if (!rows.length) { box.innerHTML = '<div class="np-empty-mini">No labor codes found.</div>'; return; }
                        box.innerHTML = rows.map((row, idx) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px;border-bottom:1px solid var(--border,#e2e8f0);font-size:11.5px;"><div style="min-width:0;"><b>${esc(row.labrOrgCode || row.labrCode)}</b> — ${esc(row.labrName || '')}<div style="font-size:10.5px;color:var(--text-muted,#64748b);">Rate: ${esc(row.labrRate ?? '—')} · Amt: ${esc(C.fmtAmt(row.billLabrAmt || row.labrFlatAmt))} · SAC: ${esc(row.sacCode || '—')}</div></div><button type="button" class="np-sec-btn primary" data-pick-labr="${idx}">Add</button></div>`).join('');
                        box.querySelectorAll('[data-pick-labr]').forEach(b => {
                            b.onclick = () => {
                                const iss = document.getElementById('npPopLabrIssue')?.value || 'B';
                                const baseLabr = rows[Number(b.getAttribute('data-pick-labr'))] || {};
                                const amt = Number(baseLabr.labrFlatAmt || baseLabr.billLabrAmt || baseLabr.labrAmt || 0) || 0;
                                const tot = Number(baseLabr.billLabrAmt || baseLabr.labrFlatAmt || baseLabr.labrTotAmt || amt || 0) || 0;
                                const picked = Object.assign({}, baseLabr, {
                                    roNo: ctx.roNo || '',
                                    dlrNo: ctx.dlrNo || '',
                                    labrCode: baseLabr.labrCode || baseLabr.labrOrgCode || '',
                                    labrOrgCode: baseLabr.labrOrgCode || baseLabr.labrCode || '',
                                    issTypeCode: iss,
                                    labrQty: 1,
                                    labrAmt: amt,
                                    labrTotAmt: tot
                                });
                                delete picked.rnum; delete picked.regDt; delete picked.updtDt; delete picked.lastUpdtDt;
                                execWrite('ro.modify', { roNo: ctx.roNo, dlrNo: ctx.dlrNo, gridLabrData: { insertList: [picked], updateList: [], deleteList: [] } }, 'Labor added on NDMS!', refreshRo);
                            };
                        });
                    } catch (err) { box.innerHTML = `<div class="np-banner err">${esc((err && err.message) || err)}</div>`; }
                };
                document.getElementById('npPopLabrSearch')?.addEventListener('click', doLabrSearch);
                ['npPopLabrCode', 'npPopLabrName'].forEach(id => {
                    document.getElementById(id)?.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); doLabrSearch(); } });
                });
                doLabrSearch();
            } else if (kind === 'dmnd' || kind === 'dfed') {
                const isDfed = kind === 'dfed';
                openModal((isDfed ? 'Add Deferred Job — ' : 'Add Customer Demand — ') + (ctx.roNo || ''), `
                    <div class="np-filter-grid" style="margin-bottom:8px;">
                        <div class="np-field" style="grid-column:1/-1;"><label>Category Group</label><select class="np-input" id="npPopDmndGrp"><option value="">Loading...</option></select></div>
                        <div class="np-field" style="grid-column:1/-1;"><label>Advanced Search (Code / Description)</label><input class="np-input" id="npPopDmndFilter" placeholder="Type to filter demands or search..."></div>
                        <div class="np-field" style="grid-column:1/-1;"><label>Remark</label><input class="np-input" id="npPopDmndRmk" placeholder="Optional remark"></div>
                    </div>
                    <div id="npPopDmndRes" style="margin-top:8px;max-height:280px;overflow:auto;"></div>`, [{ label: 'Close', onClick: closeModal }]);
                (async () => {
                    const sel = document.getElementById('npPopDmndGrp');
                    const box = document.getElementById('npPopDmndRes');
                    const flt = document.getElementById('npPopDmndFilter');
                    let lastRows = [];
                    const paintDmndRows = (rows) => {
                        const q = (flt?.value || '').trim().toLowerCase();
                        const view = q ? rows.filter(r0 => ((r0.dmndDmndCode || r0.dmndCode || '') + ' ' + (r0.dmndDmndDsctn || r0.dmndName || '')).toLowerCase().includes(q)) : rows;
                        if (!view.length) { box.innerHTML = '<div class="np-empty-mini">No matching codes.</div>'; return; }
                        box.innerHTML = view.map((row, idx) => {
                            const code = row.dmndDmndCode || row.dmndCode || row.defdCode || '';
                            const name = row.dmndDmndDsctn || row.dmndName || row.defdName || '';
                            return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px;border-bottom:1px solid var(--border,#e2e8f0);font-size:11.5px;"><div style="min-width:0;"><b>${esc(code)}</b> — ${esc(name)}</div><button type="button" class="np-sec-btn primary" data-pick-dmnd="${idx}">Add</button></div>`;
                        }).join('');
                        box.querySelectorAll('[data-pick-dmnd]').forEach(b => {
                            b.onclick = () => {
                                const r0 = view[Number(b.getAttribute('data-pick-dmnd'))];
                                const rmk = document.getElementById('npPopDmndRmk').value.trim();
                                const code = r0.dmndDmndCode || r0.dmndCode || r0.defdCode || '';
                                const name = r0.dmndDmndDsctn || r0.dmndName || r0.defdName || '';
                                const grp = r0.dmndDmndGrpCode || sel.value;
                                const body = { roNo: ctx.roNo, dlrNo: ctx.dlrNo };
                                if (isDfed) {
                                    body.gridDfedJobData = { insertList: [{ roNo: ctx.roNo, dlrNo: ctx.dlrNo, grpCode: grp, defdCode: code, defdName: name, remark: rmk }], updateList: [], deleteList: [] };
                                } else {
                                    body.gridDmndData = { insertList: [{ roNo: ctx.roNo, dlrNo: ctx.dlrNo, dmndGrpCode: grp, dmndCode: code, dmndName: name, dmndType: 'CD', dmndStat: 'N', dmndCheck: 'Y', dmndRect: ' ', remark: rmk || null }], updateList: [], deleteList: [] };
                                }
                                execWrite('ro.modify', body, (isDfed ? 'Deferred job' : 'Customer demand') + ' added!', refreshRo);
                            };
                        });
                    };
                    flt?.addEventListener('input', () => paintDmndRows(lastRows));
                    const loadGrp = async () => {
                        const grpVal = sel.value;
                        box.innerHTML = '<div class="np-empty-mini">Loading codes...</div>';
                        try {
                            if (grpVal === '__ALL__') {
                                if (!window.__ndmsAllDmndCache) {
                                    const allRes = await Promise.all(allGroupCodes.map(gc =>
                                        Supa.exec('ro.searchDemandDetails', { dmndDmndGrpCode: gc }).then(d => (d && d.data) || []).catch(() => [])
                                    ));
                                    window.__ndmsAllDmndCache = allRes.flat();
                                }
                                lastRows = window.__ndmsAllDmndCache;
                            } else if (!grpVal) {
                                lastRows = [];
                            } else {
                                const det = await Supa.exec('ro.searchDemandDetails', { dmndDmndGrpCode: grpVal });
                                lastRows = (det && det.data) || [];
                            }
                            paintDmndRows(lastRows);
                        } catch (err) { box.innerHTML = `<div class="np-banner err">${esc((err && err.message) || err)}</div>`; }
                    };
                    let allGroupCodes = [];
                    try {
                        const out = await Supa.exec('ro.searchDemandGroups', {});
                        const groups = (out && out.data) || [];
                        allGroupCodes = groups.map(g => g.dmndDmndCode || g.dmndGrpCode || g.grpCode || '').filter(Boolean);
                        sel.innerHTML = '<option value="__ALL__" selected>All Categories (Search All)</option>' + groups.map(g => {
                            const code = g.dmndDmndCode || g.dmndGrpCode || g.grpCode || '';
                            const label = g.dmndDmndDsctn || g.dmndGrpName || g.grpName || code;
                            return `<option value="${esc(code)}">${esc(code)} — ${esc(label)}</option>`;
                        }).join('');
                        if (typeof sel._npRebuildDropdown === 'function') sel._npRebuildDropdown();
                        sel.onchange = loadGrp;
                        loadGrp();
                    } catch (err) {
                        sel.innerHTML = '<option value="">Failed to load</option>';
                        if (typeof sel._npRebuildDropdown === 'function') sel._npRebuildDropdown();
                        box.innerHTML = `<div class="np-banner err">${esc((err && err.message) || err)}</div>`;
                    }
                })();
            } else if (kind === 'consum') {
                openModal('Add Consumable Part — ' + (ctx.roNo || ''), `
                    <div class="np-filter-grid" style="margin-bottom:8px;">
                        <div class="np-field"><label>Part No</label><input class="np-input" id="npPopConNo" placeholder="Part No"></div>
                        <div class="np-field"><label>Part Name</label><input class="np-input" id="npPopConName" placeholder="Name"></div>
                    </div>
                    <button type="button" class="np-sec-btn primary" id="npPopConSearch">Search Consumables</button>
                    <div id="npPopConRes" style="margin-top:10px;max-height:280px;overflow:auto;"></div>`, [{ label: 'Close', onClick: closeModal }]);
                const doConSearch = async () => {
                    const box = document.getElementById('npPopConRes');
                    if (!box) return;
                    box.innerHTML = '<div class="np-empty-mini">Searching NDMS...</div>';
                    try {
                        const out = await Supa.exec('ro.searchConsumable', { sPartNo: document.getElementById('npPopConNo').value.trim(), sPartName: document.getElementById('npPopConName').value.trim() });
                        const rows = (out && out.data) || [];
                        if (!rows.length) { box.innerHTML = '<div class="np-empty-mini">No consumables found.</div>'; return; }
                        box.innerHTML = rows.map((row, idx) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px;border-bottom:1px solid var(--border,#e2e8f0);font-size:11.5px;"><div><b>${esc(row.partNo || '')}</b> — ${esc(row.partName || '')}</div><button type="button" class="np-sec-btn primary" data-pick-con="${idx}">Add</button></div>`).join('');
                        box.querySelectorAll('[data-pick-con]').forEach(b => {
                            b.onclick = () => execWrite('ro.modify', { roNo: ctx.roNo, dlrNo: ctx.dlrNo, gridConsumPartData: { insertList: [rows[Number(b.getAttribute('data-pick-con'))]], updateList: [], deleteList: [] } }, 'Consumable added!', refreshRo);
                        });
                    } catch (err) { box.innerHTML = `<div class="np-banner err">${esc((err && err.message) || err)}</div>`; }
                };
                document.getElementById('npPopConSearch')?.addEventListener('click', doConSearch);
                ['npPopConNo', 'npPopConName'].forEach(id => {
                    document.getElementById(id)?.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); doConSearch(); } });
                });
                doConSearch();
            }
            return;
        }
        // Repair Order: Preview / Download already-uploaded image from NDMS
        const imgPrevBtn = e.target.closest('[data-ro-preview-img]');
        if (imgPrevBtn) {
            e.preventDefault();
            e.stopPropagation();
            let p = {};
            try { p = JSON.parse(imgPrevBtn.getAttribute('data-ro-preview-img') || '{}'); } catch (_) {}
            openModal('Image Preview — ' + (p.fileName || 'Image'), '<div class="np-loading"><div class="np-spinner"></div><span>Loading image from NDMS...</span></div>', [{ label: 'Close', onClick: closeModal }]);
            (async () => {
                try {
                    const res = await Supa.exec('ro.getFileDataUrl', p);
                    const bodyEl = document.querySelector('#npModalBg .np-modal-body');
                    if (bodyEl) {
                        const mime = String(res.mimeType || '').toLowerCase();
                        const fname = String(res.fileName || p.fileName || 'file');
                        if (mime.startsWith('image/') || /\.(jpg|jpeg|png|gif|bmp|webp)$/i.test(fname)) {
                            bodyEl.innerHTML = `<div style="text-align:center;"><img src="${esc(res.dataUrl)}" alt="${esc(fname)}" style="max-width:100%;max-height:65vh;border-radius:8px;border:1px solid var(--border,#e2e8f0);"></div>`;
                        } else if (mime === 'application/pdf' || /\.pdf$/i.test(fname)) {
                            bodyEl.innerHTML = `<iframe src="${esc(res.dataUrl)}" title="${esc(fname)}" style="width:100%;height:65vh;border:1px solid var(--border,#e2e8f0);border-radius:8px;background:#fff;"></iframe>`;
                        } else {
                            bodyEl.innerHTML = `<div style="padding:20px;text-align:center;font-size:0.84rem;color:var(--text-main,#0f172a);">Preview not supported for <b>${esc(fname)}</b> (${esc(mime || 'document')}). Click <b>Download</b> below to open it.</div>`;
                        }
                    }
                    const footEl = document.getElementById('npMFoot');
                    if (footEl) {
                        const dlBtn = document.createElement('button');
                        dlBtn.type = 'button';
                        dlBtn.className = 'np-sec-btn primary';
                        dlBtn.textContent = 'Download';
                        dlBtn.onclick = () => {
                            const a = document.createElement('a');
                            a.href = res.dataUrl;
                            a.download = String(res.fileName || p.fileName || 'ndms_file').replace(/[^a-zA-Z0-9._-]/g, '_');
                            document.body.appendChild(a); a.click(); a.remove();
                        };
                        footEl.prepend(dlBtn);
                    }
                } catch (err) {
                    const bodyEl = document.querySelector('#npModalBg .np-modal-body');
                    if (bodyEl) bodyEl.innerHTML = `<div class="np-banner err">${esc((err && err.message) || err)}</div>`;
                }
            })();
            return;
        }
        const imgDlBtn = e.target.closest('[data-ro-dl-img]');
        if (imgDlBtn) {
            e.preventDefault();
            e.stopPropagation();
            let p = {};
            try { p = JSON.parse(imgDlBtn.getAttribute('data-ro-dl-img') || '{}'); } catch (_) {}
            (async () => {
                window.showToast?.('Downloading image from NDMS...', 'info', 1800);
                try {
                    const res = await Supa.exec('ro.getFileDataUrl', p);
                    const a = document.createElement('a');
                    a.href = res.dataUrl;
                    a.download = String(res.fileName || p.fileName || 'ndms_file').replace(/[^a-zA-Z0-9._-]/g, '_');
                    document.body.appendChild(a); a.click(); a.remove();
                    window.showToast?.('Downloaded ' + (res.fileName || 'image'), 'success', 2000);
                } catch (err) {
                    window.showToast?.(String((err && err.message) || err), 'error', 3000);
                }
            })();
            return;
        }
        const imgDelBtn = e.target.closest('[data-ro-del-img]');
        if (imgDelBtn) {
            e.preventDefault();
            e.stopPropagation();
            let p = {};
            try { p = JSON.parse(imgDelBtn.getAttribute('data-ro-del-img') || '{}'); } catch (_) {}
            const partJson = imgDelBtn.getAttribute('data-part-json') || '';
            const detail = currentDetailCtx;
            const sourceKey = activeKey;
            const refreshRo = () => {
                if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                const result = ensureResult(sourceKey);
                if (activeKey === sourceKey && result.fetched) runSearch(sourceKey, result.page, result.queryFilters);
            };
            openModal('Delete Uploaded Image', `<div style="font-size:0.82rem;line-height:1.5;">Remove <b>${esc(p.fileName || 'uploaded image')}</b> from live NDMS?</div>`, [
                { label: 'Cancel', onClick: closeModal },
                { label: 'Delete Image', kind: 'danger', onClick: () => {
                    (async () => {
                        try {
                            await Supa.exec('ro.deleteImage', { fileDocNo: p.fileDocNo, fileSection: p.fileSection, fileNo: p.fileNo || '1' });
                            const rawSlot = String(p.slot || '');
                            const modBody = { roNo: p.roNo, dlrNo: p.dlrNo };
                            if (rawSlot === 'vin') modBody.formSaveData = { vinImgfileDocId: '' };
                            else if (rawSlot === 'milg') modBody.formSaveData = { milgImgfileDocId: '' };
                            else if (rawSlot === 'campaign') modBody.formSaveData = { campaignImgfileDocId: '' };
                            else if (rawSlot.startsWith('part_') && partJson) {
                                const pRow = JSON.parse(partJson);
                                modBody.gridPartData = {
                                    insertList: [],
                                    updateList: [Object.assign({}, pRow, { reppImgDocId: '', reppImgFileNo: '', reppImgDocName: '' })],
                                    deleteList: []
                                };
                            }
                            await Supa.exec('ro.modify', modBody);
                            closeModal();
                            window.showToast?.('Image deleted from NDMS.', 'success', 2400);
                            refreshRo();
                        } catch (err) {
                            const msg = String((err && err.message) || err);
                            if (typeof window.showAppAlert === 'function') window.showAppAlert('Delete image failed:\n\n' + msg);
                            else window.showToast?.(msg, 'error', 3400);
                        }
                    })();
                } }
            ]);
            return;
        }
        // Repair Order: Edit Issue Type / Claim Type on existing Labor or Part row
        const editLineBtn = e.target.closest('[data-ro-edit-line]');
        if (editLineBtn) {
            e.preventDefault();
            e.stopPropagation();
            let ctx = {};
            try { ctx = JSON.parse(editLineBtn.getAttribute('data-ro-edit-line') || '{}'); } catch (_) {}
            const isLabr = ctx.kind === 'labr';
            const row = ctx.row || {};
            const codeLbl = isLabr ? (row.labrOrgCode || row.labrCode || '') : (row.partNo || '');
            const descLbl = isLabr ? (row.labrName || '') : (row.partDesc || '');
            const issOpts = (roDropdownCache && roDropdownCache.issueTypeList && roDropdownCache.issueTypeList.length)
                ? roDropdownCache.issueTypeList
                : [['B', 'Billable'], ['C', 'Claimable'], ['S', 'Free Service'], ['G', 'Goodwill'], ['F', 'FOC']];
            const clmOpts = (roDropdownCache && roDropdownCache.claimTypeList && roDropdownCache.claimTypeList.length)
                ? roDropdownCache.claimTypeList
                : [['G', 'Goodwill'], ['W', 'Regular'], ['P', 'Paint'], ['S', 'Spares'], ['C', 'Campaign'], ['U', 'Used Car'], ['M', 'TMA'], ['D', 'Free Service Labor Claim']];
            const detail = currentDetailCtx;
            const sourceKey = activeKey;
            const refreshRo = () => {
                if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                const result = ensureResult(sourceKey);
                if (activeKey === sourceKey && result.fetched) runSearch(sourceKey, result.page, result.queryFilters);
            };
            openModal(`Edit ${isLabr ? 'Labor' : 'Part'} — ${codeLbl}`, `
                <div style="font-size:11.5px;color:var(--text-muted,#64748b);margin-bottom:8px;">${esc(descLbl)}</div>
                <div class="np-filter-grid">
                    <div class="np-field"><label>Issue Type</label><select class="np-input" id="npEditLineIss">${issOpts.map(([c, n]) => `<option value="${esc(c)}"${row.issTypeCode === c ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
                    <div class="np-field"><label>Claim Type</label><select class="np-input" id="npEditLineClm"><option value="">— None —</option>${clmOpts.map(([c, n]) => `<option value="${esc(c)}"${row.clmTypeCode === c ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
                </div>`, [
                { label: 'Cancel', onClick: closeModal },
                { label: 'Save Changes', kind: 'primary', onClick: () => {
                    const updated = Object.assign({}, row, {
                        issTypeCode: document.getElementById('npEditLineIss').value,
                        clmTypeCode: document.getElementById('npEditLineClm').value
                    });
                    const body = { roNo: ctx.roNo, dlrNo: ctx.dlrNo };
                    if (isLabr) body.gridLabrData = { insertList: [], updateList: [updated], deleteList: [] };
                    else body.gridPartData = { insertList: [], updateList: [updated], deleteList: [] };
                    execWrite('ro.modify', body, `${isLabr ? 'Labor' : 'Part'} updated on NDMS!`, refreshRo);
                } }
            ]);
            return;
        }
        // Repair Order: Image Upload button (Mileage / VIN / Campaign / Claimable Part)
        const upBtn = e.target.closest('[data-ro-upload-img]');
        if (upBtn) {
            e.preventDefault();
            e.stopPropagation();
            const rawSlot = upBtn.getAttribute('data-ro-upload-img') || '';
            const slotKey = rawSlot.startsWith('part_') ? 'part' : rawSlot;
            const roNo = upBtn.getAttribute('data-ro') || '';
            const dlrNo = upBtn.getAttribute('data-dlr') || '';
            const partJson = upBtn.getAttribute('data-part-json') || '';
            const detail = currentDetailCtx;
            const sourceKey = activeKey;
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.accept = 'image/jpeg,image/png,image/bmp,image/gif';
            inp.onchange = async () => {
                const file = inp.files && inp.files[0];
                if (!file) return;
                if (file.size > 3145728) { window.showToast?.('Image must be 3 MB or less (NDMS limit).', 'error', 2800); return; }
                const lbl = document.getElementById('npImgLabel_' + rawSlot);
                const prevText = lbl ? lbl.textContent : '';
                if (lbl) lbl.textContent = 'Uploading...';
                upBtn.disabled = true;
                try {
                    const base64 = await new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onerror = () => reject(new Error('Failed to read image file.'));
                        reader.onload = () => {
                            const dataUrl = String(reader.result || '');
                            if (file.size <= 140 * 1024) { resolve(dataUrl); return; }
                            const img = new Image();
                            img.onerror = () => resolve(dataUrl);
                            img.onload = () => {
                                const maxDim = 1280;
                                let w = img.width, h = img.height;
                                if (w > maxDim || h > maxDim) {
                                    const s = maxDim / Math.max(w, h);
                                    w = Math.round(w * s); h = Math.round(h * s);
                                }
                                const cv = document.createElement('canvas');
                                cv.width = w; cv.height = h;
                                const ctx2 = cv.getContext('2d');
                                ctx2.drawImage(img, 0, 0, w, h);
                                resolve(cv.toDataURL('image/jpeg', 0.78));
                            };
                            img.src = dataUrl;
                        };
                        reader.readAsDataURL(file);
                    });
                    const mimeType = base64.startsWith('data:image/jpeg') ? 'image/jpeg' : (file.type || 'image/jpeg');
                    const uploadName = mimeType === 'image/jpeg' ? file.name.replace(/\.[^.]+$/, '.jpg') : file.name;
                    const upRes = await Supa.exec('ro.uploadImage', {
                        slot: slotKey,
                        fileName: uploadName,
                        mimeType,
                        base64
                    });
                    if (!upRes || !upRes.fileDocNo) throw new Error('Upload succeeded without fileDocNo.');
                    // Link uploaded fileDocNo to the RO / Part on NDMS immediately
                    const modBody = { roNo, dlrNo };
                    if (slotKey === 'vin') modBody.formSaveData = { vinImgfileDocId: upRes.fileDocNo };
                    else if (slotKey === 'milg') modBody.formSaveData = { milgImgfileDocId: upRes.fileDocNo };
                    else if (slotKey === 'campaign') modBody.formSaveData = { campaignImgfileDocId: upRes.fileDocNo };
                    else if (slotKey === 'part' && partJson) {
                        const pRow = JSON.parse(partJson);
                        modBody.gridPartData = {
                            insertList: [],
                            updateList: [Object.assign({}, pRow, { reppImgDocId: upRes.fileDocNo, reppImgFileNo: upRes.fileNo || '1', reppImgDocName: uploadName })],
                            deleteList: []
                        };
                    }
                    await Supa.exec('ro.modify', modBody);
                    if (lbl) lbl.textContent = uploadName;
                    window.showToast?.(`Uploaded ${uploadName} to NDMS!`, 'success', 2800);
                    if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                    const result = ensureResult(sourceKey);
                    if (activeKey === sourceKey && result.fetched) runSearch(sourceKey, result.page, result.queryFilters);
                } catch (err) {
                    if (lbl) lbl.textContent = prevText;
                    const msg = String((err && err.message) || err);
                    if (typeof window.showAppAlert === 'function') window.showAppAlert('NDMS image upload failed:\n\n' + msg);
                    else window.showToast?.(msg, 'error', 3600);
                } finally {
                    upBtn.disabled = false;
                }
            };
            inp.click();
            return;
        }
        // Repair Order header actions (Inquire / Clear / inline Modify / Save / Close [Normal or Clopen] / Download Dealer PDF)
        const roAct = e.target.closest('[data-ro-act]');
        if (roAct) {
            e.preventDefault();
            e.stopPropagation();
            const act = roAct.getAttribute('data-ro-act');
            const roInput = document.getElementById('npRoNoInput');
            const roNo = (roAct.getAttribute('data-ro') || (roInput ? roInput.value : '')).trim().toUpperCase();
            const dlrNo = roAct.getAttribute('data-dlr') || '';
            const setRoEdit = (editing) => {
                document.querySelectorAll('#npDBody [data-ro-field="1"]').forEach(el => {
                    el.disabled = !editing;
                    if (typeof el._npSyncDropdown === 'function') el._npSyncDropdown();
                });
                const m = document.getElementById('npRoModifyBtn');
                const s = document.getElementById('npRoSaveBtn');
                const c = document.getElementById('npRoCancelEditBtn');
                if (m) m.style.display = editing ? 'none' : '';
                if (s) s.style.display = editing ? '' : 'none';
                if (c) c.style.display = editing ? '' : 'none';
            };
            const detail = currentDetailCtx;
            const sourceKey = activeKey;
            const refreshRo = () => {
                if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                const result = ensureResult(sourceKey);
                if (activeKey === sourceKey && result.fetched) runSearch(sourceKey, result.page, result.queryFilters);
            };
            if (act === 'inquire') {
                if (!roNo) { window.showToast?.('Please enter an R/O No, VIN, or Reg. No.', 'info', 2200); roInput?.focus(); return; }
                const isRoFormat = /^R\d/i.test(roNo);
                if (isRoFormat) {
                    openDetail('repair_order', { roNo });
                } else {
                    const isVinFormat = /^[A-Z0-9]{17}$/i.test(roNo);
                    const qFilters = isVinFormat
                        ? { sVinNo: roNo, sRgstnNo: '', sRoNo: '', sRoStrtDate: '', sRoFnshDate: '' }
                        : { sRgstnNo: roNo, sVinNo: '', sRoNo: '', sRoStrtDate: '', sRoFnshDate: '' };
                    (async () => {
                        window.showToast?.(`Searching R/O by ${isVinFormat ? 'VIN' : 'Reg. No.'}: ${roNo}...`, 'info', 2200);
                        try {
                            const out = await Supa.exec('ro.list', qFilters);
                            const rows = sortRowsNewestFirst((out && out.data) || []);
                            if (rows.length > 0 && rows[0].roNo) {
                                openDetail('repair_order', { roNo: rows[0].roNo });
                            } else {
                                openDetail('repair_order', { roNo });
                            }
                        } catch (err) {
                            window.showToast?.(String((err && err.message) || err), 'error', 3500);
                        }
                    })();
                }
            } else if (act === 'clear') {
                if (roInput) { roInput.value = ''; roInput.focus(); }
            } else if (act === 'quickFill') {
                setRoEdit(true);
                const setVal = (id, val) => {
                    const el = document.getElementById(id);
                    if (!el) return;
                    el.value = val;
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                    if (typeof el._npSyncDropdown === 'function') el._npSyncDropdown();
                };
                // Exact F2/F3 preset from NDMS Desk content.js roHotkeysDefaults
                setVal('npRoWorkType', 'AR');      // Accidental Repair (NOT AC/Accessaries!)
                setVal('npRoSaEmp', '196');        // ANIL KUMAR
                setVal('npRoStatNew', 'UR');       // Under Repair
                setVal('npRoInctType', 'N');       // None
                setVal('npRoFiDone', 'Y');
                setVal('npRoFiName', '2010030274');// MOHD ZAHID AHMED
                setVal('npRoRtDone', 'Y');
                setVal('npRoRtName', '37');        // MOHD. OSAMA
                window.showToast?.('Quick-Fill (F2/F3) applied! Adding General Checkup demand...', 'info', 2500);
                // Directly add General Checkup (GE / GEN1) + save preset fields in ONE call and refresh UI
                if (roNo) {
                    const g = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
                    const gc = id => { const el = document.getElementById(id); return el && el.checked ? 'Y' : 'N'; };
                    execWrite('ro.modify', {
                        roNo, dlrNo,
                        formSaveData: {
                            roStatNew: g('npRoStatNew'),
                            workType: g('npRoWorkType'),
                            inctType: g('npRoInctType'),
                            saEmpNo: g('npRoSaEmp'),
                            fiDone: g('npRoFiDone'),
                            fiName: g('npRoFiName'),
                            rtDone: g('npRoRtDone'),
                            rtName: g('npRoRtName'),
                            mobSvcYn: gc('npRoMobSvcYn'),
                            dryWashYn: gc('npRoDryWashYn'),
                            ersYn: gc('npRoErsYn'),
                            noneYn: gc('npRoNoneYn')
                        },
                        gridDmndData: {
                            insertList: [{
                                roNo,
                                dlrNo,
                                dmndGrpCode: 'GE',
                                dmndCode: 'GEN1',
                                dmndName: 'General Checkup',
                                dmndType: 'PR',
                                dmndStat: 'N',
                                dmndCheck: 'Y',
                                dmndRect: ' ',
                                remark: null
                            }],
                            updateList: [],
                            deleteList: []
                        }
                    }, 'Quick-Fill saved & General Checkup (GEN1) added!', refreshRo);
                }
            } else if (act === 'register') {
                const g = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
                const gc = id => { const el = document.getElementById(id); return el && el.checked ? 'Y' : 'N'; };
                openModal('Register Repair Order on NDMS',
                    `<div style="font-size:0.82rem;line-height:1.5;">Submit <b>Register</b> for R/O <b>${esc(roNo || '(New)')}</b> on live NDMS?</div>`,
                    [
                        { label: 'Cancel', onClick: closeModal },
                        { label: 'Register Now', kind: 'primary', onClick: () => execWrite('ro.register', {
                            roNo, dlrNo,
                            formSaveData: {
                                roStatNew: g('npRoStatNew'),
                                workType: g('npRoWorkType'),
                                inctType: g('npRoInctType'),
                                saEmpNo: g('npRoSaEmp'),
                                milg: g('npRoMilg'),
                                estmtAmt: g('npRoEstmtAmt'),
                                promDate: g('npRoPromDate') || null,
                                revPromDate: g('npRoRevPromDate') || null,
                                ccYn: g('npRoCcYn'),
                                tagNo: g('npRoTagNo'),
                                delayRsnCode: g('npRoDelayCode'),
                                tchnEmpNo: g('npRoTech1'),
                                tchnEmpNo2: g('npRoTech2'),
                                tchnEmpNo3: g('npRoTech3'),
                                fiDone: g('npRoFiDone'),
                                fiName: g('npRoFiName'),
                                rtDone: g('npRoRtDone'),
                                rtName: g('npRoRtName'),
                                pickDrop: g('npRoPickDrop'),
                                mobileSer: g('npRoMobSer'),
                                noJobYn: g('npRoNoJob'),
                                custWaitYn: g('npRoCustWait'),
                                qkSvc: g('npRoQkSvc'),
                                qsType: g('npRoQsType'),
                                mobSvcYn: gc('npRoMobSvcYn'),
                                dryWashYn: gc('npRoDryWashYn'),
                                ersYn: gc('npRoErsYn'),
                                noneYn: gc('npRoNoneYn')
                            }
                        }, 'R/O registered on NDMS!', refreshRo) }
                    ]
                );
            } else if (act === 'modify') {
                setRoEdit(true);
                document.getElementById('npRoMilg')?.focus();
            } else if (act === 'cancelEdit') {
                document.querySelectorAll('#npDBody [data-ro-field="1"]').forEach(el => {
                    const orig = el.getAttribute('data-orig') || '';
                    if (el.type === 'checkbox') el.checked = orig === 'Y';
                    else el.value = orig;
                    if (typeof el._npSyncDropdown === 'function') el._npSyncDropdown();
                });
                setRoEdit(false);
            } else if (act === 'save') {
                const g = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
                const gc = id => { const el = document.getElementById(id); return el && el.checked ? 'Y' : 'N'; };
                execWrite('ro.modify', {
                    roNo, dlrNo,
                    formSaveData: {
                        roStatNew: g('npRoStatNew'),
                        workType: g('npRoWorkType'),
                        inctType: g('npRoInctType'),
                        saEmpNo: g('npRoSaEmp'),
                        milg: g('npRoMilg'),
                        estmtAmt: g('npRoEstmtAmt'),
                        promDate: g('npRoPromDate') || null,
                        revPromDate: g('npRoRevPromDate') || null,
                        ccYn: g('npRoCcYn'),
                        tagNo: g('npRoTagNo'),
                        delayRsnCode: g('npRoDelayCode'),
                        tchnEmpNo: g('npRoTech1'),
                        tchnEmpNo2: g('npRoTech2'),
                        tchnEmpNo3: g('npRoTech3'),
                        fiDone: g('npRoFiDone'),
                        fiName: g('npRoFiName'),
                        rtDone: g('npRoRtDone'),
                        rtName: g('npRoRtName'),
                        pickDrop: g('npRoPickDrop'),
                        mobileSer: g('npRoMobSer'),
                        noJobYn: g('npRoNoJob'),
                        custWaitYn: g('npRoCustWait'),
                        qkSvc: g('npRoQkSvc'),
                        qsType: g('npRoQsType'),
                        mobSvcYn: gc('npRoMobSvcYn'),
                        dryWashYn: gc('npRoDryWashYn'),
                        ersYn: gc('npRoErsYn'),
                        noneYn: gc('npRoNoneYn')
                    }
                }, 'Repair Order updated on NDMS!', () => { setRoEdit(false); refreshRo(); });
            } else if (act === 'close') {
                openModal('Close Repair Order — ' + roNo,
                    `<div style="font-size:0.82rem;line-height:1.5;color:var(--text-main,#0f172a);">Choose how you want to close <b>${esc(roNo)}</b> on live NDMS:</div>`,
                    [
                        { label: 'Cancel', onClick: closeModal },
                        { label: 'Normal Close', kind: 'primary', onClick: () => execWrite('ro.close', { roNo, dlrNo, mode: 'normal' }, 'R/O closed (Normal).', refreshRo) },
                        { label: 'Clopen Force Close', kind: 'danger', onClick: () => execWrite('ro.close', { roNo, dlrNo, mode: 'clopen' }, 'R/O closed (Clopen Force Close).', refreshRo) }
                    ]
                );
            } else if (act === 'syncParts') {
                execWrite('ro.syncParts', { roNo, dlrNo }, 'Parts synced from NDMS.', refreshRo);
            } else if (act === 'downloadPdf') {
                (async () => {
                    window.showToast?.('Generating Dealer R/O PDF...', 'info', 2000);
                    try {
                        const bundle = await Supa.exec('ro.getDealerPrintData', { roNo, dlrNo });
                        downloadDealerRoPdf(bundle);
                    } catch (err) {
                        window.showToast?.(String((err && err.message) || err), 'error', 3500);
                    }
                })();
            }
            return;
        }
        // Vehicle Core Details header actions (Inquire / Clear / inline Modify / Save / Cancel)
        const vehAct = e.target.closest('[data-veh-act]');
        if (vehAct) {
            e.preventDefault();
            e.stopPropagation();
            const act = vehAct.getAttribute('data-veh-act');
            const input = document.getElementById('npVehVinInput');
            const regNoEl = document.getElementById('npVehRegNoInput');
            const regDtEl = document.getElementById('npVehRegDateInput');
            const makerEl = document.getElementById('npVehMakerInput');
            const modBtn = document.getElementById('npVehModifyBtn');
            const saveBtn = document.getElementById('npVehSaveBtn');
            const canBtn = document.getElementById('npVehCancelBtn');
            const setEditMode = (editing) => {
                [regNoEl, regDtEl, makerEl].forEach(el => {
                    if (el) {
                        el.disabled = !editing;
                        if (typeof el._npSyncDropdown === 'function') el._npSyncDropdown();
                    }
                });
                if (modBtn) modBtn.style.display = editing ? 'none' : '';
                if (saveBtn) saveBtn.style.display = editing ? '' : 'none';
                if (canBtn) canBtn.style.display = editing ? '' : 'none';
            };
            if (act === 'inquire') {
                const vin = (input ? input.value : '').trim().toUpperCase();
                if (!vin) {
                    window.showToast?.('Please enter a VIN number.', 'info', 2200);
                    input?.focus();
                    return;
                }
                openDetail('vehicle_manage', { vinNo: vin });
            } else if (act === 'clear') {
                if (input) {
                    input.value = '';
                    input.focus();
                }
            } else if (act === 'modify') {
                setEditMode(true);
                regNoEl?.focus();
            } else if (act === 'cancel') {
                [regNoEl, regDtEl, makerEl].forEach(el => { if (el) el.value = el.getAttribute('data-orig') || ''; });
                setEditMode(false);
            } else if (act === 'save') {
                const vin = (vehAct.getAttribute('data-vin') || (input ? input.value : '')).trim().toUpperCase();
                const payload = {
                    vinNo: vin,
                    rgstnNo: (regNoEl ? regNoEl.value : '').trim().toUpperCase(),
                    rgstnDate: (regDtEl && regDtEl.value) ? regDtEl.value : null,
                    makerType: makerEl ? makerEl.value : ''
                };
                const detail = currentDetailCtx;
                const sourceKey = activeKey;
                execWrite('vehicle.update', payload, 'Vehicle updated on NDMS!', () => {
                    [regNoEl, regDtEl, makerEl].forEach(el => { if (el) el.setAttribute('data-orig', el.value); });
                    setEditMode(false);
                    if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
                    const result = ensureResult(sourceKey);
                    if (activeKey === sourceKey && result.fetched) runSearch(sourceKey, result.page, result.queryFilters);
                });
            }
            return;
        }
        // Remote action inside <summary> — prevent collapsing <details>
        const summaryAct = e.target.closest('summary [data-remote-act]');
        if (summaryAct) {
            e.preventDefault();
            e.stopPropagation();
            const act = summaryAct.getAttribute('data-remote-act');
            let payload = {};
            try { payload = JSON.parse(summaryAct.getAttribute('data-remote-payload') || '{}'); } catch (_) {}
            handleRemoteUiAction(act, payload);
            return;
        }
        // Sub-tab switcher inside drawer
        const st = e.target.closest('[data-subtab-group]');
        if (st) {
            const grp = st.getAttribute('data-subtab-group');
            const key = st.getAttribute('data-subtab-key');
            document.querySelectorAll(`[data-subtab-group="${grp}"]`).forEach(b => b.classList.toggle('active', b.getAttribute('data-subtab-key') === key));
            document.querySelectorAll(`[data-subpanel-group="${grp}"]`).forEach(p => p.classList.toggle('active', p.getAttribute('data-subpanel-key') === key));
            return;
        }
        // Cross-screen jump
        const jp = e.target.closest('[data-jump-screen]');
        if (jp) {
            const target = jp.getAttribute('data-jump-screen');
            let payload = {};
            try { payload = JSON.parse(jp.getAttribute('data-jump-payload') || '{}'); } catch (_) {}
            jumpToScreen(target, payload);
            return;
        }
        // Remote action / modal trigger
        const actBtn = e.target.closest('[data-remote-act]');
        if (actBtn) {
            const act = actBtn.getAttribute('data-remote-act');
            let payload = {};
            try { payload = JSON.parse(actBtn.getAttribute('data-remote-payload') || '{}'); } catch (_) {}
            handleRemoteUiAction(act, payload);
        }
    }

    function revealSearchResults(screenKey) {
        if (!window.matchMedia('(max-width:768px)').matches) return;
        requestAnimationFrame(() => {
            if (activeKey !== screenKey || !isPortalActive() || drawerOpen || modalOpen) return;
            const host = document.getElementById('screen-ndms-portal');
            const results = document.getElementById('npResultsMount');
            if (host && results && results.getBoundingClientRect().top > host.getBoundingClientRect().top + host.clientHeight * .4) {
                results.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
            }
        });
    }

    async function runSearch(screenKey, pageIndex, queryFilters, reveal = false) {
        const def = S.getScreen(screenKey);
        const f = { ...(queryFilters || ensureFilters(screenKey)) };
        // Each search owns its result object. A later query or Clear invalidates it.
        const res = { rows: [], total: 0, page: pageIndex || 1, loading: true, error: '', fetched: false, queryFilters: f };
        resultsState[screenKey] = res;
        renderResults(screenKey);
        try {
            const status = await Supa.refreshStatus();
            if (status.error) {
                throw new Error('Connection to the NDMS bridge is unavailable. Please check your internet connection and Supabase service, then retry.');
            }
            if (status.transport === 'local' || (status.configured && status.enabled)) {
                if (!status.pcOnline) {
                    throw new Error('NDMS is offline. Please check that the host PC and NDMS Desk extension are running, then retry.');
                }
                if (!status.siteOpen) {
                    throw new Error('NDMS portal is not open on the host PC. Open the NDMS portal and retry.');
                }
                if (!status.loggedIn) {
                    throw new Error('NDMS is open but not logged in. Please sign in to NDMS on the host PC, then retry.');
                }
            }
            const query = Search.prepare(def, listModes[screenKey], f, res.page);
            res.queryFilters = query.values;
            const out = await Search.verifiedPage(Supa.exec, query.action, query.payload, status.dealerCode);
            res.rows = sortRowsNewestFirst(out.rows);
            res.total = out.total;
            res.fetched = true;
        } catch (err) {
            res.error = String((err && err.message) || err);
        } finally {
            res.loading = false;
            if (resultsState[screenKey] === res) {
                renderResults(screenKey);
                if (reveal && res.fetched) revealSearchResults(screenKey);
            }
        }
    }

    let roDropdownCache = null;

    async function hydrateRoDropdowns(container) {
        if (!container) return;
        const ctxAtStart = currentDetailCtx;
        const selects = container.querySelectorAll('select[data-dd-src]');
        if (!selects.length) return;
        try {
            if (!roDropdownCache) roDropdownCache = await Supa.exec('ro.getDropdowns', {});
        } catch (_) {
            return;
        }
        if (currentDetailCtx !== ctxAtStart || !drawerOpen || !container.isConnected) return;
        const dd = roDropdownCache || {};
        selects.forEach(sel => {
            const src = sel.getAttribute('data-dd-src');
            const val = sel.getAttribute('data-dd-val') || '';
            const fb = sel.getAttribute('data-dd-fallback') || '';
            const list = dd[src];
            if (!Array.isArray(list) || !list.length) return;
            const hasVal = list.some(([c]) => c === val);
            let html = '<option value="">Select</option>';
            if (val && !hasVal) html += `<option value="${esc(val)}" selected>${esc(fb || val)}</option>`;
            html += list.map(([c, n]) => `<option value="${esc(c)}"${c === val ? ' selected' : ''}>${esc(n)}</option>`).join('');
            sel.innerHTML = html;
            sel.value = val;
            if (typeof sel._npRebuildDropdown === 'function') sel._npRebuildDropdown();
        });
    }

    function downloadDealerRoPdf(bundle) {
        const jspdfLib = window.jspdf;
        if (!jspdfLib || !jspdfLib.jsPDF) {
            window.showToast?.('PDF library not loaded.', 'error', 2500);
            return;
        }
        const pd = (bundle && bundle.printData) || {};
        const pr = pd.roInfo || {};
        const r = Object.assign({}, (bundle && bundle.roInfo) || {}, pr);
        const labr = (bundle && bundle.labor) || [];
        const parts = (bundle && bundle.parts) || [];
        const dmnd = (pd.data && pd.data.length) ? pd.data : ((bundle && bundle.demands) || []);
        const dfed = pd.Deffered_Print || [];
        const doc = new jspdfLib.jsPDF({ orientation: 'p', unit: 'pt', format: 'a4' });
        const pdfAmt = v => String(C.fmtAmt(v)).replace(/\u20B9/g, 'Rs. ');
        const wrapPdf = (txt, maxW = 515) => doc.splitTextToSize(String(txt || ''), maxW);
        doc.setFontSize(13);
        doc.text(String(r.dlrTradenm || r.dlrNameWithoutNum || r.dlrName || 'HYUNDAI DEALER').trim(), 40, 34);
        doc.setFontSize(8.5);
        let hy = 47;
        if (r.dlrAddr) {
            const addrLines = wrapPdf(String(r.dlrAddr).trim());
            doc.text(addrLines, 40, hy);
            hy += addrLines.length * 10 + 2;
        }
        doc.text([r.dlrGstNo ? 'GST: ' + r.dlrGstNo : '', r.dlrPhone ? 'Ph: ' + r.dlrPhone : '', r.email || ''].filter(Boolean).join('   |   '), 40, hy);
        hy += 18;
        doc.setFontSize(12);
        doc.text(`REPAIR ORDER (DEALER COPY) - ${r.roNo || ''}`, 40, hy);
        hy += 15;
        doc.setFontSize(8.5);
        doc.text(`R/O Date: ${r.roDate || C.fmtDateTime(r.roDate)}   |   Work Type: ${r.workTypeName || C.codeLabel(C.WORK_TYPES, r.workType)}   |   SA: ${r.saEmpName || r.saEmpNo || ''}   |   Tech: ${r.tchnEmpName || ''}`, 40, hy);
        hy += 13;
        doc.text(`Customer: ${r.custName || ''}   |   Mobile: ${r.custMobile || ''}   |   Email: ${r.custMail || ''}`, 40, hy);
        hy += 13;
        if (r.custAddr) {
            const cAddr = wrapPdf(`Address: ${r.custAddr}`);
            doc.text(cAddr, 40, hy);
            hy += cAddr.length * 10 + 3;
        }
        doc.text(`VIN: ${r.vinNo || ''}   |   Reg No: ${r.rgstnNo || ''}   |   Model: ${r.modelName || r.modelCode || ''}   |   Color: ${r.exColorName || ''}`, 40, hy);
        hy += 13;
        doc.text(`Engine: ${r.engneNo || ''}   |   Mileage: ${C.fmtNum(r.milg)} km   |   Prom. Time: ${r.promDate || ''}   |   Sale Date: ${C.fmtDate(r.saleDate)}`, 40, hy);
        let y = hy + 18;
        if (doc.autoTable) {
            if (dmnd.length) {
                doc.setFontSize(9.5); doc.text('Customer Demands & Road Test', 40, y);
                doc.autoTable({ startY: y + 5, head: [['Type', 'Description', 'Remarks']], body: dmnd.map(x => [x.redmTypeName || x.dmndGrpCode || '', x.dmndDsctn || x.dmndName || '', x.dmndPrblmRmrks || x.remark || '']), styles: { fontSize: 7.5 }, margin: { left: 40, right: 40 } });
                y = doc.lastAutoTable.finalY + 14;
            }
            if (labr.length) {
                doc.setFontSize(9.5); doc.text('Labor', 40, y);
                doc.autoTable({ startY: y + 5, head: [['Code', 'Description', 'Issue', 'Rate', 'Qty', 'Total']], body: labr.map(x => [x.labrOrgCode || x.labrCode || '', x.labrName || '', C.codeLabel(C.ISSUE_TYPES, x.issTypeCode), String(x.labrRate ?? ''), String(x.labrQty ?? ''), pdfAmt(x.labrTotAmt || x.labrAmt)]), styles: { fontSize: 7.5 }, margin: { left: 40, right: 40 } });
                y = doc.lastAutoTable.finalY + 14;
            }
            if (parts.length) {
                doc.setFontSize(9.5); doc.text('Parts', 40, y);
                doc.autoTable({ startY: y + 5, head: [['Part No', 'Description', 'Issue', 'Qty', 'Price', 'Amount']], body: parts.map(x => [x.partNo || '', x.partDesc || '', C.codeLabel(C.ISSUE_TYPES, x.issTypeCode), String(x.partQty ?? ''), pdfAmt(x.partListPrce), pdfAmt(x.partAmt)]), styles: { fontSize: 7.5 }, margin: { left: 40, right: 40 } });
                y = doc.lastAutoTable.finalY + 14;
            }
            if (dfed.length) {
                doc.setFontSize(9.5); doc.text('Deferred Jobs', 40, y);
                doc.autoTable({ startY: y + 5, head: [['Code', 'Description', 'Remark']], body: dfed.map(x => [x.defdCode || '', x.defdName || '', x.remark || '']), styles: { fontSize: 7.5 }, margin: { left: 40, right: 40 } });
                y = doc.lastAutoTable.finalY + 14;
            }
        }
        if (y > 740) { doc.addPage(); y = 40; }
        doc.setFontSize(9.5);
        doc.text(`Total Amt: ${pdfAmt(pd.totAmt || r.totAmt)}   |   Ext. Warranty: ${pd.extWartYn === 'true' ? 'Yes' : 'No'}   |   RSA: ${pd.rsaYn === 'true' ? 'Yes' : 'No'}`, 40, y);
        doc.setFontSize(8);
        doc.text('Customer Signature: __________________________', 40, y + 36);
        doc.text('Service Advisor Signature: __________________________', 310, y + 36);
        const fname = `Repair_Order_Dealer_${String(r.roNo || 'RO').replace(/[^A-Z0-9_-]/gi, '')}.pdf`;
        doc.save(fname);
        window.showToast?.(`Downloaded ${fname}`, 'success', 2600);
    }

    async function openDetail(screenKey, payload) {
        const def = S.getScreen(screenKey);
        const context = { screenKey, payload };
        currentDetailCtx = context;
        openDrawerShell(def.label, 'Loading live data from NDMS...', '', '', '<div class="np-loading"><div class="np-spinner"></div><span>Fetching complete record from NDMS...</span></div>');
        try {
            const data = await Supa.exec(def.detailAction, payload);
            if (currentDetailCtx !== context || !drawerOpen || !isPortalActive()) return;
            currentWtyDetail = (screenKey === 'warranty_claim') ? (data || null) : null;
            const view = def.renderDetail(data || {});
            openDrawerShell(view.title, view.subtitle, view.badge, view.actions, view.bodyHtml);
            if (screenKey === 'repair_order') hydrateRoDropdowns(document.getElementById('npDBody'));
        } catch (err) {
            if (currentDetailCtx !== context || !drawerOpen || !isPortalActive()) return;
            openDrawerShell(def.label, 'Failed to load', '<span class="np-badge err">Error</span>', '',
                `<div class="np-banner err"><span>${esc((err && err.message) || err)}</span><button type="button" class="np-icon-btn" id="npDetailRetry">Retry</button></div>`);
            document.getElementById('npDetailRetry')?.addEventListener('click', () => openDetail(screenKey, payload));
        }
    }

    function jumpToScreen(screenKey, payload) {
        if (!isPortalActive()) { open(screenKey, payload); return; }
        activeKey = S.getScreen(screenKey).key;
        screenKey = activeKey;
        const p = payload || {};
        if (p.openDetail) {
            render();
            openDetail(screenKey, p);
            return;
        }
        closeDrawer();
        const f = ensureFilters(screenKey);
        Object.keys(p).forEach(k => { if (k !== 'autoSearch') f[k] = p[k]; });
        render();
        if (p.autoSearch) runSearch(screenKey, 1);
    }

    // ─── SAFE REMOTE WRITE ACTION MODALS ──────────────────────────────────────
    async function execWrite(action, body, successMsg, refreshFn) {
        if (writePending) {
            window.showToast?.('An NDMS action is still running.', 'info', 2000);
            return;
        }
        writePending = true;
        const sequence = modalSequence;
        const buttons = Array.from(document.querySelectorAll('#npMFoot button, #npRoSaveBtn, #npVehSaveBtn, #npWtySaveBtn, #npFrSaveBtn, #npPwaSaveBtn, #npAclSaveBtn')).filter(btn => !btn.disabled);
        buttons.forEach(btn => { btn.disabled = true; });
        try {
            await Supa.exec(action, body);
            if (modalSequence === sequence) closeModal();
            if (typeof window.showToast === 'function') window.showToast(successMsg || 'Updated on NDMS!', 'success', 3000);
            if (typeof refreshFn === 'function') refreshFn();
        } catch (err) {
            if (typeof window.showAppAlert === 'function') window.showAppAlert('NDMS action failed:\n\n' + ((err && err.message) || err));
            else window.showToast?.(String((err && err.message) || err), 'error', 4000);
        } finally {
            writePending = false;
            buttons.forEach(btn => { btn.disabled = false; });
        }
    }

    function handleRemoteUiAction(act, p) {
        const detail = currentDetailCtx;
        const sourceKey = activeKey;
        const refreshCurrent = () => {
            if (!isPortalActive()) return;
            if (detail && currentDetailCtx === detail && drawerOpen) openDetail(detail.screenKey, detail.payload);
            const result = ensureResult(sourceKey);
            if (activeKey === sourceKey && result.fetched) runSearch(sourceKey, result.page, result.queryFilters);
        };

        if (act === 'ui.vehicleInsurance') {
            const v = p.vehicleInfo || {};
            openModal('Update New Insurance Policy — ' + (p.vinNo || ''), `
                <div class="np-filter-grid">
                    <div class="np-field" style="grid-column:1/-1;"><label>Insurance Company*</label><select class="np-input" id="npInsComp">${C.optionsHtml(C.INSU_COMPANIES, v.insuCmpnCode, 'Select')}</select></div>
                    <div class="np-field"><label>Policy No*</label><input class="np-input" id="npInsNo" value="${esc(v.insuPlcyNo || '')}"></div>
                    <div class="np-field"><label>HIIB Y/N</label><select class="np-input" id="npInsHap"><option value="N"${v.hapYn!=='Y'?' selected':''}>NONE HIIB</option><option value="Y"${v.hapYn==='Y'?' selected':''}>HIIB</option></select></div>
                    <div class="np-field"><label>Start Date*</label><input type="date" class="np-input" id="npInsFrom" value=""></div>
                    <div class="np-field"><label>End Date*</label><input type="date" class="np-input" id="npInsTo" value=""></div>
                    <div class="np-field"><label>State</label><select class="np-input" id="npInsState">${C.optionsHtml(C.STATES, v.insuStateCode, 'Select')}</select></div>
                    <div class="np-field"><label>GST No</label><input class="np-input" id="npInsGst" value="${esc(v.insuGstNo || '')}"></div>
                    <div class="np-field" style="grid-column:1/-1;"><label>Address</label><input class="np-input" id="npInsAddr" value="${esc(v.insuAddr || '')}"></div>
                </div>`, [
                { label: 'Cancel', onClick: closeModal },
                { label: 'Save Policy on NDMS', kind: 'primary', onClick: () => execWrite('vehicle.saveInsurance', {
                    vinNo: p.vinNo, insuCmpnCodeAdd: document.getElementById('npInsComp').value,
                    insuPlcyNoAdd: document.getElementById('npInsNo').value.trim(),
                    hapYnAdd: document.getElementById('npInsHap').value,
                    insuStrtDateAdd: document.getElementById('npInsFrom').value,
                    insuFnshDateAdd: document.getElementById('npInsTo').value,
                    insuStateCodeAdd: document.getElementById('npInsState').value,
                    insuGstNoAdd: document.getElementById('npInsGst').value.trim(),
                    insuAddrAdd: document.getElementById('npInsAddr').value.trim()
                }, 'Insurance updated on NDMS!', refreshCurrent) }
            ]);
            return;
        }
        if (act === 'ui.vehicleEdit') {
            const v = p.vehicleInfo || {};
            const regIso = v.rgstnDate ? String(v.rgstnDate).slice(0, 10) : '';
            openModal('Modify Vehicle — ' + (p.vinNo || ''), `
                <div class="np-filter-grid">
                    <div class="np-field"><label>VIN (Read-only)</label><input class="np-input" value="${esc(p.vinNo || '')}" readonly></div>
                    <div class="np-field"><label>Reg. No</label><input class="np-input" id="npVReg" value="${esc(v.rgstnNo || '')}"></div>
                    <div class="np-field"><label>Reg. Date</label><input type="date" class="np-input" id="npVRegDt" value="${esc(regIso)}"></div>
                    <div class="np-field"><label>Maker Type</label><select class="np-input" id="npVMaker">${C.optionsHtml(C.MAKER_TYPES, v.makerType, 'Select')}</select></div>
                    <div class="np-field"><label>Last Mileage</label><input class="np-input" id="npVMilg" value="${esc(v.lastMilg || '')}"></div>
                    <div class="np-field"><label>Fuel Type</label><select class="np-input" id="npVFuel">${C.optionsHtml(C.FUEL_TYPES, v.fuelType, 'Select')}</select></div>
                    <div class="np-field"><label>Special Cust.</label><select class="np-input" id="npVSpl">${C.optionsHtml(C.SPL_CUST_TYPES, v.splCustType, 'None')}</select></div>
                    <div class="np-field" style="grid-column:1/-1;"><label>Remarks</label><input class="np-input" id="npVRmk" value="${esc(v.rmkrs || '')}"></div>
                </div>`, [
                { label: 'Cancel', onClick: closeModal },
                { label: 'Save to NDMS', kind: 'primary', onClick: () => execWrite('vehicle.update', {
                    vinNo: p.vinNo,
                    rgstnNo: document.getElementById('npVReg').value.trim().toUpperCase(),
                    rgstnDate: document.getElementById('npVRegDt').value || null,
                    makerType: document.getElementById('npVMaker').value,
                    lastMilg: document.getElementById('npVMilg').value.trim(),
                    fuelType: document.getElementById('npVFuel').value,
                    splCustType: document.getElementById('npVSpl').value,
                    rmkrs: document.getElementById('npVRmk').value.trim()
                }, 'Vehicle updated on NDMS!', refreshCurrent) }
            ]);
            return;
        }
        if (act === 'ui.freightEdit') {
            const f = p.frghtInfo || {};
            openModal(f.frghtClmNo ? 'Edit Freight Claim — ' + f.frghtClmNo : 'New Freight Claim', `
                <div class="np-filter-grid">
                    <div class="np-field"><label>Transporter*</label><select class="np-input" id="npFTrn">${C.optionsHtml(C.TRANSPORTERS, f.trntrNo, 'Select')}</select></div>
                    <div class="np-field"><label>Send To*</label><select class="np-input" id="npFSend">${C.optionsHtml(C.SEND_TO_LIST, f.sendToCode, 'Select')}</select></div>
                    <div class="np-field"><label>Consignment No*</label><input class="np-input" id="npFCns" value="${esc(f.cnsmtNo || '')}"></div>
                    <div class="np-field"><label>Consignment Date*</label><input type="date" class="np-input" id="npFCnsDt" value="${f.cnsmtDate ? String(f.cnsmtDate).slice(0,10) : C.todayIso(0)}"></div>
                    <div class="np-field"><label>No. of Packages*</label><input type="number" class="np-input" id="npFPkg" value="${esc(f.pcgkCnt || '1')}"></div>
                    <div class="np-field"><label>Claimed Amount*</label><input type="number" class="np-input" id="npFAmt" value="${esc(f.frghtAmt || '')}"></div>
                    <div class="np-field" style="grid-column:1/-1;"><label>Remarks*</label><input class="np-input" id="npFRmk" value="${esc(f.rmrks || '')}"></div>
                </div>`, [
                { label: 'Cancel', onClick: closeModal },
                { label: 'Save to NDMS', kind: 'primary', onClick: () => execWrite('freight.save', {
                    frghtClmNo: f.frghtClmNo || undefined,
                    trntrNo: document.getElementById('npFTrn').value,
                    sendToCode: document.getElementById('npFSend').value,
                    cnsmtNo: document.getElementById('npFCns').value.trim(),
                    cnsmtDate: document.getElementById('npFCnsDt').value,
                    pcgkCnt: Number(document.getElementById('npFPkg').value) || 1,
                    frghtAmt: Number(document.getElementById('npFAmt').value) || 0,
                    rmrks: document.getElementById('npFRmk').value.trim(),
                    sacCode: f.sacCode || '996812'
                }, 'Freight Claim saved on NDMS!', refreshCurrent) }
            ]);
            return;
        }
        if (act === 'ui.roCancel') {
            openModal('Cancel Repair Order — ' + (p.roNo || ''), `
                <div class="np-filter-grid">
                    <div class="np-field" style="grid-column:1/-1;"><label>Cancel Reason*</label><input class="np-input" id="npRoCnclRsn" placeholder="Enter cancellation reason"></div>
                    <div class="np-field" style="grid-column:1/-1;"><label>Cancel Password*</label><input type="password" class="np-input" id="npRoCnclPwd" placeholder="NDMS RO cancel password"></div>
                </div>`, [
                { label: 'No, Keep', onClick: closeModal },
                { label: 'Cancel R/O', kind: 'danger', onClick: () => {
                    const cnclRsn = document.getElementById('npRoCnclRsn').value.trim();
                    const cancelPwd = document.getElementById('npRoCnclPwd').value;
                    if (!cnclRsn || !cancelPwd) { window.showToast?.('Cancel Reason and Cancel Password are required by NDMS.', 'error', 2800); return; }
                    execWrite('ro.cancel', { roNo: p.roNo, dlrNo: p.dlrNo, cnclRsn, cancelPwd }, 'R/O cancelled.', refreshCurrent);
                } }
            ]);
            return;
        }
        if (act === 'ui.wtyNotEligible') {
            openModal('Mark Claim Not Eligible — ' + (p.clmNo || ''), `
                <div class="np-filter-grid">
                    <div class="np-field" style="grid-column:1/-1;"><label>Rejection Remarks*</label><input class="np-input" id="npWtyRejRmk" placeholder="Enter reason for marking not eligible"></div>
                </div>
                <div style="margin-top:8px;font-size:0.75rem;color:var(--text-muted,#64748b);">Note: NDMS authorizes only HMIL employees or Master Key users for this action.</div>`, [
                { label: 'Cancel', onClick: closeModal },
                { label: 'Mark Not Eligible', kind: 'danger', onClick: () => {
                    const rejectionRemarks = document.getElementById('npWtyRejRmk').value.trim();
                    if (!rejectionRemarks) { window.showToast?.('Rejection remarks are required by NDMS.', 'error', 2800); return; }
                    execWrite('wty.markNotEligible', { clmNo: p.clmNo, dlrNo: p.dlrNo, rejectionRemarks }, 'Marked not eligible.', refreshCurrent);
                } }
            ]);
            return;
        }
        const simpleConfirm = {
            'ui.roReopen': ['Reopen Repair Order', 'ro.reopen', { roNo: p.roNo, dlrNo: p.dlrNo }, 'R/O reopened.'],
            'ui.wtyCancel': ['Cancel Warranty Claim', 'wty.cancel', { sClmNo: p.clmNo, clmNo: p.clmNo, sRoNo: p.roNo, invcNo: p.invcNo, hmpDlrYn: p.hmpDlrYn, dlrNo: p.dlrNo, clmVer: p.clmVer }, 'Claim cancelled.'],
            'ui.wtyReverse': ['Reverse Warranty Claim', 'wty.reverse', { clmNo: p.clmNo, dlrNo: p.dlrNo }, 'Claim reversed.'],
            'ui.freightCancel': ['Cancel Freight Claim', 'freight.cancel', { frghtClmNo: p.frghtClmNo }, 'Freight claim cancelled.'],
            'ui.pwaCancel': ['Cancel PWA Request', 'pwa.cancel', { pwaRqstNo: p.pwaRqstNo }, 'PWA cancelled.'],
            'ui.aclSubmit': ['Submit ACL', 'acl.submit', { aclNo: p.aclNo }, 'ACL submitted.'],
            'ui.aclSubmitCancel': ['Cancel ACL Submission', 'acl.submitCancel', { aclNo: p.aclNo }, 'ACL submission cancelled.'],
            'ui.aclDelete': ['Delete ACL', 'acl.delete', { aclNo: p.aclNo }, 'ACL deleted.']
        }[act];
        if (simpleConfirm) {
            const [title, action, body, okMsg] = simpleConfirm;
            openModal(title, `<div style="font-size:0.82rem;line-height:1.5;color:var(--text-main,#0f172a);">Confirm action on live NDMS portal? This will immediately execute <b>${esc(action)}</b> on your host computer's authenticated session.</div>`, [
                { label: 'No, Keep', onClick: closeModal },
                { label: 'Yes, Confirm', kind: 'danger', onClick: () => execWrite(action, body, okMsg, refreshCurrent) }
            ]);
        }
    }

    // ─── LIFECYCLE & HISTORY BACK INTEGRATION ─────────────────────────────────
    function handleBack() {
        if (!isPortalActive()) return false;
        if (document.getElementById('app-dialog')?.classList.contains('active') && typeof window.closeDialog === 'function') {
            window.closeDialog();
            return true;
        }
        if (UI.closeDropdown()) return true;
        if (UI.closeKeypad()) return true;
        if (modalOpen) { closeModal(); return true; }
        if (drawerOpen) { closeDrawer(); return true; }
        return false;
    }

    function handleHistoryPop() {
        if (!handleBack()) return false;
        // Hardware/browser Back closes the top overlay while keeping the list
        // as the current history entry. A subsequent Back exits the portal.
        if (history.state?.screen !== 'screen-ndms-portal') {
            try { history.pushState({ screen: 'screen-ndms-portal' }, '', window.location.href); } catch (_) {}
        }
        return true;
    }

    function onScreenExit() {
        UI.closeDropdown();
        UI.closeKeypad();
        closeDrawer();
    }

    function handleOverlayKeyboard(e) {
        if (!isPortalActive() || (!drawerOpen && !modalOpen && !UI.activeInput() && !UI.activeDropdown())) return;
        if (document.getElementById('app-dialog')?.classList.contains('active')) return;
        if (e.key === 'Enter' && e.target.closest('summary .np-vin-combo input')) {
            const comboBtn = e.target.closest('.np-vin-combo')?.querySelector('button[data-ro-act="inquire"], button[data-veh-act="inquire"], button[data-scr-inquire]');
            if (comboBtn) {
                e.preventDefault();
                e.stopPropagation();
                comboBtn.click();
                return;
            }
        }
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            handleBack();
            return;
        }
        if (e.key !== 'Tab' || (!drawerOpen && !modalOpen)) return;
        const bg = document.getElementById(modalOpen ? 'npModalBg' : 'npDrawerBg');
        const focusable = Array.from(bg.querySelectorAll('button, input, select, textarea, summary, [tabindex="0"]'))
            .filter(el => !el.disabled && el.getClientRects().length > 0);
        const keypad = UI.activeInput() ? document.getElementById('floating-numpad') : null;
        if (keypad) focusable.push(...Array.from(keypad.querySelectorAll('button, input, summary')).filter(el => el.getClientRects().length > 0));
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (!first) return;
        if ((!bg.contains(document.activeElement) && !keypad?.contains(document.activeElement)) || (e.shiftKey && document.activeElement === first) || (!e.shiftKey && document.activeElement === last)) {
            e.preventDefault();
            (e.shiftKey ? last : first).focus();
        }
    }

    function init() {
        if (initialized) return;
        const host = document.getElementById('screen-ndms-portal');
        if (!host) return;
        initialized = true;
        host.addEventListener('click', handleDelegatedClick);
        document.addEventListener('keydown', handleOverlayKeyboard, true);
        injectStyles();
        UI.init();
        ensurePortals();
        if (statusUnsub) statusUnsub();
        statusUnsub = Supa.onStatusChange(paintStatusPill);
        render();
    }

    function open(screenKey, payload) {
        init();
        if (screenKey) activeKey = S.getScreen(screenKey).key;
        if (typeof window.showScreen === 'function') window.showScreen('screen-ndms-portal');
        else if (typeof showScreen === 'function') showScreen('screen-ndms-portal');
        if (!isPortalActive()) return;
        render();
        Supa.restartMonitoring();
        if (payload && payload.openDetail) openDetail(activeKey, payload);
        else if (payload) {
            const f = ensureFilters(activeKey);
            Object.keys(payload).forEach(k => { if (k !== 'autoSearch') f[k] = payload[k]; });
            render();
            if (payload.autoSearch) runSearch(activeKey, 1);
        }
    }

    // Show any NDMS Portal error banner automatically as a standard website dialog
    (function setupPortalErrorDialogs() {
        let lastMsg = '', lastAt = 0;
        function showErrDialog(msg) {
            const clean = String(msg || '').replace(/\bRetry\b/g, '').trim();
            if (!clean) return;
            const now = Date.now();
            if (clean === lastMsg && (now - lastAt) < 2500) return;
            lastMsg = clean; lastAt = now;
            if (typeof window.showAppAlert === 'function') {
                window.showAppAlert(clean);
            }
        }
        function startObserver() {
            const host = document.getElementById('screen-ndms-portal');
            if (!host || host._npErrObs) return;
            const obs = new MutationObserver(() => {
                if (!host.classList.contains('active')) return;
                const errs = host.querySelectorAll('.np-banner.err');
                if (!errs.length) return;
                const el = errs[errs.length - 1];
                if (el.dataset.npAlerted) return;
                el.dataset.npAlerted = '1';
                showErrDialog(el.textContent || '');
            });
            obs.observe(host, { childList: true, subtree: true });
            host._npErrObs = obs;
        }
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver);
        else startObserver();
    })();

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    return {
        name: 'NdmsPortalModule',
        version: '1.0.2',
        init,
        open,
        openScreen: jumpToScreen,
        handleBack,
        handleHistoryPop,
        onScreenExit,
        openSupabaseModal
    };
}));
