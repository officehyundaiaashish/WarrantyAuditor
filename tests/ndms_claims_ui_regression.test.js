// Run with node tests/ndms_claims_ui_regression.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const moduleCode = fs.readFileSync(path.join(root, 'modules/ndms_claims/ndms_claims.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'audit-it.html'), 'utf8');
const mainNav = [...app.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(m => m[1].includes("const screenStack = ['screen-menu']"))[1];

function harness() {
    const els = new Map(), listeners = [], saved = new Map([
        ['ndms_wc_store_v1', JSON.stringify({
            claims: { 'TEST-001': { clmNo: 'TEST-001', enriched: true, clmInfo: { clmType: 'W', clmStat: 'A' } } },
            vehicles: {}, ros: {}, meta: {}
        })]
    ]);
    function element(id) {
        if (els.has(id)) return els.get(id);
        const classes = new Set(), attrs = new Map();
        const el = {
            id, style: {}, scrollTop: 0,
            classList: {
                add: c => classes.add(c), remove: c => classes.delete(c),
                contains: c => classes.has(c),
                toggle(c) { if (classes.has(c)) { classes.delete(c); return false; } classes.add(c); return true; }
            },
            setAttribute: (k,v) => attrs.set(k,v), getAttribute: k => attrs.get(k),
            addEventListener() {}, appendChild(child) { els.set(child.id, child); },
            querySelectorAll: () => [],
            set innerHTML(html) {
                this._html = html;
                for (const match of html.matchAll(/id="([^"]+)"/g)) element(match[1]);
                if (html.includes('id="ncImportToggle"')) element('ncImportToggle').setAttribute('aria-expanded','true');
            },
            get innerHTML() { return this._html || ''; }
        };
        els.set(id, el);
        return el;
    }
    const menu = element('screen-menu'), host = element('screen-ndms-claims');
    menu.classList.add('active');
    const doc = {
        readyState: 'complete', body: element('body'), documentElement: element('html'), head: element('head'),
        getElementById: id => els.get(id) || null,
        createElement: () => element('new-' + els.size),
        querySelector: () => [menu,host].find(el => el.classList.contains('active')),
        querySelectorAll: () => []
    };
    const entries = [null]; let index = 0, eventQueue = [];
    const history = {
        get state() { return entries[index]; }, get length() { return entries.length; },
        replaceState(state) { entries[index] = state; },
        pushState(state) { entries.splice(++index, entries.length, state); },
        back() { if (index > 0) eventQueue.push(entries[--index]); },
        forward() { if (index < entries.length - 1) eventQueue.push(entries[++index]); }
    };
    function flush() {
        while (eventQueue.length) {
            let stopped = false;
            const event = { state: eventQueue.shift(), stopImmediatePropagation() { stopped = true; } };
            for (const listener of listeners.slice().sort((a,b) => Number(b.capture)-Number(a.capture))) {
                if (!stopped) listener.fn(event);
            }
        }
    }
    const context = vm.createContext({
        document: doc, history, location: { href: 'https://example.test/audit-it.html', hash: '' },
        localStorage: { getItem: k => saved.get(k) || null, setItem: (k,v) => saved.set(k,v) },
        requestAnimationFrame: fn => fn(), setTimeout: () => 1, clearTimeout() {},
        addEventListener(type, fn, capture) { if (type === 'popstate') listeners.push({fn,capture}); },
        removeEventListener() {}, postMessage() {},
        showScreen(id) { for (const e of [menu,host]) e.classList.remove('active'); element(id).classList.add('active'); }
    });
    context.window = context; context.self = context;
    // Expose private entry point only within this test VM; production module stays unchanged.
    vm.runInContext(moduleCode.replace('        name: \'NdmsClaimsModule\',', '        openDetail, name: \'NdmsClaimsModule\','), context);
    vm.runInContext(mainNav, context);
    return { context, host, menu, history, flush, element, saved };
}

(async () => {
    const {context, host, menu, history, flush, element, saved} = harness();
    await context.NdmsClaimsModule.open();
    assert.equal(history.length, 3, 'One list history entry (in addition to home root and guard)');
    assert.ok(host.classList.contains('active'));
    // Use a cached claim, so no live NDMS extension or customer data is needed.
    const openClaim = () => context.NdmsClaimsModule.openDetail('claim', 'TEST-001', 'overview');
    openClaim();
    assert.equal(history.length, 4);
    assert.ok(element('ncDrawerBg').classList.contains('active'));
    assert.match(element('ncDrawerBody').innerHTML, /Claim &amp; Vehicle Form Details/);
    history.back(); flush();
    assert.ok(host.classList.contains('active'), 'Hardware back returns to the claim list');
    assert.ok(!element('ncDrawerBg').classList.contains('active'));
    assert.ok(!host.classList.contains('nc-scroll-locked'));
    history.forward(); flush();
    assert.ok(element('ncDrawerBg').classList.contains('active'));
    element('ncDrawerClose').onclick({type:'click'}); flush();
    assert.ok(host.classList.contains('active'), 'Close button must consume only drawer history');
    assert.ok(!element('ncDrawerBg').classList.contains('active'));
    openClaim();
    history.back(); flush();
    element('ncBtnBack').onclick(); flush();
    assert.ok(menu.classList.contains('active'), 'Second back returns to dashboard');
    await context.NdmsClaimsModule.open();
    host.scrollTop = 120;
    openClaim(); history.back(); flush();
    assert.equal(host.scrollTop, 120, 'List scroll state is retained');
    const toggle = element('ncImportToggle');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    toggle.onclick();
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(saved.get('nc_import_collapsed'), '0');
    toggle.onclick();
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(saved.get('nc_import_collapsed'), '1');
    const css = element('nc-module-style').textContent;
    assert.match(css, /#screen-ndms-claims\.screen\.active\s*\{\s*min-height: 0; min-width: 0;\s*padding: 0 !important;/);
    for (const mode of [2,3,4]) assert.ok(css.includes('html[data-compact="' + mode + '"] #screen-ndms-claims .nc-wrap { padding-bottom: calc('));
    assert.match(css, /prefers-reduced-motion: reduce/);
    assert.match(css, /aria-expanded="false"\] \.nc-import-chevron/);
    console.log('NDMS UI regression checks passed: navigation, close, forward, scroll, collapse state and mobile density CSS.');
})().catch(err => { console.error(err); process.exitCode = 1; });
