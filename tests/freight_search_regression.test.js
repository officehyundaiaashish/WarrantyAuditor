/**
 * Regression test for Freight Claims Search remote ledger fetch ({ payload, meta } unwrapping).
 * Run with: node tests/freight_search_regression.test.js
 */
const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

async function runTests() {
    const store = {};
    const elements = {};
    let queueSyncCalls = 0;

    function makeEl(id, tag = 'div') {
        const listeners = {};
        return {
            id,
            tagName: tag.toUpperCase(),
            value: '',
            textContent: '',
            innerHTML: '',
            disabled: false,
            style: {},
            classList: {
                _set: new Set(),
                add(c) { this._set.add(c); },
                remove(c) { this._set.delete(c); },
                toggle(c, f) { if (f === undefined) { if (this._set.has(c)) { this._set.delete(c); return false; } this._set.add(c); return true; } if (f) this._set.add(c); else this._set.delete(c); return f; },
                contains(c) { return this._set.has(c); }
            },
            addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
            async trigger(ev) {
                for (const fn of (listeners[ev] || [])) await fn({ preventDefault() {}, stopPropagation() {} });
                await new Promise(r => setTimeout(r, 20));
            },
            querySelector() { return null; },
            querySelectorAll() { return []; },
            setAttribute() {},
            focus() {}
        };
    }

    const ids = [
        'fc-search-apply-btn', 'fc-date-from', 'fc-date-to', 'fc-search',
        'fc-table-wrap', 'fc-total-badge', 'fc-stats-row', 'fc-export-btn',
        'fc-clear-btn', 'fc-pagination', 'fc-page-indicator', 'fc-prev-btn',
        'fc-next-btn', 'fc-modify-bar', 'fc-modify-label', 'fc-temp-save-btn',
        'fc-resync-btn', 'fc-resync-label'
    ];
    ids.forEach(id => elements[id] = makeEl(id));
    elements['fc-resync-btn'].disabled = true;
    elements['fc-resync-label'].textContent = 'Save Changes';
    elements['screen-freight-claims'] = {
        id: 'screen-freight-claims',
        classList: { contains: () => true },
        set innerHTML(_) {}
    };

    const toasts = [];
    global.window = global;
    global.window.addEventListener = () => {};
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
    global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    global.loadDashboardNotifications = () => {};
    global.showToast = (msg, type) => toasts.push({ msg, type });
    global.CloudSyncModule = {
        fetchRemoteLedgerPayload: async (id) => {
            if (id !== 'freight_claims') return null;
            return {
                payload: {
                    columns: ['Claim No', 'Claim Date', 'Part No', 'Part Description', 'Stage'],
                    claimCol: 'Claim No',
                    partCol: 'Part No',
                    claims: [
                        {
                            _claimKey: 'W260001001',
                            data: {
                                'Claim No': 'W260001001',
                                'Claim Date': '15-05-2026',
                                'Part No': 'P-123',
                                'Part Description': 'INJECTOR',
                                'Stage': 'Finished'
                            }
                        }
                    ],
                    lastUpdated: '2026-12-28T10:00:00Z'
                },
                meta: { updatedAtMs: Date.parse('2026-12-28T10:00:00Z') }
            };
        },
        queueLedgerSync: () => { queueSyncCalls++; }
    };

    delete require.cache[require.resolve(path.join(ROOT, 'modules/freight_claims/freight_claims.js'))];
    const fc = require(path.join(ROOT, 'modules/freight_claims/freight_claims.js'));
    await fc.whenReady();
    fc.init();

    // Search across full year when local cache is empty
    elements['fc-date-from'].value = '2026-01-01';
    elements['fc-date-to'].value = '2026-12-31';
    await elements['fc-search-apply-btn'].trigger('click');

    assert.ok(elements['fc-table-wrap'].innerHTML.includes('W260001001'), 'Search must unwrap { payload, meta } and render remote freight claim');
    assert.strictEqual(toasts.filter(t => /No freight claims found/i.test(t.msg)).length, 0, 'Must not show empty toast when remote ledger has matching claims');
    assert.strictEqual(store.freight_claims_ledger.claims.length, 1, 'Remote freight ledger must be cached to localforage');
    assert.strictEqual(queueSyncCalls, 0, 'Fetching remote data on Search must NOT re-queue a cloud write');
    assert.strictEqual(elements['fc-resync-btn'].disabled, true, 'Save Changes button must stay disabled after Search when no actual changes were made');
    assert.strictEqual(elements['fc-resync-label'].textContent, 'Save Changes', 'Save Changes label must not show a count when no actual changes exist');

    console.log('ALL FREIGHT SEARCH REGRESSION TESTS PASSED');
}

runTests().catch((err) => {
    console.error('TEST FAILED:', err);
    process.exit(1);
});
