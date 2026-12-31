/**
 * Regression test suite for Sublet Claims Search vs Sync Audits & Save Changes button state.
 * Run with: node tests/sublet_save_regression.test.js
 */
const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function createHarness(initialLedger = null) {
    const store = {
        db_index: {
            audit_2026_12: { month: 'Dec 2026', finalized: false, created_at: '2026-12-20T00:00:00Z' }
        },
        audit_2026_12: {
            month: 'Dec 2026',
            finalized: false,
            col_map: { claim_no: 'Claim No', amount: 'Amount', status: 'Status', ro_no: 'RO No', sublet: 'Sublet' },
            filtered_data: [
                { 'Claim No': 'W1001', Amount: '1500', Status: 'Accepted', 'RO No': 'R1', Sublet: '500' },
                { 'Claim No': 'W1002', Amount: '2000', Status: 'Pending', 'RO No': 'R2', Sublet: '800' }
            ],
            audit_data: {
                W1001: { status: 'Cln', remark: 'OK' },
                W1002: { status: 'Pen', remark: '' }
            }
        }
    };
    if (initialLedger) {
        store.sublet_claims_ledger = JSON.parse(JSON.stringify(initialLedger));
    }

    const elements = {};
    function makeEl(id, tag = 'div') {
        const listeners = {};
        const el = {
            id,
            tagName: tag.toUpperCase(),
            value: '',
            textContent: '',
            innerHTML: '',
            disabled: id === 'sc-save-btn',
            style: {},
            classList: {
                _set: new Set(),
                add(c) { this._set.add(c); },
                remove(c) { this._set.delete(c); },
                toggle(c, force) {
                    if (force === undefined) {
                        if (this._set.has(c)) { this._set.delete(c); return false; }
                        this._set.add(c); return true;
                    }
                    if (force) this._set.add(c); else this._set.delete(c);
                    return force;
                },
                contains(c) { return this._set.has(c); }
            },
            addEventListener(ev, fn) {
                if (!listeners[ev]) listeners[ev] = [];
                listeners[ev].push(fn);
            },
            async trigger(ev) {
                for (const fn of (listeners[ev] || [])) await fn({ preventDefault() {}, stopPropagation() {} });
                await new Promise(r => setTimeout(r, 20));
            },
            querySelector(sel) {
                if (sel === 'span') return el._span;
                return null;
            },
            querySelectorAll() { return []; },
            setAttribute() {},
            focus() {},
            _span: { textContent: 'Save Changes' }
        };
        return el;
    }

    const saveBtn = makeEl('sc-save-btn', 'button');
    const syncBtn = makeEl('sc-refresh-btn', 'button');
    const searchApplyBtn = makeEl('sc-search-apply-btn', 'button');
    const tableWrap = makeEl('sc-table-wrap');
    elements['sc-save-btn'] = saveBtn;
    elements['sc-refresh-btn'] = syncBtn;
    elements['sc-search-apply-btn'] = searchApplyBtn;
    elements['sc-table-wrap'] = tableWrap;
    elements['sc-total-badge'] = makeEl('sc-total-badge');
    elements['sc-stats-row'] = makeEl('sc-stats-row');
    elements['sc-export-btn'] = makeEl('sc-export-btn', 'button');
    elements['sc-cols-toggle-btn'] = makeEl('sc-cols-toggle-btn', 'button');
    elements['sc-pagination'] = makeEl('sc-pagination');
    elements['sc-page-indicator'] = makeEl('sc-page-indicator');
    elements['sc-prev-btn'] = makeEl('sc-prev-btn', 'button');
    elements['sc-next-btn'] = makeEl('sc-next-btn', 'button');
    elements['sc-search'] = makeEl('sc-search', 'input');
    elements['sc-date-from'] = makeEl('sc-date-from', 'input');
    elements['sc-date-to'] = makeEl('sc-date-to', 'input');
    elements['screen-sublet-claims'] = {
        id: 'screen-sublet-claims',
        classList: { contains: () => true },
        set innerHTML(_) {}
    };

    const committed = [];
    const alerts = [];
    const toasts = [];
    const dialogs = [];
    let remoteLedger = initialLedger ? JSON.parse(JSON.stringify(initialLedger)) : null;

    global.window = global;
    Object.defineProperty(global, 'navigator', { value: { onLine: true }, configurable: true });
    global.document = {
        readyState: 'complete',
        head: { appendChild: () => {} },
        body: { appendChild: () => {}, removeChild: () => {} },
        createElement: () => ({ id: '', textContent: '', style: {} }),
        getElementById: (id) => elements[id] || null,
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: () => {}
    };
    global.localforage = {
        getItem: async (k) => (store[k] ? JSON.parse(JSON.stringify(store[k])) : null),
        setItem: async (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); }
    };
    global.dbIndex = store.db_index;
    global.getSortedKeys = () => Object.keys(store.db_index);
    global.getSubletAmount = (row, cm) => Number(row[cm.sublet] || 0);
    global.parseAmt = (v) => Number(String(v || 0).replace(/,/g, '')) || 0;
    global.fmtAmt = (v) => `₹${v}`;
    global.formatSessionLabel = () => 'Dec 2026';
    global.showLoader = () => {};
    global.showToast = (msg, type) => toasts.push({ msg, type });
    global.showAppAlert = (msg) => alerts.push(msg);
    global.showSaveResultDialog = (type, title, msg) => dialogs.push({ type, title, msg });
    global.CloudSyncModule = {
        fetchFreshAuditSession: async (k) => (store[k] ? JSON.parse(JSON.stringify(store[k])) : null),
        fetchRemoteLedgerPayload: async (id) => {
            if (id !== 'sublet_claims' || !remoteLedger) return null;
            return { payload: JSON.parse(JSON.stringify(remoteLedger)), meta: { updatedAtMs: Date.parse(remoteLedger.lastUpdated || '2026-12-20T00:00:00Z') || 0 } };
        },
        commitLedgerPayload: async (ledgerId, payload, count) => {
            committed.push({ ledgerId, payload: JSON.parse(JSON.stringify(payload)), count });
            remoteLedger = JSON.parse(JSON.stringify(payload));
            return { ok: true, updatedAtMs: Date.now() };
        }
    };

    delete require.cache[require.resolve(path.join(ROOT, 'modules/sublet_claims/sublet_claims.js'))];
    const mod = require(path.join(ROOT, 'modules/sublet_claims/sublet_claims.js'));
    global.SubletClaimsModule = mod;
    mod.init();

    return {
        store,
        mod,
        saveBtn,
        syncBtn,
        searchApplyBtn,
        tableWrap,
        committed,
        dialogs,
        toasts,
        alerts,
        setRemoteLedger(l) { remoteLedger = l ? JSON.parse(JSON.stringify(l)) : null; }
    };
}

