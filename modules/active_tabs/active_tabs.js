/**
 * WarrantyAuditor — Advanced Active Tabs & Navigation Hierarchy Module
 * Standalone UMD module providing:
 *   • True parent-child navigation hierarchy (breadcrumbs + per-screen back origin)
 *   • Back / Forward / Home navigation stack with scroll & table-position memory
 *   • Search / Quick-Jump across open tabs and permitted screens
 *   • Hierarchy (tree) & Grouped view modes (persisted)
 *   • Pin tabs, safe inline close confirmations (unsaved workspace protection)
 *   • Close Others / Close All bulk actions & keyboard shortcuts (Alt+T, Alt+←/→, Esc)
 */
(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ActiveTabsModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const HOME_ID = 'screen-menu';
    const PREF_MODE_KEY = 'wa_tabs_view_mode_v1';
    const PREF_PINS_KEY = 'wa_tabs_pinned_v1';

    const LABELS = {
        'screen-menu': 'Home',
        'screen-workspace': 'Audit Workspace',
        'screen-ndms-portal': 'NDMS Portal',
        'screen-ndms-claims': 'NDMS Claims',
        'screen-freight-claims': 'Freight Claims',
        'screen-sublet-claims': 'Sublet Claims',
        'screen-mrs-assigner': 'Warranty Payments',
        'screen-dashboard': 'Insights',
        'screen-archive': 'Audits / Drafts',
        'screen-new-audit': 'New Audit',
        'screen-reports': 'Reports',
        'screen-settings': 'Settings',
        'screen-photo-storage': 'Media & Quota',
        'screen-security': 'Security',
        'screen-users': 'Users',
        'screen-auditors': 'Auditors',
        'screen-backup': 'Backup',
        'screen-faq': 'FAQ'
    };

    const GROUPS = [
        { name: 'Audit', ids: ['screen-workspace', 'screen-new-audit', 'screen-archive', 'screen-dashboard', 'screen-reports'] },
        { name: 'Claims & Ledgers', ids: ['screen-ndms-portal', 'screen-ndms-claims', 'screen-freight-claims', 'screen-sublet-claims', 'screen-mrs-assigner'] },
        { name: 'System', ids: ['screen-photo-storage', 'screen-settings', 'screen-security', 'screen-users', 'screen-auditors', 'screen-backup', 'screen-faq'] }
    ];

    const ICONS = {
        'screen-menu': '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 10v10h14V10"/>',
        'screen-workspace': '<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="9" y1="10" x2="9" y2="20"/>',
        'screen-new-audit': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/>',
        'screen-archive': '<rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><line x1="10" y1="13" x2="14" y2="13"/>',
        'screen-dashboard': '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
        'screen-reports': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>',
        'screen-ndms-portal': '<circle cx="12" cy="12" r="9"/><line x1="3" y1="12" x2="21" y2="12"/><path d="M12 3a15 15 0 0 1 0 18"/><path d="M12 3a15 15 0 0 0 0 18"/>',
        'screen-ndms-claims': '<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/>',
        'screen-freight-claims': '<rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>',
        'screen-sublet-claims': '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
        'screen-mrs-assigner': '<rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/>',
        'screen-photo-storage': '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
        'screen-settings': '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
        'screen-security': '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
        'screen-users': '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
        'screen-auditors': '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
        'screen-backup': '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
        'screen-faq': '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>'
    };

    const openTabs = [];
    const tabPositions = {};
    const parentMap = {};      // childId -> parentId (hierarchy origin)
    const backStack = [];      // exact previous screens visited
    const forwardStack = [];   // screens popped by goBack()
    const pinnedSet = new Set();

    let activeId = HOME_ID;
    let viewMode = 'hierarchy'; // 'hierarchy' | 'grouped'
    let searchTerm = '';
    let pendingCloseId = null;
    let pendingCloseAll = false;
    let isInternalNav = false;
    let panelCloseTimer = null;
    let initialized = false;

    function loadPrefs() {
        try {
            const m = localStorage.getItem(PREF_MODE_KEY);
            if (m === 'hierarchy' || m === 'grouped') viewMode = m;
            const pins = JSON.parse(localStorage.getItem(PREF_PINS_KEY) || '[]');
            if (Array.isArray(pins)) pins.forEach(id => { if (LABELS[id] && id !== HOME_ID) pinnedSet.add(id); });
        } catch (_) {}
    }

    function savePrefs() {
        try {
            localStorage.setItem(PREF_MODE_KEY, viewMode);
            localStorage.setItem(PREF_PINS_KEY, JSON.stringify(Array.from(pinnedSet)));
        } catch (_) {}
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function iconSvg(id) {
        const body = ICONS[id] || '<rect x="4" y="4" width="16" height="16" rx="3"/>';
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
    }

    function isTabScreen(id) {
        return Boolean(id && id !== HOME_ID && LABELS[id]);
    }

    function isScreenPermitted(id) {
        if (!id || id === HOME_ID) return true;
        if (!document.getElementById(id)) return false;
        if (typeof window.canAccessScreen === 'function') {
            try { return Boolean(window.canAccessScreen(id)); } catch (_) {}
        }
        return true;
    }

    function getTabLabel(id, shortOnly) {
        if (!id) return '';
        if (!shortOnly) {
            if (id === 'screen-workspace') {
                const wt = document.getElementById('workspace-title');
                const t = wt && wt.innerText ? wt.innerText.trim() : '';
                return t ? t : LABELS[id];
            }
            if (id === 'screen-archive') {
                const at = document.getElementById('archive-title');
                const t = at && at.innerText ? at.innerText.trim() : '';
                return t || LABELS[id];
            }
        }
        return LABELS[id] || id;
    }

    function getTabSubtitle(id) {
        const parent = parentMap[id];
        if (id === 'screen-workspace') {
            const wt = document.getElementById('workspace-title');
            if (wt && wt.innerText && wt.innerText.trim()) {
                return parent && parent !== HOME_ID ? `Audit • from ${getTabLabel(parent, true)}` : 'Audit Workspace';
            }
        }
        if (parent && parent !== HOME_ID) return `from ${getTabLabel(parent, true)}`;
        return 'from Home';
    }

    function getDirtyCount(id) {
        if (id === 'screen-workspace' && typeof window.getWorkspaceDirtyCount === 'function') {
            try { return Number(window.getWorkspaceDirtyCount()) || 0; } catch (_) {}
        }
        return 0;
    }

    function wouldCreateCycle(childId, candidateParentId) {
        let cur = candidateParentId;
        let guard = 0;
        while (cur && guard++ < 25) {
            if (cur === childId) return true;
            cur = parentMap[cur];
        }
        return false;
    }

    function getBreadcrumb(id) {
        const trail = [];
        let cur = id || HOME_ID;
        const seen = new Set();
        while (cur && !seen.has(cur) && trail.length < 8) {
            seen.add(cur);
            trail.unshift(cur);
            if (cur === HOME_ID) break;
            cur = parentMap[cur] || HOME_ID;
        }
        if (trail[0] !== HOME_ID) trail.unshift(HOME_ID);
        return trail;
    }

    function getBackTarget(fromId) {
        const curId = fromId || activeId || HOME_ID;
        if (curId === HOME_ID) return HOME_ID;

        // 1. Prefer top of backStack if it's a valid different screen
        for (let i = backStack.length - 1; i >= 0; i--) {
            const cand = backStack[i];
            if (cand && cand !== curId && (cand === HOME_ID || openTabs.includes(cand) || document.getElementById(cand))) {
                return cand;
            }
        }
        // 2. Fall back to recorded hierarchy parent
        const p = parentMap[curId];
        if (p && p !== curId && document.getElementById(p)) return p;
        return HOME_ID;
    }

    function saveTabPosition(id) {
        if (!isTabScreen(id) && id !== HOME_ID) return;
        const el = document.getElementById(id);
        if (!el) return;
        const scrollers = [];
        el.querySelectorAll('.table-wrap, [id$="-wrap"], .nc-table-wrap, .fc-table-wrap, .sc-table-wrap, .ps-group-list').forEach((node, idx) => {
            if (node.scrollTop || node.scrollLeft) {
                scrollers.push({ idx, top: node.scrollTop, left: node.scrollLeft });
            }
        });
        tabPositions[id] = {
            winY: window.scrollY || document.documentElement.scrollTop || 0,
            screenTop: el.scrollTop || 0,
            scrollers
        };
    }

    function restoreTabPosition(id) {
        const pos = tabPositions[id];
        if (!pos) return;
        requestAnimationFrame(() => {
            const el = document.getElementById(id);
            if (el) {
                el.scrollTop = pos.screenTop || 0;
                if (Array.isArray(pos.scrollers) && pos.scrollers.length) {
                    const nodes = el.querySelectorAll('.table-wrap, [id$="-wrap"], .nc-table-wrap, .fc-table-wrap, .sc-table-wrap, .ps-group-list');
                    pos.scrollers.forEach(s => {
                        const node = nodes[s.idx];
                        if (node) { node.scrollTop = s.top || 0; node.scrollLeft = s.left || 0; }
                    });
                }
            }
            window.scrollTo(0, pos.winY || 0);
        });
    }

    function injectStyles() {
        if (document.getElementById('wa-active-tabs-pro-styles')) return;
        const style = document.createElement('style');
        style.id = 'wa-active-tabs-pro-styles';
        style.textContent = `
        #wa-side-tabs-panel {
            width: min(92vw, 336px) !important;
            display: flex !important;
            flex-direction: column !important;
            border-radius: 22px 0 0 22px !important;
            overflow: hidden !important;
        }
        #wa-side-tabs-panel .wa-st-head {
            padding: 13px 14px 10px !important;
            display: flex !important;
            align-items: center !important;
            gap: 8px !important;
            border-bottom: 1px solid var(--border, #e2e8f0) !important;
        }
        .wa-st-head-title {
            font-size: 0.92rem;
            font-weight: 800;
            color: var(--text-main, #0f172a);
            letter-spacing: -0.01em;
        }
        .wa-st-head-badge {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-width: 20px;
            height: 20px;
            padding: 0 6px;
            border-radius: 999px;
            background: color-mix(in srgb, var(--primary, #1a73e8) 14%, transparent);
            color: var(--primary, #1a73e8);
            font-size: 0.68rem;
            font-weight: 800;
        }
        .wa-st-nav-bar {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 8px 12px;
            border-bottom: 1px solid var(--border, #e2e8f0);
            background: color-mix(in srgb, var(--bg-base, #f8fafc) 75%, var(--surface, #fff));
        }
        .wa-st-nav-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            height: 30px;
            padding: 0 10px;
            border-radius: 999px;
            border: 1px solid var(--border, #cbd5e1);
            background: var(--surface, #fff);
            color: var(--text-main, #0f172a);
            font-size: 0.72rem;
            font-weight: 700;
            cursor: pointer;
            transition: background 0.14s ease, border-color 0.14s ease, opacity 0.14s ease;
            white-space: nowrap;
        }
        .wa-st-nav-btn svg { width: 13px; height: 13px; flex-shrink: 0; }
        .wa-st-nav-btn:hover:not(:disabled) {
            border-color: var(--primary, #1a73e8);
            color: var(--primary, #1a73e8);
        }
        .wa-st-nav-btn:disabled { opacity: 0.38; cursor: not-allowed; }
        .wa-st-nav-btn.back-main {
            flex: 1 1 auto;
            min-width: 0;
            justify-content: flex-start;
            overflow: hidden;
        }
        .wa-st-nav-btn.back-main span {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .wa-st-crumb-bar {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 3px;
            padding: 7px 12px;
            border-bottom: 1px solid var(--border, #e2e8f0);
            font-size: 0.7rem;
        }
        .wa-st-crumb {
            display: inline-flex;
            align-items: center;
            padding: 2px 8px;
            border-radius: 999px;
            border: none;
            background: transparent;
            color: var(--text-muted, #64748b);
            font-size: 0.69rem;
            font-weight: 600;
            cursor: pointer;
            max-width: 145px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .wa-st-crumb:hover {
            background: color-mix(in srgb, var(--primary, #1a73e8) 10%, transparent);
            color: var(--primary, #1a73e8);
        }
        .wa-st-crumb.current {
            background: color-mix(in srgb, var(--primary, #1a73e8) 13%, transparent);
            color: var(--primary, #1a73e8);
            font-weight: 800;
            cursor: default;
        }
        .wa-st-crumb-sep {
            color: var(--text-muted, #94a3b8);
            font-size: 0.75rem;
            user-select: none;
        }
        .wa-st-tools {
            display: flex;
            flex-direction: column;
            gap: 8px;
            padding: 9px 12px;
            border-bottom: 1px solid var(--border, #e2e8f0);
        }
        .wa-st-search {
            width: 100%;
            height: 32px;
            padding: 0 12px;
            border-radius: 999px !important;
            border: 1px solid var(--border, #cbd5e1);
            background: var(--bg-base, #f8fafc);
            color: var(--text-main, #0f172a);
            font-size: 0.76rem;
            outline: none;
            box-sizing: border-box;
        }
        .wa-st-search:focus {
            border-color: var(--primary, #1a73e8);
            box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary, #1a73e8) 14%, transparent);
        }
        .wa-st-seg-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
        }
        .wa-st-seg {
            display: inline-flex;
            padding: 2px;
            border-radius: 999px;
            background: var(--bg-base, #f1f5f9);
            border: 1px solid var(--border, #e2e8f0);
        }
        .wa-st-seg-btn {
            border: none;
            background: transparent;
            color: var(--text-muted, #64748b);
            font-size: 0.68rem;
            font-weight: 700;
            padding: 4px 10px;
            border-radius: 999px;
            cursor: pointer;
            transition: background 0.14s ease, color 0.14s ease;
        }
        .wa-st-seg-btn.active {
            background: var(--surface, #fff);
            color: var(--primary, #1a73e8);
            box-shadow: 0 1px 3px rgba(15, 23, 42, 0.1);
        }
        .wa-st-list {
            flex: 1 1 auto !important;
            overflow-y: auto !important;
            padding: 8px 10px 12px !important;
        }
        .wa-st-node {
            position: relative;
        }
        .wa-st-node.nested {
            margin-left: 16px;
            padding-left: 10px;
        }
        .wa-st-node.nested::before {
            content: '';
            position: absolute;
            left: 0;
            top: 0;
            bottom: 10px;
            width: 1.5px;
            background: color-mix(in srgb, var(--primary, #1a73e8) 28%, var(--border, #cbd5e1));
            border-radius: 2px;
        }
        .wa-st-item {
            display: flex !important;
            align-items: center !important;
            gap: 8px !important;
            padding: 8px 8px 8px 10px !important;
            margin-bottom: 5px !important;
            border-radius: 13px !important;
            border: 1px solid var(--border, #e2e8f0) !important;
            background: var(--surface, #fff) !important;
            cursor: pointer !important;
            position: relative;
            transition: border-color 0.14s ease, background 0.14s ease, transform 0.1s ease !important;
        }
        .wa-st-item:hover {
            border-color: color-mix(in srgb, var(--primary, #1a73e8) 45%, var(--border, #cbd5e1)) !important;
        }
        .wa-st-item.active {
            background: color-mix(in srgb, var(--primary, #1a73e8) 10%, var(--surface, #fff)) !important;
            border-color: color-mix(in srgb, var(--primary, #1a73e8) 52%, transparent) !important;
        }
        .wa-st-item.active::before {
            content: '';
            position: absolute;
            left: 0;
            top: 7px;
            bottom: 7px;
            width: 3px;
            border-radius: 0 3px 3px 0;
            background: var(--primary, #1a73e8);
        }
        .wa-st-icon {
            width: 26px;
            height: 26px;
            border-radius: 8px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            background: var(--bg-base, #f1f5f9);
            color: var(--text-muted, #475569);
            flex-shrink: 0;
        }
        .wa-st-item.active .wa-st-icon {
            background: color-mix(in srgb, var(--primary, #1a73e8) 16%, transparent);
            color: var(--primary, #1a73e8);
        }
        .wa-st-icon svg { width: 14px; height: 14px; }
        .wa-st-meta {
            flex: 1 1 auto;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 1px;
        }
        .wa-st-label {
            font-size: 0.78rem !important;
            font-weight: 700 !important;
            color: var(--text-main, #0f172a) !important;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .wa-st-sub {
            font-size: 0.65rem;
            color: var(--text-muted, #64748b);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .wa-st-actions {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            flex-shrink: 0;
        }
        .wa-st-pin {
            width: 22px;
            height: 22px;
            border-radius: 999px;
            border: 1px solid transparent;
            background: transparent;
            color: var(--text-muted, #94a3b8);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            padding: 0;
            transition: color 0.14s ease, background 0.14s ease;
        }
        .wa-st-pin svg { width: 12px; height: 12px; }
        .wa-st-pin:hover {
            background: color-mix(in srgb, var(--primary, #1a73e8) 10%, transparent);
            color: var(--primary, #1a73e8);
        }
        .wa-st-pin.pinned {
            color: var(--primary, #1a73e8);
            background: color-mix(in srgb, var(--primary, #1a73e8) 12%, transparent);
        }
        .wa-st-empty {
            text-align: center;
            padding: 20px 10px;
            font-size: 0.75rem;
            color: var(--text-muted, #64748b);
        }
        .wa-st-quick-item {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 7px 10px;
            margin-bottom: 4px;
            border-radius: 11px;
            border: 1px dashed var(--border, #cbd5e1);
            background: transparent;
            cursor: pointer;
            width: 100%;
            text-align: left;
            color: var(--text-main, #0f172a);
        }
        .wa-st-quick-item:hover {
            border-color: var(--primary, #1a73e8);
            background: color-mix(in srgb, var(--primary, #1a73e8) 6%, transparent);
        }
        .wa-st-foot {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            padding: 9px 12px;
            border-top: 1px solid var(--border, #e2e8f0);
            background: color-mix(in srgb, var(--bg-base, #f8fafc) 80%, var(--surface, #fff));
        }
        .wa-st-foot-btn {
            flex: 1;
            height: 29px;
            border-radius: 999px;
            border: 1px solid var(--border, #cbd5e1);
            background: var(--surface, #fff);
            color: var(--text-main, #0f172a);
            font-size: 0.7rem;
            font-weight: 700;
            cursor: pointer;
            transition: border-color 0.14s ease, color 0.14s ease, background 0.14s ease;
        }
        .wa-st-foot-btn:hover:not(:disabled) {
            border-color: var(--primary, #1a73e8);
            color: var(--primary, #1a73e8);
        }
        .wa-st-foot-btn.danger:hover:not(:disabled) {
            border-color: #dc2626;
            color: #dc2626;
            background: rgba(220, 38, 38, 0.06);
        }
        .wa-st-foot-btn:disabled { opacity: 0.4; cursor: not-allowed; }
        .wa-st-hint {
            font-size: 0.64rem;
            color: var(--text-muted, #64748b);
            white-space: nowrap;
        }
        @media (max-width: 640px) {
            #wa-side-tabs-panel {
                width: min(94vw, 320px) !important;
                border-radius: 20px 0 0 20px !important;
            }
            .wa-st-hint { display: none; }
        }
        `;
        document.head.appendChild(style);
    }

    function ensureShell() {
        const panel = document.getElementById('wa-side-tabs-panel');
        if (!panel || panel.dataset.proReady === '1') return panel;
        panel.dataset.proReady = '1';
        panel.innerHTML = `
            <div class="wa-st-head">
                <span class="wa-st-head-title">Active Tabs</span>
                <span class="wa-st-head-badge" id="wa-st-head-badge">0</span>
                <button id="wa-st-hide-btn" type="button" class="wa-st-close" title="Close panel" aria-label="Close panel">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
            </div>
            <div class="wa-st-nav-bar">
                <button type="button" class="wa-st-nav-btn back-main" id="wa-st-back-btn" title="Go back (Alt+Left)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                    <span id="wa-st-back-label">Back</span>
                </button>
                <button type="button" class="wa-st-nav-btn" id="wa-st-fwd-btn" title="Go forward (Alt+Right)" aria-label="Go forward">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                </button>
                <button type="button" class="wa-st-nav-btn" id="wa-st-home-btn" title="Home menu" aria-label="Home menu">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 10v10h14V10"/></svg>
                </button>
            </div>
            <div class="wa-st-crumb-bar" id="wa-st-crumb-bar"></div>
            <div class="wa-st-tools">
                <input type="search" id="wa-st-search" class="wa-st-search" placeholder="Search tabs or jump to screen..." autocomplete="off">
                <div class="wa-st-seg-row">
                    <div class="wa-st-seg" role="tablist" aria-label="View mode">
                        <button type="button" class="wa-st-seg-btn" data-mode="hierarchy">Hierarchy</button>
                        <button type="button" class="wa-st-seg-btn" data-mode="grouped">Grouped</button>
                    </div>
                    <span class="wa-st-hint">Alt+T • Alt+←</span>
                </div>
            </div>
            <div class="wa-st-list" id="wa-st-list"></div>
            <div id="wa-st-bulk-warn"></div>
            <div class="wa-st-foot">
                <button type="button" class="wa-st-foot-btn" id="wa-st-close-others">Close Others</button>
                <button type="button" class="wa-st-foot-btn danger" id="wa-st-close-all">Close All</button>
            </div>
        `;

        panel.querySelector('#wa-st-hide-btn').addEventListener('click', () => setPanelOpen(false));
        panel.querySelector('#wa-st-back-btn').addEventListener('click', () => {
            setPanelOpen(false);
            goBack();
        });
        panel.querySelector('#wa-st-fwd-btn').addEventListener('click', () => {
            setPanelOpen(false);
            goForward();
        });
        panel.querySelector('#wa-st-home-btn').addEventListener('click', () => {
            pendingCloseId = null;
            pendingCloseAll = false;
            setPanelOpen(false);
            goHome();
        });
        panel.querySelector('#wa-st-search').addEventListener('input', (e) => {
            searchTerm = String(e.target.value || '').trim().toLowerCase();
            render();
        });
        panel.querySelectorAll('.wa-st-seg-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const mode = btn.getAttribute('data-mode');
                if (mode === 'hierarchy' || mode === 'grouped') {
                    viewMode = mode;
                    savePrefs();
                    render();
                }
            });
        });
        panel.querySelector('#wa-st-close-others').addEventListener('click', closeOthers);
        panel.querySelector('#wa-st-close-all').addEventListener('click', requestCloseAll);
        return panel;
    }

    function setPanelOpen(isOpen) {
        const panel = document.getElementById('wa-side-tabs-panel');
        const backdrop = document.getElementById('wa-side-tabs-backdrop');
        if (!panel) return;
        clearTimeout(panelCloseTimer);
        if (isOpen) {
            panel.classList.remove('is-closing');
            panel.classList.add('open');
            if (backdrop) {
                backdrop.classList.remove('is-closing');
                backdrop.classList.add('open');
            }
            render();
        } else if (panel.classList.contains('open')) {
            pendingCloseId = null;
            pendingCloseAll = false;
            panel.classList.add('is-closing');
            if (backdrop) backdrop.classList.add('is-closing');
            panelCloseTimer = setTimeout(() => {
                panelCloseTimer = null;
                panel.classList.remove('open', 'is-closing');
                if (backdrop) backdrop.classList.remove('open', 'is-closing');
            }, 155);
        }
    }

    function navigateTo(id, opts) {
        if (!id || typeof window.showScreen !== 'function') return;
        const o = opts || {};
        pendingCloseId = null;
        pendingCloseAll = false;
        isInternalNav = Boolean(o.internal);
        try {
            window.showScreen(id);
        } finally {
            isInternalNav = false;
        }
    }

    function goHome() {
        navigateTo(HOME_ID);
    }

    function goBack() {
        // Respect module-specific sub-back handlers first
        if (activeId === 'screen-ndms-portal' && window.NdmsPortalModule && typeof window.NdmsPortalModule.handleBack === 'function') {
            if (window.NdmsPortalModule.handleBack()) return true;
        }
        if (activeId === 'screen-ndms-claims' && window.NdmsClaimsModule && typeof window.NdmsClaimsModule.handleBack === 'function') {
            if (window.NdmsClaimsModule.handleBack()) return true;
        }
        if (activeId === 'screen-workspace' && typeof window.requestExitWorkspace === 'function' && getDirtyCount('screen-workspace') > 0) {
            window.requestExitWorkspace();
            return true;
        }

        if (activeId === HOME_ID) return false;

        let target = HOME_ID;
        while (backStack.length) {
            const cand = backStack.pop();
            if (cand && cand !== activeId && document.getElementById(cand)) {
                target = cand;
                break;
            }
        }
        if (target === HOME_ID && parentMap[activeId] && parentMap[activeId] !== activeId && document.getElementById(parentMap[activeId])) {
            target = parentMap[activeId];
        }
        forwardStack.push(activeId);
        navigateTo(target, { internal: true });
        return true;
    }

    function goForward() {
        if (!forwardStack.length) return false;
        const target = forwardStack.pop();
        if (!target || target === activeId || !document.getElementById(target)) return false;
        backStack.push(activeId);
        navigateTo(target, { internal: true });
        return true;
    }

    function finishCloseTab(id) {
        const idx = openTabs.indexOf(id);
        if (idx >= 0) openTabs.splice(idx, 1);
        delete tabPositions[id];
        pinnedSet.delete(id);
        savePrefs();

        // Re-link any children of the closed tab to the closed tab's parent so hierarchy never breaks
        const fallbackParent = parentMap[id] || HOME_ID;
        Object.keys(parentMap).forEach(childId => {
            if (parentMap[childId] === id) parentMap[childId] = fallbackParent === childId ? HOME_ID : fallbackParent;
        });
        delete parentMap[id];

        for (let i = backStack.length - 1; i >= 0; i--) {
            if (backStack[i] === id) backStack.splice(i, 1);
        }
        for (let i = forwardStack.length - 1; i >= 0; i--) {
            if (forwardStack[i] === id) forwardStack.splice(i, 1);
        }

        if (activeId === id) {
            const nextTarget = getBackTarget(id) !== id ? getBackTarget(id) : (openTabs.length ? openTabs[openTabs.length - 1] : HOME_ID);
            navigateTo(nextTarget, { internal: true });
        } else {
            render();
        }
    }

    function closeOthers() {
        const keep = new Set(pinnedSet);
        if (activeId && activeId !== HOME_ID) keep.add(activeId);
        const toClose = openTabs.filter(id => !keep.has(id));
        if (!toClose.length) return;
        const dirtyWs = toClose.includes('screen-workspace') && getDirtyCount('screen-workspace') > 0;
        if (dirtyWs) {
            pendingCloseId = 'screen-workspace';
            render();
            return;
        }
        toClose.forEach(id => {
            const idx = openTabs.indexOf(id);
            if (idx >= 0) openTabs.splice(idx, 1);
            delete tabPositions[id];
            delete parentMap[id];
        });
        render();
    }

    function requestCloseAll() {
        const toClose = openTabs.filter(id => !pinnedSet.has(id));
        if (!toClose.length) return;
        const dirtyWs = toClose.includes('screen-workspace') && getDirtyCount('screen-workspace') > 0;
        if (dirtyWs) {
            pendingCloseAll = true;
            render();
            return;
        }
        executeCloseAll();
    }

    function executeCloseAll() {
        pendingCloseAll = false;
        pendingCloseId = null;
        const keep = openTabs.filter(id => pinnedSet.has(id));
        openTabs.forEach(id => {
            if (!pinnedSet.has(id)) {
                delete tabPositions[id];
                delete parentMap[id];
            }
        });
        openTabs.length = 0;
        keep.forEach(id => openTabs.push(id));
        backStack.length = 0;
        forwardStack.length = 0;
        if (activeId !== HOME_ID && !keep.includes(activeId)) {
            navigateTo(HOME_ID, { internal: true });
        } else {
            render();
        }
    }

    function buildHierarchyRows(ids) {
        const idSet = new Set(ids);
        const childrenMap = {};
        const roots = [];

        ids.forEach(id => {
            const p = parentMap[id];
            if (p && p !== HOME_ID && p !== id && idSet.has(p)) {
                if (!childrenMap[p]) childrenMap[p] = [];
                childrenMap[p].push(id);
            } else {
                roots.push(id);
            }
        });

        // Pinned tabs float to the top of roots
        roots.sort((a, b) => Number(pinnedSet.has(b)) - Number(pinnedSet.has(a)));

        const result = [];
        const visited = new Set();
        const walk = (id, depth) => {
            if (visited.has(id)) return;
            visited.add(id);
            result.push({ id, depth });
            (childrenMap[id] || []).forEach(c => walk(c, Math.min(depth + 1, 3)));
        };
        roots.forEach(r => walk(r, 0));
        ids.forEach(id => { if (!visited.has(id)) result.push({ id, depth: 0 }); });
        return result;
    }

    function renderTabRow(id, depth) {
        const isAct = id === activeId;
        const isPinned = pinnedSet.has(id);
        const isPending = pendingCloseId === id;
        const dirtyCount = getDirtyCount(id);
        const dirty = dirtyCount > 0;
        const label = getTabLabel(id);
        const sub = getTabSubtitle(id);
        const nestedCls = depth > 0 ? ' nested' : '';

        let html = `<div class="wa-st-node${nestedCls}">
            <div class="wa-st-item${isAct ? ' active' : ''}" data-tab-id="${esc(id)}" role="button" tabindex="0">
                <span class="wa-st-icon">${iconSvg(id)}</span>
                <span class="wa-st-meta">
                    <span class="wa-st-label">${dirty ? '<span class="wa-st-dot" style="display:inline-block;margin-right:5px;vertical-align:middle;" title="Unsaved changes"></span>' : ''}${esc(label)}</span>
                    <span class="wa-st-sub">${isPinned ? 'Pinned • ' : ''}${esc(sub)}</span>
                </span>
                <span class="wa-st-actions">
                    <button type="button" class="wa-st-pin${isPinned ? ' pinned' : ''}" data-pin-id="${esc(id)}" title="${isPinned ? 'Unpin tab' : 'Pin tab'}" aria-label="${isPinned ? 'Unpin tab' : 'Pin tab'}">
                        <svg viewBox="0 0 24 24" fill="${isPinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>
                    </button>
                    <button type="button" class="wa-st-close" data-close-id="${esc(id)}" title="Close tab" aria-label="Close tab">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                    </button>
                </span>
            </div>`;

        if (isPending) {
            const warnText = dirty
                ? `${dirtyCount} unsaved change${dirtyCount === 1 ? '' : 's'} — save or discard?`
                : `Close "${esc(label)}"?`;
            html += `<div class="wa-st-inline-warn" style="margin:0 2px 6px;padding:9px 10px;border-radius:11px;border:1px solid rgba(220,38,38,0.28);background:rgba(220,38,38,0.08);font-size:0.72rem;line-height:1.35;">
                <div style="margin-bottom:7px;font-weight:600;">${warnText}</div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                    <button type="button" class="wa-st-inline-cancel" style="padding:4px 9px;border-radius:999px;border:1px solid var(--border,#cbd5e1);background:var(--surface,#fff);color:var(--text-main,#0f172a);font-size:0.69rem;font-weight:700;cursor:pointer;">Cancel</button>
                    ${dirty ? `<button type="button" class="wa-st-inline-save" data-save-id="${esc(id)}" style="padding:4px 9px;border-radius:999px;border:none;background:#10b981;color:#fff;font-size:0.69rem;font-weight:700;cursor:pointer;">Save / Draft</button>` : ''}
                    <button type="button" class="wa-st-inline-confirm" data-confirm-id="${esc(id)}" style="padding:4px 9px;border-radius:999px;border:none;background:#dc2626;color:#fff;font-size:0.69rem;font-weight:700;cursor:pointer;">Close</button>
                </div>
            </div>`;
        }
        html += '</div>';
        return html;
    }

    function render() {
        const toggle = document.getElementById('wa-side-tabs-toggle');
        const countEl = document.getElementById('wa-st-count');
        const badgeEl = document.getElementById('wa-st-head-badge');
        const panel = document.getElementById('wa-side-tabs-panel');

        if (countEl) countEl.textContent = String(openTabs.length);
        if (badgeEl) badgeEl.textContent = String(openTabs.length);
        if (toggle) toggle.style.display = (openTabs.length > 0 || activeId !== HOME_ID) ? 'inline-flex' : 'none';
        if (!panel || !panel.dataset.proReady) return;

        // Back / Forward toolbar
        const backBtn = panel.querySelector('#wa-st-back-btn');
        const backLbl = panel.querySelector('#wa-st-back-label');
        const fwdBtn = panel.querySelector('#wa-st-fwd-btn');
        const homeBtn = panel.querySelector('#wa-st-home-btn');
        const canBack = activeId !== HOME_ID;
        const backTarget = canBack ? getBackTarget(activeId) : null;
        if (backBtn) backBtn.disabled = !canBack;
        if (backLbl) backLbl.textContent = backTarget ? `Back: ${getTabLabel(backTarget, true)}` : 'Back';
        if (fwdBtn) fwdBtn.disabled = forwardStack.length === 0;
        if (homeBtn) homeBtn.disabled = activeId === HOME_ID;

        // Breadcrumb bar
        const crumbBar = panel.querySelector('#wa-st-crumb-bar');
        if (crumbBar) {
            const trail = getBreadcrumb(activeId);
            crumbBar.innerHTML = trail.map((id, idx) => {
                const isLast = idx === trail.length - 1;
                const sep = idx > 0 ? '<span class="wa-st-crumb-sep">›</span>' : '';
                return `${sep}<button type="button" class="wa-st-crumb${isLast ? ' current' : ''}" data-crumb-id="${esc(id)}" ${isLast ? 'disabled' : ''}>${esc(getTabLabel(id, true))}</button>`;
            }).join('');
            crumbBar.querySelectorAll('.wa-st-crumb:not(:disabled)').forEach(btn => {
                btn.addEventListener('click', () => {
                    const target = btn.getAttribute('data-crumb-id');
                    setPanelOpen(false);
                    if (target) navigateTo(target);
                });
            });
        }

        // View mode toggle state
        panel.querySelectorAll('.wa-st-seg-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-mode') === viewMode);
        });

        // Bulk warning banner
        const bulkWarn = panel.querySelector('#wa-st-bulk-warn');
        if (bulkWarn) {
            if (pendingCloseAll) {
                bulkWarn.innerHTML = `<div style="margin:0 12px 8px;padding:9px 10px;border-radius:11px;border:1px solid rgba(220,38,38,0.28);background:rgba(220,38,38,0.08);font-size:0.72rem;">
                    <div style="font-weight:600;margin-bottom:6px;">Workspace has unsaved changes. Close all unpinned tabs anyway?</div>
                    <div style="display:flex;gap:6px;justify-content:flex-end;">
                        <button type="button" id="wa-st-bulk-cancel" style="padding:4px 9px;border-radius:999px;border:1px solid var(--border,#cbd5e1);background:var(--surface,#fff);color:var(--text-main,#0f172a);font-size:0.69rem;font-weight:700;cursor:pointer;">Cancel</button>
                        <button type="button" id="wa-st-bulk-confirm" style="padding:4px 9px;border-radius:999px;border:none;background:#dc2626;color:#fff;font-size:0.69rem;font-weight:700;cursor:pointer;">Close All</button>
                    </div>
                </div>`;
                bulkWarn.querySelector('#wa-st-bulk-cancel').addEventListener('click', () => { pendingCloseAll = false; render(); });
                bulkWarn.querySelector('#wa-st-bulk-confirm').addEventListener('click', executeCloseAll);
            } else {
                bulkWarn.innerHTML = '';
            }
        }

        // List rendering
        const list = panel.querySelector('#wa-st-list');
        if (!list) return;

        const q = searchTerm;
        const matchingOpen = openTabs.filter(id => {
            if (!q) return true;
            return `${getTabLabel(id)} ${getTabSubtitle(id)}`.toLowerCase().includes(q);
        });

        let html = '';
        if (matchingOpen.length) {
            if (viewMode === 'hierarchy' && !q) {
                buildHierarchyRows(matchingOpen).forEach(r => {
                    html += renderTabRow(r.id, r.depth);
                });
            } else {
                const rendered = new Set();
                GROUPS.forEach(g => {
                    const inGroup = g.ids.filter(id => matchingOpen.includes(id));
                    if (!inGroup.length) return;
                    html += `<div class="wa-st-group-title">${esc(g.name)}</div>`;
                    inGroup.forEach(id => { rendered.add(id); html += renderTabRow(id, 0); });
                });
                const others = matchingOpen.filter(id => !rendered.has(id));
                if (others.length) {
                    html += `<div class="wa-st-group-title">Other</div>`;
                    others.forEach(id => { html += renderTabRow(id, 0); });
                }
            }
        } else if (!q) {
            html = `<div class="wa-st-empty">No open tabs yet.<br>Search below or pick a screen from Home.</div>`;
        }

        // Quick-Jump to closed permitted screens when searching
        if (q) {
            const quickScreens = Object.keys(LABELS).filter(id =>
                id !== HOME_ID &&
                !openTabs.includes(id) &&
                isScreenPermitted(id) &&
                LABELS[id].toLowerCase().includes(q)
            );
            if (quickScreens.length) {
                html += `<div class="wa-st-group-title">Open Screen</div>`;
                quickScreens.forEach(id => {
                    html += `<button type="button" class="wa-st-quick-item" data-quick-id="${esc(id)}">
                        <span class="wa-st-icon">${iconSvg(id)}</span>
                        <span class="wa-st-meta"><span class="wa-st-label">${esc(LABELS[id])}</span><span class="wa-st-sub">Jump to screen</span></span>
                    </button>`;
                });
            }
            if (!matchingOpen.length && !quickScreens.length) {
                html = `<div class="wa-st-empty">No matching tabs or screens.</div>`;
            }
        }

        list.innerHTML = html;

        // Wire events
        list.querySelectorAll('.wa-st-item').forEach(el => {
            el.addEventListener('click', (e) => {
                if (e.target.closest('.wa-st-close') || e.target.closest('.wa-st-pin')) return;
                const id = el.getAttribute('data-tab-id');
                if (id) {
                    setPanelOpen(false);
                    navigateTo(id);
                }
            });
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    const id = el.getAttribute('data-tab-id');
                    if (id) {
                        setPanelOpen(false);
                        navigateTo(id);
                    }
                }
            });
        });
        list.querySelectorAll('.wa-st-pin').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.getAttribute('data-pin-id');
                if (!id) return;
                if (pinnedSet.has(id)) pinnedSet.delete(id);
                else pinnedSet.add(id);
                savePrefs();
                render();
            });
        });
        list.querySelectorAll('.wa-st-close').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.getAttribute('data-close-id');
                if (!id) return;
                const dirty = getDirtyCount(id) > 0;
                if (dirty) {
                    pendingCloseId = pendingCloseId === id ? null : id;
                    render();
                } else {
                    finishCloseTab(id);
                }
            });
        });
        list.querySelectorAll('.wa-st-inline-cancel').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                pendingCloseId = null;
                render();
            });
        });
        list.querySelectorAll('.wa-st-inline-save').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.getAttribute('data-save-id');
                pendingCloseId = null;
                setPanelOpen(false);
                if (id === 'screen-workspace' && typeof window.requestExitWorkspace === 'function') {
                    if (activeId !== 'screen-workspace') navigateTo('screen-workspace');
                    window.requestExitWorkspace();
                }
            });
        });
        list.querySelectorAll('.wa-st-inline-confirm').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.getAttribute('data-confirm-id');
                pendingCloseId = null;
                if (id) finishCloseTab(id);
            });
        });
        list.querySelectorAll('.wa-st-quick-item').forEach(btn => {
            btn.addEventListener('click', () => {
                const id = btn.getAttribute('data-quick-id');
                if (id) {
                    searchTerm = '';
                    const s = panel.querySelector('#wa-st-search');
                    if (s) s.value = '';
                    setPanelOpen(false);
                    navigateTo(id);
                }
            });
        });

        // Footer button states
        const closeOthersBtn = panel.querySelector('#wa-st-close-others');
        const closeAllBtn = panel.querySelector('#wa-st-close-all');
        const unpinnedOthers = openTabs.filter(id => !pinnedSet.has(id) && id !== activeId);
        const unpinnedAll = openTabs.filter(id => !pinnedSet.has(id));
        if (closeOthersBtn) closeOthersBtn.disabled = unpinnedOthers.length === 0;
        if (closeAllBtn) closeAllBtn.disabled = unpinnedAll.length === 0;
    }

    function trackScreen(id) {
        const nextId = id || HOME_ID;
        const prevId = activeId;

        if (prevId && prevId !== nextId) {
            saveTabPosition(prevId);
            if (!isInternalNav) {
                if (nextId === HOME_ID) {
                    // Visiting Home keeps existing tab parents intact so switching back still remembers hierarchy
                    backStack.push(prevId);
                } else {
                    if (backStack[backStack.length - 1] !== prevId) backStack.push(prevId);
                    if (backStack.length > 30) backStack.shift();
                    forwardStack.length = 0;

                    // Record parent origin for hierarchy unless it would create a loop
                    if (!wouldCreateCycle(nextId, prevId)) {
                        parentMap[nextId] = prevId;
                    }
                }
            }
        }

        activeId = nextId;
        if (isTabScreen(nextId) && !openTabs.includes(nextId)) {
            openTabs.push(nextId);
        }

        render();
        if (isTabScreen(nextId) || nextId === HOME_ID) {
            restoreTabPosition(nextId);
        }
    }

    function isPanelOpen() {
        const panel = document.getElementById('wa-side-tabs-panel');
        return Boolean(panel && panel.classList.contains('open'));
    }

    function init() {
        if (initialized) return;
        initialized = true;
        loadPrefs();
        injectStyles();
        ensureShell();

        const toggle = document.getElementById('wa-side-tabs-toggle');
        const backdrop = document.getElementById('wa-side-tabs-backdrop');
        if (toggle) {
            toggle.addEventListener('click', () => {
                setPanelOpen(!isPanelOpen());
            });
        }
        if (backdrop) {
            backdrop.addEventListener('click', () => setPanelOpen(false));
        }

        // Smart Back interception on screen top-bar Back buttons (returns to real parent screen, not always Home)
        document.addEventListener('click', (e) => {
            const btn = e.target.closest('button[onclick*="showScreen(\'screen-menu\')"], #ps-btn-back');
            if (!btn) return;
            // Only intercept explicit Back buttons inside screens, not Home/Menu navigation buttons
            const txt = (btn.textContent || '').trim().toLowerCase();
            if (!txt.startsWith('back')) return;
            const currentScreen = btn.closest('.screen');
            if (!currentScreen || currentScreen.id === HOME_ID) return;
            const target = getBackTarget(currentScreen.id);
            if (target && target !== HOME_ID && target !== currentScreen.id) {
                e.preventDefault();
                e.stopImmediatePropagation();
                goBack();
            }
        }, true);

        // Keyboard shortcuts: Alt+T toggle panel, Alt+Left back, Alt+Right forward, Escape close panel
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && isPanelOpen()) {
                e.preventDefault();
                setPanelOpen(false);
                return;
            }
            if (e.altKey && !e.ctrlKey && !e.metaKey) {
                if (e.key.toLowerCase() === 't') {
                    e.preventDefault();
                    setPanelOpen(!isPanelOpen());
                } else if (e.key === 'ArrowLeft') {
                    if (activeId !== HOME_ID) {
                        e.preventDefault();
                        goBack();
                    }
                } else if (e.key === 'ArrowRight') {
                    if (forwardStack.length) {
                        e.preventDefault();
                        goForward();
                    }
                }
            }
        });

        window._trackActiveScreenTab = trackScreen;
        render();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        name: 'ActiveTabsModule',
        version: '1.0.0',
        init,
        trackScreen,
        goBack,
        goForward,
        goHome,
        getBackTarget,
        getBreadcrumb,
        open: () => setPanelOpen(true),
        close: () => setPanelOpen(false),
        toggle: () => setPanelOpen(!isPanelOpen()),
        isOpen: isPanelOpen,
        render
    };
}));
