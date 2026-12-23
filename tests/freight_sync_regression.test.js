/**
 * Regression test suite for Freight Claims Ledger sync, badges, and device keypad persistence.
 * Run with: node tests/freight_sync_regression.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function createHarness() {
    const store = {
        db_index: {
            audit_draft: { month: 'Aug 2026', finalized: false, created_at: '2026-08-31T00:00:00Z' },
            audit_closed: { month: 'Sep 2026', finalized: true, created_at: '2026-09-30T00:00:00Z' }
        },
        audit_draft: {
            month: 'Aug 2026',
            finalized: false,
            col_map: { claim_no: 'Claim No', status: 'Status', part_desc: 'Part Description' },
            filtered_data: [
                { 'Claim No': 'W002600014', Status: 'Accepted', 'Part Description': 'INJECTOR' },
                { 'Claim No': 'w002602257 ', Status: 'Suspense', 'Part Description': 'CONVERTER' },
                { 'Claim No': 'W002602483', Status: 'Suspense', 'Part Description': 'SWITCH' },
                { 'Claim No': 'W002699999', Status: 'Suspense', 'Part Description': 'UNLISTED' }
            ],
            audit_data: {}
        },
        audit_closed: {
            month: 'Sep 2026',
            finalized: true,
            col_map: { claim_no: 'Claim No', status: 'Status', part_desc: 'Part Description' },
            filtered_data: [
                { 'Claim No': 'W002602498', Status: 'Suspense', 'Part Description': 'VALVE' }
            ],
            audit_data: {}
        },
        // Audit stored in localforage without db_index entry & missing col_map.claim_no
        audit_orphan_new: {
            month: 'Oct 2026',
            finalized: false,
            col_map: {},
            filtered_data: [
                { 'Claim No': 'W002600019', Status: 'Accepted', 'Part Description': 'FUEL INJECTOR' }
            ],
            audit_data: {}
        }
    };

    const lsMap = new Map();
    const workspaceSynced = [];
    let dashboardReloads = 0;

    global.window = global;
    global.localStorage = {
        getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
        setItem: (k, v) => lsMap.set(k, String(v)),
        removeItem: (k) => lsMap.delete(k)
    };
    global.sessionStorage = {
        getItem: (k) => (k === 'dash_last_key' ? '__all__' : null),
        setItem: () => {}
    };
    global.document = {
        readyState: 'complete',
        getElementById: (id) => (id === 'dash-tbody' ? { children: [{}] } : null),
        querySelectorAll: () => [],
        head: { appendChild: () => {} },
        createElement: () => ({})
    };
    global.localforage = {
        getItem: async (k) => (store[k] ? JSON.parse(JSON.stringify(store[k])) : null),
        setItem: async (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
        keys: async () => Object.keys(store)
    };
    global.saveSessionToDB = async (s, k) => {
        store[k] = JSON.parse(JSON.stringify(s));
        store.db_index[k] = { month: s.month, finalized: !!s.finalized, last_saved: s.last_saved };
    };
    global.syncActiveWorkspaceFromDB = (k, s) => {
        workspaceSynced.push({ key: k, count: Object.keys(s.audit_data || {}).length });
    };
    global.loadDashboardMonth = async () => { dashboardReloads++; };
    global.loadDashboardNotifications = () => {};
    global.showToast = () => {};
    global.showLoader = () => {};
    global.showAppAlert = (m) => { throw new Error('Unexpected alert: ' + m); };

    const seedCode = fs.readFileSync(path.join(ROOT, 'modules/freight_claims/freight_claims_seed.js'), 'utf8');
    eval(seedCode);
    delete require.cache[require.resolve(path.join(ROOT, 'modules/freight_claims/freight_claims.js'))];
    const fc = require(path.join(ROOT, 'modules/freight_claims/freight_claims.js'));
    global.FreightClaimsModule = fc;

    return {
        store,
        fc,
        getWorkspaceSynced: () => workspaceSynced,
        getDashboardReloads: () => dashboardReloads
    };
}

async function runTests() {
    // 1. Static checks on audit-it.html inline scripts & modules
    const html = fs.readFileSync(path.join(ROOT, 'audit-it.html'), 'utf8');
    const scripts = [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
    assert.ok(scripts.length > 0, 'Expected inline scripts in audit-it.html');
    scripts.forEach((m, i) => {
        if (i === 3) return; // ES module block
        new Function(m[1]);
    });
    assert.ok(html.includes('FreightClaimsModule.syncSession'), 'audit-it.html must call syncSession for drafts and new audits');
    assert.ok(html.includes('FreightClaimsModule.whenReady'), 'audit-it.html must await FreightClaimsModule.whenReady()');
    assert.ok(html.includes('auditor_kb_mode_'), 'audit-it.html must persist keypad mode per device in localStorage');

    const ndmsJs = fs.readFileSync(path.join(ROOT, 'modules/ndms_sync/ndms_sync.js'), 'utf8');
    new Function(ndmsJs);
    assert.ok(ndmsJs.includes('FreightClaimsModule.syncSession'), 'ndms_sync.js must call syncSession');

    // Responsive search: each nested flex/grid item must be able to shrink on mobile.
    const freightJs = fs.readFileSync(path.join(ROOT, 'modules/freight_claims/freight_claims.js'), 'utf8');
    const mobileSearchCss = freightJs.slice(freightJs.indexOf('/* Keep the field selector and input inside the ledger'), freightJs.indexOf('    .fc-table-wrap {', freightJs.indexOf('/* Keep the field selector and input inside the ledger')));
    assert.ok(mobileSearchCss.includes('@media (max-width: 760px)'), 'Mobile-only search sizing');
    assert.match(mobileSearchCss, /grid-template-columns: minmax\(0, min\(42%, 155px\)\) minmax\(0, 1fr\)/);
    for (const selector of ['.fc-search-group', '.fc-search-dropdown', '.fc-search-input-wrap', '#fc-search']) {
        const rule = mobileSearchCss.split('#screen-freight-claims ' + selector + ' {')[1].split('}')[0];
        assert.ok(rule.includes('min-width: 0'), selector + ' must not force desktop width on a mobile screen');
    }
    assert.ok(freightJs.includes('<div class="fc-search-input-wrap">'), 'Search input uses the responsive wrapper');
    assert.ok(freightJs.includes("toggleKeyboardMode('fc-search', this)"), 'Existing keypad toggle remains intact');
    for (const width of [280, 320, 360, 390, 430, 760]) {
        const contentWidth = width - 32; // conservative outer screen/card inset allowance
        const selectorWidth = Math.min(contentWidth * 0.42, 155);
        const inputWidth = contentWidth - selectorWidth - 6;
        assert.ok(inputWidth > 78, 'Search input leaves usable room after icon/keypad padding: ' + width);
        assert.ok(selectorWidth + inputWidth + 6 <= contentWidth, 'Search fits within available width: ' + width);
    }

    // 2. Runtime FreightClaimsModule sync tests
    const { store, fc, getWorkspaceSynced, getDashboardReloads } = createHarness();
    await fc.whenReady();

    // Before resync: Finished / Claim Opened with POD / Part Prepare render badges when not Code 1
    assert.ok(fc.renderBadgeHtml('W002600014', false).includes('Sent HMIL'), 'Finished row should render Sent HMIL badge');
    assert.ok(fc.renderBadgeHtml('W002602257', false).includes('Sent HMIL'), 'Claim Opened with POD should render Sent HMIL badge');
    assert.ok(fc.renderBadgeHtml('W002602483', false).includes('Send to HMI'), 'Part Prepare row should render Send to HMI badge');
    assert.strictEqual(fc.renderBadgeHtml('W002600014', true), '', 'Code 1 claim must not render duplicate badge');
    assert.strictEqual(fc.renderBadgeHtml('W002699999', false), '', 'Unlisted claim must not render badge');

    // Re-sync must update draft, finalized, and newly added/orphan audits
    const res = await fc.resyncWithAudits();
    assert.strictEqual(res.sessionsScanned, 3, 'Should scan draft, finalized, and orphan new audit');
    assert.strictEqual(res.auditsUpdated, 3, 'Should update all 3 audits');
    assert.strictEqual(res.claimsUpdatedInAudits, 5, 'Should update all 5 matching claims across audits');

    // Verify whitespace/lowercase claim key normalized and synced
    assert.strictEqual(store.audit_draft.audit_data['w002602257 '].discrepancy_code, '1');
    assert.strictEqual(store.audit_draft.audit_data['w002602257 '].pod_number, '500694077051');

    // Verify orphan new audit with missing col_map.claim_no was fallback-detected and synced
    assert.strictEqual(store.audit_orphan_new.audit_data['W002600019'].discrepancy_code, '1');

    // Verify finalized audit updated
    assert.strictEqual(store.audit_closed.audit_data['W002602498'].discrepancy_code, '1');

    // Verify workspace & dashboard refresh hooks were called
    assert.strictEqual(getWorkspaceSynced().length, 3, 'Workspace sync hook should be called for scanned sessions');
    assert.ok(getDashboardReloads() >= 1, 'Dashboard should refresh after resync');

    // Verify NDMS Status pulled into Freight Ledger
    const ledgerAfter = fc.getLedger();
    const w14 = ledgerAfter.claims.find(c => c._claimKey === 'W002600014');
    assert.strictEqual(w14.data['NDMS Status'], 'Accepted');

    // Second resync should be idempotent (0 audit updates)
    const res2 = await fc.resyncWithAudits();
    assert.strictEqual(res2.claimsUpdatedInAudits, 0, 'Repeated resync should be idempotent');

    // 3. TMA Labour Only Claim auto-marking tests (extracted from audit-it.html)
    const tmaMatch = html.match(/function isTmaLabourOnlyRow[\s\S]*?window\.autoMarkTmaLabourClaims = autoMarkTmaLabourClaims;/);
    assert.ok(tmaMatch, 'audit-it.html must define isTmaLabourOnlyRow and autoMarkTmaLabourClaims');
    const parseAmt = (v) => parseFloat(String(v || '0').replace(/[^0-9.-]/g, '')) || 0;
    const DISCREPANCY_TYPES = { '11': 'Labour Only Claim [CLN]' };
    const tmaRunner = new Function('parseAmt', 'DISCREPANCY_TYPES', 'window', tmaMatch[0] + '\nreturn { isTmaLabourOnlyRow, autoMarkTmaLabourClaims };');
    const { isTmaLabourOnlyRow, autoMarkTmaLabourClaims } = tmaRunner(parseAmt, DISCREPANCY_TYPES, global);

    const tmaCm = { claim_no: 'Claim No', claim_type: 'Claim Type', causal_part: 'Causal Part', part_desc: 'Part Description', amount: 'Amount' };
    const tmaRows = [
        { 'Claim No': 'TMA1', 'Claim Type': 'TMA', 'Part Amt': '0', 'Labour Amt': '850', 'Causal Part': '', 'Part Description': '', Amount: '850' },
        { 'Claim No': 'TMA2', 'Claim Type': 'TMA', 'Causal Part': '-', 'Part Description': 'LABOUR ONLY', Amount: '500' },
        { 'Claim No': 'TMA_WITH_PART', 'Claim Type': 'TMA', 'Part Amt': '1200', 'Labour Amt': '400', 'Causal Part': '93581T7000', 'Part Description': 'SWITCH', Amount: '1600' },
        { 'Claim No': 'WARRANTY_LABOUR', 'Claim Type': 'WARRANTY', 'Part Amt': '0', 'Labour Amt': '500', 'Causal Part': '', 'Part Description': '', Amount: '500' }
    ];
    assert.strictEqual(isTmaLabourOnlyRow(tmaRows[0], tmaCm), true, 'TMA with Part Amt 0 and Labour Amt > 0 should match');
    assert.strictEqual(isTmaLabourOnlyRow(tmaRows[1], tmaCm), true, 'TMA with empty causal part and LABOUR ONLY desc should match');
    assert.strictEqual(isTmaLabourOnlyRow(tmaRows[2], tmaCm), false, 'TMA with Part Amt > 0 must NOT match');
    assert.strictEqual(isTmaLabourOnlyRow(tmaRows[3], tmaCm), false, 'Non-TMA claim must NOT match');

    const tmaSession = { col_map: tmaCm, audit_data: {} };
    const markedCount = autoMarkTmaLabourClaims(tmaSession, tmaRows, tmaCm);
    assert.strictEqual(markedCount, 2, 'Should auto-mark only the 2 TMA Labour Only claims');
    assert.strictEqual(tmaSession.audit_data['TMA1'].discrepancy_code, '11');
    assert.strictEqual(tmaSession.audit_data['TMA1'].findings[0], 'Labour Only Claim [CLN]');
    assert.strictEqual(tmaSession.audit_data['TMA2'].discrepancy_code, '11');
    assert.strictEqual(tmaSession.audit_data['TMA_WITH_PART'], undefined);
    assert.strictEqual(tmaSession.audit_data['WARRANTY_LABOUR'], undefined);

    console.log('ALL FREIGHT SYNC REGRESSION TESTS PASSED');
}

runTests().catch((err) => {
    console.error('TEST FAILED:', err);
    process.exit(1);
});
