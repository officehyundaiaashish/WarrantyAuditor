// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 4 — LOCAL BACKUP & RESTORE
        // ═══════════════════════════════════════════════════════ââ€¢
        async function getFreightLedgerForBackup() {
            if (window.FreightClaimsModule && typeof window.FreightClaimsModule.whenReady === 'function') {
                try { await window.FreightClaimsModule.whenReady(); } catch (_) { }
            }
            let fc = null;
            try { fc = await localforage.getItem('freight_claims_ledger'); } catch (_) { }
            if (typeof fc === 'string') {
                try { fc = JSON.parse(fc); } catch (_) { fc = null; }
            }
            if (!fc || !Array.isArray(fc.claims)) {
                try {
                    const raw = localStorage.getItem('freight_claims_ledger');
                    if (raw) {
                        const parsed = JSON.parse(raw);
                        if (parsed && Array.isArray(parsed.claims)) fc = parsed;
                    }
                } catch (_) { }
            }
            return (fc && Array.isArray(fc.claims)) ? fc : null;
        }

        async function saveFreightLedgerFromRestore(rawFc) {
            let fc = rawFc;
            if (typeof fc === 'string') {
                try { fc = JSON.parse(fc); } catch (_) { fc = null; }
            }
            if (fc && Array.isArray(fc.claims)) {
                await localforage.setItem('freight_claims_ledger', fc);
                try { localStorage.setItem('freight_claims_ledger', JSON.stringify(fc)); } catch (_) { }
                return fc.claims.length;
            }
            return 0;
        }

        async function backupDatabase() {
            showLoader(true);
            try {
                let backupObj = {};
                const keys = await localforage.keys();
                for (let k of keys) {
                    backupObj[k] = await localforage.getItem(k);
                }
                // Explicitly add MRS & Freight Claims keys to ensure they are present
                backupObj['mrs_ledger'] = await localforage.getItem('mrs_ledger') || [];
                backupObj['mrs_is_locked'] = await localforage.getItem('mrs_is_locked') || 'false';
                const fcData = await getFreightLedgerForBackup();
                if (fcData) backupObj['freight_claims_ledger'] = fcData;
                const ncData = await localforage.getItem('ndms_wc_store_v1');
                if (ncData) backupObj['ndms_wc_store_v1'] = ncData;

                // Core app settings
                backupObj['_secConfig'] = localStorage.getItem('auditor_sec') || "{}";
                backupObj['_autosync'] = localStorage.getItem('gist_autosync') || 'false';
                backupObj['_theme'] = localStorage.getItem('auditor_theme') || 'light';
                backupObj['_accentId'] = localStorage.getItem('auditor_accent_id') || 'blue';
                backupObj['_accentMode'] = localStorage.getItem('auditor_accent_mode') || 'solid';
                backupObj['_customCodes'] = localStorage.getItem('auditor_custom_codes') || '{}';
                // GitHub Gist connection (token encrypted — safe to back up)
                backupObj['_gistTokenEnc'] = localStorage.getItem('gist_token_enc') || '';
                backupObj['_gistId'] = localStorage.getItem('gist_id') || '';
                backupObj['_gistLastSync'] = localStorage.getItem('gist_last_sync') || '';
                backupObj['_gistLastSyncIso'] = localStorage.getItem('gist_last_sync_iso') || '';
                // Google Drive / Firebase last sync
                backupObj['_gdriveLastSync'] = localStorage.getItem('gdrive_last_sync') || '';
                // Supabase Remote Bridge configuration
                backupObj['_supabaseConfig'] = (window.NdmsSupabaseClient && typeof window.NdmsSupabaseClient.exportConfigForBackup === 'function')
                    ? window.NdmsSupabaseClient.exportConfigForBackup()
                    : (localStorage.getItem('supabase_config_v1') || '');
                const jsonStr = JSON.stringify(backupObj);
                const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
                const blobUrl = URL.createObjectURL(blob);
                const dlAnchorElem = document.createElement('a');
                dlAnchorElem.href = blobUrl;
                dlAnchorElem.download = `Auditit_Backup_${new Date().toISOString().split('T')[0]}.json`;
                dlAnchorElem.style.display = 'none';
                document.body.appendChild(dlAnchorElem);
                dlAnchorElem.click();
                document.body.removeChild(dlAnchorElem);
                setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
                showAppAlert("Backup downloaded successfully.");
            } catch (e) { console.warn('Backup failed:', e); showAppAlert("Unable to complete backup right now. Please try again."); }
            showLoader(false);
        }
        function restoreDatabase(event) {
            const file = event.target.files[0]; if (!file) return;
            showAppConfirm("Restore will safely merge this backup file with your existing audits and automatically sync across all devices.\n\nProceed?", () => {
                showLoader(true); const reader = new FileReader();
                reader.onload = async (e) => {
                    try {
                        const data = JSON.parse(e.target.result);
                        if (!data || typeof data !== 'object' || Array.isArray(data)) {
                            showLoader(false);
                            return showAppAlert("Restore aborted: invalid backup file format.\n\nLocal data is untouched.");
                        }
                        const hasValidContent = Object.keys(data).some(k => k.startsWith('audit_'))
                            || (Array.isArray(data['mrs_ledger']) && data['mrs_ledger'].length > 0)
                            || (data['freight_claims_ledger'] && Array.isArray(data['freight_claims_ledger'].claims) && data['freight_claims_ledger'].claims.length > 0)
                            || (data['ndms_wc_store_v1'] && data['ndms_wc_store_v1'].claims && Object.keys(data['ndms_wc_store_v1'].claims).length > 0)
                            || Boolean(data['_customCodes']) || Boolean(data['_secConfig']) || Boolean(data['_supabaseConfig']);
                        if (!hasValidContent) {
                            showLoader(false);
                            return showAppAlert("Restore aborted: backup file appears empty.\n\nLocal data is untouched.");
                        }
                        // SAFE MERGE (same method as live sync — NEVER wipes existing local audits!)
                        const mergedIndex = Object.assign({}, (await localforage.getItem('db_index')) || dbIndex || {});
                        const auditsToSync = [];
                        let restoredFreightCount = 0;
                        let restoredAuditCount = 0;
                        let mergedEntriesCount = 0;

                        for (let key in data) {
                            if (key === '_secConfig') { localStorage.setItem('auditor_sec', data[key]); }
                            else if (key === '_autosync') { localStorage.setItem('gist_autosync', data[key]); }
                            else if (key === '_theme') { localStorage.setItem('auditor_theme', data[key]); applyTheme(data[key]); }
                            else if (key === '_accentId') { if (data[key]) { localStorage.setItem('auditor_accent_id', data[key]); savedAccentId = data[key]; } }
                            else if (key === '_accentMode') { if (data[key]) { localStorage.setItem('auditor_accent_mode', data[key]); savedAccentMode = data[key]; } }
                            else if (key === '_customCodes') {
                                localStorage.setItem('auditor_custom_codes', data[key]);
                                if (window.CloudSyncModule && typeof window.CloudSyncModule.queueLedgerSync === 'function') {
                                    window.CloudSyncModule.queueLedgerSync('custom_codes');
                                }
                            }
                            else if (key === '_gistTokenEnc') { if (data[key]) localStorage.setItem('gist_token_enc', data[key]); }
                            else if (key === '_gistId') { if (data[key]) localStorage.setItem('gist_id', data[key]); }
                            else if (key === '_gistLastSync') { if (data[key]) localStorage.setItem('gist_last_sync', data[key]); }
                            else if (key === '_gistLastSyncIso') { if (data[key]) localStorage.setItem('gist_last_sync_iso', data[key]); }
                            else if (key === '_gdriveLastSync') { if (data[key]) localStorage.setItem('gdrive_last_sync', data[key]); }
                            else if (key === '_supabaseConfig') { if (data[key]) { if (window.NdmsSupabaseClient) window.NdmsSupabaseClient.importConfigFromBackup(data[key]); else localStorage.setItem('supabase_config_v1', typeof data[key] === 'string' ? data[key] : JSON.stringify(data[key])); } }
                            else if (key === 'freight_claims_ledger') {
                                restoredFreightCount = await saveFreightLedgerFromRestore(data[key]);
                                if (window.CloudSyncModule && typeof window.CloudSyncModule.queueLedgerSync === 'function') {
                                    window.CloudSyncModule.queueLedgerSync('freight_claims');
                                }
                            }
                            else if (key === 'mrs_ledger' || key === 'mrs_is_locked') {
                                await localforage.setItem(key, data[key]);
                                if (key === 'mrs_ledger' && window.CloudSyncModule && typeof window.CloudSyncModule.queueLedgerSync === 'function') {
                                    window.CloudSyncModule.queueLedgerSync('mrs_ledger');
                                }
                            }
                            else if (key === 'db_index' && data[key] && typeof data[key] === 'object') {
                                Object.keys(data[key]).forEach(ak => {
                                    if (!mergedIndex[ak]) mergedIndex[ak] = data[key][ak];
                                });
                            }
                            else if (key.startsWith('audit_') && data[key] && typeof data[key] === 'object') {
                                const existingAudit = await localforage.getItem(key);
                                if (!existingAudit) {
                                    await localforage.setItem(key, data[key]);
                                    auditsToSync.push({ key, session: data[key] });
                                    restoredAuditCount++;
                                } else {
                                    // Keep existing base list read-only; merge only missing/newer claim markings
                                    const curAd = existingAudit.audit_data || {};
                                    const bkAd = data[key].audit_data || {};
                                    let changed = false;
                                    Object.keys(bkAd).forEach(claimNo => {
                                        const bkEntry = bkAd[claimNo];
                                        const curEntry = curAd[claimNo];
                                        if (!bkEntry) return;
                                        const bkTs = bkEntry.timestamp ? new Date(bkEntry.timestamp).getTime() : 0;
                                        const curTs = curEntry && curEntry.timestamp ? new Date(curEntry.timestamp).getTime() : 0;
                                        if (!curEntry || bkTs > curTs) {
                                            curAd[claimNo] = bkEntry;
                                            mergedEntriesCount++;
                                            changed = true;
                                        }
                                    });
                                    if (changed) {
                                        existingAudit.audit_data = curAd;
                                        await localforage.setItem(key, existingAudit);
                                        auditsToSync.push({ key, session: existingAudit });
                                    }
                                }
                            }
                            else {
                                await localforage.setItem(key, data[key]);
                            }
                        }

                        dbIndex = mergedIndex;
                        window.dbIndex = dbIndex;
                        await localforage.setItem('db_index', dbIndex);

                        // Push restored items through the exact same per-ID live sync engine
                        if (window.CloudSyncModule && typeof window.CloudSyncModule.onSessionSaved === 'function') {
                            for (const item of auditsToSync) {
                                await window.CloudSyncModule.onSessionSaved(item.key, item.session);
                            }
                        }
                        showLoader(false);
                        showAppAlert(`Backup Merged Safely!\n${restoredAuditCount} new audit(s) added, ${mergedEntriesCount} newer marking(s) merged${restoredFreightCount ? `, ${restoredFreightCount} freight row(s)` : ''}.\nChanges are syncing automatically across your devices.`);
                        setTimeout(() => window.location.reload(), 1800);
                    } catch (err) { showLoader(false); showAppAlert("Restore failed. Invalid backup."); document.getElementById('restore-file').value = ''; }
                }; reader.readAsText(file);
            });
        }

        // --- STATE & GLOBAL UTILS ---
        // localforage.config called at top of script
        let dbIndex = {}; let currentSessionKey = null; let currentData = []; let currentFilteredData = []; let currentAuditData = {}; let colMap = {};
        try {
            Object.defineProperty(window, 'dbIndex', { get() { return dbIndex; }, set(v) { dbIndex = v; }, configurable: true });
            Object.defineProperty(window, 'currentSessionKey', { get() { return currentSessionKey; }, set(v) { currentSessionKey = v; }, configurable: true });
            Object.defineProperty(window, 'currentAuditData', { get() { return currentAuditData; }, set(v) { currentAuditData = v; }, configurable: true });
            Object.defineProperty(window, 'currentData', { get() { return currentData; }, set(v) { currentData = v; }, configurable: true });
            Object.defineProperty(window, 'colMap', { get() { return colMap; }, set(v) { colMap = v; }, configurable: true });
        } catch (e) { }
        let _isNewSession = false; // true = brand new audit, false = resumed draft
        let _sessionSnapshot = null; // deep copy of audit_data at the moment session was opened
        let currentPage = 1; const pageSize = 50; let activeClaimRowIndex = null;

        // Read Only Dashboard State
        let dashCurrentData = []; let dashFilteredData = []; let dashAuditData = {}; let dashColMap = {}; let dashCurrentPage = 1;
        let dashClaimMonthMap = {}; // maps claimNo -> audit month label
        let dashCurrentFilter = 'all';

        // Active Workspace State
        let workspaceCurrentFilter = 'all';

        const DEFAULT_DISCREPANCIES = { "0": "None Found", "1": "Part is clean (Sent HMIL Suspense)", "3": "Part is Missing", "4": "Part Batch Code Mismatch", "5": "Part Not Tagged", "6": "Part Packing Missing", "7": "Related Part Missing to Causal or Affected Part Missing", "8": "Part is Not Defective", "9": "Part is Damaged", "10": "Issue part casual issue. Else Fine [CLN]", "11": "Labour Only Claim [CLN]", "12": "Batch Code not found" };

        let DISCREPANCY_TYPES = DEFAULT_DISCREPANCIES;
        try {
            const custom = JSON.parse(localStorage.getItem('auditor_custom_codes'));
            if (custom && typeof custom === 'object') {
                DISCREPANCY_TYPES = { ...DEFAULT_DISCREPANCIES, ...custom };
            }
        } catch (e) {
            console.warn("Error loading custom codes:", e);
        }

        function isClaimClean(findings) { if (!findings || findings.length === 0) return true; return findings[0].includes("None Found") || findings[0].includes("Sent HMIL Suspense") || findings[0].includes("[CLN]"); }

        function isSuspenseUrgentEntry(entry) {
            if (!entry || !entry.audited) return false;
            return entry.suspense_sent === 'no' || (entry.suspense_pending === true && entry.suspense_sent !== 'done');
        }

        function formatEntryFindings(entry) {
            if (!entry) return '';
            const base = (Array.isArray(entry.findings) ? entry.findings : []).join('; ');
            const bc = entry.batch_code ? String(entry.batch_code).trim().toUpperCase() : '';
            if (!bc || base.toUpperCase().includes(bc)) return base;
            const bd = entry.decoded_prod_date ? String(entry.decoded_prod_date).trim() : '';
            const tag = bd ? `[Batch: ${bc} (${bd})]` : `[Batch: ${bc}]`;
            return base ? `${base} ${tag}` : tag;
        }

        function getNdmsRegNo(row, map) {
            if (!row || !window.NdmsClaimsModule || typeof window.NdmsClaimsModule.lookupRegNo !== 'function') return '';
            const claimNo = (map && map.claim_no && row[map.claim_no]) || row['Claim No'] || '';
            const roNo = (map && map.ro_no && row[map.ro_no]) || row['R/O No'] || '';
            const vinNo = (map && map.vin && row[map.vin]) || row['VIN'] || row['Vin'] || row['vin'] || row['VIN No'] || '';
            return window.NdmsClaimsModule.lookupRegNo({ claimNo, vinNo, roNo }) || '';
        }

        let _ndmsRegPreloadStarted = false;
        function ensureNdmsRegLoaded(rerenderFn) {
            if (_ndmsRegPreloadStarted || !window.NdmsClaimsModule || typeof window.NdmsClaimsModule.ensureLoaded !== 'function') return;
            _ndmsRegPreloadStarted = true;
            window.NdmsClaimsModule.ensureLoaded().then(ok => {
                if (ok && typeof rerenderFn === 'function') rerenderFn();
            }).catch(() => {});
        }

        function isCode1Claim(entry) {
            if (!entry || !entry.audited) return false;
            if (entry.discrepancy_code === '1') return true;
            if (entry.pod_number && isClaimClean(entry.findings)) return true;
            if (entry.remarks && (String(entry.remarks).toLowerCase().includes('hmil') || String(entry.remarks).toLowerCase().includes('suspense'))) return true;
            if (entry.courier_provider && String(entry.courier_provider).includes('Track-On')) return true;
            if (entry.findings && entry.findings.length > 0) {
                const fStr = String(entry.findings[0]).toLowerCase();
                if (fStr.includes('hmil') || fStr.includes('suspense') || fStr.includes('pod:')) return true;
            }
            return false;
        }

        localforage.getItem('db_index').then(val => {
            if (val && typeof val === 'object') {
                const merged = Object.assign({}, val);
                Object.keys(dbIndex || {}).forEach(k => {
                    if (dbIndex[k] && (dbIndex[k]._remoteUpdatedAtMs || !merged[k])) {
                        merged[k] = dbIndex[k];
                    }
                });
                dbIndex = merged;
            }
            window.dbIndex = dbIndex;
        });

        async function saveSessionToDB(sessionData, targetKey) {
            const keyToUse = targetKey || currentSessionKey;
            if (!keyToUse) return;
            dbIndex[keyToUse] = {
                month: sessionData.month,
                year: sessionData.year,
                finalized: sessionData.finalized || false,
                last_saved: sessionData.last_saved,
                audit_remark: sessionData.audit_remark || '',
                audit_status: sessionData.audit_status || dbIndex[keyToUse]?.audit_status || (sessionData.audit_number ? 'generated' : (sessionData.finalized ? 'closed' : 'open')),
                status_updated_at: sessionData.status_updated_at || dbIndex[keyToUse]?.status_updated_at || '',
                reopened_at: sessionData.reopened_at || dbIndex[keyToUse]?.reopened_at || '',
                closed_at: sessionData.closed_at || dbIndex[keyToUse]?.closed_at || '',
                job_card_no: sessionData.job_card_no || dbIndex[keyToUse]?.job_card_no || '',
                auditor_id: sessionData.auditor_id || dbIndex[keyToUse]?.auditor_id || '',
                auditor_name: sessionData.auditor_name || dbIndex[keyToUse]?.auditor_name || '',
                auditor_dealer_code: sessionData.auditor_dealer_code || dbIndex[keyToUse]?.auditor_dealer_code || '',
                auditor_designation: sessionData.auditor_designation || dbIndex[keyToUse]?.auditor_designation || '',
                auditor_phone: sessionData.auditor_phone || dbIndex[keyToUse]?.auditor_phone || '',
                auditor_email: sessionData.auditor_email || dbIndex[keyToUse]?.auditor_email || '',
                auditor_dob: sessionData.auditor_dob || dbIndex[keyToUse]?.auditor_dob || '',
                auditor_marital_status: sessionData.auditor_marital_status || dbIndex[keyToUse]?.auditor_marital_status || '',
                audit_number: sessionData.audit_number || dbIndex[keyToUse]?.audit_number || undefined,
                audit_cancel_count: sessionData.audit_cancel_count || dbIndex[keyToUse]?.audit_cancel_count || 0,
                audit_cancel_history: sessionData.audit_cancel_history || dbIndex[keyToUse]?.audit_cancel_history || [],
                root_key: sessionData.root_key || dbIndex[keyToUse]?.root_key || (keyToUse.includes('_rev_') ? keyToUse.split('_rev_')[0] : keyToUse),
                revision_number: sessionData.revision_number || dbIndex[keyToUse]?.revision_number || (keyToUse.includes('_rev_') ? parseInt(keyToUse.split('_rev_')[1].split('_')[0]) : 1),
                created_at: sessionData.created_at || dbIndex[keyToUse]?.created_at || new Date().toISOString()
            };
            // Persist lightweight notification summary counts on index (never overwrite with empty _entriesLoaded:false)
            if (sessionData._entriesLoaded !== false && sessionData._rowsLoaded !== false && Array.isArray(sessionData.filtered_data)) {
                const _cm = sessionData.col_map || {};
                const _ad = sessionData.audit_data || {};
                let _a = 0, _c = 0, _s = 0;
                const _claimCol = _cm.claim_no || 'Claim No';
                sessionData.filtered_data.forEach(row => {
                    if (!row) return;
                    const _rawCn = row[_claimCol] !== undefined ? row[_claimCol] : row['Claim No'];
                    const _e = (_rawCn !== undefined && _rawCn !== null && _rawCn !== '')
                        ? (_ad[_rawCn] || _ad[String(_rawCn).trim()] || null)
                        : null;
                    if (_e && _e.audited) {
                        _a++;
                        if (isClaimClean(_e.findings)) _c++;
                        if (isSuspenseUrgentEntry(_e)) _s++;
                    }
                });
                sessionData.notif_total = sessionData.filtered_data.length;
                sessionData.notif_clear = _c;
                sessionData.notif_unclear = Math.max(0, _a - _c);
                sessionData.notif_pending = Math.max(0, sessionData.filtered_data.length - _a);
                sessionData.notif_suspense = _s;
            }
            ['notif_total', 'notif_clear', 'notif_unclear', 'notif_pending', 'notif_suspense'].forEach(k => {
                const v = sessionData[k] !== undefined ? sessionData[k] : dbIndex[keyToUse]?.[k];
                const n = Number(v);
                if (v !== undefined && v !== null && Number.isFinite(n) && n >= 0) {
                    dbIndex[keyToUse][k] = Math.floor(n);
                }
            });
            // Remove undefined keys
            if (!dbIndex[keyToUse].audit_number) delete dbIndex[keyToUse].audit_number;
            window.dbIndex = dbIndex;
            if (window._sessionRamCache && window._sessionRamCache.audits) {
                window._sessionRamCache.audits[keyToUse] = sessionData;
            }
            await localforage.setItem('db_index', dbIndex);
            // Only persist full session rows on disk if not yet synced to server (brand-new audit safety).
            // Synced remote audits stay strictly in RAM until logout/refresh.
            if (!sessionData._syncedUpdatedAtMs) {
                await localforage.setItem(keyToUse, sessionData);
            }
            if (window.CloudSyncModule && typeof window.CloudSyncModule.onSessionSaved === 'function') {
                window.CloudSyncModule.onSessionSaved(keyToUse, sessionData);
            }
        }

        async function getSessionFromRamOrStorage(key) {
            if (!key) return null;
            if (window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[key]) {
                return window._sessionRamCache.audits[key];
            }
            if (typeof localforage !== 'undefined') {
                const stored = await localforage.getItem(key);
                if (stored && window._sessionRamCache && window._sessionRamCache.audits) {
                    window._sessionRamCache.audits[key] = stored;
                }
                return stored || null;
            }
            return null;
        }
        window.getSessionFromRamOrStorage = getSessionFromRamOrStorage;

        window.getActiveAuditSnapshot = function () {
            return {
                key: currentSessionKey,
                auditData: currentAuditData || {},
                rows: currentData || [],
                colMap: colMap || {}
            };
        };

        window.syncActiveWorkspaceFromDB = function (sessionKey, updatedSession) {
            if (!sessionKey || currentSessionKey !== sessionKey || !updatedSession) return;
            currentAuditData = updatedSession.audit_data || {};
            if (Array.isArray(updatedSession.filtered_data)) {
                currentData = updatedSession.filtered_data;
            }
            if (updatedSession.col_map) {
                colMap = updatedSession.col_map;
            }
            if (typeof applyWorkspaceFilters === 'function') applyWorkspaceFilters(true);
            if (typeof updateStats === 'function') updateStats();
        };
