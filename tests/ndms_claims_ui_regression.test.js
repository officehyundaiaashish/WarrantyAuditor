// Run with node tests/ndms_claims_ui_regression.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const moduleCode = fs.readFileSync(path.join(root, 'modules/ndms_claims/ndms_claims.js'), 'utf8');
const { loadApp } = require('./_load_app');
const loadedApp = loadApp();
const app = loadedApp.fullApp;
const mainNav = loadedApp.allClassicJs.find(code => code.includes("const screenStack = ['screen-menu']"));

const keypadFunctions = app.slice(app.indexOf('        function getSavedKeyboardMode('), app.indexOf('        function restoreSavedKeyboardModes(')) +
    app.slice(app.indexOf('        function toggleKeyboardMode('), app.indexOf('        // --- CUSTOM DROPDOWN ENGINE ---'));

const dropdownEngine = app.slice(app.indexOf('        // --- CUSTOM DROPDOWN ENGINE ---'), app.indexOf('        function setCustomSelectValue('));
function harness(savedMode) {
    const els = new Map(), listeners = [], documentClicks = [], saved = new Map([
        ['ndms_wc_store_v1', JSON.stringify({
            claims: { 'TEST-001': {
                clmNo: 'TEST-001', roNo: 'RO-100', vinNo: 'VIN-TEST-001', enriched: true,
                clmInfo: { clmType: 'W', clmStat: 'A', prblmRmrks: 'Test diagnosis', causePartNo: 'P123', prodDate: '2024-01-15', mainLabrCode: 'L123', dtcCode2: 'P0420' },
                claimParts: [
                    { partNo: 'P123', partDesc: 'Filter & seal', partQty: 2, partAmt: 1234.50 },
                    { partNo: 'P456', partDesc: 'Bolt', partQty: 0, partAmt: 0 }
                ],
                claimLabor: [{ labrCd: 'L123', labrDesc: 'Replace filter', labrQty: 1.5, labrAmt: 500 }]
            }, 'TEST-002': {
                clmNo: 'TEST-002', enriched: true, clmInfo: { clmType: 'W', clmStat: 'A', mainLabrCode: 'L222' },
                claimLabor: [{ labrCd: 'L222', labrDesc: 'Inspect engine' }]
            }, 'TEST-003': {
                clmNo: 'TEST-003', enriched: true, clmInfo: { clmType: 'W', clmStat: 'A', causePartNo: '-' },
                claimLabor: [{ labrCd: 'L333', labrDesc: 'Diagnose transmission' }]
            }, 'TEST-004': { clmNo: 'TEST-004', enriched: true, clmInfo: { clmType: 'W', clmStat: 'A' } },
            'TEST-005': { clmNo: 'TEST-005', enriched: true, clmInfo: { causePartNo: 'P005', partAmt: '0.00', mainLabrCode: 'L005' },
                claimParts: [{ partNo: 'P005', partQty: 0 }], claimLabor: [{ labrCd: 'L005', labrDesc: 'Adjust alignment' }] },
            'TEST-006': { clmNo: 'TEST-006', enriched: true, clmInfo: { causePartNo: '0000' },
                claimParts: [], claimLabor: [{ labrDesc: 'Road test' }] }
            },
            vehicles: { 'VIN-TEST-001': { vinNo: 'VIN-TEST-001', regNo: 'UK17XX0001', engNo: 'ENGINE001', modelName: 'Creta', vehicle: { vehicleInfo: { saleDate: '2024-02-20' }, custInfo: { custNm: 'Sample Customer' } } } },
            ros: { 'RO-100': { roNo: 'RO-100', roInfo: { carOwnerNm: 'Alternate Customer' } } }, meta: {}
        })]
    ]);
    if (savedMode) saved.set('auditor_kb_mode_ncSearch', savedMode);
    function element(id) {
        if (els.has(id)) return els.get(id);
        const classes = new Set(), attrs = new Map(), events = new Map();
        const el = {
            id, style: {}, scrollTop: 0, dataset: {}, value: '', inputMode: 'text',
            focus() {},
            trigger(type) {
                const event = {target: this, stopPropagation() {}};
                for (const fn of events.get(type) || []) fn(event);
                if (type === 'click') for (const fn of documentClicks) fn(event);
            },
            closest(selector) { return this._closest?.[selector] || null; },
            getBoundingClientRect() { return {top: 120, bottom: 160}; },
            classList: {
                add: c => classes.add(c), remove: c => classes.delete(c),
                contains: c => classes.has(c),
                toggle(c, force) {
                    if (force === false || (force === undefined && classes.has(c))) { classes.delete(c); return false; }
                    classes.add(c); return true;
                }
            },
            setAttribute: (k,v) => attrs.set(k,v), getAttribute: k => attrs.get(k),
            addEventListener(type, fn) { events.set(type, [...(events.get(type) || []), fn]); },
            appendChild(child) { els.set(child.id, child); },
            querySelectorAll(selector) {
                return selector === '[data-open-claim]' ? (this._claimRows || []) : [];
            },
            set innerHTML(html) {
                this._html = html;
                this._claimRows = [...html.matchAll(/<(tr|div)[^>]*data-open-claim="([^"]+)"/g)]
                    .map(match => ({ tagName: match[1].toUpperCase(), dataset: { openClaim: match[2] } }));
                for (const match of html.matchAll(/id="([^"]+)"/g)) element(match[1]);
                if (html.includes('id="ncSearchTypeWrap"')) {
                    const wrap = element('ncSearchTypeWrap'), trigger = element('ncSearchTypeTrigger');
                    const menu = element('ncSearchTypeOptions'), label = element('ncSearchTypeLabel');
                    const options = [...html.matchAll(/<div class="custom-option( selected)?" data-value="([^"]+)"><span class="opt-text">([^<]+)<\/span><\/div>/g)].map(match => {
                        const option = element('option-' + match[2]);
                        option.setAttribute('data-value', match[2]);
                        option.innerText = match[3];
                        if (match[1]) option.classList.add('selected');
                        option._closest = {'.custom-option': option, '.custom-select-wrapper': wrap};
                        option.querySelector = sel => sel === '.opt-text' ? {innerText: match[3]} : null;
                        return option;
                    });
                    wrap.querySelectorAll = sel => sel === '.custom-option' ? options : [];
                    wrap.querySelector = sel => ({'.custom-options': menu, '.trigger-text': label, 'input[type="hidden"]': element('ncSearchType')})[sel];
                    trigger._closest = {'.custom-select-trigger': trigger, '.custom-select-wrapper': wrap};
                }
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
        querySelectorAll: sel => sel === '.custom-select-wrapper' ? [element('ncSearchTypeWrap')] : [],
        addEventListener(type, fn) { if (type === 'click') documentClicks.push(fn); }
    };
    const entries = [null]; let index = 0, eventQueue = [], backCalls = 0;
    const history = {
        get state() { return entries[index]; }, get length() { return entries.length; },
        replaceState(state) { entries[index] = state; },
        pushState(state) { entries.splice(++index, entries.length, state); },
        get backCalls() { return backCalls; },
        get pendingEvents() { return eventQueue.length; },
        back() { backCalls++; if (index > 0) eventQueue.push(entries[--index]); },
        skipBack() { if (index >= 2) { index -= 2; eventQueue.push(entries[index]); } },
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
        document: doc, history, innerHeight: 800, location: { href: 'https://example.test/audit-it.html', hash: '' },
        localStorage: { getItem: k => saved.get(k) || null, setItem: (k,v) => saved.set(k,v) },
        requestAnimationFrame: fn => fn(), setTimeout: () => 1, clearTimeout() {},
        addEventListener(type, fn, capture) { if (type === 'popstate') listeners.push({fn,capture}); },
        removeEventListener() {}, postMessage() {},
        openFloatingNumpad(id) { context._npTargetId = id; },
        closeFloatingNumpad() { context._npTargetId = null; },
        showScreen(id) { for (const e of [menu,host]) e.classList.remove('active'); element(id).classList.add('active'); }
    });
    context.window = context; context.self = context;
    // Load the unmodified production module and exercise the rendered mobile claim cards.
    vm.runInContext(keypadFunctions, context);
    vm.runInContext(dropdownEngine, context);
    vm.runInContext(moduleCode, context);
    vm.runInContext(mainNav, context);
    return { context, host, menu, history, flush, element, saved };
}

