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
