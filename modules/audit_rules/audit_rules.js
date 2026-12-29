/**
 * Audit-it — Modular Feature: Audit Filter Rules
 * File: modules/audit_rules/audit_rules.js
 *
 * Lets each user customize New Audit inclusion/exclusion rules (Claim Type,
 * Amount operator/value, Part Description match & exception keywords).
 * Saves rules as a separate JSON ledger (`audit_rules`) via CloudSyncModule
 * (1 read / 1 write) with localforage fallback for offline use.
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

    const DEFAULT_RULES = [
        {
            id: 'rule_fsc_exclude',
            name: 'Exclude Free Service (FSC)',
            enabled: true,
            action: 'exclude', // 'include' | 'exclude'
            claimTypes: ['FREE SERVICE', 'FSC'],
            amountOp: 'any',   // 'any' | '<' | '<=' | '>' | '>=' | '='
            amountVal: 0,
            descInclude: [],
            descException: []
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
            descException: ['POWER WINDOW', 'FUEL PUMP']
        }
    ];

    let rulesState = {
        rules: cloneRules(DEFAULT_RULES),
        updatedAt: '',
        updatedAtMs: 0
    };
    let savedSig = '';
    let editingRuleId = null;
    let isLoaded = false;

    function cloneRules(list) {
        return JSON.parse(JSON.stringify(Array.isArray(list) ? list : []));
    }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function parseKeywords(raw) {
        if (Array.isArray(raw)) {
            return raw.map(x => String(x || '').trim().toUpperCase()).filter(Boolean);
        }
        return String(raw || '').split(',').map(x => x.trim().toUpperCase()).filter(Boolean);
    }

    function normalizeRule(r, idx) {
        const op = ['any', '<', '<=', '>', '>=', '='].includes(r && r.amountOp) ? r.amountOp : 'any';
        const action = (r && r.action === 'include') ? 'include' : 'exclude';
        return {
            id: (r && r.id) ? String(r.id) : `rule_${Date.now()}_${idx}`,
            name: (r && r.name) ? String(r.name).trim() : `Rule ${idx + 1}`,
            enabled: r ? r.enabled !== false : true,
            action,
            claimTypes: parseKeywords(r && r.claimTypes),
            amountOp: op,
            amountVal: op === 'any' ? 0 : (parseFloat(r && r.amountVal) || 0),
            descInclude: parseKeywords(r && r.descInclude),
            descException: parseKeywords(r && r.descException)
        };
    }

    function computeSig(list) {
        return JSON.stringify((list || []).map(r => normalizeRule(r, 0)));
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

    function ruleMatchesRow(rule, row, cm) {
        if (!rule || !rule.enabled) return false;
        const type = String((row && cm && cm.claim_type ? row[cm.claim_type] : '') || '').toUpperCase();
        const amt = parseFloat(row && cm && cm.amount ? row[cm.amount] : 0) || 0;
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
        if (rule.descException && rule.descException.length > 0) {
            if (rule.descException.some(k => desc.includes(k))) return false;
        }
        return true;
    }

    /**
     * Synchronous filter used by applyAuditFilter(rows, cm) in audit-it.html.
     * Include rules take priority (force keep); then Exclude rules drop matching rows.
     */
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

    async function loadRules(forceOnline = false) {
        const curDealer = getDealerId();
        if (loadedForDealerId !== curDealer) {
            rulesState = { rules: cloneRules(DEFAULT_RULES), updatedAt: '', updatedAtMs: 0 };
            isLoaded = false;
            loadedForDealerId = curDealer;
        }
        const storageKey = getStorageKey();
        // 1. Read per-user local cache first (0 reads)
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

        // 2. Single online read from `audit_rules` JSON ledger when online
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
                } catch (_) { /* keep local/default rules */ }
            }
        }
        savedSig = computeSig(rulesState.rules);
        isLoaded = true;
        return rulesState.rules;
    }

    async function saveRules() {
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
            if (typeof window.showLoader === 'function') window.showLoader(false);
            updateSaveButtonUI();
            if (typeof window.showSaveResultDialog === 'function') {
                window.showSaveResultDialog('success', 'Filter Rules Saved', `${payload.rules.length} audit filter rule(s) saved and active for all new audits.`);
            } else if (typeof window.showToast === 'function') {
                window.showToast('Audit filter rules saved!', 'success', 3000);
            }
        } catch (err) {
            if (typeof window.showLoader === 'function') window.showLoader(false);
            updateSaveButtonUI();
            if (typeof window.showAppAlert === 'function') {
                window.showAppAlert((err && err.message) || 'Could not save filter rules. Please try again.');
            }
        }
    }

    function injectStyles() {
        if (document.getElementById('ar-styles')) return;
        const style = document.createElement('style');
        style.id = 'ar-styles';
        style.textContent = `
            .ar-wrap { display:flex; flex-direction:column; gap:14px; }
            .ar-card { background:var(--surface,#fff); border:1px solid var(--border,#e2e8f0); border-radius:16px; padding:16px; box-shadow:0 4px 16px rgba(15,23,42,0.04); }
            .ar-head { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:12px; }
            .ar-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; justify-content:flex-end; }
            .ar-badge { font-size:0.72rem; font-weight:700; padding:4px 10px; border-radius:999px; background:color-mix(in srgb,var(--primary,#1a73e8) 12%,transparent); color:var(--primary,#1a73e8); }
            .ar-list { display:flex; flex-direction:column; gap:10px; }
            .ar-rule { border:1px solid var(--border,#e2e8f0); border-radius:14px; padding:12px 14px; background:var(--bg-base,#f8fafc); display:flex; align-items:flex-start; justify-content:space-between; gap:12px; flex-wrap:wrap; animation:iosCardSpring 0.3s cubic-bezier(0.25,0.9,0.3,1) backwards; }
            .ar-rule.is-off { opacity:0.55; }
            .ar-rule-main { flex:1 1 240px; min-width:0; }
            .ar-rule-title { display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-weight:800; font-size:0.88rem; color:var(--text-main,#0f172a); margin-bottom:4px; }
            .ar-pill { font-size:0.65rem; font-weight:800; text-transform:uppercase; letter-spacing:0.04em; padding:2px 8px; border-radius:999px; }
            .ar-pill.exclude { background:rgba(239,68,68,0.12); color:#dc2626; }
            .ar-pill.include { background:rgba(16,185,129,0.14); color:#059669; }
            .ar-meta { font-size:0.76rem; color:var(--text-muted,#64748b); line-height:1.45; }
            .ar-rule-btns { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
            .ar-form-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:10px; }
            .ar-field { display:flex; flex-direction:column; gap:4px; }
            .ar-field label { font-size:0.7rem; font-weight:700; color:var(--text-muted,#64748b); text-transform:uppercase; letter-spacing:0.03em; }
            .ar-input, .ar-select { width:100%; padding:9px 14px; border-radius:9999px; border:1px solid var(--border,#cbd5e1); background:var(--bg-base,#f8fafc); color:var(--text-main,#0f172a); font-size:0.84rem; outline:none; box-sizing:border-box; }
            .ar-input:focus, .ar-select:focus { border-color:var(--primary,#1a73e8); background:var(--surface,#fff); }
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
        else parts.push('Claim Type: Any');
        if (r.amountOp !== 'any') parts.push(`Amount ${r.amountOp} ${r.amountVal}`);
        if (r.descInclude && r.descInclude.length) parts.push(`Part Desc: ${r.descInclude.join(', ')}`);
        if (r.descException && r.descException.length) parts.push(`Keep if Desc: ${r.descException.join(', ')}`);
        return parts.join('  •  ');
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
            btn.addEventListener('click', () => {
                const idx = Number(btn.getAttribute('data-ar-edit'));
                openEditor(rulesState.rules[idx]);
            });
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
                if (typeof window.showAppConfirm === 'function') {
                    window.showAppConfirm(`Delete rule "${r.name}"?`, doDel);
                } else {
                    doDel();
                }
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
        document.getElementById('ar-f-action').value = rule ? rule.action : 'exclude';
        document.getElementById('ar-f-types').value = rule ? (rule.claimTypes || []).join(', ') : '';
        document.getElementById('ar-f-op').value = rule ? (rule.amountOp || 'any') : 'any';
        document.getElementById('ar-f-amt').value = (rule && rule.amountOp !== 'any') ? String(rule.amountVal || 0) : '';
        document.getElementById('ar-f-desc').value = rule ? (rule.descInclude || []).join(', ') : '';
        document.getElementById('ar-f-exc').value = rule ? (rule.descException || []).join(', ') : '';
        document.getElementById('ar-f-amt').disabled = document.getElementById('ar-f-op').value === 'any';
        card.style.display = 'block';
        card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    function closeEditor() {
        editingRuleId = null;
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

        if (!name) {
            if (typeof window.showToast === 'function') window.showToast('Please enter a rule name.', 'warning', 2500);
            return;
        }
        if (!claimTypes.length && amountOp === 'any' && !descInclude.length) {
            if (typeof window.showToast === 'function') window.showToast('Add at least one Claim Type, Amount, or Part Description condition.', 'warning', 3000);
            return;
        }

        const next = normalizeRule({
            id: editingRuleId || `rule_${Date.now()}`,
            name,
            enabled: true,
            action,
            claimTypes,
            amountOp,
            amountVal,
            descInclude,
            descException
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
                            <button type="button" class="btn primary" style="width:auto;" id="ar-save-btn" disabled>Save Rules</button>
                        </div>
                    </div>
                    <p style="font-size:0.78rem;color:var(--text-muted,#64748b);margin:0 0 12px;line-height:1.45;">
                        Customize which rows are <b>included</b> or <b>excluded</b> when uploading Excel files in <b>New Audit</b>. Include rules take priority over Exclude rules.
                    </p>
                    <div id="ar-rule-list" class="ar-list"></div>
                </div>

                <div class="ar-card" id="ar-editor-card" style="display:none;">
                    <div class="ar-head">
                        <h4 id="ar-editor-title" style="margin:0;">New Filter Rule</h4>
                        <button type="button" class="btn" style="width:auto;padding:6px 12px;font-size:0.75rem;" id="ar-ed-cancel">Cancel</button>
                    </div>
                    <div class="ar-form-grid">
                        <div class="ar-field">
                            <label for="ar-f-name">Rule Name</label>
                            <input id="ar-f-name" class="ar-input" placeholder="e.g. Exclude FSC Claims">
                        </div>
                        <div class="ar-field">
                            <label for="ar-f-action">Action</label>
                            <select id="ar-f-action" class="ar-select">
                                <option value="exclude">Exclude (Skip from Audit)</option>
                                <option value="include">Include (Always Keep)</option>
                            </select>
                        </div>
                        <div class="ar-field">
                            <label for="ar-f-types">Claim Type Contains (comma separated)</label>
                            <input id="ar-f-types" class="ar-input" placeholder="e.g. FREE SERVICE, FSC">
                        </div>
                        <div class="ar-field">
                            <label for="ar-f-op">Amount Condition</label>
                            <select id="ar-f-op" class="ar-select">
                                <option value="any">Any Amount</option>
                                <option value="<">Less than (&lt;)</option>
                                <option value="<=">Less or equal (&lt;=)</option>
                                <option value=">">Greater than (&gt;)</option>
                                <option value=">=">Greater or equal (&gt;=)</option>
                                <option value="=">Equal to (=)</option>
                            </select>
                        </div>
                        <div class="ar-field">
                            <label for="ar-f-amt">Amount Value</label>
                            <input id="ar-f-amt" type="number" step="any" class="ar-input" placeholder="e.g. 300">
                        </div>
                        <div class="ar-field">
                            <label for="ar-f-desc">Part Desc Contains (optional)</label>
                            <input id="ar-f-desc" class="ar-input" placeholder="comma separated keywords">
                        </div>
                        <div class="ar-field" style="grid-column:1/-1;">
                            <label for="ar-f-exc">Exception — Ignore Rule If Part Desc Contains (optional)</label>
                            <input id="ar-f-exc" class="ar-input" placeholder="e.g. POWER WINDOW, FUEL PUMP">
                        </div>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
                        <button type="button" class="btn primary" style="width:auto;" id="ar-ed-apply">Apply Rule</button>
                    </div>
                </div>
            </div>
        `;

        el.querySelector('#ar-back-btn').addEventListener('click', () => {
            if (typeof window.showScreen === 'function') window.showScreen('screen-menu');
        });
        el.querySelector('#ar-add-btn').addEventListener('click', () => openEditor(null));
        el.querySelector('#ar-ed-cancel').addEventListener('click', closeEditor);
        el.querySelector('#ar-ed-apply').addEventListener('click', applyEditorForm);
        el.querySelector('#ar-save-btn').addEventListener('click', saveRules);
        el.querySelector('#ar-f-op').addEventListener('change', (e) => {
            document.getElementById('ar-f-amt').disabled = e.target.value === 'any';
        });
        el.querySelector('#ar-reset-btn').addEventListener('click', async () => {
            const doReset = () => {
                rulesState.rules = cloneRules(DEFAULT_RULES);
                closeEditor();
                renderList();
                if (typeof window.showToast === 'function') {
                    window.showToast('Default rules loaded. Tap Save Rules to apply.', 'info', 3000);
                }
            };
            // Check if Master PIN is configured for this user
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
                window.showAppConfirm('Reset your Audit Filter Rules back to defaults? (Tap Save Rules to apply online.)', doReset);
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
        await loadRules(true);
        renderList();
    }

    return {
        open,
        loadRules,
        saveRules,
        filterRows,
        getRules: () => cloneRules(rulesState.rules),
        DEFAULT_RULES
    };
}));
