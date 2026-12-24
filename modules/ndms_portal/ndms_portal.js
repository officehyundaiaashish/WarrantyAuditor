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
    #screen-ndms-portal .np-top-right > :is(.np-status-pill,.np-icon-btn) { box-sizing: border-box; height: 34px; min-height:34px; min-width: 0; width: 100%; padding: 5px 9px; border-radius: 9px; justify-content: center; white-space: nowrap; font-size: 0.72rem; }
    .np-toolbar-icon { width: 15px; height: 15px; flex-shrink: 0; }
    #npSupaBtn .np-toolbar-icon { color: var(--primary,#2ab5a5); }
    #npRefreshStatusBtn[aria-busy="true"] .np-toolbar-icon { animation: npSpin .9s linear infinite; }
    .np-status-pill {
        display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
        font-size: 0.72rem; font-weight: 800; overflow-wrap: anywhere; max-width: 100%; min-width: 0;
        border: 1px solid var(--border, #cbd5e1); background: var(--bg-base, #f8fafc); color: var(--text-muted, #64748b);
    }
    .np-status-pill::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: currentColor; flex-shrink: 0; }
    .np-status-copy { display:grid; min-width:0; line-height:1; gap:2px; }
    .np-status-copy small { font-size:.59rem; font-weight:650; overflow:hidden; text-overflow:ellipsis; }
    .np-status-pill.ok { background: rgba(16,185,129,0.13); color: #059669; border-color: rgba(16,185,129,0.35); }
    .np-status-pill.warn { background: rgba(245,158,11,0.13); color: #b45309; border-color: rgba(245,158,11,0.35); }
    .np-status-pill.err { background: rgba(239,68,68,0.13); color: #dc2626; border-color: rgba(239,68,68,0.35); }
    .np-icon-btn {
        display: inline-flex; align-items: center; justify-content: center; gap: 5px;
        padding: 6px 11px; border-radius: 10px; border: 1px solid var(--border, #cbd5e1);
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

    /* 8-Screen Switcher (wraps cleanly — never clipped!) */
    .np-nav {
        display: flex; flex-wrap: wrap; gap: 6px; padding: 8px;
        background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0);
        border-radius: 14px; min-width: 0;
    }
    .np-nav-btn {
        flex: 1 1 auto; min-width: 0; padding: 7px 11px; border-radius: 10px;
        border: 1px solid transparent; background: transparent; color: var(--text-muted, #64748b);
        font-size: 0.76rem; font-weight: 700; cursor: pointer; text-align: center;
        overflow-wrap: anywhere; transition: .15s ease;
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
        background: rgba(42,181,165,0.1); color: var(--primary, #0f766e); border: 1px solid rgba(42,181,165,0.3);
        border-radius: 6px; padding: 1px 6px; font-size: inherit; font-weight: 700; cursor: pointer;
        font-family: inherit; max-width: 100%; overflow-wrap: anywhere; text-align: left;
    }
    .np-link-chip:hover { background: var(--primary, #2ab5a5); color: #fff; }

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
        flex: 0 0 auto; width: 32px; height: 32px; border-radius: 50%; border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-base, #f8fafc); color: var(--text-main, #0f172a); font-size: 1.15rem;
        cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
    }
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
        cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 8px;
        background: var(--bg-base, #f8fafc); border-radius: 11px; list-style: none; user-select: none;
    }
    .np-sec-head::-webkit-details-marker { display: none; }
    .np-sec[open] .np-sec-head { border-bottom: 1px solid var(--border, #e2e8f0); border-radius: 11px 11px 0 0; }
    .np-sec-cnt { background: rgba(42,181,165,0.15); color: var(--primary, #0f766e); padding: 1px 7px; border-radius: 999px; font-size: 0.68rem; font-weight: 800; }
    .np-sec-body { padding: 11px 12px; min-width: 0; }

    .np-kv-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(175px, 100%), 1fr)); gap: 7px 10px; min-width: 0; }
    .np-kv { display: flex; flex-direction: column; gap: 1px; padding: 6px 8px; border-radius: 8px; background: var(--bg-base, #f8fafc); border: 1px solid var(--border, #e2e8f0); min-width: 0; }
    .np-kv.full { grid-column: 1 / -1; }
    .np-kv-k { font-size: 0.64rem; font-weight: 700; color: var(--text-muted, #64748b); }
    .np-kv-v { font-size: 0.75rem; font-weight: 600; color: var(--text-main, #0f172a); overflow-wrap: anywhere; }
    .np-kv.mono .np-kv-v { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.73rem; }

    .np-flag-strip { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 9px; }
    .np-flag { padding: 2px 8px; border-radius: 999px; font-size: 0.66rem; font-weight: 700; border: 1px solid var(--border, #cbd5e1); color: var(--text-muted, #94a3b8); }
    .np-flag.on { background: rgba(16,185,129,0.12); color: #059669; border-color: rgba(16,185,129,0.35); }

    .np-subtabs { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 10px; }
    .np-subtab {
        padding: 5px 9px; border-radius: 8px; border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-base, #f8fafc); color: var(--text-muted, #64748b);
        font-size: 0.7rem; font-weight: 700; cursor: pointer; max-width: 100%; overflow-wrap: anywhere;
    }
    .np-subtab.active { background: var(--primary, #2ab5a5); color: #fff; border-color: var(--primary, #2ab5a5); }
    .np-st-cnt { opacity: 0.85; font-size: 0.66rem; }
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
        .np-subtab { font-size: 0.66rem; padding: 4px 7px; }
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
    html[data-compact="4"] .np-input { padding: 4px 6px; font-size: 0.72rem; border-radius: 7px; }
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
        #npFilterForm .np-input { height:30px; min-height:30px; padding:4px 6px; font-size:.73rem; border-radius:7px; }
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
                    <button type="button" class="np-d-close" id="npDClose" title="Close" aria-label="Close details">&times;</button>
                </div>
                <div class="np-d-actions" id="npDActions" style="display:none;"></div>
                <div class="np-d-body" id="npDBody"></div>
            </div>`;
            document.body.appendChild(bg);
            bindBackdrop(bg, closeDrawer);
            bg.querySelector('#npDClose').onclick = () => closeDrawer();
            bg.addEventListener('click', handleDelegatedClick);
        }
        if (!document.getElementById('npModalBg')) {
            const mb = document.createElement('div');
            mb.id = 'npModalBg';
            mb.className = 'np-modal-bg';
            mb.inert = true;
            mb.innerHTML = `<div class="np-modal" role="dialog" aria-modal="true" aria-labelledby="npMTitle">
                <div class="np-modal-head"><h4 id="npMTitle"></h4><button type="button" class="np-d-close" id="npMClose" aria-label="Close dialog">&times;</button></div>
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
        openModal('Supabase Remote Bridge Settings', '<div id="npSupaModalMount"></div>', [
            { label: 'Close', onClick: closeModal }
        ]);
        settingsView = Supa.renderSettingsCard(document.getElementById('npSupaModalMount'), { bare: true });
        UI.mountInputs(document.getElementById('npSupaModalMount'));
    }

    // ─── RENDERING ────────────────────────────────────────────────────────────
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
            return `<div class="np-field"><label for="${esc(id)}">${esc(ctrl.label)}</label><input id="${esc(id)}" type="${ctrl.type === 'date' ? 'date' : 'text'}" class="np-input" data-f="${esc(ctrl.name)}" value="${esc(f[ctrl.name] || '')}" placeholder="${esc(Search.filterPlaceholder(ctrl))}"${ctrl.upper ? ' style="text-transform:uppercase;"' : ''}></div>`;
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
        if (!st.configured && st.transport !== 'local') {
            banner = `<div class="np-banner"><span><b>Supabase is not configured yet.</b> Connect once to access NDMS remotely from any phone or PC.</span><button type="button" class="np-icon-btn primary" id="npBannerSupaBtn">Connect Supabase</button></div>`;
        } else if (res.error) {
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
            const tbl = S.adaptiveTable(def.columns, res.rows, {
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
        const navHtml = S.SCREEN_DEFS.map(s => `<button type="button" class="np-nav-btn${s.key === activeKey ? ' active' : ''}" data-screen-tab="${esc(s.key)}" aria-label="${esc(s.label)}" aria-pressed="${s.key === activeKey}"><span class="np-nav-long">${esc(s.label)}</span><span class="np-nav-short">${esc(s.short || s.label)}</span></button>`).join('');

        host.innerHTML = `<div class="np-wrap">
            <div class="np-topbar">
                <h3 class="np-title">NDMS Portal</h3>
                <div class="np-top-right">
                    <span class="np-status-pill" id="npStatusPill" role="status">Checking</span>
                    <button type="button" class="np-icon-btn" id="npRefreshStatusBtn" title="Refresh Connection" aria-busy="false"><svg class="np-toolbar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M6 8a7 7 0 0 1 12-2l2 2M4 16l2 2a7 7 0 0 0 12-2"/></svg>Refresh</button>
                    <button type="button" class="np-icon-btn" id="npSupaBtn" title="Supabase Settings"><svg class="np-toolbar-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 13h7l-1 9 10-12h-8l1-8Z"/></svg>Supabase</button>
                </div>
                <button type="button" class="btn np-back-btn" id="npBackBtn"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg> Back</button>
            </div>
            <div class="np-nav">${navHtml}</div>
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
            button.disabled = true;
            button.setAttribute('aria-busy', 'true');
            try {
                await Supa.refreshStatus();
                paintStatusPill(Supa.getStatus());
            } catch (err) {
                window.showToast?.('Connection refresh failed.', 'error', 2000);
            } finally {
                button.disabled = false;
                button.setAttribute('aria-busy', 'false');
            }
        });
        host.querySelector('#npSupaBtn')?.addEventListener('click', openSupabaseModal);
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
            const query = Search.prepare(def, listModes[screenKey], f, res.page);
            res.queryFilters = query.values;
            const out = await Search.verifiedPage(Supa.exec, query.action, query.payload, Supa.getStatus().dealerCode);
            res.rows = out.rows;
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

    async function openDetail(screenKey, payload) {
        const def = S.getScreen(screenKey);
        const context = { screenKey, payload };
        currentDetailCtx = context;
        openDrawerShell(def.label, 'Loading live data from NDMS...', '', '', '<div class="np-loading"><div class="np-spinner"></div><span>Fetching complete record from NDMS...</span></div>');
        try {
            const data = await Supa.exec(def.detailAction, payload);
            if (currentDetailCtx !== context || !drawerOpen || !isPortalActive()) return;
            const view = def.renderDetail(data || {});
            openDrawerShell(view.title, view.subtitle, view.badge, view.actions, view.bodyHtml);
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
        const buttons = Array.from(document.querySelectorAll('#npMFoot button'));
        buttons.forEach(btn => { btn.disabled = true; });
        try {
            await Supa.exec(action, body);
            if (modalSequence === sequence) closeModal();
            if (typeof window.showToast === 'function') window.showToast(successMsg || 'Updated on NDMS!', 'success', 3000);
            if (typeof refreshFn === 'function') refreshFn();
        } catch (err) {
            if (typeof window.showAppAlert === 'function') window.showAppAlert('NDMS action failed:\n\n' + ((err && err.message) || err));
            else alert((err && err.message) || err);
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
            openModal('Edit Vehicle — ' + (p.vinNo || ''), `
                <div class="np-filter-grid">
                    <div class="np-field"><label>Reg. No</label><input class="np-input" id="npVReg" value="${esc(v.rgstnNo || '')}"></div>
                    <div class="np-field"><label>Last Mileage</label><input class="np-input" id="npVMilg" value="${esc(v.lastMilg || '')}"></div>
                    <div class="np-field"><label>Fuel Type</label><select class="np-input" id="npVFuel">${C.optionsHtml(C.FUEL_TYPES, v.fuelType, 'Select')}</select></div>
                    <div class="np-field"><label>Special Cust.</label><select class="np-input" id="npVSpl">${C.optionsHtml(C.SPL_CUST_TYPES, v.splCustType, 'None')}</select></div>
                    <div class="np-field" style="grid-column:1/-1;"><label>Remarks</label><input class="np-input" id="npVRmk" value="${esc(v.rmkrs || '')}"></div>
                </div>`, [
                { label: 'Cancel', onClick: closeModal },
                { label: 'Save to NDMS', kind: 'primary', onClick: () => execWrite('vehicle.update', {
                    vinNo: p.vinNo, rgstnNo: document.getElementById('npVReg').value.trim().toUpperCase(),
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
        const simpleConfirm = {
            'ui.roCancel': ['Cancel Repair Order', 'ro.cancel', { roNo: p.roNo, dlrNo: p.dlrNo }, 'R/O cancelled.'],
            'ui.roReopen': ['Reopen Repair Order', 'ro.reopen', { roNo: p.roNo, dlrNo: p.dlrNo }, 'R/O reopened.'],
            'ui.wtyCancel': ['Cancel Warranty Claim', 'wty.cancel', { clmNo: p.clmNo, dlrNo: p.dlrNo }, 'Claim cancelled.'],
            'ui.wtyNotEligible': ['Mark Claim Not Eligible', 'wty.markNotEligible', { clmNo: p.clmNo, dlrNo: p.dlrNo }, 'Marked not eligible.'],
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
