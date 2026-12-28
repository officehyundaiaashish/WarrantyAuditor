const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const cloudSync = require(path.join(ROOT, 'modules/cloud_sync/cloud_sync.js'));
const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'audit-it.html'), 'utf8');
const fc = fs.readFileSync(path.join(ROOT, 'modules/freight_claims/freight_claims.js'), 'utf8');

// 1. safeDocId handles special chars & reserved Firestore patterns safely
assert.equal(cloudSync.safeDocId('CLM/2026.01 A'), 'CLM%2F2026%2E01_A');
assert.equal(cloudSync.safeDocId('__reserved__'), 'id___reserved__');
assert.ok(cloudSync.safeDocId('X'.repeat(200)).length <= 120);
assert.equal(cloudSync.safeDocId(''), 'unknown');

// 2. diffAuditEntries only emits changed/cleared claims (untouched claims ignored)
const prev = {
    C1: { audited: true, discrepancy_code: '0', findings: ['Clean'] },
    C2: { audited: true, discrepancy_code: '3', findings: ['Missing'] },
    C3: { audited: true, discrepancy_code: '1', findings: ['Sent'] }
};
const next = {
    C1: { audited: true, discrepancy_code: '0', findings: ['Clean'] }, // untouched
    C2: { audited: true, discrepancy_code: '0', findings: ['Clean'] }, // edited
    C4: { audited: true, discrepancy_code: '9', findings: ['Damaged'] } // added
    // C3 cleared
};
const diffs = cloudSync.diffAuditEntries(prev, next, 5000);
assert.equal(diffs.length, 3);
assert.equal(diffs.find(d => d.claimNo === 'C1'), undefined, 'Untouched claim must not be rewritten');
assert.equal(diffs.find(d => d.claimNo === 'C2').cleared, false);
assert.equal(diffs.find(d => d.claimNo === 'C2').entry.discrepancy_code, '0');
assert.equal(diffs.find(d => d.claimNo === 'C3').cleared, true);
assert.equal(diffs.find(d => d.claimNo === 'C4').entry.discrepancy_code, '9');

// 3. mergeEntry enforces newest-timestamp-wins (older offline device never wipes newer work)
const olderRemote = cloudSync.mergeEntry({ discrepancy_code: '0' }, 2000, {
    claimNo: 'C1', cleared: false, entry: { discrepancy_code: '3' }, updatedAtMs: 1000
});
assert.equal(olderRemote.apply, false, 'Older remote edit must NOT overwrite newer local edit');

const newerRemote = cloudSync.mergeEntry({ discrepancy_code: '0' }, 1000, {
    claimNo: 'C1', cleared: false, entry: { discrepancy_code: '4' }, updatedAtMs: 2500
});
assert.equal(newerRemote.apply, true);
assert.equal(newerRemote.entry.discrepancy_code, '4');

const newerClear = cloudSync.mergeEntry({ discrepancy_code: '0' }, 1000, {
    claimNo: 'C1', cleared: true, entry: null, updatedAtMs: 3000
});
assert.equal(newerClear.apply, true);
assert.equal(newerClear.cleared, true);

// 4. Metadata newest-timestamp protection
assert.equal(cloudSync.shouldApplyRemoteMeta(5000, 4000), false);
assert.equal(cloudSync.shouldApplyRemoteMeta(5000, 5000), true);
assert.equal(cloudSync.shouldApplyRemoteMeta(5000, 6000), true);

// 5. Safe chunking under 900 KB Firestore limit
const big = 'A'.repeat(2_000_000);
const chunks = cloudSync.chunkString(big, 750000);
assert.equal(chunks.length, 3);
assert.equal(chunks.join(''), big);
assert.ok(chunks.every(c => c.length <= 750000));

