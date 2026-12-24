// Run with node tests/ndms_portal_tables_regression.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const S = require('../modules/ndms_portal/ndms_portal_screens.js');
const Search = require('../modules/ndms_portal/ndms_portal_search.js');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const app = read('audit-it.html');
const portal = read('modules/ndms_portal/ndms_portal.js');
const ui = read('modules/ndms_portal/ndms_portal_ui.js');

const history = S.getScreen('repair_order_hist').renderDetail({
    roInfo: { roNo: 'RO-001', vinNo: 'VIN123' },
    labor: [{ labrOrgCode: 'L100', labrName: 'Replace engine oil & filter', labrQty: 2, labrTotAmt: 500 }],
    parts: [{ partNo: 'P100', partDesc: 'Oil filter', partQty: 1, partAmt: 240 }],
    demands: [{ dmndName: 'Noise inspection' }]
});
assert.equal((history.bodyHtml.match(/<table class="np-table">/g) || []).length, 3);
assert.ok(history.bodyHtml.includes('Replace engine oil &amp; filter'));
assert.ok(history.bodyHtml.includes('Oil filter'));
assert.ok(history.bodyHtml.includes('Noise inspection'));
assert.ok(!history.bodyHtml.includes('np-mcard-list'));
for (const def of S.SCREEN_DEFS) {
    const html = S.adaptiveTable(def.columns, [{}], {
        rowOffset: Search.PAGE_SIZE,
        rowAttr: (_, i) => `data-row-idx="${i}" tabindex="0"`
    });
    assert.ok(html.includes('data-row-idx="0"'));
    assert.ok(html.includes(`>${Search.PAGE_SIZE + 1}</td>`));
    assert.ok(html.includes('<th scope="col" class="np-row-no">'));
    assert.ok(html.includes('<table class="np-table">'));
    assert.ok(!html.includes('np-mcard-list'));
}
assert.ok(!/\.np-table-wrap\s*\{\s*display:\s*none/.test(portal));
assert.ok(portal.includes('overscroll-behavior-inline: contain'));
assert.ok(ui.includes('.np-kb-wrap { position:relative'));
assert.ok(ui.includes('inset-inline-end:var(--np-key-inset); top:50%'));
assert.ok(ui.includes('padding-inline-end:calc(2 * var(--np-key-size)'));

const elements = new Map();
function element(tag, id = '', type = 'text', value = '') {
    const attrs = new Map(), events = new Map();
    if (type) attrs.set('type', type);
    const el = {
        tagName: tag.toUpperCase(), nodeType: 1, id, type, value, dataset: {}, style: {}, children: [],
        setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'type') this.type = v; },
        getAttribute(k) { return k === 'type' ? this.type : (attrs.get(k) || null); },
        before(wrap) { this.wrap = wrap; },
        appendChild(child) { this.children.push(child); child.parentElement = this; },
        addEventListener(event, cb) { events.set(event, [...(events.get(event) || []), cb]); },
        focus() {},
        click() { for (const cb of events.get('click') || []) cb(); },
        dispatchEvent() {},
        querySelectorAll() { return []; },
        closest() { return true; }
    };
    if (id) elements.set(id, el);
    return el;
}
const vin = element('input', 'vin', 'text', 'VIN123');
const amount = element('input', 'amount', 'number', '250');
const date = element('input', 'date', 'date', '2026-12-24');
const container = { querySelectorAll: () => [vin, amount, date] };
const saved = new Map();
const document = {
    readyState: 'complete', documentElement: {},
    createElement: tag => element(tag),
    getElementById: id => elements.get(id),
    querySelectorAll: () => [vin, amount, date, date.wrap.children[1].children[0]]
};
const context = {
    document, NdmsPortalSearch: Search,
    localStorage: { getItem: k => saved.get(k), setItem: (k, v) => saved.set(k, v) },
    closeFloatingNumpad() {}, openFloatingNumpad() {},
    MutationObserver: class { observe() {} }
};
context.window = context.self = context;
vm.createContext(context);
const keypad = app.slice(app.indexOf('        function getSavedKeyboardMode('), app.indexOf('        function restoreSavedKeyboardModes(')) +
    app.slice(app.indexOf('        function toggleKeyboardMode('), app.indexOf('        // --- CUSTOM DROPDOWN ENGINE ---'));
