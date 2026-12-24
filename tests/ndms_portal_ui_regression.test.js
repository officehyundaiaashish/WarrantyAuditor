// Run: node tests/ndms_portal_ui_regression.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../modules/ndms_portal/ndms_portal_screens.js');
const portal = fs.readFileSync(path.join(__dirname, '../modules/ndms_portal/ndms_portal.js'), 'utf8');

const row = { roNo: 'RO-1', vinNo: 'VIN-1', partNo: 'P-1', partDesc: 'Filter & seal', partQty: 0, labrCode: 'L-1', labrName: 'Replace filter', dmndName: 'Engine noise', remark: '<test>' };
const list = S.adaptiveTable([{ key: 'partDesc', label: 'Description' }, { key: 'partQty', label: 'Qty', align: 'right' }], [row], {
    rowAttr: (_, i) => `data-row-idx="${i}" tabindex="0"`
});
assert.match(list, /<table class="np-table">/);
assert.match(list, /scope="col"[^>]*>S\. No\./);
assert.match(list, /Filter &amp; seal/);
assert.match(list, /class="r">0<\/td>/);
assert.equal((list.match(/data-row-idx=/g) || []).length, 1);
assert.doesNotMatch(list, /np-mcard/);
assert.match(S.adaptiveTable([], [], { emptyText: 'No data' }), /No data/);
assert.doesNotMatch(portal, /\.np-table-wrap\s*\{[^}]*display:\s*none/);
assert.match(portal, /\.np-table-wrap\s*\{[^}]*overflow-x:\s*auto/);
assert.match(portal, /\.np-table-frame\s*\{[^}]*overflow:\s*hidden/);

const fixture = {
    vehicleInfo: row, roInfo: row, clmInfo: row, frghtInfo: row, pwaInfo: row, aclInfo: row, detail: row,
    labor: [row], parts: [row], demands: [row], deferredJobs: [row], roHistory: [row],
    claims: [row], irnDetail: [row],
    extInfo: { extWrntyNo: 'EW-123', extStartDate: '20260101', extFnshDate: '20270101' },
    selingInfo: { selDlrBkngNo: 'BOOK-123', selDlrPdiNo: 'PDI-123', selHmiInvcNo: 'INV-123' }
};
assert.equal(S.SCREEN_DEFS.length, 8);
for (const def of S.SCREEN_DEFS) {
    const html = def.renderDetail(fixture).bodyHtml;
    assert.match(html, /<table class="np-table">/, def.key);
    assert.match(html, /np-kv-grid/, def.key);
    assert.doesNotMatch(html, /np-mcard/, def.key);
    assert.doesNotThrow(() => def.renderDetail({}), def.key);
    assert.match(S.adaptiveTable(def.columns, [row]), /<table class="np-table">/, def.key);
}
const vehicle = S.getScreen('vehicle_manage').renderDetail(fixture).bodyHtml;
assert.match(vehicle, /<details class="np-sec">\s*<summary class="np-sec-head"><span>Insurance &amp; Leasing Details/);
for (const value of ['Warranty Coverage', 'Certificate &amp; Scheme', 'Booking &amp; Order', 'Vehicle Receipt &amp; Inspection', 'Invoice Details', 'EW-123', 'BOOK-123', 'PDI-123', 'INV-123']) assert.ok(vehicle.includes(value), value);
const history = S.getScreen('repair_order_hist').renderDetail(fixture).bodyHtml;
for (const label of ['Labor', 'Parts', 'Customer Demands']) {
    assert.match(history, new RegExp('<details class="np-sec" open>\\s*<summary class="np-sec-head"><span>' + label + '</span>'));
}
assert.equal((history.match(/<table class="np-table">/g) || []).length, 4);
assert.match(history, /&lt;test&gt;/);
assert.match(history, /<details class="np-sec">\s*<summary class="np-sec-head"><span>Deferred Jobs/);
console.log('NDMS portal UI regression checks passed (8 screens).');