async function runTests() {
    // 1. Fresh device (no local sublet_claims_ledger): Search MUST NOT enable Save Changes
    const h1 = createHarness(null);
    await h1.searchApplyBtn.trigger('click');
    assert.strictEqual(h1.saveBtn.disabled, true, 'Save Changes must stay disabled after Search on a fresh device');
    assert.strictEqual(h1.saveBtn._span.textContent, 'Save Changes', 'Save Changes label must not show a count after Search');
    assert.ok(h1.tableWrap.innerHTML.includes('W1001'), 'Search must display fetched sublet rows');
    assert.strictEqual(h1.committed.length, 0, 'Search must not upload anything');

    // 2. Sync Audits on fresh device (no saved ledger yet) detects the 2 new rows and enables Save Changes (2)
    await h1.syncBtn.trigger('click');
    assert.strictEqual(h1.saveBtn.disabled, false, 'Save Changes must enable when Sync Audits finds new rows');
    assert.strictEqual(h1.saveBtn._span.textContent, 'Save Changes (2)', 'Save Changes must show exact diff count');

    // Save Changes uploads and disables button
    await h1.saveBtn.trigger('click');
    assert.strictEqual(h1.committed.length, 1, 'Save Changes must commit once');
    assert.strictEqual(h1.saveBtn.disabled, true, 'Save Changes must disable after saving');
    assert.strictEqual(h1.saveBtn._span.textContent, 'Save Changes', 'Save Changes label must reset after saving');
    assert.ok(h1.dialogs[0].msg.includes('2 sublet claim change(s)'), 'Dialog must report the actual changed count');

    // 3. Repeat Sync Audits with no changes stays disabled
    await h1.syncBtn.trigger('click');
    assert.strictEqual(h1.saveBtn.disabled, true, 'Repeated Sync Audits with no changes must keep Save Changes disabled');
    assert.strictEqual(h1.committed.length, 1, 'No upload when there are no changes');

    // 4. Cross-device: Search after updating an audit row still keeps Save Changes disabled,
    //    then Sync Audits detects ONLY the 1 updated row against the saved baseline (not all 2 rows!)
    const h2 = createHarness(h1.store.sublet_claims_ledger);
    h2.store.audit_2026_12.audit_data.W1002.status = 'Cln';
    await h2.searchApplyBtn.trigger('click');
    assert.strictEqual(h2.saveBtn.disabled, true, 'Search must never enable Save Changes even when an audit changed');
    assert.strictEqual(h2.saveBtn._span.textContent, 'Save Changes');

    await h2.syncBtn.trigger('click');
    assert.strictEqual(h2.saveBtn.disabled, false, 'Sync Audits must enable Save Changes when a row changed after Search');
    assert.strictEqual(h2.saveBtn._span.textContent, 'Save Changes (1)', 'Sync Audits must compare against saved ledger baseline and report 1 change');

    // 5. Reset session cache clears pending state
    h2.mod.resetSessionCache();
    assert.strictEqual(h2.saveBtn.disabled, true, 'resetSessionCache must disable Save Changes');
    assert.strictEqual(h2.saveBtn._span.textContent, 'Save Changes');

    // 6. Remote-only baseline (device has no local ledger, server does):
    //    Sync Audits pulls remote baseline and reports 0 changes instead of re-enabling Save Changes for all rows
    const h3 = createHarness(null);
    h3.setRemoteLedger(h1.store.sublet_claims_ledger);
    await h3.syncBtn.trigger('click');
    assert.strictEqual(h3.saveBtn.disabled, true, 'Sync Audits must recognize remote baseline ledger and report no changes');
    assert.strictEqual(h3.committed.length, 0, 'Must not upload when matching remote ledger');

    console.log('ALL SUBLET SAVE REGRESSION TESTS PASSED');
}

runTests().catch((err) => {
    console.error('TEST FAILED:', err);
    process.exit(1);
});