// 6. Firestore rules safety assertions
assert.match(rules, /match \/audits\/\{auditId\}/, 'audits rule block must exist');
assert.match(rules, /areImmutableFieldsUnchanged\(\[\s*'auditId', 'dealerID', 'month', 'col_map',\s*'base_rows_json', 'base_rows_encoding', 'base_row_count',\s*'createdAt', 'createdByUid'/s, 'Uploaded base list must be strictly immutable');
assert.match(rules, /match \/entries\/\{entryId\}/, 'per-claim entries rule block must exist');
assert.match(rules, /match \/auditDeletes\/\{auditId\}/, 'PIN delete tombstone rule block must exist');
assert.match(rules, /match \/ledgers\/\{ledgerId\}/, 'ledgers rule block must exist');
assert.match(rules, /backupDoc == 'ndms_claims_latest'/, 'ndms_claims_latest must stay writable for NDMS Claims module');
assert.match(rules, /match \/config\/\{configId\}/, 'config rules preserved');
assert.match(rules, /match \/auditors\/\{auditorId\}/, 'auditors rules preserved');
assert.match(rules, /match \/sessions\/\{sessionId\}/, 'sessions rules preserved');
assert.match(rules, /match \/loginGuards\/\{userId\}/, 'loginGuards rules preserved');
assert.ok(!rules.includes('isValidBackupDoc('), 'legacy full-overwrite backup v_* write validator must be retired');

// 7. App integration hooks
assert.match(html, /modules\/cloud_sync\/cloud_sync\.js/, 'cloud_sync.js must be loaded in audit-it.html');
assert.match(html, /CloudSyncModule\.onSessionSaved/, 'saveSessionToDB must trigger onSessionSaved');
assert.match(html, /CloudSyncModule\.watchActiveAudit/, 'loadSession must attach live entries listener');
assert.match(html, /CloudSyncModule\.deleteAuditWithPin/, 'deleteSession must sync PIN-verified delete tombstone');
assert.match(html, /CloudSyncModule\.queueLedgerSync\('mrs_ledger'\)/, 'MRS changes must queue ledger sync');
assert.match(html, /CloudSyncModule\.queueLedgerSync\('custom_codes'\)/, 'Custom code changes must queue ledger sync');
assert.match(fc, /CloudSyncModule\.queueLedgerSync\('freight_claims'\)/, 'Freight ledger changes must queue ledger sync');
assert.match(fc, /reloadFromStorage/, 'Freight module must expose reloadFromStorage for live sync updates');
assert.ok(!html.includes('id="header-sync-slot"'), 'Header sync pill removed in Version 3 manual-save mode');
assert.ok(!html.includes('sheet-backup-btn'), 'Removed Backup to Cloud button must not be referenced anywhere (would crash 3-dot menu)');
assert.ok(!html.includes('sheet-restore-btn'), 'Removed Restore Latest button must not be referenced anywhere (would crash 3-dot menu)');
assert.match(html, /function showSaveResultDialog/, 'Custom success/error save dialog must exist');
assert.match(html, /function toFriendlySaveError/, 'Friendly non-technical error translator must exist');
const restoreFn = html.slice(html.indexOf('function restoreDatabase(event)'), html.indexOf('// --- STATE & GLOBAL UTILS ---'));
assert.ok(restoreFn.length > 200 && !restoreFn.includes('localforage.clear()'), 'Local restoreDatabase must merge safely instead of wiping local data');

// 9. Multi-account same-device isolation ("different customer at same table")
assert.equal(cloudSync.resolveLocalOwnerAction('', 'N3235WRTY'), 'claim', 'First upgrade must claim existing local data for current ID');
assert.equal(cloudSync.resolveLocalOwnerAction('N3235WRTY', 'N3235WRTY'), 'same', 'Same ID returning must keep local offline copy');
assert.equal(cloudSync.resolveLocalOwnerAction('N3235WRTY', 'DEALER2'), 'wipe_and_switch', 'Different ID must wipe previous account local copy before pulling own data');
assert.equal(cloudSync.resolveLocalOwnerAction('n3235wrty', 'N3235WRTY'), 'same', 'Owner check must be case-insensitive');
assert.equal(cloudSync.resolveLocalOwnerAction('N3235WRTY', ''), 'ignore', 'Empty dealer ID must be ignored safely');

// 10. Version 3 manual-save mode, dirty counter, exit guard & archive search
assert.equal(cloudSync.MANUAL_SAVE_MODE, true, 'Version 3 manual-save mode must be enabled');
assert.equal(cloudSync.countDirtyEntries({ A: { discrepancy_code: '0' } }, { A: { discrepancy_code: '0' } }), 0);
assert.equal(cloudSync.countDirtyEntries({ A: { discrepancy_code: '0' } }, { A: { discrepancy_code: '3' }, B: { discrepancy_code: '1' } }), 2);
assert.match(html, /id="ws-save-btn"/, 'Workspace must show manual Save Changes button');
assert.match(html, /id="archive-search-input"/, 'Drafts & Previous Audits must have search bar');
assert.match(html, /id="archive-date-from"/, 'Drafts & Previous Audits must have date range filter');
assert.match(html, /showOfflineSaveChoiceDialog/, 'Offline save must offer temporary draft on device');
assert.match(html, /ws-exit-discard/, 'Exit warning must offer Discard with confirmation');
assert.match(html, /ws-exit-temp/, 'Exit warning must offer Save Temporary Draft on Device');
assert.match(html, /fetchFreshAuditSession/, 'Opening an audit must pull fresh verified data when online');

// 11. Zero user-visible "Firebase" labels, compact date ranges, Insights full month names, Sublet/Freight search bars
['Backup to Firebase', 'Connected to Firebase', 'Disconnect Firebase', 'Firebase connection is required'].forEach(label => {
    assert.ok(!html.includes(label), `User-visible text must not mention Firebase: ${label}`);
});
assert.match(html, /function formatFullMonthName/, 'Insights must show clean full month names instead of raw date ranges');
assert.match(html, /toggleKeyboardMode\('archive-search-input'/, 'Archive search must include numpad toggle');
assert.match(html, /function _defaultSixMonthRange/, 'Archive must default to a 6-month date range');
assert.match(html, /function _getAuditDateBounds/, 'Archive date filter must parse both keys and month labels');
assert.match(html, /window\._sessionRamCache/, 'Insights must use a session RAM cache');
assert.ok(!html.includes('if (document.hidden) clearSessionRamCache()'), 'Session RAM cache must stay warm while app is minimized');
assert.match(rules, /exists\(\/databases\/\$\(database\)\/documents\/users\/\$\(userId\)\/auditors\//, 'Server rules must verify auditor profile exists before closing or generating audit number');
assert.match(html, /Internet Required for Reports/, 'Reports Excel/PDF must verify against server before downloading');
assert.match(html, /window\._hideStartupLoader/, 'App must hold loading screen until account verification completes');
assert.match(rules, /'audit_status'/, 'Server rules must validate audit_status lifecycle');
assert.match(rules, /'job_card_no'/, 'Server rules must keep auto-assigned job_card_no immutable');
assert.match(rules, /request\.resource\.data\.get\('audit_status', ''\) != 'reopened'/, 'Server rules must block reopening frozen audits');
assert.match(html, /Internet Required to Reopen/, 'Reopening a closed audit must be recorded on the server first');
assert.match(html, /JC-\$\{_ymJC\}/, 'New audits must auto-assign a unique Job Card number');
const sc = fs.readFileSync(path.join(ROOT, 'modules/sublet_claims/sublet_claims.js'), 'utf8');
assert.match(sc, /id="sc-date-from"/, 'Sublet Claims must have From/To date range');
assert.match(sc, /id="sc-search-apply-btn"/, 'Sublet Claims must have Search button');
assert.match(fc, /id="fc-date-from"/, 'Freight Claims must have From/To date range');
assert.match(fc, /id="fc-search-apply-btn"/, 'Freight Claims must have Search button');
assert.match(html, /id="header-refresh-btn"[^>]*onclick="refreshCurrentScreenLive\(\)"/, 'Header refresh button must call refreshCurrentScreenLive');
assert.match(html, /async function refreshCurrentScreenLive\(\)/, 'Live screen refresh helper must exist');
assert.ok(!html.includes("(_isPwaStandalone() && _isPcDevice()) ? 'flex' : 'none'"), 'Header refresh button must stay visible on both PC and mobile');

// 8. Real encode/decode round-trip test
(async () => {
    const sample = [{ 'Claim No': 'CLM001', Amount: '1250' }, { 'Claim No': 'CLM002', Amount: '4500' }];
    const enc = await cloudSync.encodeBaseRows(sample);
    assert.equal(enc.encoding, 'json');
    assert.equal(enc.count, 2);
    const dec = await cloudSync.decodeBaseRows(enc.data, enc.encoding);
    assert.deepEqual(dec, sample);

    // 12. Lightweight summaries/notif_summary document rules, builder, guard & unclear->clear updates
    assert.equal(cloudSync.NOTIF_SUMMARY_COLLECTION, 'summaries');
    assert.equal(cloudSync.NOTIF_SUMMARY_DOC_ID, 'notif_summary');
    assert.match(rules, /match \/summaries\/\{summaryId\}/, 'summaries rule block must exist');
    assert.match(rules, /summaryId == 'notif_summary'/, 'Only notif_summary doc may be written in summaries');
    assert.match(rules, /function isValidNotifSummary\(/, 'isValidNotifSummary validator must exist');
    assert.match(html, /CloudSyncModule\.syncNotifSummaryFromIndex/, 'Sync Once must populate lightweight notif_summary doc');

    // Corrupt 0-total summary when base_row_count > 0 must be rejected
    assert.equal(
        cloudSync.buildNotifSummaryItem('aud_empty', { month: 'Jan 2026', base_row_count: 50, notif_total: 0 }),
        null,
        'Corrupt 0-total summary must not be written when base_row_count > 0'
    );
    const built = cloudSync.buildNotifSummaryItem('aud_2026_01', {
        month: 'Jan 2026', year: '2026', finalized: true, audit_status: 'closed',
        base_row_count: 100, notif_total: 100, notif_clear: 90, notif_unclear: 6, notif_pending: 4, notif_suspense: 2,
        updatedAtMs: 5000
    });
    assert.ok(built, 'Valid summary item must be built');
    assert.equal(built.notif_clear, 90);
    assert.equal(built.notif_unclear, 6);
    assert.equal(built.notif_pending, 4);
    assert.equal(built.notif_suspense, 2);

    // Test applyRemoteNotifSummary: stub creation + live unclear->clear update + stale update ignored
    const prevWin = global.window;
    try {
        global.window = { dbIndex: {} };
        const changed1 = cloudSync.applyRemoteNotifSummary('DEALER1', {
            items: { aud_2026_01: built }
        });
        assert.equal(changed1, true);
        assert.equal(global.window.dbIndex.aud_2026_01._fromNotifSummaryOnly, true);
        assert.equal(global.window.dbIndex.aud_2026_01.notif_unclear, 6);

        // Simulate claim moving from unclear -> clear (newer timestamp)
        const changed2 = cloudSync.applyRemoteNotifSummary('DEALER1', {
            items: {
                aud_2026_01: Object.assign({}, built, {
                    notif_clear: 92, notif_unclear: 4, updatedAtMs: 6000
                })
            }
        });
        assert.equal(changed2, true);
        assert.equal(global.window.dbIndex.aud_2026_01.notif_clear, 92);
        assert.equal(global.window.dbIndex.aud_2026_01.notif_unclear, 4);

        // Older snapshot must NOT overwrite newer counts
        const changed3 = cloudSync.applyRemoteNotifSummary('DEALER1', {
            items: {
                aud_2026_01: Object.assign({}, built, {
                    notif_clear: 80, notif_unclear: 16, updatedAtMs: 4000
                })
            }
        });
        assert.equal(changed3, false);
        assert.equal(global.window.dbIndex.aud_2026_01.notif_clear, 92);
        assert.equal(global.window.dbIndex.aud_2026_01.notif_unclear, 4);
    } finally {
        global.window = prevWin;
    }

    // Free-plan quota protection: fingerprint ignores timestamps & detects real status changes
    const fp1 = cloudSync.notifSummaryFingerprint(built);
    const fpSame = cloudSync.notifSummaryFingerprint(Object.assign({}, built, { updatedAtMs: 999999 }));
    const fpChanged = cloudSync.notifSummaryFingerprint(Object.assign({}, built, { notif_clear: 91, notif_unclear: 5 }));
    assert.equal(fp1, fpSame, 'Timestamp-only updates must NOT trigger duplicate Firestore writes');
    assert.notEqual(fp1, fpChanged, 'Unclear->Clear change MUST produce a new fingerprint to trigger update');
    const csSrc = fs.readFileSync(path.join(ROOT, 'modules/cloud_sync/cloud_sync.js'), 'utf8');
    assert.match(csSrc, /_notifSummaryRulesBlocked/, 'Circuit breaker must stop retrying on permission-denied');
    assert.match(csSrc, /_lastNotifSummaryPushed/, 'Write-dedup cache must skip unchanged summary writes');

    console.log('ALL CLOUD SYNC REGRESSION TESTS PASSED');
})();
