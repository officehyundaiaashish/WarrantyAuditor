// Run with node tests/ndms_portal_tables_regression.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const S = require('../modules/ndms_portal/ndms_portal_screens.js');
const Search = require('../modules/ndms_portal/ndms_portal_search.js');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const { loadApp } = require('./_load_app');
const loadedApp = loadApp();
const app = loadedApp.fullApp;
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
assert.ok(ui.includes('padding-inline-end:calc(var(--np-key-size) + 2 * var(--np-key-inset))'));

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
    querySelectorAll: selector => selector === '.np-custom-select.open' ? [] : [vin, amount, date]
};
let openedCalInput = null;
const context = {
    document, NdmsPortalSearch: Search,
    waOpenCalFor: el => { openedCalInput = el; },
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
assert.equal(date.readOnly, true);
assert.equal(date.value, '2026-12-24');
assert.equal(date.wrap.children.length, 2);
const dateBtn = date.wrap.children[1];
assert.equal(dateBtn.tagName, 'BUTTON');
assert.equal(dateBtn.className, 'np-date-button');
dateBtn.click();
assert.equal(openedCalInput, date);
const toggle = vin.wrap.children[1];
assert.equal(toggle.dataset.portalKeyboardToggle, 'vin');
for (const mode of ['floating', 'numeric', 'text']) {
    toggle.click();
    assert.equal(vin.dataset.kbMode, mode);
    assert.equal(saved.get('auditor_kb_mode_vin'), mode);
}
const shield = loadedApp.allClassicJs.find(code => code.includes('Aggressive Anti-Google-Password-Manager'));
vm.runInContext(shield, context);
assert.equal(vin.type, 'search');
assert.equal(vin.getAttribute('autocomplete'), 'off');
assert.equal(vin.getAttribute('data-lpignore'), 'true');
assert.equal(amount.inputMode, 'numeric');
assert.equal(date.dataset.portalDate, 'true');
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
        assert.ok(html.includes('<details data-np-collapse-key="filters" open>'));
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
let first = card('Filters', true);
restore(first, 'screen:vehicle_manage');
assert.equal(first.details.open, true);
toggleCard(first);
assert.equal(first.details.open, false);
let replaced = card('Filters', true);
restore(replaced, 'screen:vehicle_manage');
assert.equal(replaced.details.open, false);
let other = card('Filters', true);
restore(other, 'screen:repair_order');
assert.equal(other.details.open, true);
let detail = card('Labor / Part', true);
restore(detail, 'detail:repair_order_hist');
toggleCard(detail);
let reopened = card('Labor / Part', true);
restore(reopened, 'detail:repair_order_hist');
assert.equal(reopened.details.open, false);
vm.runInContext(ui, context); // Simulate a reload: only persisted localStorage survives.
let refreshed = card('Filters', true);
restore(refreshed, 'screen:vehicle_manage');
assert.equal(refreshed.details.open, false);
let refreshedDetail = card('Labor / Part', true);
restore(refreshedDetail, 'detail:repair_order_hist');
assert.equal(refreshedDetail.details.open, false);
console.log('NDMS compact mobile filters, ordering, accessible actions, header and persistent user collapse choices passed.');

assert.ok(portal.includes('width:calc(100% - 150px)'));
assert.ok(ui.includes('.np-filter-toggle::before, .np-sec-head::after'));
assert.ok(ui.includes('.np-filter-toggle::after { content:none; }'));

const purchased = S.getScreen('vehicle_manage').renderDetail({
    vehicleInfo: { vinNo: 'TEST-VIN' },
    extInfo: { extSchmNo: 'EW-1', extSchmDesc: '5 years / 100000 km' },
    tmaInfo: { tmaSchmNo: 'T1', tmaSchmDsctn: 'SOT Premium' },
    sotInfo: { sotSchmNo: 'S1', sotSchmDsctn: 'SOT Super & Care' },
    rsaInfo: { rsaProductName: 'Roadside assistance plan' },
    hasInfo: { hasPlanDesc: 'Assurance plan', hasAddOn: 'Yes' },
    amcInfo: { amcSchmDsctn: 'AMC 4 services' },
    bodyCare: { bsSchmDsctn: 'BodyCare package' },
    usedCarWty: { schmDesc: 'Used-car warranty' },
    bluelinkInfo: { blccsvinSchmDsctn: 'Bluelink plan' },
    amcList: [{ bsSchmDsctn: 'HMIL AMC package' }]
}).bodyHtml;
for (const description of ['5 years / 100000 km', 'SOT Premium', 'SOT Super &amp; Care',
    'Roadside assistance plan', 'Assurance plan', 'AMC 4 services', 'BodyCare package',
    'Used-car warranty', 'Bluelink plan', 'HMIL AMC package']) assert.ok(purchased.includes(description), description);
const missingPlan = S.getScreen('vehicle_manage').renderDetail({ extInfo: { extSchmNo: 'EW-UNKNOWN' } }).bodyHtml;
assert.ok(missingPlan.includes('Not available in NDMS record'));
assert.ok(missingPlan.includes('EW-UNKNOWN'));

// Exercise the actual Warranty Auditor dropdown engine with a minimal DOM harness.
const roots = [];
const observers = [];
let sharedClick;
function dropdownNode(tag) {
    const attributes = new Map(), handlers = new Map(), classes = new Set();
    const node = {
        tagName: tag.toUpperCase(), id: '', type: '', dataset: {}, style: {}, children: [], textContent: '', disabled: false,
        get className() { return [...classes].join(' '); },
        set className(value) { classes.clear(); value.split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
        classList: {
            contains: c => classes.has(c), add: c => classes.add(c), remove: c => classes.delete(c),
            toggle(c, force) { const on = force === undefined ? !classes.has(c) : force; if (on) classes.add(c); else classes.delete(c); return on; }
        },
        get innerText() { return this.textContent; },
        set innerHTML(value) { this.textContent = value.trim(); },
        setAttribute(k,v) { attributes.set(k,String(v)); },
        getAttribute(k) { return attributes.get(k) ?? null; },
        appendChild(el) { this.children.push(el); el.parentElement = this; },
        before(el) { roots.push(el); },
        insertAdjacentHTML() {},
        addEventListener(type,fn) { handlers.set(type,[...(handlers.get(type)||[]),fn]); },
        dispatchEvent(event) { (handlers.get(event.type)||[]).forEach(fn=>fn(event)); },
        click() {
            const event = {type:'click', target:this, detail:1, stopPropagation(){ this.stopped=true; }};
            this.dispatchEvent(event);
            if (!event.stopped) sharedClick(event);
            observers.forEach(cb=>cb());
        },
        focus() {}, blur() {},
        matches(selector) {
            if (selector === 'input[type="hidden"]') return node.tagName === 'INPUT' && node.type === 'hidden';
            if (selector === 'select[id]') return node.tagName === 'SELECT' && Boolean(node.id);
            if (selector === 'input[id], textarea[id]') return ['INPUT','TEXTAREA'].includes(node.tagName) && Boolean(node.id);
            if (selector.startsWith('.')) return selector.slice(1).split('.').every(c=>classes.has(c));
            return false;
        },
        querySelectorAll(selector) {
            return node.children.flatMap(child=>[...(child.matches(selector)?[child]:[]),...child.querySelectorAll(selector)]);
        },
        querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
        closest(selector) {
            if (selector.includes('#screen-ndms-portal')) return {getBoundingClientRect:()=>({top:0,bottom:700})};
            return this.matches(selector)?this:this.parentElement?.closest(selector)||null;
        },
        getBoundingClientRect: () => ({ top: 200, bottom: 230 })
    };
    return node;
}
const mockSelect = dropdownNode('select');
mockSelect.id = 'np-filter-sMakerType';
mockSelect.dataset.f = 'sMakerType';
mockSelect.value = 'H';
const mockOptions = [{value:'',textContent:'All'}, {value:'H',textContent:'Hyundai'}, {value:'O',textContent:'Other'}];
for (const option of mockOptions) Object.defineProperty(option, 'selected', { get:()=>mockSelect.value===option.value });
mockSelect.options = mockOptions;
Object.defineProperty(mockSelect,'selectedIndex',{get:()=>mockOptions.findIndex(o=>o.value===mockSelect.value)});
const mockLabel = {textContent:'Maker Type',htmlFor:mockSelect.id};
mockSelect.labels = [mockLabel];
let changes = 0;
mockSelect.addEventListener('change',()=>changes++);
const dropContext = {
    NdmsPortalSearch: Search,
    document:{
        createElement:dropdownNode, addEventListener(type,cb){if(type==='click')sharedClick=cb;},
        activeElement:{blur(){}},
        querySelectorAll:selector=>roots.flatMap(r=>[...(r.matches(selector)?[r]:[]),...r.querySelectorAll(selector)])
    },
    innerHeight:700,
    Event:class{constructor(type){this.type=type;}},
    MutationObserver:class{constructor(cb){observers.push(cb);}observe(){}},
    setTimeout:()=>{}
};
dropContext.self=dropContext.window=dropContext;
vm.createContext(dropContext);
vm.runInContext(app.slice(app.indexOf('        // --- CUSTOM DROPDOWN ENGINE ---'),app.indexOf('        function setCustomSelectValue(')),dropContext);
vm.runInContext(ui,dropContext);
const selectContainer={querySelectorAll:sel=>sel==='select[id]'?[mockSelect]:[]};
dropContext.NdmsPortalUI.mountDropdowns(selectContainer);
const custom=roots[0];
assert.ok(mockSelect.hidden);
assert.equal(mockSelect.id,'np-filter-sMakerType');
assert.equal(mockSelect.dataset.f,'sMakerType');
assert.equal(custom.querySelector('input[type="hidden"]').value,'H');
const trigger=custom.querySelector('.custom-select-trigger');
assert.equal(mockLabel.htmlFor, trigger.id);
trigger.click();
assert.ok(custom.classList.contains('open'));
assert.equal(trigger.getAttribute('aria-expanded'),'true');
custom.querySelectorAll('.custom-option')[2].click();
assert.equal(mockSelect.value,'O');
assert.equal(changes,1);
assert.ok(!custom.classList.contains('open'));
assert.equal(trigger.getAttribute('aria-expanded'),'false');
trigger.click();
custom.querySelectorAll('.custom-option')[0].click();
assert.equal(mockSelect.value,'');
assert.equal(changes,2);
assert.ok(!custom.classList.contains('has-value'));
trigger.click();
assert.ok(dropContext.NdmsPortalUI.closeDropdown());
assert.ok(!custom.classList.contains('open'));
dropContext.NdmsPortalUI.mountDropdowns(selectContainer);
assert.equal(roots.length,1);
console.log('NDMS arrow separation, initially expanded preferences, existing custom dropdown integration and purchased-plan descriptions passed.');