vm.runInContext(keypad, context);
vm.runInContext(ui, context);
context.NdmsPortalUI.mountInputs(container);
assert.equal(vin.dataset.kbMode, 'text');
assert.equal(amount.dataset.kbMode, 'numeric');
assert.equal(date.dataset.kbMode, 'numeric');
assert.equal(date.value, '2026-12-24');
const datePicker = date.wrap.children[1].children[0];
assert.equal(datePicker.type, 'date');
assert.equal(datePicker.value, '2026-12-24');
const toggle = vin.wrap.children[1];
assert.equal(toggle.dataset.portalKeyboardToggle, 'vin');
for (const mode of ['floating', 'numeric', 'text']) {
    toggle.click();
    assert.equal(vin.dataset.kbMode, mode);
    assert.equal(saved.get('auditor_kb_mode_vin'), mode);
}
const shield = [...app.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(m => m[1].includes('Aggressive Anti-Google-Password-Manager'))[1];
vm.runInContext(shield, context);
assert.equal(vin.type, 'search');
assert.equal(vin.getAttribute('autocomplete'), 'off');
assert.equal(vin.getAttribute('data-lpignore'), 'true');
assert.equal(amount.inputMode, 'numeric');
assert.equal(datePicker.type, 'date');
context.NdmsPortalUI.mountInputs(container);
assert.equal(vin.wrap.children.length, 2);
console.log('NDMS Portal table, row numbering, embedded keypad, date and anti-autofill regression checks passed.');

// Verify screen-specific filter presentation without changing native request contracts.
const C = require('../modules/ndms_portal/ndms_codes.js');
const renderSource = portal.slice(portal.indexOf('    function renderFiltersHtml('), portal.indexOf('    function renderResultsHtml('));
const renderContext = {
    S, C, Search, esc: C.esc, listModes: {},
    ensureFilters: key => S.getScreen(key).defaultFilters(),
    window: { matchMedia: () => ({ matches: true }) }
};
vm.createContext(renderContext);
vm.runInContext(renderSource, renderContext);
for (const def of S.SCREEN_DEFS) {
    for (const mode of def.listModes || [{ key: undefined }]) {
        renderContext.listModes[def.key] = mode.key;
        const fields = Search.orderedFilters(def, mode.key);
        const native = Search.activeFilters(def, mode.key);
        assert.deepEqual(fields.map(f => f.name).sort(), native.map(f => f.name).sort());
        const types = { date: 0, text: 1, select: 2, check: 3 };
        for (let i = 1; i < fields.length; i++) assert.ok(types[fields[i-1].type] <= types[fields[i].type]);
        for (const field of fields.filter(f => f.type === 'text')) {
            const placeholder = Search.filterPlaceholder(field);
            assert.ok(placeholder.length <= 20);
            assert.ok(!/e\.g\.|enter |full or/i.test(placeholder));
        }
        const html = renderContext.renderFiltersHtml(def);
        assert.deepEqual([...html.matchAll(/data-f="([^"]+)"/g)].map(m => m[1]), fields.map(f => f.name));
        assert.ok(html.includes('<details data-np-collapse-key="filters">'));
        assert.ok(html.indexOf('</details>') < html.indexOf('type="submit"'));
        assert.ok(html.includes('np-clear-btn'));
        assert.ok(html.includes('type="button"'));
    }
}
const vehicleFields = Search.orderedFilters(S.getScreen('vehicle_manage')).map(f => f.name);
assert.deepEqual(vehicleFields.slice(0,4), ['sSaleStrtDate', 'sSaleFnshDate', 'sVinNo', 'sRgstnNo']);
assert.equal(Search.orderedFilters(S.getScreen('repair_order_hist')).some(f => f.type === 'date'), false);
assert.ok(portal.includes('#npFilterForm .np-input { height:30px'));
assert.ok(portal.includes('grid-template-columns: repeat(3,minmax(0,1fr))'));
assert.ok(portal.includes('class="btn np-back-btn"'));
assert.ok(portal.includes('window.showScreen(\'screen-menu\')'));
assert.ok(portal.includes('if (reveal && res.fetched) revealSearchResults(screenKey)'));

// Persist user collapse decisions across rerenders, screens and a fresh UI instance.
const docHandlers = {};
context.document.head = { appendChild() {} };
context.document.addEventListener = (type, callback) => { docHandlers[type] = callback; };
context.addEventListener = () => {};
context.matchMedia = () => ({ matches: true }); // Native reduced-motion toggle path
context.NdmsPortalUI.init();
function card(title, open = false) {
    const summary = { textContent: title, querySelector: () => ({ textContent: title }), closest: () => true, matches: () => true };
    const details = { tagName: 'DETAILS', dataset: {}, open, querySelector: () => summary };
    summary.parentElement = details;
    return { details, summary };
}
function restore(card, scope) {
    context.NdmsPortalUI.restoreDetails({ querySelectorAll: () => [card.details] }, scope);
}
function toggleCard(card) {
    docHandlers.click({ target: { closest: () => card.summary } });
    card.details.open = !card.details.open; // Browser's native default action.
}
let first = card('Filters');
restore(first, 'screen:vehicle_manage');
toggleCard(first);
assert.equal(first.details.open, true);
let replaced = card('Filters');
restore(replaced, 'screen:vehicle_manage');
assert.equal(replaced.details.open, true);
let other = card('Filters');
restore(other, 'screen:repair_order');
assert.equal(other.details.open, false);
let detail = card('Labor / Part', true);
restore(detail, 'detail:repair_order_hist');
toggleCard(detail);
let reopened = card('Labor / Part', true);
restore(reopened, 'detail:repair_order_hist');
assert.equal(reopened.details.open, false);
vm.runInContext(ui, context); // Simulate a reload: only persisted localStorage survives.
let refreshed = card('Filters');
restore(refreshed, 'screen:vehicle_manage');
assert.equal(refreshed.details.open, true);
let refreshedDetail = card('Labor / Part', true);
restore(refreshedDetail, 'detail:repair_order_hist');
assert.equal(refreshedDetail.details.open, false);
console.log('NDMS compact mobile filters, ordering, accessible actions, header and persistent user collapse choices passed.');