(async () => {
    const {context, host, menu, history, flush, element, saved} = harness();
    await context.NdmsClaimsModule.open();
    assert.equal(history.length, 3, 'One list history entry (in addition to home root and guard)');
    assert.ok(host.classList.contains('active'));
    assert.match(element('ncListHost').innerHTML, /Choose a date range above and tap/);
    await element('ncApplySearchBtn').onclick();
    const firstList = element('ncListHost').innerHTML;
    assert.match(firstList, /<th>Claim Type<\/th><th>Customer Name<\/th>/);
    assert.match(firstList, /<th style="text-align:right;">Total Claim Amount<\/th>/);
    assert.match(firstList, /class="nc-claim-type">Regular<\/span>/);
    assert.match(firstList, /class="nc-claim-customer">Alternate Customer<\/td>/);
    assert.match(firstList, /Customer: <b>Alternate Customer<\/b>/);
    assert.match(firstList, /class="nc-claim-total"><span>Total Claim Amount<\/span>/);
    assert.match(firstList, /class="nc-table-wrap"><div class="nc-table-scroll"/);
    assert.match(element('ncTypeChips').innerHTML, /aria-pressed="true"><span>All<\/span><span class="nc-chip-count">6<\/span>/);
    assert.match(element('ncStatusChips').innerHTML, /class="nc-filter-group-label">Claim Status/);
    assert.match(host.innerHTML, /class="nc-import-symbol"[^>]*><svg[^>]*>.*M21 3v5h-5M3 21v-5h5/);
    assert.match(firstList, /<th>Causal Part \/ Labor<\/th>/);
    assert.match(firstList, /Causal Part: <\/span><b>P123<\/b><span class="nc-list-cause-desc">Filter &amp; seal<\/span>/);
    assert.match(firstList, /Labor: <\/span><b>L222<\/b><span class="nc-list-cause-desc">Inspect engine<\/span>/);
    assert.match(firstList, /Labor: <\/span><b>L333<\/b><span class="nc-list-cause-desc">Diagnose transmission<\/span>/);
    assert.match(firstList, /class="nc-list-cause"><b>-<\/b>/);
    assert.ok(!firstList.includes('Labor: </span><b>L123</b>'), 'Causal part takes priority over main labor');
    assert.match(firstList, /<th>Sale Date<\/th><th>Production Date<\/th>/);
    assert.match(firstList, /Sale Date: <b>20\/02\/2024<\/b>/);
    assert.match(firstList, /Prod\. Date: <b>15\/01\/2024<\/b>/);
    assert.match(firstList, /<td>20\/02\/2024<\/td>\s*<td>15\/01\/2024<\/td>/);
    assert.ok(!firstList.includes('ENGINE001') && !firstList.includes('<th>Engine No</th>'));
    assert.match(firstList, /Labor: <\/span><b>L005<\/b><span class="nc-list-cause-desc">Adjust alignment<\/span>/);
    assert.ok(!firstList.includes('Causal Part: </span><b>P005</b>'));
    assert.match(firstList, /Labor: <\/span><b><\/b><span class="nc-list-cause-desc">Road test<\/span>/);
    // Use a cached claim, so no live NDMS extension or customer data is needed.
    const openClaim = (id = 'TEST-001') => {
        const card = element('ncListHost').querySelectorAll('[data-open-claim]')
            .find(row => row.tagName === 'DIV' && row.dataset.openClaim === id);
        assert.ok(card && typeof card.onclick === 'function', 'Rendered mobile claim card has its click handler');
        card.onclick();
        assert.ok(element('ncDrawerBg').classList.contains('active'), 'Click opens claim immediately');
        assert.equal(element('ncDrawerTitle').textContent, 'Claim ' + id);
    };
    openClaim();
    assert.equal(history.length, 3, 'Opening a drawer does not create browser history');
    assert.ok(element('ncDrawerBg').classList.contains('active'));
    const overview = element('ncDrawerBody').innerHTML;
    assert.match(overview, /Claim &amp; Vehicle Form Details/);
    assert.match(overview, /class="nc-overview-summary"/);
    assert.equal((overview.match(/class="nc-claim-items-wrap"><div class="nc-table-scroll"/g) || []).length, 2);
    assert.match(overview, /<details class="nc-sec-card" data-nc-section="remarks">/);
    assert.match(overview, /<details class="nc-sec-card" data-nc-section="coverage">/);
    assert.equal((overview.match(/class="nc-kv-grid nc-claim-kv-grid"/g) || []).length, 2);
    assert.equal((overview.match(/class="nc-claim-items-table"/g) || []).length, 2);
    assert.match(overview, /aria-label="Claim Parts"/);
    assert.match(overview, /aria-label="Claim Labor"/);
    assert.match(overview, /<th scope="col" class="nc-item-no">Sr\.<\/th>/);
    assert.match(overview, /<td class="nc-item-no">2<\/td>/);
    assert.match(overview, /Filter &amp; seal/);
    assert.match(overview, /<td class="nc-item-num">0<\/td><td class="nc-item-num">₹0<\/td>/);
    assert.ok(!overview.includes('class="nc-mini-cards"'), 'Line items must remain tables, not mobile cards');
    assert.match(element('ncDrawerBg').innerHTML, /class="nc-btn sm danger nc-close-btn"/);
    history.back(); flush();
    assert.ok(host.classList.contains('active'), 'Hardware back returns to the claim list');
    assert.ok(!element('ncDrawerBg').classList.contains('active'));
    assert.ok(!host.classList.contains('nc-scroll-locked'));
    // Reproduce the reported issue: Close, immediately open another card, close again.
    // No browser history navigation or pending event is allowed for any Close click.
    const beforeClose = history.backCalls;
    for (let i = 0; i < 10; i++) {
        openClaim(i % 2 === 0 ? 'TEST-001' : 'TEST-002');
        element('ncDrawerClose').onclick({type:'click'});
        assert.ok(host.classList.contains('active'), 'Close never opens dashboard');
        assert.ok(!element('ncDrawerBg').classList.contains('active'));
        assert.ok(!host.classList.contains('nc-scroll-locked'));
        assert.equal(history.backCalls, beforeClose, 'Close must not invoke browser Back');
        assert.equal(history.pendingEvents, 0, 'Close must not queue asynchronous navigation');
        assert.equal(history.length, 3, 'Repeated open/close never grows history');
    }
    flush();
    assert.ok(host.classList.contains('active'));
    openClaim('TEST-002');
    history.back(); flush();
    const beforeListBack = history.backCalls;
    element('ncBtnBack').onclick();
    assert.ok(menu.classList.contains('active'), 'Second back returns to dashboard immediately');
    assert.equal(history.backCalls, beforeListBack, 'In-app list Back must not traverse browser history');
    assert.equal(history.pendingEvents, 0);
    assert.equal(history.state.screen, 'screen-menu');
    flush();
    await context.NdmsClaimsModule.open();
    await element('ncApplySearchBtn').onclick();
    openClaim('TEST-002');
    element('ncDrawerClose').onclick({type:'click'});
    openClaim('TEST-001');
    element('ncDrawerClose').onclick({type:'click'});
    host.scrollTop = 120;
    openClaim(); history.back(); flush();
    assert.equal(host.scrollTop, 120, 'List scroll state is retained');
    // Application-level Back (Escape, header Home, iframe message) calls showScreen(menu)
    // rather than browser history.back(). This must also dismiss the portal first.
    openClaim();
    context.showScreen('screen-menu');
    assert.ok(!element('ncDrawerBg').classList.contains('active'), 'App Back dismisses the portal immediately');
    flush();
    assert.ok(host.classList.contains('active'), 'App Back returns to list');
    context.showScreen('screen-menu'); flush();
    assert.ok(menu.classList.contains('active'), 'App Back on list goes to menu');
    await context.NdmsClaimsModule.open();
    await element('ncApplySearchBtn').onclick();
    openClaim(); history.skipBack(); flush();
    assert.ok(host.classList.contains('active'), 'Skipped browser history must restore list entry');
    assert.equal(history.state.screen, 'screen-ndms-claims');
    assert.ok(!element('ncDrawerBg').classList.contains('active'));
    history.back(); flush();
    assert.ok(menu.classList.contains('active'));
    await context.NdmsClaimsModule.open();
    await element('ncApplySearchBtn').onclick();
    // Simulate a native host that has already changed the visible background screen.
    openClaim(); host.classList.remove('active'); menu.classList.add('active');
    history.back(); flush();
    assert.ok(host.classList.contains('active'), 'Orphan drawer back must restore the claims list');
    assert.ok(!element('ncDrawerBg').classList.contains('active'));
    // Even a stale/missing history state must not send in-app Back to login.
    history.replaceState(null);
    const staleBackCalls = history.backCalls;
    element('ncBtnBack').onclick();
    assert.ok(menu.classList.contains('active'));
    assert.equal(history.backCalls, staleBackCalls);
    assert.equal(history.state.screen, 'screen-menu');
    await context.NdmsClaimsModule.open();
    // Hardware Back with an open search dropdown dismisses it before the list.
    element('ncSearchTypeTrigger').trigger('click');
    history.back(); flush();
    assert.ok(host.classList.contains('active'));
    assert.ok(!element('ncSearchTypeWrap').classList.contains('open'));
    history.back(); flush();
    assert.ok(menu.classList.contains('active'));
    history.back(); flush();
    assert.ok(menu.classList.contains('active'), 'Dashboard guard prevents internal Back from leaving home');
    await context.NdmsClaimsModule.open();
    await element('ncApplySearchBtn').onclick();
    // Actual search input event filters the cards; Clear restores the full list.
    const search = element('ncSearch'), clear = element('ncSearchClear'), keypad = element('ncSearchKeypad');
    const selector = element('ncSearchType');
    assert.equal(selector.value, 'claim');
    assert.equal(search.placeholder, 'Claim number');
    assert.doesNotMatch(host.innerHTML, /<select id="ncSearchType"/);
    assert.match(host.innerHTML, /<input type="hidden" id="ncSearchType" value="claim">/);
    assert.match(host.innerHTML, /class="custom-option selected" data-value="claim"/);
    const searchWrap = element('ncSearchTypeWrap'), searchTrigger = element('ncSearchTypeTrigger');
    assert.equal(searchWrap.querySelectorAll('.custom-option').length, 11);
    searchTrigger.trigger('click');
    assert.ok(searchWrap.classList.contains('open'), 'Shared custom dropdown opens');
    element('ncSearch').trigger('click');
    assert.ok(!searchWrap.classList.contains('open'), 'Outside click closes shared menu');
    assert.equal(clear.hidden, true);
    assert.equal(search.dataset.kbMode, 'text');
    assert.match(host.innerHTML, /onclick="toggleKeyboardMode\('ncSearch', this\)"/);
    search.value = 'TEST-002'; search.trigger('input');
    assert.equal(clear.hidden, false);
    assert.ok(element('ncSearchField').classList.contains('has-text'));
    assert.ok(element('ncListHost').innerHTML.includes('TEST-002'));
    assert.ok(!element('ncListHost').innerHTML.includes('TEST-001'));
    clear.onclick();
    assert.equal(search.value, '');
    assert.equal(clear.hidden, true);
    assert.ok(!element('ncSearchField').classList.contains('has-text'));
    assert.ok(element('ncListHost').innerHTML.includes('TEST-001'));
    assert.ok(element('ncListHost').innerHTML.includes('TEST-002'));
    // Each selected category searches its own field, including linked vehicle/RO information.
    const setType = type => {
        searchTrigger.trigger('click');
        const option = searchWrap.querySelectorAll('.custom-option').find(item => item.getAttribute('data-value') === type);
        option.trigger('click');
        assert.equal(selector.value, type);
        assert.ok(option.classList.contains('selected'));
        assert.ok(!searchWrap.classList.contains('open'), 'Shared engine closes after selection');
    };
    const setQuery = query => { search.value = query; search.trigger('input'); };
    const visibleClaims = () => element('ncListHost').querySelectorAll('[data-open-claim]')
        .filter(row => row.tagName === 'DIV').map(row => row.dataset.openClaim);
    setQuery('P123');
    assert.deepEqual(visibleClaims(), [], 'Default Claim No must not match a part number');
    setType('part');
    assert.deepEqual(visibleClaims(), ['TEST-001'], 'Changing selector reuses the current search text');
    assert.equal(search.placeholder, 'Part number');
    for (const [type, query] of [['ro','RO-100'], ['reg','uk17xx0001'], ['vin','vin-test-001'],
        ['engine','engine001'], ['model','creta'], ['customer','sample customer'], ['dtc','p0420'],
        ['labor','l123'], ['all','P123']]) {
        setType(type); setQuery(query);
        assert.deepEqual(visibleClaims(), ['TEST-001'], 'Match selected field ' + type);
    }
    clear.onclick();
    assert.equal(selector.value, 'all', 'Clear must retain the selected field');
    assert.equal(search.placeholder, 'Search all');
    assert.equal(visibleClaims().length, 6);
    setType('claim');
    const filterButton = element('ncFilterToggle'), filterBody = element('ncFilterBody');
    assert.equal(filterBody.hidden, true, 'Filters collapsed by default');
    filterButton.onclick(); assert.equal(filterBody.hidden, false);
    assert.equal(filterButton.getAttribute('aria-expanded'), 'true');
    filterButton.onclick(); assert.equal(filterBody.hidden, true);
    assert.equal(filterButton.getAttribute('aria-expanded'), 'false');
    // Exercise both animation directions and a mid-animation reversal.
    const animations = [];
    let measuredHeight = 120;
    context.getComputedStyle = () => ({ opacity: '1', paddingTop: '5px', paddingBottom: '5px', marginTop: '0px', marginBottom: '0px', borderTopWidth: '0px', borderBottomWidth: '0px' });
    filterBody.getBoundingClientRect = () => ({ height: measuredHeight });
    filterBody.animate = (frames, options) => {
        const animation = { frames, options, cancel() { this.cancelled = true; } };
        animations.push(animation); return animation;
    };
    filterButton.onclick();
    assert.equal(filterBody.hidden, false);
    assert.equal(animations[0].frames[0].height, '0px');
    assert.equal(animations[0].frames[1].height, '120px');
    animations[0].onfinish();
    filterButton.onclick();
    assert.equal(filterBody.hidden, false, 'Collapse keeps content visible during animation');
    assert.equal(animations[1].frames[1].height, '0px');
    measuredHeight = 60;
    filterButton.onclick();
    assert.equal(animations[1].cancelled, true);
    assert.equal(animations[2].frames[0].height, '60px');
    measuredHeight = 120;
    animations[2].onfinish();
    filterButton.onclick(); animations[3].onfinish();
    assert.equal(filterBody.hidden, true, 'Collapse hides content at animation finish');
    context.matchMedia = () => ({matches: true});
    filterButton.onclick(); assert.equal(filterBody.hidden, false);
    filterButton.onclick(); assert.equal(filterBody.hidden, true);
    assert.equal(animations.length, 4, 'Reduced motion skips animations');
    delete context.matchMedia;
    context.toggleKeyboardMode('ncSearch', keypad);
    assert.equal(search.dataset.kbMode, 'floating');
    assert.equal(saved.get('auditor_kb_mode_ncSearch'), 'floating');
    assert.equal(context._npTargetId, 'ncSearch');
    openClaim(); assert.equal(context._npTargetId, null, 'Search keypad closes before drawer opens');
    element('ncDrawerClose').onclick();
    context.toggleKeyboardMode('ncSearch', keypad);
    assert.equal(search.inputMode, 'numeric');
    context.toggleKeyboardMode('ncSearch', keypad);
    assert.equal(search.inputMode, 'text');
    assert.equal(saved.get('auditor_kb_mode_ncSearch'), 'text');
    const restored = harness('floating');
    assert.equal(restored.element('ncSearch').dataset.kbMode, 'floating');
    assert.equal(restored.element('ncSearch').inputMode, 'none');

    // The Delete All command and all other sync controls are inside the collapsible body.
    const shell = host.innerHTML;
    const bodyStart = shell.indexOf('id="ncImportBody"');
    const bodyEnd = shell.indexOf('class="nc-search-row"', bodyStart);
    for (const id of ['ncBridgeBadge', 'ncStatsBadge', 'ncBtnImport', 'ncBtnDeleteAll', 'ncProgress']) {
        assert.ok(shell.indexOf('id="' + id + '"') > bodyStart && shell.indexOf('id="' + id + '"') < bodyEnd);
    }
    const toggle = element('ncImportToggle');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.ok(element('ncImportBody').classList.contains('collapsed'));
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
    assert.match(css, /#ncDrawerBg \.nc-claim-kv-grid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
    assert.match(css, /#ncDrawerClose\.nc-close-btn \{\s*background: var\(--bg-base/);
    assert.match(css, /\.nc-claim-items-wrap \{\s*max-width: 100%; min-width: 0; overflow: hidden/);
    assert.match(css, /\.nc-table-scroll \{\s*max-width: 100%; min-width: 0; overflow-x: auto/);
    assert.match(css, /aria-expanded="false"\] \.nc-import-chevron/);
    assert.match(css, /#ncSearchClear\[hidden\] \{ display: none !important; \}/);
    assert.match(css, /#ncDrawerBg \.nc-d-head \{\s*display: grid/);
    assert.match(css, /\.nc-filter-body\[hidden\] \{ display: none !important; \}/);
    assert.match(css, /\.nc-search-entry \{ position: relative; display: flex/);
    console.log('NDMS UI regression checks passed: browser/app navigation, immediate repeated mobile-card reopen, zero Close history traversal, skipped history, orphan drawer, scroll, collapsed sections, sync controls, search selectors and clear, causal part or labor fallback, collapsed filters, shared keypad modes, mobile header, item tables and two-column layouts.');
})().catch(err => { console.error(err); process.exitCode = 1; });
