/**
 * Audit-it — Modular Feature: Audit Filter Rules (Fully Customizable)
 * File: modules/audit_rules/audit_rules.js
 *
 * Lets each user customize New Audit inclusion/exclusion rules across ANY column
 * from the uploaded Excel/CSV file (Claim Type, Amount, Part Description, Exception
 * keywords, plus unlimited custom column conditions with AND/OR logic).
 * Uses the app's native custom dropdowns (.custom-select-wrapper) and saves per-user
 * as a separate JSON ledger (`audit_rules`) — 1 read / 1 write.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.AuditRulesModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const STORAGE_KEY_PREFIX = 'audit_rules_ledger';
    const LEDGER_ID = 'audit_rules';
    let loadedForDealerId = '';

    const DEFAULT_RULES = [
        {
            id: 'rule_fsc_exclude',
            name: 'Exclude Free Service (FSC)',
            enabled: true,
            action: 'exclude',
            claimTypes: ['FREE SERVICE', 'FSC'],
            amountOp: 'any',
            amountVal: 0,
            descInclude: [],
            descException: [],
            matchMode: 'all',
            conditions: [] // [{ column, op, value }]
        },
        {
            id: 'rule_campaign_low',
            name: 'Exclude Low-Value Campaign (< 300)',
            enabled: true,
            action: 'exclude',
            claimTypes: ['CAMPAIGN'],
            amountOp: '<',
            amountVal: 300,
            descInclude: [],
            descException: ['POWER WINDOW', 'FUEL PUMP'],
            matchMode: 'all',
            conditions: []
        }
    ];

    const COND_OPS = [
        { value: 'contains', label: 'Contains' },
        { value: 'not_contains', label: 'Does not contain' },
        { value: 'equals', label: 'Equals' },
        { value: 'not_equals', label: 'Not equals' },
        { value: 'starts_with', label: 'Starts with' },
        { value: 'ends_with', label: 'Ends with' },
        { value: 'in_list', label: 'In list (a, b, c)' },
        { value: 'not_in_list', label: 'Not in list (a, b, c)' },
        { value: '<', label: 'Less than (<)' },
        { value: '<=', label: 'Less or equal (<=)' },
        { value: '>', label: 'Greater than (>)' },
        { value: '>=', label: 'Greater or equal (>=)' },
        { value: 'between', label: 'Between (min, max)' },
        { value: 'empty', label: 'Is empty' },
        { value: 'not_empty', label: 'Is not empty' }
    ];

    const COND_PRESETS = [
        { label: '+ Labour Amt > 0', column: 'Labour Amt', op: '>', value: '0' },
        { label: '+ Part Amt = 0', column: 'Part Amt', op: 'equals', value: '0' },
        { label: '+ Sublet Amt > 0', column: 'Sublet Amt', op: '>', value: '0' },
        { label: '+ Model', column: 'Model', op: 'contains', value: '' },
        { label: '+ Repair Type', column: 'Repair Type', op: 'contains', value: '' }
    ];

    let rulesState = { rules: clone(DEFAULT_RULES), updatedAt: '', updatedAtMs: 0 };
    let savedSig = '';
    let editingRuleId = null;
    let draftConditions = [];
    let isLoaded = false;

    function clone(x) { return JSON.parse(JSON.stringify(x)); }

    function getDealerId() {
        try {
            if (window._fbUser && window._fbUser.email) {
                return window._fbUser.email.split('@')[0].toUpperCase();
            }
        } catch (_) {}
        return 'LOCAL';
    }

    function getStorageKey() {
        return `${STORAGE_KEY_PREFIX}_${getDealerId()}`;
    }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function parseKeywords(raw) {
        if (Array.isArray(raw)) return raw.map(x => String(x || '').trim().toUpperCase()).filter(Boolean);
        return String(raw || '').split(',').map(x => x.trim().toUpperCase()).filter(Boolean);
    }

    function normalizeCondition(c) {
        const col = String((c && c.column) || '').trim();
        const op = COND_OPS.some(o => o.value === (c && c.op)) ? c.op : 'contains';
        const val = (op === 'empty' || op === 'not_empty') ? '' : String((c && c.value) == null ? '' : c.value).trim();
        return { column: col, op, value: val, caseSensitive: !!(c && c.caseSensitive) };
    }

    function normalizeRule(r, idx) {
        const op = ['any', '<', '<=', '>', '>=', '='].includes(r && r.amountOp) ? r.amountOp : 'any';
        const action = (r && r.action === 'include') ? 'include' : 'exclude';
        const matchMode = (r && r.matchMode === 'any') ? 'any' : 'all';
        const conditions = Array.isArray(r && r.conditions)
            ? r.conditions.map(normalizeCondition).filter(c => c.column)
            : [];
        return {
            id: (r && r.id) ? String(r.id) : `rule_${Date.now()}_${idx}`,
            name: (r && r.name) ? String(r.name).trim() : `Rule ${idx + 1}`,
            enabled: r ? r.enabled !== false : true,
            action,
            claimTypes: parseKeywords(r && r.claimTypes),
            amountOp: op,
            amountVal: op === 'any' ? 0 : (parseFloat(r && r.amountVal) || 0),
            descInclude: parseKeywords(r && r.descInclude),
            descException: parseKeywords(r && r.descException),
            matchMode,
            conditions
        };
    }

    function computeSig(list) {
        return JSON.stringify((list || []).map((r, i) => normalizeRule(r, i)));
    }

    function hasUnsavedChanges() {
        return computeSig(rulesState.rules) !== savedSig;
    }

    function amountMatches(amt, op, val) {
        if (op === 'any') return true;
        if (op === '<') return amt < val;
        if (op === '<=') return amt <= val;
        if (op === '>') return amt > val;
        if (op === '>=') return amt >= val;
        if (op === '=') return amt === val;
        return true;
    }

    function getRowColValue(row, colName) {
        if (!row || !colName) return '';
        if (Object.prototype.hasOwnProperty.call(row, colName)) return row[colName];
        const target = colName.toLowerCase().replace(/[\s_.\-/]/g, '');
        for (const k of Object.keys(row)) {
            if (k.toLowerCase().replace(/[\s_.\-/]/g, '') === target) return row[k];
        }
        return '';
    }

    function evalCondition(cond, row) {
        const raw = getRowColValue(row, cond.column);
        const rawStr = String(raw == null ? '' : raw).trim();
        const valStr = String(cond.value == null ? '' : cond.value).trim();
        const s = cond.caseSensitive ? rawStr : rawStr.toUpperCase();
        const v = cond.caseSensitive ? valStr : valStr.toUpperCase();
        const op = cond.op;
        if (op === 'empty') return rawStr === '';
        if (op === 'not_empty') return rawStr !== '';
        if (op === 'contains') return v ? s.includes(v) : true;
        if (op === 'not_contains') return v ? !s.includes(v) : true;
        if (op === 'equals') return s === v;
        if (op === 'not_equals') return s !== v;
        if (op === 'starts_with') return v ? s.startsWith(v) : true;
        if (op === 'ends_with') return v ? s.endsWith(v) : true;
        if (op === 'in_list' || op === 'not_in_list') {
            const list = v.split(',').map(x => x.trim()).filter(Boolean);
            const found = list.includes(s);
            return op === 'in_list' ? found : !found;
        }
        const nRow = parseFloat(rawStr.replace(/[^0-9.\-]/g, ''));
        if (op === 'between') {
            const parts = valStr.split(',').map(x => parseFloat(x.trim().replace(/[^0-9.\-]/g, '')));
            if (isNaN(nRow) || parts.length < 2 || isNaN(parts[0]) || isNaN(parts[1])) return false;
            const lo = Math.min(parts[0], parts[1]);
            const hi = Math.max(parts[0], parts[1]);
            return nRow >= lo && nRow <= hi;
        }
        const nVal = parseFloat(valStr.replace(/[^0-9.\-]/g, ''));
        if (isNaN(nRow) || isNaN(nVal)) return false;
        if (op === '<') return nRow < nVal;
        if (op === '<=') return nRow <= nVal;
        if (op === '>') return nRow > nVal;
        if (op === '>=') return nRow >= nVal;
        return false;
    }

    function ruleMatchesRow(rule, row, cm) {
        if (!rule || !rule.enabled) return false;
        const type = String((row && cm && cm.claim_type ? row[cm.claim_type] : '') || '').toUpperCase();
        const amt = parseFloat(String((row && cm && cm.amount ? row[cm.amount] : 0) || 0).replace(/[^0-9.\-]/g, '')) || 0;
        const desc = String((row && cm && cm.part_desc ? row[cm.part_desc] : '') || '').toUpperCase();

        if (rule.claimTypes && rule.claimTypes.length > 0) {
            if (!rule.claimTypes.some(k => type.includes(k))) return false;
        }
        if (!amountMatches(amt, rule.amountOp || 'any', Number(rule.amountVal || 0))) {
            return false;
        }
        if (rule.descInclude && rule.descInclude.length > 0) {
            if (!rule.descInclude.some(k => desc.includes(k))) return false;
        }
        if (rule.conditions && rule.conditions.length > 0) {
            const ok = rule.matchMode === 'any'
                ? rule.conditions.some(c => evalCondition(c, row))
                : rule.conditions.every(c => evalCondition(c, row));
            if (!ok) return false;
        }
        if (rule.descException && rule.descException.length > 0) {
            if (rule.descException.some(k => desc.includes(k))) return false;
        }
        return true;
    }

    function filterRows(rows, cm) {
        if (!Array.isArray(rows) || !rows.length) return [];
        const activeRules = (rulesState.rules || []).filter(r => r && r.enabled);
        if (!activeRules.length) return rows.slice();
        const includes = activeRules.filter(r => r.action === 'include');
        const excludes = activeRules.filter(r => r.action === 'exclude');
        return rows.filter(row => {
            if (includes.some(r => ruleMatchesRow(r, row, cm))) return true;
            if (excludes.some(r => ruleMatchesRow(r, row, cm))) return false;
            return true;
        });
    }

    async function collectAvailableColumns() {
        const set = new Set([
            'Claim Type', 'Claim No', 'Total Amt', 'Part Amt', 'Labour Amt',
            'Sublet Amt', 'Part Desc', 'Causal Part', 'R/O No', 'Reg No',
            'VIN', 'Model', 'Repair Type', 'Claim Status', 'Dealer Code'
        ]);
        try {
            const ramAudits = (window._sessionRamCache && window._sessionRamCache.audits) || {};
            Object.values(ramAudits).forEach(s => {
                if (s && s.raw_data && s.raw_data[0]) Object.keys(s.raw_data[0]).forEach(k => set.add(k));
                if (s && s.filtered_data && s.filtered_data[0]) Object.keys(s.filtered_data[0]).forEach(k => set.add(k));
            });
            if (window.colMap) Object.values(window.colMap).forEach(k => { if (k) set.add(k); });
        } catch (_) {}
        return Array.from(set).sort();
    }

    async function loadRules(forceOnline = false) {
        const curDealer = getDealerId();
        if (loadedForDealerId !== curDealer) {
            rulesState = { rules: clone(DEFAULT_RULES), updatedAt: '', updatedAtMs: 0 };
            isLoaded = false;
            loadedForDealerId = curDealer;
        }
        const storageKey = getStorageKey();
        if (!forceOnline && typeof window.localforage !== 'undefined') {
            try {
                const local = await window.localforage.getItem(storageKey);
                if (local && Array.isArray(local.rules)) {
                    rulesState = {
                        rules: local.rules.map(normalizeRule),
                        updatedAt: local.updatedAt || '',
                        updatedAtMs: Number(local.updatedAtMs || 0)
                    };
                }
            } catch (_) {}
        }
        if (forceOnline || !isLoaded) {
            const isOnline = typeof navigator !== 'undefined' && navigator.onLine;
            const cs = window.CloudSyncModule;
            if (isOnline && cs && typeof cs.fetchRemoteLedgerPayload === 'function') {
                try {
                    const remote = await cs.fetchRemoteLedgerPayload(LEDGER_ID);
                    const payload = (remote && remote.payload && Array.isArray(remote.payload.rules))
                        ? remote.payload
                        : (remote && Array.isArray(remote.rules) ? remote : null);
                    if (payload) {
                        const rTs = Number(payload.updatedAtMs || 0);
                        const lTs = Number(rulesState.updatedAtMs || 0);
                        if (forceOnline || rTs >= lTs || !isLoaded) {
                            rulesState = {
                                rules: payload.rules.map(normalizeRule),
                                updatedAt: payload.updatedAt || '',
                                updatedAtMs: rTs
                            };
                            if (typeof window.localforage !== 'undefined') {
                                await window.localforage.setItem(storageKey, rulesState);
                            }
                        }
                    }
                } catch (_) {}
            }
        }
        savedSig = computeSig(rulesState.rules);
        isLoaded = true;
        return rulesState.rules;
    }

    async function saveRules() {
        if (!hasUnsavedChanges()) {
            const msg = 'No changes found. Your Audit Filter Rules are already saved.';
            if (typeof window.showSaveResultDialog === 'function') {
                window.showSaveResultDialog('info', 'No Changes Found', msg);
            } else if (typeof window.showAppAlert === 'function') {
                window.showAppAlert(msg);
            }
            return;
        }
        const saveBtn = document.getElementById('ar-save-btn');
        if (saveBtn) saveBtn.disabled = true;
        const now = new Date();
        const payload = {
            rules: rulesState.rules.map(normalizeRule),
            updatedAt: now.toISOString(),
            updatedAtMs: now.getTime()
        };
        if (typeof window.showLoader === 'function') window.showLoader(true);
        try {
            if (typeof window.localforage !== 'undefined') {
                await window.localforage.setItem(getStorageKey(), payload);
            }
            const isOnline = typeof navigator !== 'undefined' && navigator.onLine;
            const cs = window.CloudSyncModule;
            if (isOnline && cs && typeof cs.commitLedgerPayload === 'function') {
                const res = await cs.commitLedgerPayload(LEDGER_ID, payload, payload.rules.length);
                if (res && res.ok === false && !res.offline) {
                    throw new Error(res.error || 'Could not save filter rules.');
                }
            }
            rulesState = payload;
            savedSig = computeSig(rulesState.rules);
            // Instantly re-apply saved rules to any currently open New Audit / Workspace session
            let liveInfo = '';
            if (typeof window.reapplyAuditRulesToActiveSession === 'function') {
                try {
                    const r = await window.reapplyAuditRulesToActiveSession();
                    if (r && r.applied) {
                        liveInfo = ` Active New Audit updated (${r.kept}/${r.total} rows matched).`;
                    }
                } catch (_) {}
            }
            if (typeof window.showLoader === 'function') window.showLoader(false);
            updateSaveButtonUI();
            const okMsg = `${payload.rules.length} audit filter rule(s) saved and active immediately for New Audit.${liveInfo}`;
            if (typeof window.showSaveResultDialog === 'function') {
                window.showSaveResultDialog('success', 'Filter Rules Saved', okMsg);
            } else if (typeof window.showAppAlert === 'function') {
                window.showAppAlert(okMsg);
            }
        } catch (err) {
            if (typeof window.showLoader === 'function') window.showLoader(false);
            updateSaveButtonUI();
            if (typeof window.showAppAlert === 'function') {
                window.showAppAlert((err && err.message) || 'Could not save filter rules. Please try again.');
            }
        }
    }

    function buildCustomSelect(id, options, selectedValue, onChange) {
        const cur = options.find(o => o.value === selectedValue) || options[0];
        const optsHtml = options.map(o =>
            `<div class="custom-option${o.value === cur.value ? ' selected' : ''}" data-value="${esc(o.value)}">${esc(o.label)}</div>`
        ).join('');
        return `
            <div class="custom-select-wrapper has-value" id="wrap-${esc(id)}" style="margin:0;">
                <input type="hidden" id="${esc(id)}" value="${esc(cur.value)}">
                <div class="custom-select-trigger">
                    <span class="trigger-text">${esc(cur.label)}</span>
                    <svg style="width:15px;height:15px;flex-shrink:0;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 9 12 15 18 9"></polyline></svg>
                </div>
                <div class="custom-options">${optsHtml}</div>
            </div>
        `;
    }

    function setCustomSelectValue(id, value) {
        const input = document.getElementById(id);
        const wrap = document.getElementById(`wrap-${id}`);
        if (!input || !wrap) return;
        input.value = value;
        const opts = wrap.querySelectorAll('.custom-option');
        let label = value;
        opts.forEach(o => {
            const match = o.getAttribute('data-value') === value;
            o.classList.toggle('selected', match);
            if (match) label = o.textContent;
        });
        const t = wrap.querySelector('.trigger-text');
        if (t) t.textContent = label;
    }

    function positionDropdownViewportAware(wrap) {
        const menu = wrap.querySelector('.custom-options');
        const trigger = wrap.querySelector('.custom-select-trigger');
        if (!menu || !trigger) return;
        const rect = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom - 12;
        const spaceAbove = rect.top - 12;
        const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
        wrap.classList.toggle('ar-open-up', openUp);
        const avail = Math.max(120, Math.min(260, openUp ? spaceAbove : spaceBelow));
        menu.style.maxHeight = `${avail}px`;
        menu.style.overflowY = 'auto';
        if (openUp) {
            menu.style.top = 'auto';
            menu.style.bottom = 'calc(100% + 6px)';
            menu.style.transformOrigin = 'bottom center';
        } else {
            menu.style.bottom = 'auto';
            menu.style.top = 'calc(100% + 6px)';
            menu.style.transformOrigin = 'top center';
        }
    }

    function bindCustomSelect(wrap, onChange) {
        if (!wrap || wrap.dataset.arBound === '1') return;
        wrap.dataset.arBound = '1';
        const trigger = wrap.querySelector('.custom-select-trigger');
        const input = wrap.querySelector('input[type="hidden"]');
        const labelEl = wrap.querySelector('.trigger-text');
        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = wrap.classList.contains('open');
            document.querySelectorAll('.custom-select-wrapper.open').forEach(w => w.classList.remove('open'));
            if (!isOpen) {
                wrap.classList.add('open');
                positionDropdownViewportAware(wrap);
            }
        });
        wrap.querySelectorAll('.custom-option').forEach(opt => {
            opt.addEventListener('click', (e) => {
                e.stopPropagation();
                const val = opt.getAttribute('data-value');
                wrap.querySelectorAll('.custom-option').forEach(o => o.classList.remove('selected'));
                opt.classList.add('selected');
                if (input) input.value = val;
                if (labelEl) labelEl.textContent = opt.textContent;
                wrap.classList.remove('open');
                if (typeof onChange === 'function') onChange(val);
            });
        });
    }

    function injectStyles() {
        if (document.getElementById('ar-styles')) return;
        const style = document.createElement('style');
        style.id = 'ar-styles';
        style.textContent = `
            #screen-audit-rules.active { padding-top: 4px; }
            .ar-wrap { display:flex; flex-direction:column; gap:14px; padding-bottom:24px; }
            .ar-card { background:var(--surface,#fff); border:1px solid var(--border,#e2e8f0); border-radius:16px; padding:18px 20px; box-shadow:0 4px 16px rgba(15,23,42,0.04); overflow:visible !important; animation:iosCardSpring 0.36s cubic-bezier(0.25,0.9,0.3,1) backwards; }
            .ar-sec { margin-top:12px; padding:14px 16px; border:1px solid var(--border,#e2e8f0); border-radius:14px; background:var(--bg-base,#f8fafc); overflow:visible !important; }
            .ar-cond-box { margin-top:12px; padding:14px 16px; border:1px dashed var(--border,#cbd5e1); border-radius:14px; background:var(--bg-base,#f8fafc); overflow:visible !important; }
            .ar-preset-bar { display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; }
            .ar-chip { border:1px solid var(--border,#cbd5e1); background:var(--surface,#fff); color:var(--text-main,#0f172a); border-radius:999px; padding:4px 11px; font-size:0.7rem; font-weight:700; cursor:pointer; transition:border-color 0.16s ease, background 0.16s ease; }
            .ar-chip:hover { border-color:var(--primary,#1a73e8); color:var(--primary,#1a73e8); }
            .ar-logic-pill { display:inline-block; margin:6px 0 0 8px; padding:2px 9px; border-radius:999px; font-size:0.64rem; font-weight:800; letter-spacing:0.05em; background:color-mix(in srgb,var(--primary,#1a73e8) 12%,transparent); color:var(--primary,#1a73e8); }
            .ar-cond-card { margin-top:8px; padding:10px 12px; border:1px solid var(--border,#e2e8f0); border-radius:12px; background:var(--surface,#fff); overflow:visible !important; }
            .ar-cond-row { display:grid; grid-template-columns:minmax(140px,1.2fr) minmax(160px,1.1fr) minmax(130px,1.2fr) auto; gap:8px; align-items:center; }
            .ar-cond-tools { display:flex; align-items:center; gap:4px; flex-wrap:nowrap; }
            .ar-mini-act { height:36px; min-width:34px; padding:0 9px; border-radius:999px; border:1px solid var(--border,#cbd5e1); background:var(--bg-base,#f8fafc); color:var(--text-main,#0f172a); font-size:0.72rem; font-weight:700; cursor:pointer; }
            .ar-mini-act.on { background:color-mix(in srgb,var(--primary,#1a73e8) 16%,transparent); border-color:var(--primary,#1a73e8); color:var(--primary,#1a73e8); }
            .ar-mini-act.del { color:#dc2626; border-color:rgba(239,68,68,0.35); background:rgba(239,68,68,0.08); }
            .ar-sec:has(.open), .ar-cond-box:has(.open), .ar-cond-card:has(.open), .ar-card:has(.open) { position:relative; z-index:9999 !important; }
            .ar-open-up .custom-options { bottom:calc(100% + 6px) !important; top:auto !important; }
            .ar-head { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:14px; }
            .ar-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; justify-content:flex-end; }
            .ar-badge { font-size:0.72rem; font-weight:700; padding:4px 10px; border-radius:999px; background:color-mix(in srgb,var(--primary,#1a73e8) 12%,transparent); color:var(--primary,#1a73e8); white-space:nowrap; }
            .ar-list { display:flex; flex-direction:column; gap:10px; }
            .ar-rule { border:1px solid var(--border,#e2e8f0); border-radius:14px; padding:12px 16px; background:var(--bg-base,#f8fafc); display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; transition:border-color 0.18s ease, box-shadow 0.18s ease; animation:iosCardSpring 0.3s cubic-bezier(0.25,0.9,0.3,1) backwards; }
            .ar-rule:hover { border-color:color-mix(in srgb,var(--primary,#1a73e8) 38%,var(--border,#e2e8f0)); box-shadow:0 4px 12px rgba(15,23,42,0.05); }
            .ar-rule.is-off { opacity:0.55; }
            .ar-rule-main { flex:1 1 240px; min-width:0; }
            .ar-rule-title { display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-weight:800; font-size:0.88rem; color:var(--text-main,#0f172a); margin-bottom:3px; }
            .ar-pill { font-size:0.64rem; font-weight:800; text-transform:uppercase; letter-spacing:0.04em; padding:2px 9px; border-radius:999px; }
            .ar-pill.exclude { background:rgba(239,68,68,0.12); color:#dc2626; }
            .ar-pill.include { background:rgba(16,185,129,0.14); color:#059669; }
            .ar-meta { font-size:0.76rem; color:var(--text-muted,#64748b); line-height:1.45; }
            .ar-rule-btns { display:flex; align-items:center; gap:6px; flex-wrap:nowrap; flex-shrink:0; }
            .ar-form-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px 16px; align-items:end; }
            .ar-form-grid-3 { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:14px 16px; align-items:end; margin-top:14px; }
            @media (max-width:780px) {
                .ar-form-grid, .ar-form-grid-3 { grid-template-columns:1fr; }
                .ar-card { padding:14px 15px; }
            }
            .ar-field { display:flex; flex-direction:column; gap:6px; min-width:0; }
            .ar-field label { font-size:0.7rem; font-weight:700; color:var(--text-muted,#64748b); text-transform:uppercase; letter-spacing:0.03em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
            .ar-input { width:100%; height:42px; padding:0 16px; border-radius:9999px; border:1px solid var(--border,#cbd5e1); background:var(--bg-base,#f8fafc); color:var(--text-main,#0f172a); font-size:0.84rem; outline:none; box-sizing:border-box; }
            .ar-input:focus { border-color:var(--primary,#1a73e8); background:var(--surface,#fff); }
            .ar-input:disabled { opacity:0.55; cursor:not-allowed; }
            #screen-audit-rules .custom-select-trigger { height:42px !important; min-height:42px !important; padding:0 14px !important; border-radius:9999px !important; border:1px solid var(--border,#cbd5e1) !important; background:var(--bg-base,#f8fafc) !important; font-size:0.84rem !important; font-weight:600 !important; box-sizing:border-box !important; }
            #screen-audit-rules .custom-select-trigger .trigger-text { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
            .ar-sec { margin-top:12px; padding:14px 16px; border:1px solid var(--border,#e2e8f0); border-radius:14px; background:var(--bg-base,#f8fafc); }
            .ar-sec-title { font-size:0.74rem; font-weight:800; color:var(--primary,#1a73e8); text-transform:uppercase; letter-spacing:0.04em; margin:0 0 10px 0; display:flex; align-items:center; gap:7px; }
            .ar-sec-num { display:inline-flex; align-items:center; justify-content:center; width:18px; height:18px; border-radius:999px; background:color-mix(in srgb,var(--primary,#1a73e8) 15%,transparent); color:var(--primary,#1a73e8); font-size:0.66rem; font-weight:800; }
            .ar-cond-box { margin-top:12px; padding:14px 16px; border:1px dashed var(--border,#cbd5e1); border-radius:14px; background:var(--bg-base,#f8fafc); }
            .ar-cond-head { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
            .ar-cond-controls { display:flex; align-items:center; gap:8px; flex-wrap:nowrap; }
            .ar-cond-controls .custom-select-wrapper { min-width:168px; }
            .ar-cond-controls .custom-select-trigger { height:36px !important; min-height:36px !important; font-size:0.78rem !important; }
            .ar-cond-row { display:grid; grid-template-columns:minmax(140px,1.2fr) minmax(150px,1fr) minmax(130px,1.2fr) auto; gap:8px; align-items:center; margin-top:10px; }
            @media (max-width:640px) {
                .ar-wrap { gap:12px; padding-bottom:32px; }
                .ar-card { padding:13px 13px; border-radius:14px; }
                .ar-sec, .ar-cond-box { padding:12px 12px; border-radius:12px; }
                .ar-head { flex-direction:column; align-items:stretch; gap:10px; }
                .ar-actions { width:100%; display:grid; grid-template-columns:1fr 1fr; gap:8px; }
                .ar-actions #ar-save-btn { grid-column:1 / -1; width:100% !important; height:42px; }
                .ar-actions #ar-reset-btn, .ar-actions #ar-add-btn { width:100% !important; height:38px; justify-content:center; }
                .ar-rule { flex-direction:column; align-items:stretch; gap:10px; padding:12px; }
                .ar-rule-main { flex:1 1 auto; }
                .ar-rule-btns { width:100%; display:grid; grid-template-columns:repeat(3,1fr); gap:6px; }
                .ar-rule-btns .btn { width:100% !important; padding:7px 8px !important; text-align:center; justify-content:center; }
                .ar-cond-head { flex-direction:column; align-items:stretch; gap:8px; }
                .ar-cond-controls { width:100%; display:flex; gap:8px; flex-wrap:nowrap; }
                .ar-cond-controls .custom-select-wrapper { flex:1; min-width:0; }
                .ar-cond-row { grid-template-columns:1fr; gap:8px; }
                .ar-cond-tools { width:100%; justify-content:flex-end; }
                .ar-chip { padding:6px 12px; font-size:0.72rem; }
                #ar-ed-apply { width:100% !important; height:42px; justify-content:center; }
                #ar-ed-cancel { align-self:flex-end; }
            }
            .ar-empty { text-align:center; padding:22px; color:var(--text-muted,#64748b); font-size:0.82rem; border:1px dashed var(--border,#cbd5e1); border-radius:12px; }
        `;
        document.head.appendChild(style);
    }

    function updateSaveButtonUI() {
        const btn = document.getElementById('ar-save-btn');
        if (!btn) return;
        const dirty = hasUnsavedChanges();
        btn.disabled = !dirty;
        btn.textContent = dirty ? 'Save Rules *' : 'Save Rules';
    }

    function describeRule(r) {
        const parts = [];
        if (r.claimTypes && r.claimTypes.length) parts.push(`Claim Type: ${r.claimTypes.join(', ')}`);
        if (r.amountOp !== 'any') parts.push(`Amount ${r.amountOp} ${r.amountVal}`);
        if (r.descInclude && r.descInclude.length) parts.push(`Part Desc: ${r.descInclude.join(', ')}`);
        if (r.conditions && r.conditions.length) {
            const joiner = r.matchMode === 'any' ? ' OR ' : ' AND ';
            parts.push('Custom: ' + r.conditions.map(c => `${c.column} ${c.op}${c.value ? ' ' + c.value : ''}`).join(joiner));
        }
        if (r.descException && r.descException.length) parts.push(`Keep if Desc: ${r.descException.join(', ')}`);
        return parts.length ? parts.join('  •  ') : 'Matches all rows';
    }

    function renderConditionsEditor() {
        const list = document.getElementById('ar-cond-list');
        if (!list) return;
        const modeEl = document.getElementById('ar-f-mode');
        const mode = (modeEl && modeEl.value === 'any') ? 'OR' : 'AND';
        const hintEl = document.getElementById('ar-cond-hint');
        if (hintEl) {
            hintEl.textContent = mode === 'OR'
                ? 'Rule matches if ANY condition below is true.'
                : 'Rule matches only when ALL conditions below are true.';
        }
        if (!draftConditions.length) {
            list.innerHTML = '<div style="font-size:0.75rem;color:var(--text-muted,#64748b);margin-top:8px;">No custom column conditions yet. Use a quick preset above or tap <b>+ Add Condition</b>.</div>';
            return;
        }
        list.innerHTML = draftConditions.map((c, idx) => {
            const ph = c.op === 'between' ? 'min, max (e.g. 100, 500)'
                : (c.op === 'in_list' || c.op === 'not_in_list') ? 'a, b, c'
                : 'Value';
            return `
            ${idx > 0 ? `<span class="ar-logic-pill">${mode}</span>` : ''}
            <div class="ar-cond-card" data-ci="${idx}">
                <div class="ar-cond-row">
                    <input class="ar-input ar-cond-col" list="ar-excel-cols" placeholder="Column name (e.g. Model)" value="${esc(c.column)}">
                    ${buildCustomSelect(`ar-cond-op-${idx}`, COND_OPS, c.op)}
                    <input class="ar-input ar-cond-val" placeholder="${ph}" value="${esc(c.value)}" ${c.op === 'empty' || c.op === 'not_empty' ? 'disabled' : ''}>
                    <div class="ar-cond-tools">
                        <button type="button" class="ar-mini-act ${c.caseSensitive ? 'on' : ''}" data-act="case" title="Case-sensitive match">Aa</button>
                        <button type="button" class="ar-mini-act" data-act="dup" title="Duplicate condition">⧉</button>
                        <button type="button" class="ar-mini-act del" data-act="del" title="Remove condition">✕</button>
                    </div>
                </div>
            </div>`;
        }).join('');

        list.querySelectorAll('.ar-cond-card').forEach(card => {
            const idx = Number(card.getAttribute('data-ci'));
            card.querySelector('.ar-cond-col').addEventListener('input', (e) => { draftConditions[idx].column = e.target.value; });
            const valInput = card.querySelector('.ar-cond-val');
            valInput.addEventListener('input', (e) => { draftConditions[idx].value = e.target.value; });
            const opWrap = card.querySelector(`#wrap-ar-cond-op-${idx}`);
            bindCustomSelect(opWrap, (val) => {
                draftConditions[idx].op = val;
                valInput.disabled = (val === 'empty' || val === 'not_empty');
                valInput.placeholder = val === 'between' ? 'min, max (e.g. 100, 500)'
                    : (val === 'in_list' || val === 'not_in_list') ? 'a, b, c' : 'Value';
                if (valInput.disabled) { valInput.value = ''; draftConditions[idx].value = ''; }
            });
            card.querySelector('[data-act="case"]').addEventListener('click', () => {
                draftConditions[idx].caseSensitive = !draftConditions[idx].caseSensitive;
                renderConditionsEditor();
            });
            card.querySelector('[data-act="dup"]').addEventListener('click', () => {
                draftConditions.splice(idx + 1, 0, clone(draftConditions[idx]));
                renderConditionsEditor();
            });
            card.querySelector('[data-act="del"]').addEventListener('click', () => {
                draftConditions.splice(idx, 1);
                renderConditionsEditor();
            });
        });
    }

    function renderList() {
        const listEl = document.getElementById('ar-rule-list');
        const countEl = document.getElementById('ar-count-badge');
        if (!listEl) return;
        const list = rulesState.rules || [];
        if (countEl) {
            const active = list.filter(r => r.enabled).length;
            countEl.textContent = `${active} Active / ${list.length} Total`;
        }
        if (!list.length) {
            listEl.innerHTML = '<div class="ar-empty">No rules defined. All rows from uploaded Excel files will be included in New Audit.</div>';
            updateSaveButtonUI();
            return;
        }
        listEl.innerHTML = list.map((r, i) => `
            <div class="ar-rule ${r.enabled ? '' : 'is-off'}">
                <div class="ar-rule-main">
                    <div class="ar-rule-title">
                        <span class="ar-pill ${r.action}">${r.action === 'include' ? 'Include' : 'Exclude'}</span>
                        <span>${esc(r.name)}</span>
                        ${!r.enabled ? '<span style="font-size:0.65rem;color:var(--text-muted);">(Paused)</span>' : ''}
                    </div>
                    <div class="ar-meta">${esc(describeRule(r))}</div>
                </div>
                <div class="ar-rule-btns">
                    <button type="button" class="btn" style="width:auto;padding:6px 12px;font-size:0.74rem;" data-ar-toggle="${i}">${r.enabled ? 'Pause' : 'Enable'}</button>
                    <button type="button" class="btn" style="width:auto;padding:6px 12px;font-size:0.74rem;" data-ar-edit="${i}">Edit</button>
                    <button type="button" class="btn danger" style="width:auto;padding:6px 12px;font-size:0.74rem;" data-ar-del="${i}">Delete</button>
                </div>
            </div>
        `).join('');

        listEl.querySelectorAll('[data-ar-toggle]').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.getAttribute('data-ar-toggle'));
                rulesState.rules[idx].enabled = !rulesState.rules[idx].enabled;
                renderList();
            });
        });
        listEl.querySelectorAll('[data-ar-edit]').forEach(btn => {
            btn.addEventListener('click', () => openEditor(rulesState.rules[Number(btn.getAttribute('data-ar-edit'))]));
        });
        listEl.querySelectorAll('[data-ar-del]').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.getAttribute('data-ar-del'));
                const r = rulesState.rules[idx];
                const doDel = () => {
                    rulesState.rules.splice(idx, 1);
                    if (editingRuleId && r && editingRuleId === r.id) closeEditor();
                    renderList();
                };
                if (typeof window.showAppConfirm === 'function') window.showAppConfirm(`Delete rule "${r.name}"?`, doDel);
                else doDel();
            });
        });
        updateSaveButtonUI();
    }

    function openEditor(rule) {
        const card = document.getElementById('ar-editor-card');
        if (!card) return;
        editingRuleId = rule ? rule.id : null;
        document.getElementById('ar-editor-title').textContent = rule ? 'Edit Rule' : 'New Filter Rule';
        document.getElementById('ar-f-name').value = rule ? rule.name : '';
        setCustomSelectValue('ar-f-action', rule ? rule.action : 'exclude');
        document.getElementById('ar-f-types').value = rule ? (rule.claimTypes || []).join(', ') : '';
        setCustomSelectValue('ar-f-op', rule ? (rule.amountOp || 'any') : 'any');
        document.getElementById('ar-f-amt').value = (rule && rule.amountOp !== 'any') ? String(rule.amountVal || 0) : '';
        document.getElementById('ar-f-amt').disabled = (rule ? (rule.amountOp || 'any') : 'any') === 'any';
        document.getElementById('ar-f-desc').value = rule ? (rule.descInclude || []).join(', ') : '';
        document.getElementById('ar-f-exc').value = rule ? (rule.descException || []).join(', ') : '';
        setCustomSelectValue('ar-f-mode', rule ? (rule.matchMode || 'all') : 'all');
        draftConditions = rule && Array.isArray(rule.conditions) ? clone(rule.conditions) : [];
        renderConditionsEditor();
        card.style.display = 'block';
        card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    function closeEditor() {
        editingRuleId = null;
        draftConditions = [];
        const card = document.getElementById('ar-editor-card');
        if (card) card.style.display = 'none';
    }

    function applyEditorForm() {
        const name = (document.getElementById('ar-f-name').value || '').trim();
        const action = document.getElementById('ar-f-action').value === 'include' ? 'include' : 'exclude';
        const claimTypes = parseKeywords(document.getElementById('ar-f-types').value);
        const amountOp = document.getElementById('ar-f-op').value || 'any';
        const amountVal = amountOp === 'any' ? 0 : (parseFloat(document.getElementById('ar-f-amt').value) || 0);
        const descInclude = parseKeywords(document.getElementById('ar-f-desc').value);
        const descException = parseKeywords(document.getElementById('ar-f-exc').value);
        const matchMode = document.getElementById('ar-f-mode').value === 'any' ? 'any' : 'all';
        const conditions = draftConditions.map(normalizeCondition).filter(c => c.column);

        if (!name) {
            if (typeof window.showToast === 'function') window.showToast('Please enter a rule name.', 'warning', 2500);
            return;
        }
        if (!claimTypes.length && amountOp === 'any' && !descInclude.length && !conditions.length) {
            if (typeof window.showToast === 'function') window.showToast('Add at least one condition (Claim Type, Amount, Desc, or Custom Column).', 'warning', 3200);
            return;
        }

        const next = normalizeRule({
            id: editingRuleId || `rule_${Date.now()}`,
            name, enabled: true, action, claimTypes, amountOp, amountVal,
            descInclude, descException, matchMode, conditions
        }, rulesState.rules.length);

        if (editingRuleId) {
            const idx = rulesState.rules.findIndex(r => r.id === editingRuleId);
            if (idx >= 0) {
                next.enabled = rulesState.rules[idx].enabled;
                rulesState.rules[idx] = next;
            }
        } else {
            rulesState.rules.push(next);
        }
        closeEditor();
        renderList();
    }

    function ensureShell() {
        injectStyles();
        const el = document.getElementById('screen-audit-rules');
        if (!el || el.dataset.arReady === '1') return el;
        el.dataset.arReady = '1';
        el.innerHTML = `
            <div class="flex-between">
                <h3>Audit Filter Rules</h3>
                <button type="button" class="btn" style="width:auto;" id="ar-back-btn">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg> Back
                </button>
            </div>
            <div class="ar-wrap">
                <div class="ar-card">
                    <div class="ar-head">
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <h4 style="margin:0;">New Audit Rules</h4>
                            <span class="ar-badge" id="ar-count-badge">0 Active</span>
                        </div>
                        <div class="ar-actions">
                            <button type="button" class="btn" style="width:auto;" id="ar-reset-btn">Reset Defaults</button>
                            <button type="button" class="btn" style="width:auto;" id="ar-add-btn">+ New Rule</button>
                            <button type="button" class="btn primary" style="width:auto;" id="ar-save-btn">Save Rules</button>
                        </div>
                    </div>
                    <p style="font-size:0.78rem;color:var(--text-muted,#64748b);margin:0 0 12px;line-height:1.45;">
                        Customize which rows are <b>included</b> or <b>excluded</b> when uploading Excel files in <b>New Audit</b>. Supports any Excel column. Include rules take priority over Exclude rules.
                    </p>
                    <div id="ar-rule-list" class="ar-list"></div>
                </div>

                <div class="ar-card" id="ar-editor-card" style="display:none;">
                    <div class="ar-head">
                        <h4 id="ar-editor-title" style="margin:0;">New Filter Rule</h4>
                        <button type="button" class="btn" style="width:auto;padding:6px 12px;font-size:0.75rem;" id="ar-ed-cancel">Cancel</button>
                    </div>
                    <div class="ar-sec" style="margin-top:0;">
                        <div class="ar-sec-title"><span class="ar-sec-num">1</span>Rule Details</div>
                        <div class="ar-form-grid">
                            <div class="ar-field">
                                <label for="ar-f-name">Rule Name</label>
                                <input id="ar-f-name" class="ar-input" placeholder="e.g. Exclude FSC Claims">
                            </div>
                            <div class="ar-field">
                                <label>Action</label>
                                ${buildCustomSelect('ar-f-action', [
                                    { value: 'exclude', label: 'Exclude (Skip from Audit)' },
                                    { value: 'include', label: 'Include (Always Keep)' }
                                ], 'exclude')}
                            </div>
                        </div>
                    </div>

                    <div class="ar-sec">
                        <div class="ar-sec-title"><span class="ar-sec-num">2</span>Quick Match Criteria</div>
                        <div class="ar-form-grid-3" style="margin-top:0;">
                            <div class="ar-field">
                                <label for="ar-f-types">Claim Type Keywords</label>
                                <input id="ar-f-types" class="ar-input" placeholder="e.g. FREE SERVICE, FSC">
                            </div>
                            <div class="ar-field">
                                <label>Amount Condition</label>
                                ${buildCustomSelect('ar-f-op', [
                                    { value: 'any', label: 'Any Amount' },
                                    { value: '<', label: 'Less than (<)' },
                                    { value: '<=', label: 'Less or equal (<=)' },
                                    { value: '>', label: 'Greater than (>)' },
                                    { value: '>=', label: 'Greater or equal (>=)' },
                                    { value: '=', label: 'Equal to (=)' }
                                ], 'any')}
                            </div>
                            <div class="ar-field">
                                <label for="ar-f-amt">Amount Value</label>
                                <input id="ar-f-amt" type="number" step="any" class="ar-input" placeholder="e.g. 300" disabled>
                            </div>
                        </div>
                    </div>

                    <div class="ar-sec">
                        <div class="ar-sec-title"><span class="ar-sec-num">3</span>Part Description Filter</div>
                        <div class="ar-form-grid">
                            <div class="ar-field">
                                <label for="ar-f-desc">Part Desc Keywords (optional)</label>
                                <input id="ar-f-desc" class="ar-input" placeholder="comma separated keywords">
                            </div>
                            <div class="ar-field">
                                <label for="ar-f-exc">Keep If Part Desc Contains (Exception)</label>
                                <input id="ar-f-exc" class="ar-input" placeholder="e.g. POWER WINDOW, FUEL PUMP">
                            </div>
                        </div>
                    </div>

                    <div class="ar-cond-box">
                        <div class="ar-cond-head">
                            <div>
                                <span class="ar-sec-title" style="margin:0;"><span class="ar-sec-num">4</span>Custom Excel Column Conditions</span>
                                <div id="ar-cond-hint" style="font-size:0.72rem;color:var(--text-muted,#64748b);margin-top:3px;">Rule matches only when ALL conditions below are true.</div>
                            </div>
                            <div class="ar-cond-controls">
                                ${buildCustomSelect('ar-f-mode', [
                                    { value: 'all', label: 'Match ALL (AND)' },
                                    { value: 'any', label: 'Match ANY (OR)' }
                                ], 'all')}
                                <button type="button" class="btn" style="width:auto;height:36px;padding:0 14px;font-size:0.75rem;white-space:nowrap;" id="ar-add-cond">+ Add Condition</button>
                            </div>
                        </div>
                        <div class="ar-preset-bar">
                            ${COND_PRESETS.map((p, pi) => `<button type="button" class="ar-chip" data-ar-preset="${pi}">${esc(p.label)}</button>`).join('')}
                        </div>
                        <div id="ar-cond-list"></div>
                    </div>
                    <datalist id="ar-excel-cols"></datalist>

                    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
                        <button type="button" class="btn primary" style="width:auto;" id="ar-ed-apply">Apply Rule</button>
                    </div>
                </div>
            </div>
        `;

        bindCustomSelect(el.querySelector('#wrap-ar-f-action'));
        bindCustomSelect(el.querySelector('#wrap-ar-f-op'), (val) => {
            document.getElementById('ar-f-amt').disabled = val === 'any';
        });
        bindCustomSelect(el.querySelector('#wrap-ar-f-mode'), () => renderConditionsEditor());
        el.querySelectorAll('[data-ar-preset]').forEach(chip => {
            chip.addEventListener('click', () => {
                const p = COND_PRESETS[Number(chip.getAttribute('data-ar-preset'))];
                if (!p) return;
                draftConditions.push({ column: p.column, op: p.op, value: p.value, caseSensitive: false });
                renderConditionsEditor();
            });
        });

        el.querySelector('#ar-back-btn').addEventListener('click', () => {
            if (typeof window.showScreen === 'function') window.showScreen('screen-menu');
        });
        el.querySelector('#ar-add-btn').addEventListener('click', () => openEditor(null));
        el.querySelector('#ar-ed-cancel').addEventListener('click', closeEditor);
        el.querySelector('#ar-ed-apply').addEventListener('click', applyEditorForm);
        el.querySelector('#ar-save-btn').addEventListener('click', saveRules);
        el.querySelector('#ar-add-cond').addEventListener('click', () => {
            draftConditions.push({ column: '', op: 'contains', value: '' });
            renderConditionsEditor();
        });
        el.querySelector('#ar-reset-btn').addEventListener('click', async () => {
            const doReset = () => {
                rulesState.rules = clone(DEFAULT_RULES);
                closeEditor();
                renderList();
                if (typeof window.showToast === 'function') {
                    window.showToast('Default rules loaded. Tap Save Rules to apply.', 'info', 3000);
                }
            };
            let hasPin = !!(window.secConfig && window.secConfig.masterHash);
            if (!hasPin && typeof window.getServerMasterPinHash === 'function') {
                try {
                    const h = await window.getServerMasterPinHash(false);
                    hasPin = !!(h && String(h).length > 0);
                } catch (_) {}
            }
            if (hasPin && typeof window.verifyPasswordFlow === 'function') {
                window.verifyPasswordFlow(() => {
                    if (typeof window.showAppConfirm === 'function') {
                        window.showAppConfirm('PIN verified. Reset your Audit Filter Rules back to defaults?', doReset);
                    } else {
                        doReset();
                    }
                });
            } else if (typeof window.showAppConfirm === 'function') {
                window.showAppConfirm('Reset your Audit Filter Rules back to defaults? (Tap Save Rules to apply.)', doReset);
            } else {
                doReset();
            }
        });
        return el;
    }

    async function open() {
        ensureShell();
        if (typeof window.showScreen === 'function') window.showScreen('screen-audit-rules');
        const listEl = document.getElementById('ar-rule-list');
        if (listEl) {
            listEl.innerHTML = '<div class="wa-table-loading"><span class="wa-table-spinner"></span><span>Loading filter rules...</span></div>';
        }
        const cols = await collectAvailableColumns();
        const dl = document.getElementById('ar-excel-cols');
        if (dl) dl.innerHTML = cols.map(c => `<option value="${esc(c)}"></option>`).join('');
        await loadRules(true);
        renderList();
    }

    return {
        open,
        loadRules,
        saveRules,
        filterRows,
        getRules: () => clone(rulesState.rules),
        DEFAULT_RULES
    };
}));
