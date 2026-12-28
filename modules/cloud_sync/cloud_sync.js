/**
 * Warranty Auditor — Live Per-ID Multi-Device Cloud Sync (Offline-First)
 *
 * Design guarantees:
 * 1. Monthly uploaded audit base list is written ONCE and locked READ-ONLY by Firestore rules.
 * 2. Claim markings are stored individually by Claim ID under /audits/{auditId}/entries/{claimDocId}.
 *    Different claims edited on different devices NEVER overwrite each other.
 *    Same claim edited on two devices keeps the newest timestamp (no silent wipes).
 * 3. Works 100% offline: changes save locally first, enter a persistent sync queue,
 *    and quietly sync the moment internet comes back.
 * 4. Audits are NEVER deleted silently by sync — deletion only happens when the user
 *    explicitly confirms and verifies their PIN, writing a tombstone to /auditDeletes.
 * 5. Existing local audits, Freight Claims, MRS Ledger, and Custom Codes auto-migrate
 *    safely (create-only for base lists) when signed in online.
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.CloudSyncModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const QUEUE_KEY = 'cloud_sync_queue_v1';
    const META_KEY = 'cloud_sync_meta_v1';
    const TEMP_DRAFTS_KEY = 'cloud_sync_temp_drafts_v1';
    const DEVICE_KEY = 'cloud_sync_device_id';
    const OWNER_KEY = 'cloud_sync_local_owner_id';
    const MAX_RAW_BASE_BYTES = 750000;
    const CHUNK_SIZE = 750000;
    // Version 3: workspace claim markings stay temporary in memory until user taps Save Changes
    const MANUAL_SAVE_MODE = true;

    let started = false;
    let activeDealerId = '';
    let activeAuditListenerKey = '';
    let unsubs = [];
    let activeEntriesUnsub = null;
    let flushing = false;
    let retryTimer = null;
    let syncState = 'idle'; // 'idle' | 'syncing' | 'synced' | 'offline' | 'error'
    let syncMessage = '';
    let applyingRemote = false;

    // In-memory state mirror
    let metaCache = {
        audits: {},       // auditId -> { entriesSnap: {claimNo: {hash, updatedAtMs}}, metaUpdatedAtMs: number, uploaded: bool }
        ledgers: {},      // ledgerId -> { updatedAtMs: number, hash: string }
        tombstones: {}    // auditId -> deletedAtMs
    };
    let queueCache = [];

    // ── Pure Helpers (also unit-tested directly) ────────────────────────────

    function getDeviceId() {
        try {
            let id = localStorage.getItem(DEVICE_KEY);
            if (!id) {
                id = 'DEV-' + Math.random().toString(36).slice(2, 10).toUpperCase();
                localStorage.setItem(DEVICE_KEY, id);
            }
            return id;
        } catch (_) {
            return 'DEV-LOCAL';
        }
    }

    function safeDocId(raw) {
        const str = String(raw || '').trim();
        if (!str) return 'unknown';
        // Reversible safe Firestore document ID (no slashes, max 120 chars)
        let out = str
            .replace(/%/g, '%25')
            .replace(/\//g, '%2F')
            .replace(/\./g, '%2E')
            .replace(/\s+/g, '_')
            .replace(/[^a-zA-Z0-9_%-]/g, '_');
        if (out === '__' || /^__.*__$/.test(out)) out = 'id_' + out;
        return out.slice(0, 120);
    }

    function stableStringify(val) {
        if (val === null || val === undefined) return 'null';
        if (typeof val !== 'object') return JSON.stringify(val);
        if (Array.isArray(val)) return '[' + val.map(stableStringify).join(',') + ']';
        const keys = Object.keys(val).sort();
        return '{' + keys.map(k => JSON.stringify(k) + ':' + stableStringify(val[k])).join(',') + '}';
    }

    function simpleHash(str) {
        const s = String(str || '');
        let h = 2166136261;
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(16);
    }

    function diffAuditEntries(prevAuditData, nextAuditData, nowMs) {
        const prev = (prevAuditData && typeof prevAuditData === 'object') ? prevAuditData : {};
        const next = (nextAuditData && typeof nextAuditData === 'object') ? nextAuditData : {};
        const ts = nowMs || Date.now();
        const changes = [];
        const allKeys = new Set([...Object.keys(prev), ...Object.keys(next)]);
        allKeys.forEach(claimNo => {
            const p = prev[claimNo];
            const n = next[claimNo];
            const pStr = p ? stableStringify(p) : '';
            const nStr = n ? stableStringify(n) : '';
            if (pStr === nStr) return;
            if (!n) {
                changes.push({
                    claimNo,
                    cleared: true,
                    entry: null,
                    updatedAtMs: ts,
                    updatedAt: new Date(ts).toISOString()
                });
            } else {
                const entryTs = ts;
                changes.push({
                    claimNo,
                    cleared: false,
                    entry: JSON.parse(JSON.stringify(n)),
                    updatedAtMs: entryTs,
                    updatedAt: new Date(entryTs).toISOString()
                });
            }
        });
        return changes;
    }

    function mergeEntry(localEntry, localTs, remoteDoc) {
        if (!remoteDoc || typeof remoteDoc !== 'object') return { apply: false };
        const remoteTs = Number(remoteDoc.updatedAtMs || 0);
        const curTs = Number(localTs || 0);
        if (remoteTs < curTs) {
            return { apply: false, reason: 'local_newer' };
        }
        if (remoteDoc.cleared === true) {
            return { apply: true, cleared: true, entry: null, updatedAtMs: remoteTs };
        }
        if (remoteDoc.entry && typeof remoteDoc.entry === 'object') {
            return { apply: true, cleared: false, entry: remoteDoc.entry, updatedAtMs: remoteTs };
        }
        return { apply: false };
    }

    function shouldApplyRemoteMeta(localTs, remoteTs) {
        return Number(remoteTs || 0) >= Number(localTs || 0);
    }

    function chunkString(str, size) {
        const s = String(str || '');
        const max = size || CHUNK_SIZE;
        if (!s) return [];
        const out = [];
        for (let i = 0; i < s.length; i += max) {
            out.push(s.slice(i, i + max));
        }
        return out;
    }

    async function gzipToBase64(text) {
        if (typeof CompressionStream === 'undefined') return null;
        const cs = new CompressionStream('gzip');
        const writer = cs.writable.getWriter();
        writer.write(new TextEncoder().encode(text));
        writer.close();
        const ab = await new Response(cs.readable).arrayBuffer();
        const bytes = new Uint8Array(ab);
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
            bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        }
        return btoa(bin);
    }

    async function gunzipFromBase64(b64) {
        if (typeof DecompressionStream === 'undefined') {
            throw new Error('This browser cannot decompress gzip sync data.');
        }
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const ds = new DecompressionStream('gzip');
        const writer = ds.writable.getWriter();
        writer.write(bytes);
        writer.close();
        const ab = await new Response(ds.readable).arrayBuffer();
        return new TextDecoder().decode(ab);
    }

    async function encodeBaseRows(rows) {
        const arr = Array.isArray(rows) ? rows : [];
        const json = JSON.stringify(arr);
        if (json.length <= MAX_RAW_BASE_BYTES) {
            return { data: json, encoding: 'json', count: arr.length };
        }
        const gz = await gzipToBase64(json);
        if (gz && gz.length <= 890000) {
            return { data: gz, encoding: 'gzip-b64', count: arr.length };
        }
        throw new Error('Audit list is too large for a single read-only document.');
    }

    async function decodeBaseRows(data, encoding) {
        if (!data) return [];
        const txt = encoding === 'gzip-b64' ? await gunzipFromBase64(data) : data;
        const parsed = JSON.parse(txt);
        return Array.isArray(parsed) ? parsed : [];
    }

    const NOTIF_SUMMARY_KEYS = ['notif_total', 'notif_clear', 'notif_unclear', 'notif_pending', 'notif_suspense'];
    const NOTIF_SUMMARY_COLLECTION = 'summaries';
    const NOTIF_SUMMARY_DOC_ID = 'notif_summary';
    let _notifRefreshTimer = null;
    function scheduleNotifRefresh() {
        if (_notifRefreshTimer) clearTimeout(_notifRefreshTimer);
        _notifRefreshTimer = setTimeout(() => {
            _notifRefreshTimer = null;
            if (typeof window !== 'undefined' && typeof window.loadDashboardNotifications === 'function') {
                try { window.loadDashboardNotifications(); } catch (_) {}
            }
        }, 120);
    }

    function buildNotifSummaryItem(auditId, sourceMeta) {
        if (!auditId || !sourceMeta || typeof sourceMeta !== 'object') return null;
        const totalRaw = sourceMeta.notif_total;
        const hasTotal = totalRaw !== undefined && totalRaw !== null && Number.isFinite(Number(totalRaw));
        const expectedRows = Math.max(0, Math.floor(Number(sourceMeta.base_row_count || 0)));
        const total = hasTotal ? Math.max(0, Math.floor(Number(totalRaw))) : -1;
        // Guard against corrupt 0-total summary from an unloaded stub when base_row_count > 0
        if (hasTotal && total === 0 && expectedRows > 0) return null;
        const revRaw = sourceMeta.revision_number !== undefined
            ? Number(sourceMeta.revision_number)
            : (String(auditId).includes('_rev_') ? parseInt(String(auditId).split('_rev_')[1].split('_')[0], 10) : 1);
        const item = {
            month: String(sourceMeta.month || auditId).slice(0, 160),
            year: String(sourceMeta.year || '').slice(0, 24),
            root_key: String(sourceMeta.root_key || (String(auditId).includes('_rev_') ? String(auditId).split('_rev_')[0] : auditId)).slice(0, 160),
            revision_number: Math.max(1, Math.floor(Number.isFinite(revRaw) && revRaw >= 1 ? revRaw : 1)),
            finalized: !!sourceMeta.finalized,
            audit_status: String(sourceMeta.audit_status || (sourceMeta.audit_number ? 'generated' : (sourceMeta.finalized ? 'closed' : 'open'))).slice(0, 24),
            base_row_count: expectedRows,
            updatedAtMs: Math.max(1, Math.floor(Number(sourceMeta.updatedAtMs || sourceMeta._remoteUpdatedAtMs || Date.now())))
        };
        if (hasTotal && total >= 0) {
            item.notif_total = total;
            item.notif_clear = Math.max(0, Math.floor(Number(sourceMeta.notif_clear || 0)));
            item.notif_unclear = Math.max(0, Math.floor(Number(sourceMeta.notif_unclear || 0)));
            item.notif_pending = Math.max(0, Math.floor(Number(sourceMeta.notif_pending || 0)));
            item.notif_suspense = Math.max(0, Math.floor(Number(sourceMeta.notif_suspense || 0)));
        }
        return item;
    }

    const _lastNotifSummaryPushed = Object.create(null);
    let _notifSummaryRulesBlocked = false;

    function notifSummaryFingerprint(item) {
        if (!item || typeof item !== 'object') return '';
        return JSON.stringify([
            item.month || '',
            item.year || '',
            item.root_key || '',
            item.revision_number || 1,
            !!item.finalized,
            item.audit_status || '',
            item.base_row_count || 0,
            item.notif_total === undefined ? null : item.notif_total,
            item.notif_clear === undefined ? null : item.notif_clear,
            item.notif_unclear === undefined ? null : item.notif_unclear,
            item.notif_pending === undefined ? null : item.notif_pending,
            item.notif_suspense === undefined ? null : item.notif_suspense
        ]);
    }

    function _notifSummaryCacheKey(dealerId, auditId) {
        return String(dealerId || '') + '|' + String(auditId || '');
    }

    function _isPermissionDeniedError(err) {
        return String((err && err.code) || '').toLowerCase() === 'permission-denied';
    }

    async function upsertNotifSummaryItem(dealerId, auditId, sourceMeta) {
        if (_notifSummaryRulesBlocked) return false;
        if (!isFbReady() || !dealerId || !auditId || !isOwnerMatched(dealerId)) return false;
        if (metaCache.tombstones[auditId]) return false;
        if (typeof window._fbSetDoc !== 'function' || typeof window._fbDoc !== 'function') return false;
        const item = buildNotifSummaryItem(auditId, sourceMeta);
        if (!item) return false;
        // Skip Firestore write if nothing in this audit's summary actually changed (saves free-plan writes)
        const ck = _notifSummaryCacheKey(dealerId, auditId);
        const fp = notifSummaryFingerprint(item);
        if (_lastNotifSummaryPushed[ck] === fp) return false;
        const nowMs = Math.max(Date.now(), item.updatedAtMs);
        try {
            const ref = window._fbDoc(window._fbDb, 'users', dealerId, NOTIF_SUMMARY_COLLECTION, NOTIF_SUMMARY_DOC_ID);
            await window._fbSetDoc(ref, {
                version: 1,
                dealerID: dealerId,
                items: { [auditId]: item },
                updatedAt: new Date(nowMs).toISOString(),
                updatedAtMs: nowMs,
                updatedByDevice: getDeviceId()
            }, { merge: true });
            _lastNotifSummaryPushed[ck] = fp;
            return true;
        } catch (err) {
            if (_isPermissionDeniedError(err)) _notifSummaryRulesBlocked = true;
            throw err;
        }
    }

    async function removeNotifSummaryItem(dealerId, auditId) {
        if (_notifSummaryRulesBlocked) return false;
        if (!isFbReady() || !dealerId || !auditId || !isOwnerMatched(dealerId)) return false;
        if (typeof window._fbUpdateDoc !== 'function' || typeof window._fbDeleteField !== 'function' || typeof window._fbDoc !== 'function') return false;
        // Skip dot-notation field delete if auditId itself contains '.' to avoid nested path errors
        if (String(auditId).includes('.')) return false;
        const ck = _notifSummaryCacheKey(dealerId, auditId);
        const nowMs = Date.now();
        try {
            const ref = window._fbDoc(window._fbDb, 'users', dealerId, NOTIF_SUMMARY_COLLECTION, NOTIF_SUMMARY_DOC_ID);
            await window._fbUpdateDoc(ref, {
                ['items.' + auditId]: window._fbDeleteField(),
                updatedAt: new Date(nowMs).toISOString(),
                updatedAtMs: nowMs,
                updatedByDevice: getDeviceId()
            });
            delete _lastNotifSummaryPushed[ck];
            return true;
        } catch (err) {
            if (_isPermissionDeniedError(err)) _notifSummaryRulesBlocked = true;
            throw err;
        }
    }

    async function syncNotifSummaryFromIndex(indexObj) {
        const dealerId = getDealerId();
        if (!isFbReady() || !dealerId || !isOwnerMatched(dealerId)) return { ok: false, count: 0 };
        if (typeof window._fbSetDoc !== 'function' || typeof window._fbDoc !== 'function') return { ok: false, count: 0 };
        // Explicit user-triggered Sync Once retries even if rules were previously unpublished
        _notifSummaryRulesBlocked = false;
        const src = indexObj || window.dbIndex || {};
        const items = {};
        const newFps = {};
        let count = 0;
        Object.keys(src).forEach(auditId => {
            if (!auditId || metaCache.tombstones[auditId]) return;
            const built = buildNotifSummaryItem(auditId, src[auditId]);
            if (!built) return;
            const ck = _notifSummaryCacheKey(dealerId, auditId);
            const fp = notifSummaryFingerprint(built);
            // Only send audits whose summary is new or changed (0 wasted writes)
            if (_lastNotifSummaryPushed[ck] === fp) return;
            items[auditId] = built;
            newFps[ck] = fp;
            count++;
        });
        if (count === 0) return { ok: true, count: 0, skipped: true };
        const nowMs = Date.now();
        try {
            const ref = window._fbDoc(window._fbDb, 'users', dealerId, NOTIF_SUMMARY_COLLECTION, NOTIF_SUMMARY_DOC_ID);
            await window._fbSetDoc(ref, {
                version: 1,
                dealerID: dealerId,
                items,
                updatedAt: new Date(nowMs).toISOString(),
                updatedAtMs: nowMs,
                updatedByDevice: getDeviceId()
            }, { merge: true });
            Object.keys(newFps).forEach(ck => { _lastNotifSummaryPushed[ck] = newFps[ck]; });
            return { ok: true, count };
        } catch (err) {
            if (_isPermissionDeniedError(err)) _notifSummaryRulesBlocked = true;
            console.warn('[CloudSync] Notif summary bulk sync warning:', err);
            return { ok: false, count: 0, error: err };
        }
    }

    function applyRemoteNotifSummary(dealerId, summaryData) {
        if (!summaryData || typeof summaryData !== 'object') return false;
        const items = summaryData.items;
        if (!items || typeof items !== 'object') return false;
        window.dbIndex = window.dbIndex || {};
        let changed = false;
        Object.keys(items).forEach(auditId => {
            if (!auditId || metaCache.tombstones[auditId]) return;
            const it = items[auditId];
            if (!it || typeof it !== 'object') return;
            const expectedRows = Math.max(0, Math.floor(Number(it.base_row_count || 0)));
            const hasTotal = it.notif_total !== undefined && it.notif_total !== null && Number.isFinite(Number(it.notif_total));
            const total = hasTotal ? Math.max(0, Math.floor(Number(it.notif_total))) : -1;
            const validSummary = hasTotal && !(total === 0 && expectedRows > 0);
            const itemTs = Math.max(0, Math.floor(Number(it.updatedAtMs || 0)));
            // Record server state so this device skips redundant writes when values match
            if (dealerId && validSummary) {
                const _builtRemote = buildNotifSummaryItem(auditId, it);
                if (_builtRemote) {
                    _lastNotifSummaryPushed[_notifSummaryCacheKey(dealerId, auditId)] = notifSummaryFingerprint(_builtRemote);
                }
            }
            const existing = window.dbIndex[auditId];
            if (!existing) {
                const stub = {
                    month: it.month || auditId,
                    year: it.year || '',
                    root_key: it.root_key || (String(auditId).includes('_rev_') ? String(auditId).split('_rev_')[0] : auditId),
                    revision_number: Math.max(1, Math.floor(Number(it.revision_number || 1) || 1)),
                    finalized: !!it.finalized,
                    audit_status: it.audit_status || (it.finalized ? 'closed' : 'open'),
                    base_row_count: expectedRows,
                    _remoteUpdatedAtMs: itemTs,
                    _fromNotifSummaryOnly: true
                };
                if (validSummary) {
                    NOTIF_SUMMARY_KEYS.forEach(k => {
                        const n = Number(it[k]);
                        if (it[k] !== undefined && it[k] !== null && Number.isFinite(n) && n >= 0) {
                            stub[k] = Math.floor(n);
                        }
                    });
                }
                window.dbIndex[auditId] = stub;
                changed = true;
            } else {
                const curTs = Math.max(0, Math.floor(Number(existing._remoteUpdatedAtMs || 0)));
                const curTotalRaw = existing.notif_total;
                const curHasValid = curTotalRaw !== undefined && curTotalRaw !== null && Number.isFinite(Number(curTotalRaw))
                    && !(Math.floor(Number(curTotalRaw)) === 0 && Math.max(0, Math.floor(Number(existing.base_row_count || expectedRows))) > 0);
                if (validSummary && (itemTs >= curTs || !curHasValid)) {
                    NOTIF_SUMMARY_KEYS.forEach(k => {
                        const n = Number(it[k]);
                        if (it[k] !== undefined && it[k] !== null && Number.isFinite(n) && n >= 0) {
                            const val = Math.floor(n);
                            if (existing[k] !== val) {
                                existing[k] = val;
                                changed = true;
                            }
                        }
                    });
                }
                if (itemTs > curTs) {
                    if (it.finalized !== undefined && existing.finalized !== !!it.finalized) {
                        existing.finalized = !!it.finalized;
                        changed = true;
                    }
                    if (it.audit_status && existing.audit_status !== it.audit_status) {
                        existing.audit_status = it.audit_status;
                        changed = true;
                    }
                    existing._remoteUpdatedAtMs = itemTs;
                }
            }
        });
        if (changed) {
            scheduleNotifRefresh();
        }
        return changed;
    }

    function _isCleanFindingsFallback(findings) {
        if (typeof window.isClaimClean === 'function') return window.isClaimClean(findings);
        if (!findings || findings.length === 0) return true;
        const first = String(findings[0] || '');
        return first.includes('None Found') || first.includes('Sent HMIL Suspense') || first.includes('[CLN]');
    }

    function _isSuspenseUrgentFallback(entry) {
        if (typeof window.isSuspenseUrgentEntry === 'function') return window.isSuspenseUrgentEntry(entry);
        if (!entry || !entry.audited) return false;
        return entry.suspense_sent === 'no' || (entry.suspense_pending === true && entry.suspense_sent !== 'done');
    }

    function computeAuditNotifSummary(sessionData) {
        if (!sessionData || sessionData._entriesLoaded === false) return null;
        const rows = Array.isArray(sessionData.filtered_data) ? sessionData.filtered_data : [];
        const ad = sessionData.audit_data && typeof sessionData.audit_data === 'object' ? sessionData.audit_data : {};
        const claimKey = (sessionData.col_map && sessionData.col_map.claim_no) || '';
        let audited = 0, clear = 0, suspense = 0;
        for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const cn = claimKey && row ? row[claimKey] : '';
            const entry = cn !== undefined && cn !== '' ? ad[cn] : null;
            if (entry && entry.audited) {
                audited++;
                if (_isCleanFindingsFallback(entry.findings)) clear++;
                if (_isSuspenseUrgentFallback(entry)) suspense++;
            }
        }
        const total = rows.length;
        return {
            notif_total: total,
            notif_clear: clear,
            notif_unclear: Math.max(0, audited - clear),
            notif_pending: Math.max(0, total - audited),
            notif_suspense: suspense
        };
    }

    function pickMutableMeta(sessionData, auditId, nowMs) {
        const out = {
            finalized: !!sessionData.finalized,
            last_saved: String(sessionData.last_saved || new Date(nowMs).toLocaleString()).slice(0, 80),
            updatedAt: new Date(nowMs).toISOString(),
            updatedAtMs: nowMs,
            updatedByDevice: getDeviceId()
        };
        const optMaxLen = {
            year: 24,
            root_key: 160,
            audit_remark: 1000,
            audit_status: 24,
            status_updated_at: 64,
            reopened_at: 64,
            closed_at: 64,
            job_card_no: 80,
            auditor_id: 100,
            auditor_name: 100,
            auditor_dealer_code: 60,
            auditor_designation: 80,
            auditor_phone: 40,
            auditor_email: 140,
            auditor_dob: 30,
            auditor_marital_status: 40,
            audit_number: 120
        };
        Object.keys(optMaxLen).forEach(k => {
            if (sessionData[k] !== undefined && sessionData[k] !== null && String(sessionData[k]) !== '') {
                out[k] = String(sessionData[k]).slice(0, optMaxLen[k]);
            }
        });
        const rev = Number(sessionData.revision_number || 0);
        if (rev >= 1) out.revision_number = Math.floor(rev);
        const cancelCount = Number(sessionData.audit_cancel_count || 0);
        if (cancelCount >= 0) out.audit_cancel_count = Math.floor(cancelCount);
        if (Array.isArray(sessionData.audit_cancel_history)) {
            out.audit_cancel_history = sessionData.audit_cancel_history.slice(0, 100);
        }
        const summary = computeAuditNotifSummary(sessionData);
        if (summary) {
            NOTIF_SUMMARY_KEYS.forEach(k => { out[k] = summary[k]; });
        } else {
            NOTIF_SUMMARY_KEYS.forEach(k => {
                const n = Number(sessionData[k]);
                if (sessionData[k] !== undefined && sessionData[k] !== null && Number.isFinite(n) && n >= 0) {
                    out[k] = Math.floor(n);
                }
            });
        }
        if (!out.root_key) {
            out.root_key = auditId.includes('_rev_') ? auditId.split('_rev_')[0] : auditId;
        }
        return out;
    }

    function sanitizeColMap(cm) {
        const out = {};
        if (!cm || typeof cm !== 'object') return out;
        Object.keys(cm).slice(0, 40).forEach(k => {
            const v = cm[k];
            if (v !== undefined && v !== null) out[k] = v;
        });
        return out;
    }

    // ── Firebase Context Helpers ────────────────────────────────────────────

    function getDealerId() {
        try {
            if (window._fbUser && window._fbUser.email) {
                return window._fbUser.email.split('@')[0].toUpperCase();
            }
        } catch (_) {}
        return '';
    }

    function isFbReady() {
        return !!(
            typeof window !== 'undefined' &&
            window._fbUser && window._fbDb && window._fbDoc &&
            window._fbSetDoc && window._fbGetDoc && window._fbCollection &&
            window._fbGetDocs && window._fbUpdateDoc && window._fbDeleteDoc &&
            window._fbOnSnapshot && getDealerId()
        );
    }

    function hasLocalforage() {
        return typeof window !== 'undefined' && window.localforage;
    }

    // ── Persistence for Queue & Sync Meta ───────────────────────────────────

    async function loadInternalState() {
        if (!hasLocalforage()) return;
        try {
            const m = await window.localforage.getItem(META_KEY);
            if (m && typeof m === 'object') {
                metaCache = {
                    audits: m.audits || {},
                    ledgers: m.ledgers || {},
                    tombstones: m.tombstones || {}
                };
            }
        } catch (_) {}
        try {
            const q = await window.localforage.getItem(QUEUE_KEY);
            if (Array.isArray(q)) queueCache = q;
        } catch (_) {}
    }

    async function saveMeta() {
        if (!hasLocalforage()) return;
        try { await window.localforage.setItem(META_KEY, metaCache); } catch (_) {}
    }

    async function saveQueue() {
        if (!hasLocalforage()) return;
        try { await window.localforage.setItem(QUEUE_KEY, queueCache); } catch (_) {}
    }

    function enqueueJob(job) {
        // Deduplicate identical pending jobs so offline edits stay compact
        if (job.type === 'entry') {
            queueCache = queueCache.filter(j => !(j.type === 'entry' && j.auditId === job.auditId && j.claimNo === job.claimNo));
        } else if (job.type === 'audit_meta') {
            queueCache = queueCache.filter(j => !(j.type === 'audit_meta' && j.auditId === job.auditId));
        } else if (job.type === 'ledger') {
            queueCache = queueCache.filter(j => !(j.type === 'ledger' && j.ledgerId === job.ledgerId));
        } else if (job.type === 'audit_create') {
            queueCache = queueCache.filter(j => !(j.type === 'audit_create' && j.auditId === job.auditId));
        }
        queueCache.push(job);
        saveQueue();
        updateStatusBadge(navigator.onLine ? 'syncing' : 'offline');
        if (navigator.onLine && isFbReady()) {
            scheduleFlush(250);
        } else {
            scheduleFlush(5000);
        }
    }

    function scheduleFlush(delayMs) {
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = setTimeout(() => {
            retryTimer = null;
            flushQueue();
        }, delayMs);
    }

    // ── Status Pill UI (Subtle, Light & Dark Safe) ──────────────────────────

    function injectStatusStyles() {
        if (typeof document === 'undefined' || document.getElementById('cs-sync-styles')) return;
        const st = document.createElement('style');
        st.id = 'cs-sync-styles';
        st.textContent = `
        #cs-sync-pill {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            height: 28px;
            padding: 0 9px;
            border-radius: 999px;
            font-size: 0.67rem;
            font-weight: 700;
            line-height: 1;
            border: 1px solid var(--border, #dadce0);
            background: var(--surface, #ffffff);
            color: var(--text-muted, #5f6368);
            cursor: pointer;
            white-space: nowrap;
            transition: all 0.18s ease;
            user-select: none;
            -webkit-user-select: none;
            flex-shrink: 0;
        }
        #cs-sync-pill:hover {
            border-color: var(--primary, #1a73e8);
            color: var(--text-main, #1f1f1f);
        }
        #cs-sync-pill .cs-dot {
            width: 7px;
            height: 7px;
            border-radius: 50%;
            background: #94a3b8;
            flex-shrink: 0;
        }
        #cs-sync-pill[data-state="synced"] .cs-dot { background: #10b981; }
        #cs-sync-pill[data-state="synced"] { color: #059669; border-color: rgba(16,185,129,0.35); }
        [data-theme="dark"] #cs-sync-pill[data-state="synced"] { color: #34d399; }
        #cs-sync-pill[data-state="syncing"] .cs-dot {
            background: var(--primary, #1a73e8);
            animation: csPulse 1s ease-in-out infinite;
        }
        #cs-sync-pill[data-state="syncing"] { color: var(--primary, #1a73e8); border-color: color-mix(in srgb, var(--primary, #1a73e8) 38%, transparent); }
        #cs-sync-pill[data-state="offline"] .cs-dot { background: #f59e0b; }
        #cs-sync-pill[data-state="offline"] { color: #d97706; border-color: rgba(245,158,11,0.38); }
        #cs-sync-pill[data-state="error"] .cs-dot { background: #ef4444; }
        #cs-sync-pill[data-state="error"] { color: #dc2626; border-color: rgba(239,68,68,0.38); }
        @keyframes csPulse {
            0%, 100% { transform: scale(1); opacity: 1; }
            50% { transform: scale(1.4); opacity: 0.5; }
        }
        @media (max-width: 480px) {
            #cs-sync-pill { height: 26px; padding: 0 7px; font-size: 0.62rem; gap: 4px; }
        }
        `;
        document.head.appendChild(st);
    }

    function ensureStatusPill() {
        // Status pill intentionally disabled in Version 3 manual-save mode.
        const existing = (typeof document !== 'undefined') ? document.getElementById('cs-sync-pill') : null;
        if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
        return null;
    }

    function updateStatusBadge(state, label) {
        syncState = state;
        const textMap = {
            idle: 'Live',
            syncing: queueCache.length > 0 ? `Syncing ${queueCache.length}` : 'Syncing…',
            synced: 'Synced',
            offline: queueCache.length > 0 ? `Pending ${queueCache.length}` : 'Offline',
            error: 'Retry'
        };
        syncMessage = label || textMap[state] || 'Live Sync';
        if (typeof document === 'undefined') return;
        const pill = ensureStatusPill();
        if (!pill) return;
        pill.setAttribute('data-state', state);
        const lbl = pill.querySelector('.cs-lbl');
        if (lbl) lbl.textContent = syncMessage;
    }

    function resolveLocalOwnerAction(storedOwner, currentDealerId) {
        const stored = String(storedOwner || '').trim().toUpperCase();
        const cur = String(currentDealerId || '').trim().toUpperCase();
        if (!cur) return 'ignore';
        if (!stored) return 'claim';
        if (stored === cur) return 'same';
        return 'wipe_and_switch';
    }

    function getLocalOwnerId() {
        try { return String(localStorage.getItem(OWNER_KEY) || '').trim().toUpperCase(); }
        catch (_) { return ''; }
    }

    function setLocalOwnerId(dealerId) {
        try { localStorage.setItem(OWNER_KEY, String(dealerId || '').trim().toUpperCase()); }
        catch (_) {}
    }

    function isOwnerMatched(dealerId) {
        const cur = String(dealerId || '').trim().toUpperCase();
        const owner = getLocalOwnerId();
        return !!cur && !!owner && owner === cur;
    }

    function getPendingCount() {
        return Array.isArray(queueCache) ? queueCache.length : 0;
    }

    async function clearLocalWorkspaceForAccountSwitch(newDealerId) {
        stopListeners();
        queueCache = [];
        metaCache = { audits: {}, ledgers: {}, tombstones: {} };
        if (hasLocalforage()) {
            try { await window.localforage.clear(); } catch (_) {}
        }
        try {
            localStorage.removeItem('freight_claims_ledger');
            localStorage.removeItem('auditor_custom_codes');
            localStorage.removeItem('ndms_wc_store_v1');
            localStorage.removeItem('gdrive_last_sync');
            localStorage.removeItem('gist_last_sync');
            localStorage.removeItem('gist_last_sync_iso');
        } catch (_) {}
        try {
            window.dbIndex = {};
            window.currentData = [];
            window.currentAuditData = {};
            window.currentSessionKey = null;
        } catch (_) {}
        if (window.FreightClaimsModule && typeof window.FreightClaimsModule.reloadFromStorage === 'function') {
            try { await window.FreightClaimsModule.reloadFromStorage(); } catch (_) {}
        }
        setLocalOwnerId(newDealerId);
        await saveMeta();
        await saveQueue();
    }

    async function wipeDeviceBusinessData() {
        stopListeners();
        started = false;
        activeDealerId = '';
        queueCache = [];
        metaCache = { audits: {}, ledgers: {}, tombstones: {} };
        try { _inFlightAuditFetches.clear(); } catch (_) {}
        if (hasLocalforage()) {
            try {
                const keys = await window.localforage.keys();
                for (let i = 0; i < keys.length; i++) {
                    const k = String(keys[i] || '');
                    // Remove all business/account data on logout (audits, index, ledgers, profiles, cloud sync state)
                    if (
                        k === 'db_index'
                        || k.startsWith('audit_')
                        || k.startsWith('auditor_profiles_')
                        || k === 'freight_claims_ledger'
                        || k === 'freight_claims_temp_draft'
                        || k === 'sublet_claims_ledger'
                        || k === 'mrs_ledger'
                        || k === 'mrs_is_locked'
                        || k === 'ndms_wc_store_v1'
                        || k === META_KEY
                        || k === QUEUE_KEY
                        || k === TEMP_DRAFTS_KEY
                    ) {
                        await window.localforage.removeItem(k);
                    }
                }
            } catch (_) {}
        }
        try {
            localStorage.removeItem('freight_claims_ledger');
            localStorage.removeItem('freight_claims_temp_draft');
            localStorage.removeItem('ndms_wc_store_v1');
            localStorage.removeItem('mrs_ledger_fallback');
            localStorage.removeItem('auditor_custom_codes');
            localStorage.removeItem(OWNER_KEY);
            localStorage.removeItem('gdrive_last_sync');
            localStorage.removeItem('gist_last_sync');
            localStorage.removeItem('gist_last_sync_iso');
        } catch (_) {}
        try {
            window.dbIndex = {};
            window.currentData = [];
            window.currentAuditData = {};
            window.currentSessionKey = null;
            window._auditorProfilesCache = [];
            window._auditorProfilesLoadedDealerId = null;
            window._auditorVerifiedInSession = null;
            window._userProfileLoadedUid = null;
            window._adminAudReqCache = null;
            window._adminUserAuditorsCache = {};
            if (window._sessionRamCache) {
                window._sessionRamCache = { audits: {}, lastDashKey: '', archive: { prev: null, draft: null } };
            }
        } catch (_) {}
        if (window.FreightClaimsModule && typeof window.FreightClaimsModule.reloadFromStorage === 'function') {
            try { await window.FreightClaimsModule.reloadFromStorage(); } catch (_) {}
        }
    }

    // ── Cloud Write Operations ──────────────────────────────────────────────

    async function writeAuditBaseCreateOnly(dealerId, auditId) {
        if (!isOwnerMatched(dealerId)) return true;
        const session = await window.localforage.getItem(auditId);
        if (!session) return true; // nothing local to upload

        // Respect intentional PIN-delete tombstone — never resurrect a deleted audit
        if (metaCache.tombstones[auditId]) return true;

        // Avoid a redundant getDoc header read on every save when the base doc is already verified on server
        if (metaCache.audits[auditId] && metaCache.audits[auditId].uploaded === true && session._syncedUpdatedAtMs > 0) {
            return true;
        }

        const ref = window._fbDoc(window._fbDb, 'users', dealerId, 'audits', auditId);
        const existing = await window._fbGetDoc(ref);
        if (existing.exists()) {
            // Base list already safely locked in cloud — NEVER overwrite it!
            metaCache.audits[auditId] = metaCache.audits[auditId] || { entriesSnap: {}, metaUpdatedAtMs: 0 };
            metaCache.audits[auditId].uploaded = true;
            await saveMeta();
            return true;
        }

        const baseRows = (Array.isArray(session.filtered_data) && session.filtered_data.length > 0)
            ? session.filtered_data
            : (Array.isArray(session.raw_data) ? session.raw_data : []);
        const encoded = await encodeBaseRows(baseRows);
        const nowMs = Date.now();
        const meta = pickMutableMeta(session, auditId, nowMs);
        const docData = Object.assign({
            auditId,
            dealerID: dealerId,
            month: String(session.month || auditId).slice(0, 160),
            col_map: sanitizeColMap(session.col_map),
            base_rows_json: encoded.data,
            base_rows_encoding: encoded.encoding,
            base_row_count: encoded.count,
            createdAt: String(session.created_at || new Date(nowMs).toISOString()).slice(0, 64),
            createdByUid: String((window._fbUser && window._fbUser.uid) || dealerId).slice(0, 128)
        }, meta);

        await window._fbSetDoc(ref, docData);
        upsertNotifSummaryItem(dealerId, auditId, docData).catch(e =>
            console.warn('[CloudSync] Notif summary create warning:', e)
        );

        metaCache.audits[auditId] = {
            entriesSnap: {},
            metaUpdatedAtMs: nowMs,
            uploaded: true
        };

        // Upload any existing markings inside this audit per Claim ID
        const ad = session.audit_data || {};
        const claims = Object.keys(ad);
        for (let i = 0; i < claims.length; i++) {
            const claimNo = claims[i];
            const entry = ad[claimNo];
            if (!entry) continue;
            await writeSingleEntry(dealerId, auditId, {
                claimNo,
                cleared: false,
                entry,
                updatedAtMs: nowMs,
                updatedAt: new Date(nowMs).toISOString()
            });
            metaCache.audits[auditId].entriesSnap[claimNo] = {
                hash: simpleHash(stableStringify(entry)),
                updatedAtMs: nowMs
            };
        }
        await saveMeta();
        return true;
    }

    async function writeAuditMetaUpdate(dealerId, auditId, metaPatch) {
        if (metaCache.tombstones[auditId]) return true;
        const ref = window._fbDoc(window._fbDb, 'users', dealerId, 'audits', auditId);
        const snap = await window._fbGetDoc(ref);
        if (!snap.exists()) {
            return writeAuditBaseCreateOnly(dealerId, auditId);
        }
        const allowedMutable = [
            'finalized', 'last_saved', 'updatedAt', 'updatedAtMs', 'updatedByDevice',
            'year', 'root_key', 'audit_remark',
            'audit_status', 'status_updated_at', 'reopened_at', 'closed_at',
            'auditor_id', 'auditor_name', 'auditor_dealer_code', 'auditor_designation',
            'auditor_phone', 'auditor_email', 'auditor_dob', 'auditor_marital_status',
            'audit_number', 'revision_number', 'audit_cancel_count', 'audit_cancel_history',
            'notif_total', 'notif_clear', 'notif_unclear', 'notif_pending', 'notif_suspense'
        ];
        const safePatch = {};
        allowedMutable.forEach(k => {
            if (metaPatch && metaPatch[k] !== undefined && metaPatch[k] !== null) {
                safePatch[k] = metaPatch[k];
            }
        });
        if (safePatch.updatedAtMs !== undefined) safePatch.updatedAtMs = Math.floor(Number(safePatch.updatedAtMs) || Date.now());
        if (safePatch.finalized !== undefined) safePatch.finalized = !!safePatch.finalized;
        if (safePatch.revision_number !== undefined && !(Number(safePatch.revision_number) >= 1)) delete safePatch.revision_number;
        if (safePatch.audit_cancel_count !== undefined) safePatch.audit_cancel_count = Math.max(0, Math.floor(Number(safePatch.audit_cancel_count) || 0));
        NOTIF_SUMMARY_KEYS.forEach(k => {
            if (safePatch[k] !== undefined) {
                const n = Number(safePatch[k]);
                if (Number.isFinite(n) && n >= 0) safePatch[k] = Math.floor(n);
                else delete safePatch[k];
            }
        });
        const existingData = snap.data() || {};
        if (!safePatch.audit_number && ('audit_number' in existingData) && typeof window._fbDeleteField === 'function') {
            if (existingData.audit_number === '' || metaPatch._clearAuditNumber === true) {
                safePatch.audit_number = window._fbDeleteField();
            }
        }
        await window._fbUpdateDoc(ref, safePatch);
        const summarySource = Object.assign({}, existingData, safePatch, {
            base_row_count: existingData.base_row_count || 0
        });
        upsertNotifSummaryItem(dealerId, auditId, summarySource).catch(e =>
            console.warn('[CloudSync] Notif summary update warning:', e)
        );
        metaCache.audits[auditId] = metaCache.audits[auditId] || { entriesSnap: {}, metaUpdatedAtMs: 0, uploaded: true };
        metaCache.audits[auditId].metaUpdatedAtMs = Math.max(metaCache.audits[auditId].metaUpdatedAtMs || 0, safePatch.updatedAtMs || Date.now());
        metaCache.audits[auditId].entriesSyncedAtMs = metaCache.audits[auditId].metaUpdatedAtMs;
        await saveMeta();
        return true;
    }

    async function writeSingleEntry(dealerId, auditId, job) {
        if (!isOwnerMatched(dealerId)) return true;
        if (metaCache.tombstones[auditId]) return true;
        const entryId = safeDocId(job.claimNo);
        const ref = window._fbDoc(window._fbDb, 'users', dealerId, 'audits', auditId, 'entries', entryId);

        // Newest-write-wins check so an older offline device never overwrites a newer claim update
        try {
            const cur = await window._fbGetDoc(ref);
            if (cur.exists()) {
                const curTs = Number((cur.data() || {}).updatedAtMs || 0);
                if (curTs > Number(job.updatedAtMs || 0)) {
                    return true;
                }
            }
        } catch (_) {}

        await window._fbSetDoc(ref, {
            claimNo: String(job.claimNo).slice(0, 120),
            cleared: !!job.cleared,
            entry: job.cleared ? null : job.entry,
            updatedAt: job.updatedAt || new Date(job.updatedAtMs || Date.now()).toISOString(),
            updatedAtMs: Number(job.updatedAtMs || Date.now()),
            updatedByDevice: getDeviceId()
        });
        return true;
    }

    async function writeLedger(dealerId, ledgerId, payloadObj, count, updatedAtMs, forceOverwrite) {
        if (!isOwnerMatched(dealerId)) return true;
        const metaRef = window._fbDoc(window._fbDb, 'users', dealerId, 'ledgers', ledgerId);
        let prevTotalChunks = 0;
        let writeTs = Number(updatedAtMs || Date.now());
        // Protect newer cloud ledger from older offline device; explicit user commits always win (guards clock skew!)
        try {
            const curMeta = await window._fbGetDoc(metaRef);
            if (curMeta.exists()) {
                const curData = curMeta.data() || {};
                const curTs = Number(curData.updatedAtMs || 0);
                prevTotalChunks = Number(curData.totalChunks || 0);
                if (curTs >= writeTs) {
                    if (forceOverwrite) writeTs = curTs + 1;
                    else return true;
                }
            }
        } catch (_) {}

        const rawJson = JSON.stringify(payloadObj);
        let encoding = 'json';
        let encoded = rawJson;
        if (rawJson.length > CHUNK_SIZE) {
            const gz = await gzipToBase64(rawJson);
            if (gz) {
                encoding = 'gzip-b64';
                encoded = gz;
            }
        }
        const chunks = chunkString(encoded, CHUNK_SIZE);
        const batchId = Date.now();
        const chunksCol = window._fbCollection(window._fbDb, 'users', dealerId, 'ledgers', ledgerId, 'chunks');

        for (let i = 0; i < chunks.length; i++) {
            await window._fbSetDoc(window._fbDoc(chunksCol, 'chunk_' + i), {
                idx: i,
                data: chunks[i],
                batch: batchId
            });
        }
        // Clean up leftover/stale old chunks only when the new ledger has fewer chunks than before
        if (prevTotalChunks > chunks.length) {
            try {
                const existing = await window._fbGetDocs(chunksCol);
                existing.forEach(d => {
                    const row = d.data() || {};
                    const idx = Number.isFinite(Number(row.idx)) ? Number(row.idx) : Number(String(d.id).replace(/\D+/g, '') || 0);
                    if (idx >= chunks.length || Number(row.batch || 0) !== batchId) {
                        window._fbDeleteDoc(d.ref).catch(() => {});
                    }
                });
            } catch (_) {}
        }

        await window._fbSetDoc(metaRef, {
            ledgerId,
            dealerID: dealerId,
            totalChunks: Math.max(1, chunks.length),
            count: Number(count || 0),
            encoding,
            batchId,
            updatedAt: new Date(writeTs).toISOString(),
            updatedAtMs: writeTs,
            updatedByDevice: getDeviceId()
        });

        metaCache.ledgers[ledgerId] = {
            updatedAtMs: writeTs,
            hash: simpleHash(rawJson)
        };
        await saveMeta();
        return true;
    }

    // ── Queue Flusher ───────────────────────────────────────────────────────

    async function flushQueue() {
        if (flushing) return;
        if (!navigator.onLine) {
            updateStatusBadge('offline');
            return;
        }
        if (!isFbReady()) return;
        const dealerId = getDealerId();
        if (!dealerId || !isOwnerMatched(dealerId)) return;
        if (queueCache.length === 0) {
            updateStatusBadge('synced');
            return;
        }

        flushing = true;
        updateStatusBadge('syncing');
        const remaining = [];
        let hadError = false;

        while (queueCache.length > 0) {
            const job = queueCache.shift();
            try {
                if (job.type === 'audit_create') {
                    await writeAuditBaseCreateOnly(dealerId, job.auditId);
                } else if (job.type === 'audit_meta') {
                    await writeAuditMetaUpdate(dealerId, job.auditId, job.meta);
                } else if (job.type === 'entry') {
                    await writeSingleEntry(dealerId, job.auditId, job);
                } else if (job.type === 'ledger') {
                    const data = await readLocalLedger(job.ledgerId);
                    if (data) {
                        await writeLedger(dealerId, job.ledgerId, data.payload, data.count, job.updatedAtMs);
                    }
                }
            } catch (err) {
                console.warn('[CloudSync] Job deferred:', job.type, err);
                remaining.push(job);
                hadError = true;
                if (!navigator.onLine) break;
            }
        }
        if (queueCache.length > 0) remaining.push(...queueCache);
        queueCache = remaining;
        await saveQueue();
        flushing = false;

        if (hadError) {
            updateStatusBadge(navigator.onLine ? 'error' : 'offline');
            scheduleFlush(10000);
        } else {
            updateStatusBadge('synced');
        }
    }

    async function readLocalLedger(ledgerId) {
        if (ledgerId === 'freight_claims') {
            const fc = await window.localforage.getItem('freight_claims_ledger');
            if (!fc || !Array.isArray(fc.claims)) return null;
            return { payload: fc, count: fc.claims.length };
        }
        if (ledgerId === 'sublet_claims') {
            const sc = await window.localforage.getItem('sublet_claims_ledger');
            if (!sc || !Array.isArray(sc.rows)) return null;
            return { payload: sc, count: sc.rows.length };
        }
        if (ledgerId === 'mrs_ledger') {
            const mrs = await window.localforage.getItem('mrs_ledger');
            if (!Array.isArray(mrs)) return null;
            const locked = await window.localforage.getItem('mrs_is_locked');
            return { payload: { rows: mrs, locked: locked === 'true' || locked === true }, count: mrs.length };
        }
        if (ledgerId === 'custom_codes') {
            try {
                const raw = localStorage.getItem('auditor_custom_codes');
                if (!raw) return null;
                const parsed = JSON.parse(raw);
                return { payload: parsed, count: Object.keys(parsed || {}).length };
            } catch (_) {
                return null;
            }
        }
        return null;
    }

    // ── Remote Pull & Live Listeners ────────────────────────────────────────

    async function applyRemoteAuditDoc(dealerId, auditId, remoteData) {
        if (!remoteData || !hasLocalforage()) return;
        if (metaCache.tombstones[auditId]) return;

        const remoteTs = Number(remoteData.updatedAtMs || 0);
        const localMeta = metaCache.audits[auditId] || { entriesSnap: {}, metaUpdatedAtMs: 0, uploaded: true };
        const ramAudits = (window._sessionRamCache && window._sessionRamCache.audits) ? window._sessionRamCache.audits : null;
        const existingIndex = (window.dbIndex && window.dbIndex[auditId]) ? window.dbIndex[auditId] : null;
        const existingRam = (ramAudits && ramAudits[auditId]) ? ramAudits[auditId] : null;

        let changed = false;

        if (!existingIndex || existingIndex._fromNotifSummaryOnly) {
            // Store ONLY lightweight top-level metadata (zero base_rows_json decoding, zero entries download, zero full rows on disk).
            const metaEntry = {
                month: remoteData.month || '',
                year: remoteData.year || '',
                finalized: !!remoteData.finalized,
                last_saved: remoteData.last_saved || '',
                audit_remark: remoteData.audit_remark || '',
                audit_status: remoteData.audit_status || (remoteData.audit_number ? 'generated' : (remoteData.finalized ? 'closed' : 'open')),
                status_updated_at: remoteData.status_updated_at || '',
                reopened_at: remoteData.reopened_at || '',
                closed_at: remoteData.closed_at || '',
                job_card_no: remoteData.job_card_no || '',
                auditor_id: remoteData.auditor_id || '',
                auditor_name: remoteData.auditor_name || '',
                auditor_dealer_code: remoteData.auditor_dealer_code || '',
                auditor_designation: remoteData.auditor_designation || '',
                auditor_phone: remoteData.auditor_phone || '',
                auditor_email: remoteData.auditor_email || '',
                auditor_dob: remoteData.auditor_dob || '',
                auditor_marital_status: remoteData.auditor_marital_status || '',
                audit_number: remoteData.audit_number || undefined,
                audit_cancel_count: remoteData.audit_cancel_count || 0,
                audit_cancel_history: Array.isArray(remoteData.audit_cancel_history) ? remoteData.audit_cancel_history : [],
                root_key: remoteData.root_key || auditId,
                revision_number: remoteData.revision_number || 1,
                created_at: remoteData.createdAt || new Date().toISOString(),
                base_row_count: Number(remoteData.base_row_count || 0),
                _remoteUpdatedAtMs: remoteTs
            };
            NOTIF_SUMMARY_KEYS.forEach(k => {
                const n = Number(remoteData[k]);
                if (remoteData[k] !== undefined && remoteData[k] !== null && Number.isFinite(n) && n >= 0) {
                    metaEntry[k] = Math.floor(n);
                } else if (existingIndex && existingIndex[k] !== undefined && Number.isFinite(Number(existingIndex[k]))) {
                    metaEntry[k] = Math.floor(Number(existingIndex[k]));
                }
            });
            if (!metaEntry.audit_number) delete metaEntry.audit_number;
            window.dbIndex = window.dbIndex || {};
            window.dbIndex[auditId] = metaEntry;
            localMeta.metaUpdatedAtMs = remoteTs;
            localMeta.uploaded = true;
            changed = true;
        } else if (shouldApplyRemoteMeta(localMeta.metaUpdatedAtMs, remoteTs) && remoteData.updatedByDevice !== getDeviceId()) {
            // Update mutable metadata only on the lightweight index & active RAM session (if open)
            const mutableFields = [
                'finalized', 'last_saved', 'audit_remark', 'year', 'root_key', 'revision_number',
                'audit_status', 'status_updated_at', 'reopened_at', 'closed_at',
                'auditor_id', 'auditor_name', 'auditor_dealer_code', 'auditor_designation',
                'auditor_phone', 'auditor_email', 'auditor_dob', 'auditor_marital_status',
                'audit_cancel_count', 'audit_cancel_history'
            ];
            mutableFields.forEach(k => {
                if (remoteData[k] !== undefined) {
                    existingIndex[k] = remoteData[k];
                    if (existingRam) existingRam[k] = remoteData[k];
                    changed = true;
                }
            });
            NOTIF_SUMMARY_KEYS.forEach(k => {
                const n = Number(remoteData[k]);
                if (remoteData[k] !== undefined && remoteData[k] !== null && Number.isFinite(n) && n >= 0) {
                    existingIndex[k] = Math.floor(n);
                    if (existingRam) existingRam[k] = Math.floor(n);
                    changed = true;
                }
            });
            if (remoteData.audit_number) {
                existingIndex.audit_number = remoteData.audit_number;
                if (existingRam) existingRam.audit_number = remoteData.audit_number;
                changed = true;
            } else if (existingIndex.audit_number && remoteData.audit_number === undefined) {
                delete existingIndex.audit_number;
                if (existingRam) delete existingRam.audit_number;
                changed = true;
            }
            existingIndex._remoteUpdatedAtMs = remoteTs;
            localMeta.metaUpdatedAtMs = remoteTs;
            localMeta.uploaded = true;
        } else {
            // Backfill missing summary fields on lightweight index without touching entries
            NOTIF_SUMMARY_KEYS.forEach(k => {
                const n = Number(remoteData[k]);
                if (remoteData[k] !== undefined && remoteData[k] !== null && Number.isFinite(n) && n >= 0 && existingIndex[k] !== Math.floor(n)) {
                    existingIndex[k] = Math.floor(n);
                    changed = true;
                }
            });
        }

        if (changed) {
            metaCache.audits[auditId] = localMeta;
            await saveMeta();
            applyingRemote = true;
            try {
                // Keep only the lightweight metadata index in memory/UI (do NOT dump full claim rows to disk!)
                if (typeof window.syncActiveWorkspaceFromDB === 'function' && existingRam) {
                    window.syncActiveWorkspaceFromDB(auditId, existingRam);
                }
                if (typeof window.openArchive === 'function') {
                    const arc = document.getElementById('screen-archive');
                    if (arc && arc.classList.contains('active')) {
                        const t = document.getElementById('archive-title');
                        window.openArchive(t ? t.innerText.includes('Previous') : true);
                    }
                }
                scheduleNotifRefresh();
            } finally {
                applyingRemote = false;
            }
        }
    }

    async function applyRemoteTombstone(auditId, tombData) {
        if (!auditId || !tombData) return;
        const delTs = Number(tombData.deletedAtMs || Date.now());
        if (metaCache.tombstones[auditId] && metaCache.tombstones[auditId] >= delTs) return;
        metaCache.tombstones[auditId] = delTs;
        delete metaCache.audits[auditId];
        queueCache = queueCache.filter(j => j.auditId !== auditId);
        await saveMeta();
        await saveQueue();

        // Remove local copy safely only because another device intentionally PIN-deleted it
        if (window.dbIndex && window.dbIndex[auditId]) {
            delete window.dbIndex[auditId];
            await window.localforage.setItem('db_index', window.dbIndex);
        }
        await window.localforage.removeItem(auditId);
    }

    async function applyRemoteEntries(auditId, docs) {
        if (!auditId || !hasLocalforage()) return;
        const sessionObj = await window.localforage.getItem(auditId);
        if (!sessionObj) return;
        sessionObj.audit_data = sessionObj.audit_data || {};
        metaCache.audits[auditId] = metaCache.audits[auditId] || { entriesSnap: {}, metaUpdatedAtMs: 0, uploaded: true };
        const snapMap = metaCache.audits[auditId].entriesSnap || {};
        let changed = false;

        docs.forEach(d => {
            const ed = d.data() || {};
            const claimNo = ed.claimNo;
            if (!claimNo) return;
            const localInfo = snapMap[claimNo];
            const res = mergeEntry(sessionObj.audit_data[claimNo], localInfo ? localInfo.updatedAtMs : 0, ed);
            if (!res.apply) return;

            if (res.cleared) {
                if (sessionObj.audit_data[claimNo] !== undefined) {
                    delete sessionObj.audit_data[claimNo];
                    changed = true;
                }
                snapMap[claimNo] = { hash: '', updatedAtMs: res.updatedAtMs };
            } else {
                const newHash = simpleHash(stableStringify(res.entry));
                if (!localInfo || localInfo.hash !== newHash) {
                    sessionObj.audit_data[claimNo] = res.entry;
                    snapMap[claimNo] = { hash: newHash, updatedAtMs: res.updatedAtMs };
                    changed = true;
                }
            }
        });

        if (changed) {
            metaCache.audits[auditId].entriesSnap = snapMap;
            await saveMeta();
            applyingRemote = true;
            try {
                await window.localforage.setItem(auditId, sessionObj);
                if (typeof window.syncActiveWorkspaceFromDB === 'function') {
                    window.syncActiveWorkspaceFromDB(auditId, sessionObj);
                }
            } finally {
                applyingRemote = false;
            }
        }
    }

    async function fetchRemoteLedgerPayload(ledgerId) {
        if (!navigator.onLine || !isFbReady() || !ledgerId) return null;
        const dealerId = getDealerId();
        if (!dealerId || !isOwnerMatched(dealerId)) return null;
        const metaRef = window._fbDoc(window._fbDb, 'users', dealerId, 'ledgers', ledgerId);
        const metaSnap = await window._fbGetDoc(metaRef);
        if (!metaSnap || !metaSnap.exists()) return null;
        const meta = metaSnap.data() || {};
        const chunksSnap = await window._fbGetDocs(
            window._fbCollection(window._fbDb, 'users', dealerId, 'ledgers', ledgerId, 'chunks')
        );
        const expectedCount = Number(meta.totalChunks || 0);
        const expectedBatch = Number(meta.batchId || 0);
        const byIdx = new Map();
        chunksSnap.forEach(d => {
            const row = d.data() || {};
            const idx = Number.isFinite(Number(row.idx)) ? Number(row.idx) : Number(String(d.id).replace(/\D+/g, '') || 0);
            if (expectedCount > 0 && (idx < 0 || idx >= expectedCount)) return;
            if (expectedBatch > 0 && Number(row.batch || 0) !== expectedBatch) return;
            byIdx.set(idx, row.data || '');
        });
        if (expectedCount > 0 && byIdx.size !== expectedCount) {
            throw new Error('Remote ledger snapshot is incomplete. Please try again.');
        }
        const sortedIdxs = Array.from(byIdx.keys()).sort((a, b) => a - b);
        const joined = sortedIdxs.map(i => byIdx.get(i) || '').join('');
        if (!joined) return null;
        const text = meta.encoding === 'gzip-b64' ? await gunzipFromBase64(joined) : joined;
        return { payload: JSON.parse(text), meta };
    }

    async function commitLedgerPayload(ledgerId, payloadObj, count) {
        if (!ledgerId || !payloadObj) return { ok: false, error: 'Missing ledger payload' };
        if (!navigator.onLine) return { ok: false, offline: true };
        if (!isFbReady()) return { ok: false, offline: true, error: 'Not signed in online' };
        const dealerId = getDealerId();
        if (dealerId && !getLocalOwnerId()) setLocalOwnerId(dealerId);
        if (!dealerId || !isOwnerMatched(dealerId)) {
            return { ok: false, error: 'Account mismatch — please refresh and sign in again.' };
        }
        try {
            const ts = Date.now();
            await writeLedger(dealerId, ledgerId, payloadObj, count, ts, true);
            return { ok: true, updatedAtMs: ts };
        } catch (err) {
            return { ok: false, error: err && err.message ? err.message : String(err) };
        }
    }

    async function applyRemoteLedger(dealerId, ledgerId, meta) {
        if (!meta || meta.updatedByDevice === getDeviceId()) return;
        const remoteTs = Number(meta.updatedAtMs || 0);
        const localInfo = metaCache.ledgers[ledgerId] || { updatedAtMs: 0 };
        if (remoteTs <= localInfo.updatedAtMs) return;

        const chunksSnap = await window._fbGetDocs(
            window._fbCollection(window._fbDb, 'users', dealerId, 'ledgers', ledgerId, 'chunks')
        );
        const expectedCount = Number(meta.totalChunks || 0);
        const expectedBatch = Number(meta.batchId || 0);
        const byIdx = new Map();
        chunksSnap.forEach(d => {
            const row = d.data() || {};
            const idx = Number.isFinite(Number(row.idx)) ? Number(row.idx) : Number(String(d.id).replace(/\D+/g, '') || 0);
            if (expectedCount > 0 && (idx < 0 || idx >= expectedCount)) return;
            if (expectedBatch > 0 && Number(row.batch || 0) !== expectedBatch) return;
            byIdx.set(idx, row.data || '');
        });
        if (expectedCount > 0 && byIdx.size !== expectedCount) {
            console.warn('[CloudSync] Incomplete ledger snapshot for', ledgerId, `${byIdx.size}/${expectedCount}`);
            return;
        }
        const sortedIdxs = Array.from(byIdx.keys()).sort((a, b) => a - b);
        const joined = sortedIdxs.map(i => byIdx.get(i) || '').join('');
        if (!joined) return;
        const text = meta.encoding === 'gzip-b64' ? await gunzipFromBase64(joined) : joined;
        const payload = JSON.parse(text);

        applyingRemote = true;
        try {
            if (ledgerId === 'freight_claims' && payload && Array.isArray(payload.claims)) {
                await window.localforage.setItem('freight_claims_ledger', payload);
                try { localStorage.setItem('freight_claims_ledger', JSON.stringify(payload)); } catch (_) {}
                if (window.FreightClaimsModule && typeof window.FreightClaimsModule.reloadFromStorage === 'function') {
                    window.FreightClaimsModule.reloadFromStorage();
                }
            } else if (ledgerId === 'sublet_claims' && payload && Array.isArray(payload.rows)) {
                await window.localforage.setItem('sublet_claims_ledger', payload);
                if (window.SubletClaimsModule && typeof window.SubletClaimsModule.refresh === 'function') {
                    window.SubletClaimsModule.refresh();
                }
            } else if (ledgerId === 'mrs_ledger' && payload && Array.isArray(payload.rows)) {
                await window.localforage.setItem('mrs_ledger', payload.rows);
                await window.localforage.setItem('mrs_is_locked', payload.locked ? 'true' : 'false');
            } else if (ledgerId === 'custom_codes' && payload && typeof payload === 'object') {
                localStorage.setItem('auditor_custom_codes', JSON.stringify(payload));
                if (typeof window.DISCREPANCY_TYPES === 'object' && window.DISCREPANCY_TYPES) {
                    Object.assign(window.DISCREPANCY_TYPES, payload);
                }
            }
            metaCache.ledgers[ledgerId] = { updatedAtMs: remoteTs, hash: simpleHash(text) };
            await saveMeta();
        } finally {
            applyingRemote = false;
        }
    }

    // ── Safe Initial Migration (Create-Only for Base Lists!) ────────────────

    async function migrateLocalIfNeeded(dealerId) {
        if (!isFbReady() || !hasLocalforage()) return;
        // CRITICAL: Never upload local data unless this table strictly belongs to this exact ID!
        if (getLocalOwnerId() !== String(dealerId || '').trim().toUpperCase()) return;
        const idx = (await window.localforage.getItem('db_index')) || window.dbIndex || {};
        const auditKeys = Object.keys(idx);
        for (let i = 0; i < auditKeys.length; i++) {
            const key = auditKeys[i];
            if (metaCache.tombstones[key]) continue;
            const info = metaCache.audits[key];
            if (info && info.uploaded) continue;
            if (idx[key] && idx[key]._remoteUpdatedAtMs) continue;
            try {
                const localSess = await window.localforage.getItem(key);
                if (!localSess || !Array.isArray(localSess.filtered_data) || localSess.filtered_data.length === 0) continue;
                await writeAuditBaseCreateOnly(dealerId, key);
            } catch (err) {
                console.warn('[CloudSync] Migration deferred for', key, err);
                enqueueJob({ type: 'audit_create', auditId: key, updatedAtMs: Date.now() });
            }
        }

        // Migrate Freight, Sublet, MRS, Custom Codes only if we have local data AND it isn't known to be on cloud yet
        const ledgerIds = ['freight_claims', 'sublet_claims', 'mrs_ledger', 'custom_codes'];
        for (let i = 0; i < ledgerIds.length; i++) {
            const lid = ledgerIds[i];
            if (metaCache.ledgers[lid] && metaCache.ledgers[lid].updatedAtMs > 0) continue;
            try {
                const local = await readLocalLedger(lid);
                if (!local || !local.count) continue;
                const ref = window._fbDoc(window._fbDb, 'users', dealerId, 'ledgers', lid);
                const snap = await window._fbGetDoc(ref);
                if (!snap.exists()) {
                    await writeLedger(dealerId, lid, local.payload, local.count, Date.now());
                } else {
                    const rd = snap.data() || {};
                    metaCache.ledgers[lid] = { updatedAtMs: Number(rd.updatedAtMs || Date.now()), hash: '' };
                    await saveMeta();
                }
            } catch (err) {
                console.warn('[CloudSync] Ledger migration deferred for', lid, err);
            }
        }
    }

    // ── Listeners Lifecycle ─────────────────────────────────────────────────

    function stopListeners() {
        unsubs.forEach(fn => { try { fn(); } catch (_) {} });
        unsubs = [];
        if (activeEntriesUnsub) {
            try { activeEntriesUnsub(); } catch (_) {}
            activeEntriesUnsub = null;
        }
        activeAuditListenerKey = '';
    }

    function attachListeners(dealerId) {
        stopListeners();
        if (!isFbReady() || !dealerId) return;

        // 1. Tombstones (PIN-verified deletes across devices)
        const tombCol = window._fbCollection(window._fbDb, 'users', dealerId, 'auditDeletes');
        unsubs.push(window._fbOnSnapshot(tombCol, snap => {
            snap.docChanges().forEach(ch => {
                if (ch.type === 'added' || ch.type === 'modified') {
                    applyRemoteTombstone(ch.doc.id, ch.doc.data());
                }
            });
        }, err => console.warn('[CloudSync] Tombstone listener:', err)));

        // 2. Audits list & immutable base + metadata
        const auditsCol = window._fbCollection(window._fbDb, 'users', dealerId, 'audits');
        unsubs.push(window._fbOnSnapshot(auditsCol, snap => {
            snap.docChanges().forEach(ch => {
                if (ch.type === 'added' || ch.type === 'modified') {
                    applyRemoteAuditDoc(dealerId, ch.doc.id, ch.doc.data()).catch(e =>
                        console.warn('[CloudSync] Apply audit error:', e)
                    );
                }
            });
            if (queueCache.length === 0 && navigator.onLine) {
                updateStatusBadge('synced');
            }
        }, err => {
            console.warn('[CloudSync] Audits listener:', err);
            if (!navigator.onLine) updateStatusBadge('offline');
        }));

        // 3. Shared ledgers — lazy-load heavy ledger chunks on demand instead of on every login/refresh
        const ledgersCol = window._fbCollection(window._fbDb, 'users', dealerId, 'ledgers');
        unsubs.push(window._fbOnSnapshot(ledgersCol, snap => {
            snap.docChanges().forEach(ch => {
                if (ch.type === 'added' || ch.type === 'modified') {
                    // Only auto-pull tiny custom_codes; heavy ledgers (freight, sublet, mrs) fetch on demand when queried/refreshed
                    if (ch.doc.id === 'custom_codes') {
                        applyRemoteLedger(dealerId, ch.doc.id, ch.doc.data()).catch(e =>
                            console.warn('[CloudSync] Apply ledger error:', e)
                        );
                    }
                } else if (ch.type === 'removed' && ch.doc.id === 'freight_claims') {
                    applyingRemote = true;
                    Promise.resolve()
                        .then(async () => {
                            if (hasLocalforage()) {
                                await window.localforage.setItem('freight_claims_ledger', { claims: [], columns: [], claimCol: '', partCol: '', lastUpdated: null });
                            }
                            try { localStorage.removeItem('freight_claims_ledger'); } catch (_) {}
                            if (window.FreightClaimsModule && typeof window.FreightClaimsModule.reloadFromStorage === 'function') {
                                window.FreightClaimsModule.reloadFromStorage();
                            }
                        })
                        .finally(() => { applyingRemote = false; });
                }
            });
        }, err => console.warn('[CloudSync] Ledgers listener:', err)));

        // 4. Lightweight notification summary document (1 tiny read for Clear/Unclear/Pending/Suspense across all audits)
        if (typeof window._fbDoc === 'function') {
            const notifSummaryRef = window._fbDoc(window._fbDb, 'users', dealerId, NOTIF_SUMMARY_COLLECTION, NOTIF_SUMMARY_DOC_ID);
            unsubs.push(window._fbOnSnapshot(notifSummaryRef, snap => {
                if (snap && typeof snap.exists === 'function' && snap.exists()) {
                    applyRemoteNotifSummary(dealerId, snap.data());
                }
            }, err => console.warn('[CloudSync] Notif summary listener:', err)));
        }
    }

    function watchActiveAudit(auditId) {
        if (!isFbReady() || !auditId || activeAuditListenerKey === auditId) return;
        if (activeEntriesUnsub) {
            try { activeEntriesUnsub(); } catch (_) {}
            activeEntriesUnsub = null;
        }
        // Opening an audit already pulls fresh entries once via fetchFreshAuditSession().
        // Avoid attaching a duplicate full-collection onSnapshot listener that re-reads every claim.
        activeAuditListenerKey = auditId;
    }

    // ── Public Hooks Called by App ──────────────────────────────────────────

    async function onSessionSaved(auditId, sessionData, options) {
        if (applyingRemote || !auditId || !sessionData) return;
        if (!hasLocalforage()) return;
        const opts = options || {};
        // In Version 3 manual-save mode, skip auto-pushing claim markings until user taps Save Changes
        if (MANUAL_SAVE_MODE && !opts.forceCommit && !opts.isNewAuditCreate) return;
        const nowMs = Date.now();
        const prev = metaCache.audits[auditId];

        if (!prev || !prev.uploaded) {
            metaCache.audits[auditId] = prev || { entriesSnap: {}, metaUpdatedAtMs: nowMs, uploaded: false };
            await saveMeta();
            enqueueJob({ type: 'audit_create', auditId, updatedAtMs: nowMs });
            return;
        }

        // Diff individual claim markings against last snapshot
        const prevEntriesObj = {};
        Object.keys(prev.entriesSnap || {}).forEach(k => {
            if (prev.entriesSnap[k] && prev.entriesSnap[k].hash) {
                prevEntriesObj[k] = prev.entriesSnap[k].hash;
            }
        });
        const nextAd = sessionData.audit_data || {};
        const allClaims = new Set([...Object.keys(prevEntriesObj), ...Object.keys(nextAd)]);
        allClaims.forEach(claimNo => {
            const pHash = prevEntriesObj[claimNo] || '';
            const nVal = nextAd[claimNo];
            const nHash = nVal ? simpleHash(stableStringify(nVal)) : '';
            if (pHash === nHash) return;
            prev.entriesSnap[claimNo] = { hash: nHash, updatedAtMs: nowMs };
            enqueueJob({
                type: 'entry',
                auditId,
                claimNo,
                cleared: !nVal,
                entry: nVal ? JSON.parse(JSON.stringify(nVal)) : null,
                updatedAtMs: nowMs,
                updatedAt: new Date(nowMs).toISOString()
            });
        });

        // Queue metadata update (immutable fields stripped automatically before sending)
        const meta = pickMutableMeta(sessionData, auditId, nowMs);
        prev.metaUpdatedAtMs = nowMs;
        await saveMeta();
        enqueueJob({ type: 'audit_meta', auditId, meta, updatedAtMs: nowMs });
    }

    async function deleteLedger(ledgerId) {
        if (!ledgerId) return false;
        // Drop any queued local push for this ledger so it never resurrects after delete
        queueCache = queueCache.filter(j => !(j.type === 'ledger' && j.ledgerId === ledgerId));
        await saveQueue();
        if (metaCache && metaCache.ledgers) {
            delete metaCache.ledgers[ledgerId];
            await saveMeta();
        }
        if (!navigator.onLine || !isFbReady()) return false;
        const dealerId = getDealerId();
        if (!dealerId || !isOwnerMatched(dealerId)) return false;
        try {
            const chunksCol = window._fbCollection(window._fbDb, 'users', dealerId, 'ledgers', ledgerId, 'chunks');
            const snap = await window._fbGetDocs(chunksCol);
            const dels = [];
            snap.forEach(d => dels.push(window._fbDeleteDoc(d.ref).catch(() => {})));
            if (dels.length) await Promise.all(dels);
            await window._fbDeleteDoc(window._fbDoc(window._fbDb, 'users', dealerId, 'ledgers', ledgerId));
            return true;
        } catch (err) {
            console.warn('[CloudSync] deleteLedger failed:', ledgerId, err);
            return false;
        }
    }

    function queueLedgerSync(ledgerId) {
        if (applyingRemote || !ledgerId) return;
        const nowMs = Date.now();
        metaCache.ledgers[ledgerId] = metaCache.ledgers[ledgerId] || { updatedAtMs: 0 };
        metaCache.ledgers[ledgerId].updatedAtMs = nowMs;
        saveMeta();
        enqueueJob({ type: 'ledger', ledgerId, updatedAtMs: nowMs });
    }

    async function deleteAuditWithPin(auditIds, reason) {
        const list = Array.isArray(auditIds) ? auditIds.filter(Boolean) : [auditIds].filter(Boolean);
        if (list.length === 0) return;
        const nowMs = Date.now();
        list.forEach(id => {
            metaCache.tombstones[id] = nowMs;
            delete metaCache.audits[id];
            queueCache = queueCache.filter(j => j.auditId !== id);
        });
        await saveMeta();
        await saveQueue();

        if (!navigator.onLine || !isFbReady()) return;
        const dealerId = getDealerId();
        for (let i = 0; i < list.length; i++) {
            const aid = list[i];
            try {
                // 1. Write tombstone first so other devices never resurrect it
                await window._fbSetDoc(
                    window._fbDoc(window._fbDb, 'users', dealerId, 'auditDeletes', aid),
                    {
                        auditId: aid,
                        dealerID: dealerId,
                        root_key: aid.includes('_rev_') ? aid.split('_rev_')[0] : aid,
                        deletedAt: new Date(nowMs).toISOString(),
                        deletedAtMs: nowMs,
                        deletedByDevice: getDeviceId(),
                        reason: String(reason || 'PIN-verified delete').slice(0, 200)
                    }
                );
                // 2. Delete individual claim entries
                const entriesSnap = await window._fbGetDocs(
                    window._fbCollection(window._fbDb, 'users', dealerId, 'audits', aid, 'entries')
                );
                const dels = [];
                entriesSnap.forEach(d => dels.push(window._fbDeleteDoc(d.ref)));
                await Promise.all(dels);
                // 3. Delete base audit folder
                await window._fbDeleteDoc(window._fbDoc(window._fbDb, 'users', dealerId, 'audits', aid));
                // 4. Remove from lightweight notif_summary list (non-blocking)
                removeNotifSummaryItem(dealerId, aid).catch(e =>
                    console.warn('[CloudSync] Notif summary delete warning:', e)
                );
            } catch (err) {
                console.warn('[CloudSync] Delete sync error for', aid, err);
            }
        }
    }

    // ── Version 3: Manual Save / Modify + Temporary Offline Drafts + Fresh Pull ──

    function countDirtyEntries(prevAuditData, nextAuditData) {
        return diffAuditEntries(prevAuditData, nextAuditData, 1).length;
    }

    async function loadTempDraftsMap() {
        if (!hasLocalforage()) return {};
        try {
            const m = await window.localforage.getItem(TEMP_DRAFTS_KEY);
            return (m && typeof m === 'object') ? m : {};
        } catch (_) {
            return {};
        }
    }

    async function saveTempDraft(auditId, auditData, monthLabel) {
        if (!hasLocalforage() || !auditId) return false;
        const map = await loadTempDraftsMap();
        map[auditId] = {
            auditId,
            month: String(monthLabel || ''),
            audit_data: JSON.parse(JSON.stringify(auditData || {})),
            savedAt: new Date().toISOString(),
            savedAtLabel: new Date().toLocaleString()
        };
        await window.localforage.setItem(TEMP_DRAFTS_KEY, map);
        return true;
    }

    async function getTempDraft(auditId) {
        if (!auditId) return null;
        const map = await loadTempDraftsMap();
        return map[auditId] || null;
    }

    async function getAllTempDrafts() {
        return loadTempDraftsMap();
    }

    async function clearTempDraft(auditId) {
        if (!hasLocalforage() || !auditId) return;
        const map = await loadTempDraftsMap();
        if (map[auditId]) {
            delete map[auditId];
            await window.localforage.setItem(TEMP_DRAFTS_KEY, map);
        }
    }

    async function commitAuditChanges(auditId, sessionData, prevAuditData) {
        if (!auditId || !sessionData) return { ok: false, error: 'Missing audit data' };
        if (!navigator.onLine) return { ok: false, offline: true };
        if (!isFbReady()) return { ok: false, offline: true, error: 'Not signed in online' };
        const dealerId = getDealerId();
        if (dealerId && !getLocalOwnerId()) {
            setLocalOwnerId(dealerId);
        }
        if (!dealerId || !isOwnerMatched(dealerId)) {
            return { ok: false, error: 'Account mismatch — please refresh and sign in again.' };
        }
        const changes = diffAuditEntries(prevAuditData, sessionData.audit_data || {}, Date.now());
        updateStatusBadge('syncing');
        const runOnce = async () => {
            let step = 'base_check';
            try {
                // Ensure base read-only audit exists first (create-only — never overwrites base list)
                await writeAuditBaseCreateOnly(dealerId, auditId, sessionData);
                // Send only the edited/added/cleared claim markings
                step = 'entry_write';
                for (let i = 0; i < changes.length; i++) {
                    await writeSingleEntry(dealerId, auditId, changes[i]);
                    metaCache.audits[auditId] = metaCache.audits[auditId] || { entriesSnap: {}, metaUpdatedAtMs: 0, uploaded: true };
                    metaCache.audits[auditId].entriesSnap[changes[i].claimNo] = {
                        hash: changes[i].cleared ? '' : simpleHash(stableStringify(changes[i].entry)),
                        updatedAtMs: changes[i].updatedAtMs
                    };
                }
                // Update mutable metadata only
                step = 'meta_update';
                const meta = pickMutableMeta(sessionData, auditId, Date.now());
                if (sessionData._clearAuditNumber === true) meta._clearAuditNumber = true;
                await writeAuditMetaUpdate(dealerId, auditId, meta);
                sessionData._syncedUpdatedAtMs = meta.updatedAtMs;
                sessionData._entriesLoaded = true;
                if (NOTIF_SUMMARY_KEYS.every(k => meta[k] !== undefined)) {
                    NOTIF_SUMMARY_KEYS.forEach(k => { sessionData[k] = meta[k]; });
                }
                await saveMeta();
                await clearTempDraft(auditId);
                updateStatusBadge('synced');
                return { ok: true, count: changes.length };
            } catch (err) {
                err._csStep = step;
                throw err;
            }
        };
        try {
            return await runOnce();
        } catch (err) {
            const code = String((err && err.code) || '').toLowerCase();
            // Retry once after refreshing the login token if the server asked for a fresh auth check
            if ((code === 'permission-denied' || code === 'unauthenticated') && window._fbUser && typeof window._fbUser.getIdToken === 'function') {
                try {
                    await window._fbUser.getIdToken(true);
                    return await runOnce();
                } catch (retryErr) {
                    err = retryErr;
                }
            }
            console.warn('[CloudSync] Commit error at step', err && err._csStep, err);
            const finalCode = String((err && err.code) || '').toLowerCase();
            const stepName = (err && err._csStep) || 'unknown';
            const offline = !navigator.onLine || /offline|network|fetch|unavailable/i.test(String(err && err.message || err));
            updateStatusBadge(offline ? 'offline' : 'error');
            return { ok: false, offline, code: finalCode, step: stepName, error: String(err && err.message || err) };
        }
    }

    const _inFlightAuditFetches = new Map();

    async function fetchFreshAuditSession(auditId, options) {
        if (!auditId || !navigator.onLine || !isFbReady()) return null;
        const dealerId = getDealerId();
        if (!dealerId || !isOwnerMatched(dealerId)) return null;
        const opts = options || {};
        const forceRemote = !!opts.forceRemote;
        if (!forceRemote && _inFlightAuditFetches.has(auditId)) {
            return _inFlightAuditFetches.get(auditId);
        }
        const task = (async () => {
            try {
                // RAM-only session cache (cleared on logout or full page refresh — never permanently stored on device)
                const ramAudits = (window._sessionRamCache && window._sessionRamCache.audits) ? window._sessionRamCache.audits : null;
                const localSession = (ramAudits && ramAudits[auditId]) ? ramAudits[auditId] : null;
                const localSyncedTs = Number((localSession && localSession._syncedUpdatedAtMs) || 0);
                const localHasEntries = !!(localSession && localSession._entriesLoaded === true && localSession.audit_data);

                // Check server audit header doc (1 read) to see if entries changed at all
                const ref = window._fbDoc(window._fbDb, 'users', dealerId, 'audits', auditId);
                const snap = await window._fbGetDoc(ref);
                if (!snap.exists()) return null;
                const rd = snap.data() || {};
                const remoteTs = Number(rd.updatedAtMs || 0);

                // If RAM cache already holds full entries matching this exact server version,
                // skip downloading the entire /entries subcollection (saves hundreds/thousands of reads!)
                if (!forceRemote && localHasEntries && remoteTs > 0 && localSyncedTs >= remoteTs) {
                    const updated = Object.assign({}, localSession, {
                        finalized: !!rd.finalized,
                        last_saved: rd.last_saved || localSession.last_saved || '',
                        audit_remark: rd.audit_remark !== undefined ? rd.audit_remark : (localSession.audit_remark || ''),
                        audit_status: rd.audit_status || localSession.audit_status || (rd.audit_number ? 'generated' : (rd.finalized ? 'closed' : 'open')),
                        status_updated_at: rd.status_updated_at || localSession.status_updated_at || '',
                        reopened_at: rd.reopened_at || localSession.reopened_at || '',
                        closed_at: rd.closed_at || localSession.closed_at || '',
                        job_card_no: rd.job_card_no || localSession.job_card_no || '',
                        auditor_id: rd.auditor_id || localSession.auditor_id || '',
                        auditor_name: rd.auditor_name || localSession.auditor_name || '',
                        auditor_dealer_code: rd.auditor_dealer_code || localSession.auditor_dealer_code || '',
                        auditor_designation: rd.auditor_designation || localSession.auditor_designation || '',
                        auditor_phone: rd.auditor_phone || localSession.auditor_phone || '',
                        auditor_email: rd.auditor_email || localSession.auditor_email || '',
                        auditor_dob: rd.auditor_dob || localSession.auditor_dob || '',
                        auditor_marital_status: rd.auditor_marital_status || localSession.auditor_marital_status || '',
                        audit_number: rd.audit_number || undefined,
                        audit_cancel_count: rd.audit_cancel_count !== undefined ? rd.audit_cancel_count : (localSession.audit_cancel_count || 0),
                        audit_cancel_history: Array.isArray(rd.audit_cancel_history) ? rd.audit_cancel_history : (localSession.audit_cancel_history || []),
                        _entriesLoaded: true,
                        _syncedUpdatedAtMs: remoteTs
                    });
                    if (!updated.audit_number) delete updated.audit_number;
                    if (ramAudits) ramAudits[auditId] = updated;
                    const cachedSummary = computeAuditNotifSummary(updated);
                    if (cachedSummary) {
                        Object.assign(updated, cachedSummary);
                        if (window.dbIndex && window.dbIndex[auditId]) Object.assign(window.dbIndex[auditId], cachedSummary);
                        const needsBackfill = NOTIF_SUMMARY_KEYS.some(k => Number(rd[k]) !== cachedSummary[k]);
                        if (needsBackfill) {
                            const nextTs = Math.max(Date.now(), remoteTs + 1);
                            const patch = Object.assign({
                                finalized: !!updated.finalized,
                                updatedAt: new Date(nextTs).toISOString(),
                                updatedAtMs: nextTs,
                                updatedByDevice: getDeviceId()
                            }, cachedSummary);
                            const bp = writeAuditMetaUpdate(dealerId, auditId, patch)
                                .then(() => {
                                    updated._syncedUpdatedAtMs = nextTs;
                                    if (window.dbIndex && window.dbIndex[auditId]) {
                                        window.dbIndex[auditId]._remoteUpdatedAtMs = nextTs;
                                    }
                                })
                                .catch(e => {
                                    console.warn('[CloudSync] Notif summary backfill warning:', e);
                                    updated._backfillError = e;
                                });
                            if (opts.waitForBackfill) {
                                await bp;
                            }
                        }
                    }
                    return updated;
                }

                // Entries changed on server (or not loaded in RAM yet) — fetch on demand once and store ONLY in RAM
                const rows = await decodeBaseRows(rd.base_rows_json, rd.base_rows_encoding);
                const entriesSnap = await window._fbGetDocs(
                    window._fbCollection(window._fbDb, 'users', dealerId, 'audits', auditId, 'entries')
                );
                const auditData = {};
                const snapMap = {};
                entriesSnap.forEach(d => {
                    const ed = d.data() || {};
                    if (ed.claimNo && !ed.cleared && ed.entry) {
                        auditData[ed.claimNo] = ed.entry;
                        snapMap[ed.claimNo] = {
                            hash: simpleHash(stableStringify(ed.entry)),
                            updatedAtMs: Number(ed.updatedAtMs || 0)
                        };
                    }
                });
                const syncedTs = remoteTs || Date.now();
                metaCache.audits[auditId] = {
                    entriesSnap: snapMap,
                    metaUpdatedAtMs: syncedTs,
                    entriesSyncedAtMs: syncedTs,
                    uploaded: true
                };
                await saveMeta();
                const sessionObj = {
                    month: rd.month || '',
                    year: rd.year || '',
                    finalized: !!rd.finalized,
                    last_saved: rd.last_saved || '',
                    col_map: rd.col_map || {},
                    filtered_data: rows,
                    audit_data: auditData,
                    _entriesLoaded: true,
                    _rowsLoaded: true,
                    _syncedUpdatedAtMs: syncedTs,
                    audit_remark: rd.audit_remark || '',
                    audit_status: rd.audit_status || (rd.audit_number ? 'generated' : (rd.finalized ? 'closed' : 'open')),
                    status_updated_at: rd.status_updated_at || '',
                    reopened_at: rd.reopened_at || '',
                    closed_at: rd.closed_at || '',
                    job_card_no: rd.job_card_no || '',
                    auditor_id: rd.auditor_id || '',
                    auditor_name: rd.auditor_name || '',
                    auditor_dealer_code: rd.auditor_dealer_code || '',
                    auditor_designation: rd.auditor_designation || '',
                    auditor_phone: rd.auditor_phone || '',
                    auditor_email: rd.auditor_email || '',
                    auditor_dob: rd.auditor_dob || '',
                    auditor_marital_status: rd.auditor_marital_status || '',
                    audit_number: rd.audit_number || undefined,
                    audit_cancel_count: rd.audit_cancel_count || 0,
                    audit_cancel_history: Array.isArray(rd.audit_cancel_history) ? rd.audit_cancel_history : [],
                    root_key: rd.root_key || auditId,
                    revision_number: rd.revision_number || 1,
                    created_at: rd.createdAt || new Date().toISOString()
                };
                if (!sessionObj.audit_number) delete sessionObj.audit_number;
                const freshSummary = computeAuditNotifSummary(sessionObj);
                if (freshSummary) {
                    Object.assign(sessionObj, freshSummary);
                    if (window.dbIndex && window.dbIndex[auditId]) Object.assign(window.dbIndex[auditId], freshSummary);
                    const needsSummaryBackfill = NOTIF_SUMMARY_KEYS.some(k => Number(rd[k]) !== freshSummary[k]);
                    if (needsSummaryBackfill) {
                        const nextTs = Math.max(Date.now(), syncedTs + 1);
                        const patch = Object.assign({
                            finalized: !!sessionObj.finalized,
                            updatedAt: new Date(nextTs).toISOString(),
                            updatedAtMs: nextTs,
                            updatedByDevice: getDeviceId()
                        }, freshSummary);
                        const backfillPromise = writeAuditMetaUpdate(dealerId, auditId, patch)
                            .then(() => {
                                sessionObj._syncedUpdatedAtMs = nextTs;
                                if (window.dbIndex && window.dbIndex[auditId]) {
                                    window.dbIndex[auditId]._remoteUpdatedAtMs = nextTs;
                                }
                            })
                            .catch(e => {
                                console.warn('[CloudSync] Notif summary backfill warning:', e);
                                sessionObj._backfillError = e;
                            });
                        if (opts.waitForBackfill) {
                            await backfillPromise;
                        }
                    }
                }
                if (window._sessionRamCache && window._sessionRamCache.audits) {
                    window._sessionRamCache.audits[auditId] = sessionObj;
                }
                scheduleNotifRefresh();
                return sessionObj;
            } catch (err) {
                console.warn('[CloudSync] Fresh fetch failed:', err);
                return null;
            }
        })();
        if (!forceRemote) {
            _inFlightAuditFetches.set(auditId, task);
            task.finally(() => { _inFlightAuditFetches.delete(auditId); });
        }
        return task;
    }

    async function manualSyncNow(options) {
        const silent = !!(options && options.silent);
        if (!isFbReady()) {
            if (!silent && typeof window.showToast === 'function') {
                window.showToast('Sign in online to sync across devices.', 'warning', 3000);
            }
            return;
        }
        updateStatusBadge('syncing');
        const dealerId = getDealerId();
        try {
            await migrateLocalIfNeeded(dealerId);
            await flushQueue();
            updateStatusBadge('synced');
            if (!silent && typeof window.showToast === 'function') {
                window.showToast('All devices are up to date!', 'success', 2200);
            }
        } catch (err) {
            updateStatusBadge('error');
        }
    }

    async function startIfReady() {
        if (!isFbReady()) return false;
        const dealerId = getDealerId();
        if (started && activeDealerId === dealerId) return true;
        started = true;
        activeDealerId = dealerId;

        // Check who owns the local copy on this device ("table owner check")
        const ownerAction = resolveLocalOwnerAction(getLocalOwnerId(), dealerId);
        if (ownerAction === 'wipe_and_switch') {
            ensureStatusPill();
            updateStatusBadge('syncing', 'Switching ID…');
            await clearLocalWorkspaceForAccountSwitch(dealerId);
            if (typeof window.showToast === 'function') {
                window.showToast('New account detected — cleared previous account’s local copy and loading your own data.', 'info', 4000);
            }
            attachListeners(dealerId);
            if (navigator.onLine) {
                updateStatusBadge('synced');
            } else {
                updateStatusBadge('offline');
            }
            return true;
        }
        if (ownerAction === 'claim') {
            setLocalOwnerId(dealerId);
        }

        await loadInternalState();
        ensureStatusPill();
        updateStatusBadge(navigator.onLine ? 'syncing' : 'offline');
        attachListeners(dealerId);
        if (navigator.onLine) {
            await migrateLocalIfNeeded(dealerId);
            await flushQueue();
        }
        return true;
    }

    function init() {
        if (typeof window === 'undefined') return;
        ensureStatusPill();
        window.addEventListener('online', () => {
            if (isFbReady()) {
                updateStatusBadge('syncing');
                if (!started) startIfReady();
                else flushQueue();
            }
        });
        window.addEventListener('offline', () => {
            updateStatusBadge('offline');
        });
        // Poll gently until Firebase auth finishes initializing after login
        let tries = 0;
        const bootTimer = setInterval(() => {
            tries++;
            if (isFbReady()) {
                clearInterval(bootTimer);
                startIfReady().catch(e => console.warn('[CloudSync] Start error:', e));
            } else if (tries > 60) {
                clearInterval(bootTimer);
            }
        }, 1000);
    }

    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', init);
        } else {
            init();
        }
    }

    return {
        name: 'CloudSyncModule',
        version: '1.0.0',
        init,
        startIfReady,
        onSessionSaved,
        watchActiveAudit,
        queueLedgerSync,
        fetchRemoteLedgerPayload,
        commitLedgerPayload,
        deleteLedger,
        deleteAuditWithPin,
        manualSyncNow,
        getPendingCount,
        // Version 3: Manual Save / Modify + Temporary Offline Drafts + Fresh Pull
        countDirtyEntries,
        commitAuditChanges,
        saveTempDraft,
        getTempDraft,
        getAllTempDrafts,
        clearTempDraft,
        fetchFreshAuditSession,
        wipeDeviceBusinessData,
        MANUAL_SAVE_MODE,
        // Pure helpers exported for automated regression tests
        resolveLocalOwnerAction,
        safeDocId,
        diffAuditEntries,
        mergeEntry,
        shouldApplyRemoteMeta,
        chunkString,
        simpleHash,
        stableStringify,
        encodeBaseRows,
        decodeBaseRows,
        NOTIF_SUMMARY_COLLECTION,
        NOTIF_SUMMARY_DOC_ID,
        buildNotifSummaryItem,
        notifSummaryFingerprint,
        applyRemoteNotifSummary,
        syncNotifSummaryFromIndex
    };
}));
