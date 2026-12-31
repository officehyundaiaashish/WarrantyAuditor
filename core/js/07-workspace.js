// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 7 — AUDIT WORKSPACE
        // ═══════════════════════════════════════════════════════ââ€¢
        function startNewAudit() {
            const fileInput = document.getElementById('audit-file'); const fromDate = document.getElementById('audit-from'); const toDate = document.getElementById('audit-to');

            let hasError = false;
            if (!fromDate.value) { highlightError(document.querySelector('#mp-from .mp-display')); hasError = true; }
            if (!toDate.value) { highlightError(document.querySelector('#mp-to .mp-display')); hasError = true; }
            if (!fileInput.files.length) { highlightError(fileInput); hasError = true; }

            if (hasError) return showAppAlert("Please fill in all highlighted fields.");

            showLoader(true);

            // Date Month Year formatting (DD MMM YYYY) — parse YYYY-MM-DD in local timezone to avoid UTC shift
            const formatDateMonthYear = d => {
                const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
                const dt = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(d);
                return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
            };
            const fromStr = formatDateMonthYear(fromDate.value); const toStr = formatDateMonthYear(toDate.value);
            const periodString = fromStr === toStr ? fromStr : fromStr + ' – ' + toStr;

            const reader = new FileReader();
            reader.onload = async function (e) {
                try {
                    const data = new Uint8Array(e.target.result); const workbook = XLSX.read(data, { type: 'array' });
                    let jsonData = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: "" });
                    if (jsonData.length === 0) throw new Error("File empty.");
                    colMap = detectColumns(Object.keys(jsonData[0])); if (!colMap.claim_no) throw new Error("Could not detect Claim No column.");

                    // ◀◀ Smart Month Validation ◀◀
                    const fromDt = new Date(fromDate.value);
                    const toDt = new Date(toDate.value);
                    const dateCheck = detectFileDateMonth(jsonData, colMap);
                    if (dateCheck) {
                        const fileMonthName = new Date(dateCheck.fileYear, dateCheck.fileMonth, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
                        // Check if file's majority month falls within the selected audit period
                        const fileDate = new Date(dateCheck.fileYear, dateCheck.fileMonth, 1);
                        const fromMonth = new Date(fromDt.getFullYear(), fromDt.getMonth(), 1);
                        const toMonth = new Date(toDt.getFullYear(), toDt.getMonth(), 1);
                        const isMatch = fileDate >= fromMonth && fileDate <= toMonth;
                        if (!isMatch) {
                            showLoader(false);
                            const selectedPeriod = fromStr === toStr ? fromStr : `${fromStr} to ${toStr}`;
                            return showAppAlert(
                                `Wrong File — Month Mismatch!\n\n` +
                                `You selected audit period: ${selectedPeriod}\n` +
                                `But this file contains data for: ${fileMonthName}\n\n` +
                                `Column detected: "${dateCheck.colUsed}" (${dateCheck.matchCount} rows matched)\n\n` +
                                `Please upload the correct file for ${selectedPeriod}.`
                            );
                        }
                    }

                    const filteredData = jsonData.filter(row => {
                        const type = String(row[colMap.claim_type] || "").toUpperCase(); const amt = parseFloat(row[colMap.amount]) || 0; const desc = String(row[colMap.part_desc] || "").toUpperCase();
                        if (type.includes("FREE SERVICE") || type.includes("FSC")) return false;
                        if (type.includes("CAMPAIGN") && amt < 300 && !desc.includes("POWER WINDOW") && !desc.includes("FUEL PUMP")) return false;
                        return true;
                    });

                    // Mandatory server-side auditor profile verification before allocating Job Card or creating a new audit
                    const _verifiedAuditor = await ensureAuditorProfileForNewAudit({ alreadyLoading: true });
                    if (!_verifiedAuditor) return;

                    // Always save filtered data only — no raw/unfiltered data stored ever
                    currentData = filteredData;
                    currentSessionKey = `audit_${fromDate.value}_${toDate.value}_${Date.now()}`;
                    const _nowIsoJC = new Date().toISOString();
                    const _ymJC = (fromDate.value || _nowIsoJC).slice(0, 7).replace('-', '');
                    let _autoJobCardNo = '';
                    if (navigator.onLine && window._fbRunTransaction && window._fbDb && window._fbDoc && window._fbUser && window._fbUser.email) {
                        const _jcDealerId = String(window._fbUser.email).split('@')[0].toUpperCase();
                        const _jcCounterRef = window._fbDoc(window._fbDb, 'users', _jcDealerId, 'counters', 'job_card');
                        // Seed max existing numeric sequence (e.g. JC-202609-0013 -> 13) if counter doc is created for the first time
                        let _seedMaxSeq = 0;
                        try {
                            Object.values(dbIndex || {}).forEach(m => {
                                const jc = String((m && m.job_card_no) || '').trim();
                                const match = jc.match(/^JC-\d{6}-(\d{4,})$/);
                                if (match) {
                                    const n = parseInt(match[1], 10);
                                    if (Number.isFinite(n) && n > _seedMaxSeq) _seedMaxSeq = n;
                                }
                            });
                        } catch (_) {}
                        try {
                            _autoJobCardNo = await window._fbRunTransaction(window._fbDb, async (tx) => {
                                const cSnap = await tx.get(_jcCounterRef);
                                const prevSeq = (cSnap && cSnap.exists())
                                    ? Number((cSnap.data() || {}).lastSeq || 0)
                                    : _seedMaxSeq;
                                const nextSeq = Math.max(0, prevSeq) + 1;
                                const nextJC = `JC-${_ymJC}-${String(nextSeq).padStart(4, '0')}`;
                                const payload = {
                                    lastSeq: nextSeq,
                                    lastJobCardNo: nextJC,
                                    updatedAt: _nowIsoJC,
                                    updatedByUid: window._fbUser.uid
                                };
                                if (cSnap && cSnap.exists()) tx.update(_jcCounterRef, payload);
                                else tx.set(_jcCounterRef, payload);
                                return nextJC;
                            });
                            if (typeof window._recordOpsExternal === 'function') window._recordOpsExternal('JC Counter');
                        } catch (jcErr) {
                            showLoader(false);
                            return showAppAlert(getFriendlyFirebaseError(jcErr, 'Unable to assign a Job Card number right now. Please check your connection and try again.'));
                        }
                    } else {
                        showLoader(false);
                        return showAppAlert('Internet connection is required to create a new audit and get the next sequential Job Card number online.');
                    }
                    currentAuditData = {}; workspaceCurrentFilter = 'all'; currentFilteredData = [...currentData]; currentPage = 1; _isNewSession = true; _sessionSnapshot = null;
                    const sessionToSave = {
                        month: periodString, year: '',
                        last_saved: new Date().toLocaleString(),
                        finalized: false,
                        audit_status: 'open',
                        status_updated_at: _nowIsoJC,
                        job_card_no: _autoJobCardNo,
                        created_at: _nowIsoJC,
                        auditor_id: _verifiedAuditor.auditorId,
                        auditor_name: _verifiedAuditor.name || '',
                        auditor_dealer_code: _verifiedAuditor.dealerCode || '',
                        auditor_designation: _verifiedAuditor.designation || '',
                        auditor_phone: _verifiedAuditor.phone || '',
                        auditor_email: _verifiedAuditor.email || '',
                        auditor_dob: _verifiedAuditor.dob || '',
                        auditor_marital_status: _verifiedAuditor.maritalStatus || '',
                        col_map: colMap, audit_data: currentAuditData,
                        filtered_data: filteredData   // Only filtered rows saved — never raw
                    };
                    if (window.FreightClaimsModule && typeof window.FreightClaimsModule.whenReady === 'function') {
                        await window.FreightClaimsModule.whenReady();
                    }
                    if (window.FreightClaimsModule && typeof window.FreightClaimsModule.syncSession === 'function') {
                        window.FreightClaimsModule.syncSession(sessionToSave, filteredData, colMap);
                    }
                    autoMarkTmaLabourClaims(sessionToSave, filteredData, colMap);
                    currentAuditData = sessionToSave.audit_data;
                    _sessionSnapshot = JSON.parse(JSON.stringify(currentAuditData || {}));
                    await saveSessionToDB(sessionToSave);
                    if (window.CloudSyncModule && typeof window.CloudSyncModule.onSessionSaved === 'function') {
                        window.CloudSyncModule.onSessionSaved(currentSessionKey, sessionToSave, { isNewAuditCreate: true });
                    }
                    updateWorkspaceDirtyUI();
                    showToast(`${filteredData.length} claims loaded (filtered).`, 'success', 3000);
                    { const _wt = document.getElementById('workspace-title'); _wt.innerText = formatShortMonthTitle(periodString); _wt.title = periodString; } showLoader(false); showScreen('screen-workspace'); updateStats(); renderTablePage();

                } catch (err) { showLoader(false); console.warn('Action error:', err); showAppAlert(toFriendlySaveError(err && err.message ? err.message : err)); }
            }; setTimeout(() => reader.readAsArrayBuffer(fileInput.files[0]), 50);
        }

        // --- WORKSPACE ACTIVE STATE & FILTERS (Version 3: Manual Save / Discard / Temp Offline Draft) ---
        function getWorkspaceDirtyCount() {
            if (window.CloudSyncModule && typeof window.CloudSyncModule.countDirtyEntries === 'function') {
                return window.CloudSyncModule.countDirtyEntries(_sessionSnapshot || {}, currentAuditData || {});
            }
            return JSON.stringify(_sessionSnapshot || {}) === JSON.stringify(currentAuditData || {}) ? 0 : 1;
        }

        let _autoTempDraftTimer = null;
        function _flushAutoTempDraft() {
            if (!currentSessionKey || !window.CloudSyncModule || typeof window.CloudSyncModule.saveTempDraft !== 'function') return;
            if (getWorkspaceDirtyCount() <= 0) return;
            const titleEl = document.getElementById('workspace-title');
            window.CloudSyncModule.saveTempDraft(currentSessionKey, currentAuditData, titleEl ? titleEl.innerText : '').catch(() => {});
        }
        window.addEventListener('pagehide', _flushAutoTempDraft);
        window.addEventListener('beforeunload', _flushAutoTempDraft);

        function updateWorkspaceDirtyUI() {
            const btn = document.getElementById('ws-save-btn');
            const lbl = document.getElementById('ws-save-label');
            if (!btn || !lbl) return;
            const n = getWorkspaceDirtyCount();
            if (n > 0) {
                btn.style.display = 'inline-flex';
                lbl.textContent = `Save (${n})`;
                btn.title = `Save ${n} unsaved change${n === 1 ? '' : 's'}`;
                // Crash/battery-off safety: auto-save a local temp draft (0 server calls!)
                clearTimeout(_autoTempDraftTimer);
                _autoTempDraftTimer = setTimeout(_flushAutoTempDraft, 600);
            } else {
                btn.style.display = 'none';
                clearTimeout(_autoTempDraftTimer);
            }
        }

        function toFriendlySaveError(rawErr) {
            const msg = String(rawErr || '').toLowerCase();
            if (!navigator.onLine || /offline|network|fetch|failed to get document|unavailable/.test(msg)) {
                return 'Your internet connection looks unstable right now. Nothing was lost — you can save a temporary draft on this phone and try again once signal returns.';
            }
            if (/permission|unauthenticated|auth|expired|forbidden|401|403/.test(msg)) {
                return 'Your login session needs a quick refresh. Please sign in again and retry — nothing was lost.';
            }
            if (/too large|exceed|quota|resource-exhausted|size/.test(msg)) {
                return 'This update is a little too large to save in one go. Please try saving smaller batches or contact support.';
            }
            if (/timeout|deadline|aborted|busy/.test(msg)) {
                return 'It took too long to reach the system right now. Please wait a moment and tap Save again.';
            }
            return 'Something unexpected interrupted saving. Your edits are still right here on screen — please try again in a moment.';
        }

        function showSaveResultDialog(type, title, message, options) {
            const opts = options || {};
            // Only keep blocking modal when caller explicitly provides interactive actions
            if (!opts.onSaveTemp && !opts.requireAck) {
                _showSpringToast(message, type || 'info', title || '', opts.duration || 0);
                if (typeof opts.onClose === 'function') opts.onClose();
                return;
            }
            const isOk = type === 'success';
            const isWarn = type === 'warning';
            const isInfo = type === 'info';
            const accent = isOk ? '#10b981' : (isWarn ? '#f59e0b' : (isInfo ? 'var(--primary, #3b82f6)' : '#ef4444'));
            const bgTint = isOk
                ? 'rgba(16,185,129,0.14)'
                : (isWarn ? 'rgba(245,158,11,0.15)' : (isInfo ? 'rgba(59,130,246,0.14)' : 'rgba(239,68,68,0.13)'));
            const ringTint = isOk
                ? 'rgba(16,185,129,0.08)'
                : (isWarn ? 'rgba(245,158,11,0.09)' : (isInfo ? 'rgba(59,130,246,0.08)' : 'rgba(239,68,68,0.08)'));
            const iconSvg = isOk
                ? `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="${accent}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`
                : (isWarn
                    ? `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="${accent}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`
                    : `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="${accent}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`);

            const innerHtml = `
                <div style="width:62px;height:62px;margin:0 auto 14px;border-radius:50%;background:${bgTint};display:flex;align-items:center;justify-content:center;box-shadow:0 0 0 6px ${ringTint};">
                    ${iconSvg}
                </div>
                <div style="font-size:1.08rem;font-weight:800;margin-bottom:6px;letter-spacing:-0.01em;">${title}</div>
                <p style="font-size:0.84rem;color:var(--text-muted);line-height:1.5;margin:0 0 18px;">${message}</p>
                <div style="display:flex;flex-direction:column;gap:8px;">
                    ${opts.onSaveTemp ? `<button type="button" id="ws-res-temp-btn" class="btn" style="margin:0;width:100%;color:#b45309;border-color:rgba(245,158,11,0.45);font-weight:700;">Save Temporary Draft on Device</button>` : ''}
                    <button type="button" id="ws-res-ok-btn" class="btn primary" style="margin:0;width:100%;background:${isOk ? accent : (isWarn ? '#d97706' : 'var(--primary)')};border-color:${isOk ? accent : (isWarn ? '#d97706' : 'var(--primary)')};color:#fff;font-weight:700;padding:11px 16px;">${isOk ? 'Done' : 'Got It'}</button>
                </div>`;

            let modal = document.getElementById('ws-result-modal');
            let card = null;
            if (modal) {
                // Update in-place to prevent any open/close flicker when messages arrive back-to-back
                if (modal._autoTimer) clearTimeout(modal._autoTimer);
                card = modal.querySelector('.ws-res-card');
                if (card) card.innerHTML = innerHtml;
            } else {
                modal = document.createElement('div');
                modal.id = 'ws-result-modal';
                modal.style.cssText = 'position:fixed;inset:0;z-index:10070;background:rgba(15,23,42,0.52);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:18px;animation:waResFade 0.18s ease;';
                modal.innerHTML = `
                    <style>
                        @keyframes waResFade { from { opacity:0; } to { opacity:1; } }
                        @keyframes waResPop { 0% { opacity:0; transform:scale(0.88) translateY(8px); } 100% { opacity:1; transform:scale(1) translateY(0); } }
                    </style>
                    <div class="ws-res-card" style="background:var(--surface);color:var(--text-main);border:1px solid var(--border);border-radius:22px;padding:24px 22px 20px;width:100%;max-width:340px;text-align:center;box-shadow:0 24px 56px rgba(15,23,42,0.28);animation:waResPop 0.24s cubic-bezier(0.22,1,0.36,1);">
                        ${innerHtml}
                    </div>`;
                document.body.appendChild(modal);
            }

            const close = () => {
                if (modal._autoTimer) clearTimeout(modal._autoTimer);
                if (modal.classList.contains('is-closing')) return;
                modal.classList.add('is-closing');
                setTimeout(() => {
                    modal.remove();
                    if (typeof opts.onClose === 'function') opts.onClose();
                }, 155);
            };
            modal.onclick = (e) => { if (e.target === modal) close(); };
            const okBtn = modal.querySelector('#ws-res-ok-btn');
            if (okBtn) okBtn.onclick = close;
            if (opts.onSaveTemp) {
                const tempBtn = modal.querySelector('#ws-res-temp-btn');
                if (tempBtn) tempBtn.onclick = () => {
                    if (modal._autoTimer) clearTimeout(modal._autoTimer);
                    modal.remove();
                    opts.onSaveTemp();
                };
            }
            if (opts.autoCloseMs && Number(opts.autoCloseMs) > 0) {
                modal._autoTimer = setTimeout(close, Number(opts.autoCloseMs));
            }
        }

        async function saveWorkspaceChanges(afterSuccess) {
            if (!currentSessionKey) return;
            const dirtyCount = getWorkspaceDirtyCount();
            if (dirtyCount === 0) {
                showSaveResultDialog('success', 'Already Up to Date', 'There are no new changes waiting to be saved.', { onClose: afterSuccess });
                return;
            }
            showLoader(true);
            try {
                const session = await getSessionFromRamOrStorage(currentSessionKey);
                if (!session) throw new Error('missing_local_session');
                session.audit_data = JSON.parse(JSON.stringify(currentAuditData || {}));
                session.last_saved = new Date().toLocaleString();

                if (window.CloudSyncModule && typeof window.CloudSyncModule.commitAuditChanges === 'function') {
                    const res = await window.CloudSyncModule.commitAuditChanges(currentSessionKey, session, _sessionSnapshot || {});
                    if (res && res.ok) {
                        session._entriesLoaded = true;
                        session._rowsLoaded = true;
                        if (window._sessionRamCache && window._sessionRamCache.audits) {
                            window._sessionRamCache.audits[currentSessionKey] = session;
                        }
                        if (dbIndex && dbIndex[currentSessionKey]) {
                            dbIndex[currentSessionKey].last_saved = session.last_saved;
                            ['notif_total', 'notif_clear', 'notif_unclear', 'notif_pending', 'notif_suspense'].forEach(k => {
                                if (session[k] !== undefined && Number.isFinite(Number(session[k]))) {
                                    dbIndex[currentSessionKey][k] = Math.floor(Number(session[k]));
                                }
                            });
                            await localforage.setItem('db_index', dbIndex);
                        }
                        // Remove any stale disk copy now that server holds the latest saved version
                        localforage.removeItem(currentSessionKey).catch(() => {});
                        _sessionSnapshot = JSON.parse(JSON.stringify(currentAuditData || {}));
                        updateWorkspaceDirtyUI();
                        if (typeof updateStats === 'function') updateStats();
                        if (typeof loadDashboardNotifications === 'function') loadDashboardNotifications();
                        if (typeof window._trackActiveScreenTab === 'function') window._trackActiveScreenTab('screen-workspace');
                        if (typeof window._updateSessionOpsUI === 'function') window._updateSessionOpsUI();
                        showLoader(false);
                        showSaveResultDialog(
                            'success',
                            'Saved Successfully!',
                            `All <b>${dirtyCount}</b> change${dirtyCount === 1 ? '' : 's'} ${dirtyCount === 1 ? 'has' : 'have'} been updated safely.`,
                            { onClose: afterSuccess }
                        );
                        return;
                    }
                    if (res && res.offline) {
                        showLoader(false);
                        showOfflineSaveChoiceDialog(dirtyCount, afterSuccess);
                        return;
                    }
                    throw new Error((res && res.error) || 'save_failed');
                }
                session._entriesLoaded = true;
                session._rowsLoaded = true;
                if (window._sessionRamCache && window._sessionRamCache.audits) {
                    window._sessionRamCache.audits[currentSessionKey] = session;
                }
                _sessionSnapshot = JSON.parse(JSON.stringify(currentAuditData || {}));
                updateWorkspaceDirtyUI();
                if (typeof updateStats === 'function') updateStats();
                if (typeof loadDashboardNotifications === 'function') loadDashboardNotifications();
                if (typeof window._trackActiveScreenTab === 'function') window._trackActiveScreenTab('screen-workspace');
                showLoader(false);
                showSaveResultDialog(
                    'success',
                    'Saved Successfully!',
                    `All <b>${dirtyCount}</b> change${dirtyCount === 1 ? '' : 's'} ${dirtyCount === 1 ? 'has' : 'have'} been saved.`,
                    { onClose: afterSuccess }
                );
            } catch (err) {
                showLoader(false);
                const friendlyMsg = toFriendlySaveError(err && err.message ? err.message : err);
                showSaveResultDialog('error', "Couldn't Save Changes", friendlyMsg, {
                    onSaveTemp: async () => {
                        const titleEl = document.getElementById('workspace-title');
                        if (window.CloudSyncModule && typeof window.CloudSyncModule.saveTempDraft === 'function') {
                            await window.CloudSyncModule.saveTempDraft(currentSessionKey, currentAuditData, titleEl ? titleEl.innerText : '');
                        }
                        if (typeof showToast === 'function') showToast('Saved temporary draft on this device.', 'warning', 3200);
                        if (typeof afterSuccess === 'function') afterSuccess();
                    }
                });
            }
        }

        function showOfflineSaveChoiceDialog(dirtyCount, afterAction) {
            const existing = document.getElementById('ws-unsaved-modal');
            if (existing) existing.remove();
            const modal = document.createElement('div');
            modal.id = 'ws-unsaved-modal';
            modal.style.cssText = 'position:fixed;inset:0;z-index:10060;background:rgba(15,23,42,0.58);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;';
            modal.innerHTML = `
                <div style="background:var(--surface);color:var(--text-main);border:1px solid var(--border);border-radius:18px;padding:20px;width:100%;max-width:360px;box-shadow:0 24px 48px rgba(0,0,0,0.28);">
                    <div style="font-size:1.02rem;font-weight:800;margin-bottom:6px;">No Internet Right Now</div>
                    <p style="font-size:0.84rem;color:var(--text-muted);line-height:1.45;margin:0 0 16px;">Your <b>${dirtyCount}</b> change${dirtyCount === 1 ? '' : 's'} could not be saved yet because there is no internet connection. You can save them as a temporary draft on this phone until signal comes back.</p>
                    <div style="display:flex;flex-direction:column;gap:8px;">
                        <button type="button" id="ws-off-temp-btn" class="btn primary" style="margin:0;width:100%;background:#f59e0b;border-color:#f59e0b;color:#fff;">Save Temporary Draft on Device</button>
                        <button type="button" id="ws-off-stay-btn" class="btn" style="margin:0;width:100%;">Keep Editing</button>
                    </div>
                </div>`;
            document.body.appendChild(modal);
            document.getElementById('ws-off-temp-btn').onclick = async () => {
                modal.remove();
                const titleEl = document.getElementById('workspace-title');
                if (window.CloudSyncModule && typeof window.CloudSyncModule.saveTempDraft === 'function') {
                    await window.CloudSyncModule.saveTempDraft(currentSessionKey, currentAuditData, titleEl ? titleEl.innerText : '');
                }
                if (typeof showToast === 'function') showToast('Saved temporary draft on this device. Open it when internet returns to save.', 'warning', 4000);
                if (typeof afterAction === 'function') afterAction();
            };
            document.getElementById('ws-off-stay-btn').onclick = () => modal.remove();
        }

        function requestExitWorkspace() {
            const dirtyCount = getWorkspaceDirtyCount();
            if (dirtyCount === 0) {
                showScreen('screen-menu');
                return;
            }
            const existing = document.getElementById('ws-unsaved-modal');
            if (existing) existing.remove();
            const modal = document.createElement('div');
            modal.id = 'ws-unsaved-modal';
            modal.style.cssText = 'position:fixed;inset:0;z-index:10060;background:rgba(15,23,42,0.58);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;';
            modal.innerHTML = `
                <div style="background:var(--surface);color:var(--text-main);border:1px solid var(--border);border-radius:18px;padding:20px;width:100%;max-width:360px;box-shadow:0 24px 48px rgba(0,0,0,0.28);">
                    <div style="font-size:1.02rem;font-weight:800;margin-bottom:6px;">Unsaved Changes (${dirtyCount})</div>
                    <p style="font-size:0.84rem;color:var(--text-muted);line-height:1.45;margin:0 0 16px;">You made <b>${dirtyCount}</b> change${dirtyCount === 1 ? '' : 's'} that ${dirtyCount === 1 ? 'is' : 'are'} not saved yet. What would you like to do before leaving?</p>
                    <div style="display:flex;flex-direction:column;gap:8px;">
                        <button type="button" id="ws-exit-save" class="btn primary" style="margin:0;width:100%;background:#10b981;border-color:#10b981;color:#fff;">Save Changes &amp; Exit</button>
                        <button type="button" id="ws-exit-temp" class="btn" style="margin:0;width:100%;color:#b45309;border-color:rgba(245,158,11,0.45);">Save Temporary Draft on Device</button>
                        <button type="button" id="ws-exit-discard" class="btn danger" style="margin:0;width:100%;">Discard All (${dirtyCount})</button>
                        <button type="button" id="ws-exit-cancel" class="btn" style="margin:0;width:100%;">Keep Editing</button>
                    </div>
                </div>`;
            document.body.appendChild(modal);

            document.getElementById('ws-exit-save').onclick = () => {
                modal.remove();
                saveWorkspaceChanges(() => showScreen('screen-menu'));
            };
            document.getElementById('ws-exit-temp').onclick = async () => {
                modal.remove();
                const titleEl = document.getElementById('workspace-title');
                if (window.CloudSyncModule && typeof window.CloudSyncModule.saveTempDraft === 'function') {
                    await window.CloudSyncModule.saveTempDraft(currentSessionKey, currentAuditData, titleEl ? titleEl.innerText : '');
                }
                if (typeof showToast === 'function') showToast('Saved temporary draft on this device.', 'warning', 3000);
                showScreen('screen-menu');
            };
            document.getElementById('ws-exit-discard').onclick = () => {
                modal.remove();
                showAppConfirm(
                    `Are you sure?\n\nAll ${dirtyCount} unsaved change${dirtyCount === 1 ? '' : 's'} will be lost forever.`,
                    async () => {
                        if (window.CloudSyncModule && typeof window.CloudSyncModule.clearTempDraft === 'function') {
                            await window.CloudSyncModule.clearTempDraft(currentSessionKey);
                        }
                        currentAuditData = JSON.parse(JSON.stringify(_sessionSnapshot || {}));
                        if (window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[currentSessionKey]) {
                            window._sessionRamCache.audits[currentSessionKey].audit_data = JSON.parse(JSON.stringify(currentAuditData));
                        }
                        updateWorkspaceDirtyUI();
                        showScreen('screen-menu');
                    }
                );
            };
            document.getElementById('ws-exit-cancel').onclick = () => modal.remove();
        }

        async function discardWorkspace() {
            const dirtyCount = getWorkspaceDirtyCount();
            const msg = _isNewSession
                ? "Discard this new audit?\n\nAre you sure? Everything entered here will be lost forever."
                : (dirtyCount > 0
                    ? `Discard all ${dirtyCount} unsaved change${dirtyCount === 1 ? '' : 's'}?\n\nAre you sure? Everything you edited since opening this screen will be lost forever.`
                    : "No unsaved changes right now.\n\nReturn to the menu?");

            showAppConfirm(msg, async () => {
                showLoader(true);
                if (window.CloudSyncModule && typeof window.CloudSyncModule.clearTempDraft === 'function') {
                    await window.CloudSyncModule.clearTempDraft(currentSessionKey);
                }
                if (_isNewSession) {
                    const delKey = currentSessionKey;
                    await localforage.removeItem(delKey);
                    if (window._sessionRamCache && window._sessionRamCache.audits) {
                        delete window._sessionRamCache.audits[delKey];
                    }
                    delete dbIndex[delKey];
                    await localforage.setItem('db_index', dbIndex);
                    if (window.CloudSyncModule && typeof window.CloudSyncModule.deleteAuditWithPin === 'function') {
                        await window.CloudSyncModule.deleteAuditWithPin([delKey], 'Discarded new audit');
                    }
                    currentData = []; currentAuditData = {}; currentSessionKey = null;
                } else {
                    currentAuditData = JSON.parse(JSON.stringify(_sessionSnapshot || {}));
                    const session = await getSessionFromRamOrStorage(currentSessionKey);
                    if (session) {
                        session.audit_data = JSON.parse(JSON.stringify(currentAuditData));
                        if (!session._syncedUpdatedAtMs) {
                            await localforage.setItem(currentSessionKey, session);
                        }
                    }
                }
                updateWorkspaceDirtyUI();
                showLoader(false);
                showScreen('screen-menu');
            });
        }
        function handleSearch() { applyWorkspaceFilters(); }
        function changePage(dir) { const maxPage = Math.ceil(currentFilteredData.length / pageSize) || 1; currentPage = Math.max(1, Math.min(currentPage + dir, maxPage)); renderTablePage(); }

        function toggleSuspenseNotif(scope) {
            if (scope === 'dash') {
                setDashFilter(dashCurrentFilter === 'suspense' ? 'all' : 'suspense');
            } else {
                setWorkspaceFilter(workspaceCurrentFilter === 'suspense' ? 'all' : 'suspense');
            }
        }

        function setWorkspaceFilter(filterType) {
            workspaceCurrentFilter = filterType;
            updateFilterPanelBadge('ws', filterType);
            document.querySelectorAll('.ws-filter-btn').forEach(b => b.classList.remove('active-filter'));
            const btn = document.getElementById('ws-filter-' + filterType);
            if (btn) btn.classList.add('active-filter');
            applyWorkspaceFilters();
        }

        let lastWorkspaceScrollTop = 0;
        let lastWindowScrollTop = 0;

        function saveWorkspaceScrollPos() {
            const tableWrap = document.querySelector('#screen-workspace .table-wrap');
            lastWorkspaceScrollTop = tableWrap ? tableWrap.scrollTop : 0;
            lastWindowScrollTop = window.scrollY || document.documentElement.scrollTop;
        }

        function restoreWorkspaceScrollPos() {
            requestAnimationFrame(() => {
                const tableWrap = document.querySelector('#screen-workspace .table-wrap');
                if (tableWrap) tableWrap.scrollTop = lastWorkspaceScrollTop;
                if (lastWindowScrollTop) window.scrollTo({ top: lastWindowScrollTop, behavior: 'instant' });
            });
        }

        function applyWorkspaceFilters(preservePage = false) {
            const savedPage = currentPage;
            const q = document.getElementById('search-claim').value.toUpperCase().trim();
            const fieldEl = document.getElementById('ws-search-field');
            const field = fieldEl ? fieldEl.value : 'claim_no';
            currentFilteredData = currentData.filter(row => {
                const claimNo = row[colMap.claim_no];
                const entry = currentAuditData[claimNo] || {};
                if (!matchesSearchByField(row, colMap, entry, q, field)) return false;
                const isClear = entry.audited && isClaimClean(entry.findings);
                const isAudited = entry.audited;

                if (workspaceCurrentFilter === 'clean') return isClear;
                if (workspaceCurrentFilter === 'clean_sent_hmil') return isCode1Claim(entry);
                if (workspaceCurrentFilter === 'unclear') return isAudited && !isClear;
                if (workspaceCurrentFilter === 'pending') return !isAudited;
                if (workspaceCurrentFilter === 'suspense') { const e2 = currentAuditData[claimNo] || {}; return isSuspenseUrgentEntry(e2); }
                if (workspaceCurrentFilter === 'send_to_hmi') return !!(window.FreightClaimsModule && window.FreightClaimsModule.isSendToHmi && window.FreightClaimsModule.isSendToHmi(claimNo));
                if (workspaceCurrentFilter === 'sublet') return isSubletRow(row, colMap);
                return true;
            });

            const maxPage = Math.ceil(currentFilteredData.length / pageSize) || 1;
            if (preservePage) {
                currentPage = Math.max(1, Math.min(savedPage, maxPage));
            } else {
                currentPage = 1;
            }
            renderTablePage();
            if (preservePage) {
                restoreWorkspaceScrollPos();
            }
        }

        function updateStats() {
            let audited = 0; let clear = 0; let cleanSentHmilCount = 0; let suspenseUrgent = 0; let sendToHmiCount = 0; let subletCount = 0;
            let amtAudited = 0, amtUnclear = 0, amtPending = 0;

            currentData.forEach(row => {
                const claimNo = row[colMap.claim_no];
                const entry = currentAuditData[claimNo];
                const amt = parseAmt(row[colMap.amount]);
                if (isCode1Claim(entry)) {
                    cleanSentHmilCount++;
                }
                if (window.FreightClaimsModule && window.FreightClaimsModule.isSendToHmi && window.FreightClaimsModule.isSendToHmi(claimNo)) {
                    sendToHmiCount++;
                }
                if (isSubletRow(row, colMap)) {
                    subletCount++;
                }

                if (entry && entry.audited) {
                    audited++;
                    amtAudited += amt;
                    if (isClaimClean(entry.findings)) { clear++; } else { amtUnclear += amt; }
                    // Count urgent suspense items
                    if (isSuspenseUrgentEntry(entry)) {
                        suspenseUrgent++;
                    }
                } else {
                    amtPending += amt;
                }
            });

            // Update suspense notification
            const suspenseNotif = document.getElementById('workspace-suspense-notif');
            if (suspenseUrgent > 0) {
                document.getElementById('workspace-suspense-text').innerHTML = `<strong style="font-weight:700;">Action Required:</strong> ${suspenseUrgent} Suspense(P) part${suspenseUrgent > 1 ? 's' : ''} need${suspenseUrgent === 1 ? 's' : ''} to be sent to Technical Centre immediately!`;
                suspenseNotif.style.display = 'flex';
            } else {
                suspenseNotif.style.display = 'none';
            }

            const html = `
            <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-bottom: 6px;">
                <div class="stat-card claim-card ws-filter-btn ${workspaceCurrentFilter === 'all' ? 'active-filter' : ''}" id="ws-filter-all" onclick="setWorkspaceFilter('all')" style="border-top: 3px solid var(--accent); cursor: pointer; min-width: 0;">
                    <div class="stat-value">${currentData.length}</div><div class="stat-label">Total</div>
                </div>
                <div class="stat-card claim-card ws-filter-btn ${workspaceCurrentFilter === 'clean' ? 'active-filter' : ''}" id="ws-filter-clean" onclick="setWorkspaceFilter('clean')" style="border-top: 3px solid var(--success); cursor: pointer; min-width: 0;">
                    <div class="stat-value" style="color:var(--success);">${clear}</div><div class="stat-label">Clean</div>
                </div>
                <div class="stat-card claim-card ws-filter-btn ${workspaceCurrentFilter === 'unclear' ? 'active-filter' : ''}" id="ws-filter-unclear" onclick="setWorkspaceFilter('unclear')" style="border-top: 3px solid var(--warning); cursor: pointer; min-width: 0;">
                    <div class="stat-value" style="color:var(--warning);">${audited - clear}</div><div class="stat-label">Unclear</div>
                </div>
                <div class="stat-card claim-card ws-filter-btn ${workspaceCurrentFilter === 'pending' ? 'active-filter' : ''}" id="ws-filter-pending" onclick="setWorkspaceFilter('pending')" style="border-top: 3px solid var(--text-muted); cursor: pointer; min-width: 0;">
                    <div class="stat-value">${currentData.length - audited}</div><div class="stat-label">Pending</div>
                </div>
            </div>
            <div class="audit-subfilter-heading">Other Filters (Subsets of Total)</div>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(90px, 1fr)); gap: 6px; margin-bottom: 6px;">
                <div class="stat-card claim-card ws-filter-btn ${workspaceCurrentFilter === 'clean_sent_hmil' ? 'active-filter' : ''}" id="ws-filter-clean_sent_hmil" onclick="setWorkspaceFilter('clean_sent_hmil')" style="border-top: 3px solid #6366f1; cursor: pointer; min-width: 0;">
                    <div class="stat-value" style="color:#6366f1;">${cleanSentHmilCount}</div><div class="stat-label">Clean Sent to HMIL</div>
                </div>
                <div class="stat-card claim-card ws-filter-btn ${workspaceCurrentFilter === 'send_to_hmi' ? 'active-filter' : ''}" id="ws-filter-send_to_hmi" onclick="setWorkspaceFilter('send_to_hmi')" style="border-top: 3px solid #d97706; cursor: pointer; min-width: 0;">
                    <div class="stat-value" style="color:#d97706;">${sendToHmiCount}</div><div class="stat-label">Send to HMI</div>
                </div>
                <div class="stat-card claim-card ws-filter-btn ${workspaceCurrentFilter === 'sublet' ? 'active-filter' : ''}" id="ws-filter-sublet" onclick="setWorkspaceFilter('sublet')" style="border-top: 3px solid var(--success); cursor: pointer; min-width: 0;">
                    <div class="stat-value" style="color:var(--success);">${subletCount}</div><div class="stat-label">Sublet</div>
                </div>
                ${suspenseUrgent > 0 ? `
                <div class="stat-card claim-card ws-filter-btn ${workspaceCurrentFilter === 'suspense' ? 'active-filter' : ''}" id="ws-filter-suspense" onclick="toggleSuspenseNotif('ws')" style="border-top: 3px solid var(--danger); cursor: pointer; min-width: 0;">
                    <div class="stat-value" style="color:var(--danger);">${suspenseUrgent}</div>
                    <div class="stat-label">Suspense Urgent</div>
                </div>` : ''}
            </div>
            
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px;">
                <div class="stat-card" style="border-top: 2px solid var(--accent); min-width: 0; cursor:pointer;" onclick="setWorkspaceFilter('all')" title="Show All Claims">
                    <div class="stat-value">${fmtAmt(amtAudited)}</div><div class="stat-label">Amt Audited</div>
                </div>
                <div class="stat-card" style="border-top: 2px solid var(--warning); min-width: 0; cursor:pointer;" onclick="setWorkspaceFilter('unclear')" title="Show Unclear Claims">
                    <div class="stat-value" style="color:var(--warning);">${fmtAmt(amtUnclear)}</div><div class="stat-label">Amt Unclear</div>
                </div>
                <div class="stat-card" style="border-top: 2px solid var(--text-muted); min-width: 0; cursor:pointer;" onclick="setWorkspaceFilter('pending')" title="Show Pending Claims">
                    <div class="stat-value">${fmtAmt(amtPending)}</div><div class="stat-label">Amt Pending</div>
                </div>
            </div>
        `;
            document.getElementById('workspace-stats').innerHTML = html;
        }

        function renderTablePage() {
            const tbody = document.getElementById('claims-tbody'); tbody.innerHTML = ''; const start = (currentPage - 1) * pageSize; const pageData = currentFilteredData.slice(start, start + pageSize); const frag = document.createDocumentFragment();
            pageData.forEach((row, i) => {
                const claimNo = row[colMap.claim_no]; const entry = currentAuditData[claimNo] || {}; const isClear = entry.audited && isClaimClean(entry.findings);
                const isCode1 = isCode1Claim(entry);
                const isSuspensePending = isSuspenseUrgentEntry(entry);
                let statusHtml = '<span class="status-pending">Pen</span>';
                if (isCode1) statusHtml = '<span class="status-clear" style="background:rgba(99,102,241,0.15); color:#6366f1; border:1px solid rgba(99,102,241,0.35);" title="Part is clean (Sent HMIL Suspense)">Cln (HMIL)</span>';
                else if (isClear) statusHtml = '<span class="status-clear">Cln</span>';
                else if (entry.audited) statusHtml = `<span class="status-unclear">Unc</span>`;

                // Add urgent flag for suspense pending
                if (isSuspensePending) statusHtml += ' <span style="background:var(--danger); color:white; padding:2px 6px; border-radius:4px; font-size:0.7rem; font-weight:700;">URGENT</span>';
                if (window.FreightClaimsModule && typeof window.FreightClaimsModule.renderBadgeHtml === 'function') {
                    statusHtml += window.FreightClaimsModule.renderBadgeHtml(claimNo, isCode1);
                }
                const wsSubletAmt = getSubletAmount(row, colMap);
                if (wsSubletAmt > 0) {
                    statusHtml += ` <span style="display:inline-flex;align-items:center;padding:2px 8px;font-size:0.68rem;font-weight:800;border-radius:999px;background:rgba(16,185,129,0.14);color:#059669;border:1px solid rgba(16,185,129,0.4);vertical-align:middle;" title="Sublet Amount: ${fmtAmt(wsSubletAmt)}">Sublet</span>`;
                }
                const wsClaimStatusHtml = renderClaimStatusPill(colMap && colMap.status ? row[colMap.status] : '');

                const tr = document.createElement('tr'); tr.onclick = () => openAuditModal(start + i);
                // Highlight entire row if suspense pending
                if (isSuspensePending) tr.style.background = 'rgba(239, 68, 68, 0.08)';

                const tooltipText = [
                    entry.audited ? (isCode1 ? 'Clean (HMIL)' : (isClear ? 'Clean' : 'Unclear')) : 'Pending',
                    row[colMap.amount] ? fmtAmt(row[colMap.amount]) : '',
                    entry.findings && entry.findings[0] ? entry.findings[0].split(' [')[0].split(' (')[0] : ''
                ].filter(Boolean).join(' · ');
                tr.innerHTML = `
                    <td>${escapeHtml(claimNo)}</td>
                    <td><div class="audit-status">${statusHtml}</div></td>
                    <td class="claim-status">${wsClaimStatusHtml}</td>
                    <td>${escapeHtml(row[colMap.ro_no] || '-')}</td>
                    <td class="claim-reg-no">${escapeHtml(getNdmsRegNo(row, colMap) || '-')}</td>
                    <td>${escapeHtml(row[colMap.claim_type] || '-')}</td>
                    <td>${escapeHtml(row[colMap.causal_part] || '-')}</td>
                    <td class="claim-part-desc" style="color:var(--text-muted);">${escapeHtml(row[colMap.part_desc] || '-')}</td>
                    <td>${escapeHtml(row[colMap.prod_date] || '-')}</td>
                    <td>${escapeHtml(row[colMap.amount] || '-')}</td>
                    <td class="claim-findings"></td>
                    <td class="claim-remarks"></td>`;
                tr.title = tooltipText;
                const findCell = tr.querySelector('.claim-findings');
                findCell.textContent = formatEntryFindings(entry);
                if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.appendPhotoBadge === 'function') {
                    window.ClaimPhotosModule.appendPhotoBadge(findCell, entry, {
                        allowDelete: true,
                        details: {
                            claimNo: claimNo,
                            statusLabel: 'Audit Workspace',
                            regNo: getNdmsRegNo(row, colMap) || '-',
                            roNo: row[colMap.ro_no] || '-',
                            claimType: row[colMap.claim_type] || '-',
                            causalPart: row[colMap.causal_part] || '-',
                            partDesc: row[colMap.part_desc] || '-',
                            prodDate: row[colMap.prod_date] || '-',
                            amount: row[colMap.amount] || '-',
                            findings: formatEntryFindings(entry) || '-',
                            remark: entry.optional_remark || '-'
                        },
                        onDelete: (removed, remaining) => {
                            if (currentAuditData[claimNo]) {
                                if (remaining.length > 0) currentAuditData[claimNo].photos = remaining;
                                else delete currentAuditData[claimNo].photos;
                                updateWorkspaceDirtyUI();
                                renderTablePage();
                                if (typeof renderDashTable === 'function') renderDashTable();
                            }
                        }
                    });
                }
                tr.querySelector('.claim-remarks').textContent = entry.optional_remark || '-';
                frag.appendChild(tr);
            }); tbody.appendChild(frag);
            ensureNdmsRegLoaded(() => { if (typeof renderTablePage === 'function') renderTablePage(); });
            const maxPage = Math.ceil(currentFilteredData.length / pageSize) || 1; document.getElementById('page-indicator').innerText = `${currentPage} / ${maxPage}`;
            document.getElementById('btn-prev').disabled = currentPage === 1; document.getElementById('btn-next').disabled = currentPage === maxPage;
        }

        function selectSuspenseStatus(status) {
            const doneBtn = document.getElementById('suspense-done-btn');
            const noBtn = document.getElementById('suspense-no-btn');
            const podBox = document.getElementById('suspense-pod-box');
            const remarkInput = document.getElementById('modal-remark');

            // Reset button styles
            doneBtn.classList.remove('primary');
            noBtn.classList.remove('primary');

            // Highlight selected button
            if (status === 'done') {
                doneBtn.classList.add('primary');
                podBox.style.display = 'block';
                // Clear auto-filled remark if user switches to Sent
                if (remarkInput && remarkInput.value === 'Part not sent.') remarkInput.value = '';
            } else {
                noBtn.classList.add('primary');
                podBox.style.display = 'none';
                // Auto-fill remark with "Part not sent." if remark is empty
                if (remarkInput && !remarkInput.value.trim()) remarkInput.value = 'Part not sent.';
            }

            // Store selection in a data attribute
            document.getElementById('modal-suspense-box').setAttribute('data-status', status);
        }

        let _auditModalInitialSnapshot = null;

        function getAuditModalSnapshot() {
            const val = (id) => {
                const el = document.getElementById(id);
                return el && el.value ? el.value.trim() : '';
            };
            const susp = document.getElementById('modal-suspense-box');
            return JSON.stringify({
                remark: val('modal-remark'),
                batch: val('modal-batch-code'),
                pod: val('suspense-pod'),
                disc: val('modal-discrepancy'),
                extra: val('modal-extra-text'),
                susp: (susp && susp.getAttribute('data-status')) || ''
            });
        }

        function hasAuditModalInput() {
            if (_auditModalInitialSnapshot === null) return false;
            return getAuditModalSnapshot() !== _auditModalInitialSnapshot;
        }

        function requestCloseAuditModal() {
            if (!hasAuditModalInput()) {
                closeModal();
                return;
            }
            const iconEl = document.getElementById('dialog-icon');
            if (iconEl) iconEl.innerHTML = '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
            const msgEl = document.getElementById('dialog-msg');
            const yesBtn = document.getElementById('dialog-btn-yes');
            const noBtn = document.getElementById('dialog-btn-no');
            const prevYesText = yesBtn.innerText;
            const prevNoText = noBtn.innerText;
            const restoreBtns = () => {
                yesBtn.innerText = prevYesText;
                noBtn.innerText = prevNoText;
            };
            msgEl.innerText = 'You have unsaved data in this audit entry. Do you want to save or discard it?';
            document.getElementById('dialog-input-wrapper').style.display = 'none';
            noBtn.style.display = 'block';
            yesBtn.innerText = 'Save';
            noBtn.innerText = 'Discard';
            yesBtn.onclick = () => { restoreBtns(); closeDialog(); saveClaimAudit(); };
            noBtn.onclick = () => { restoreBtns(); closeDialog(); closeModal(); };
            document.getElementById('app-dialog').classList.add('active');
        }

        function closeModal() {
            const modal = document.getElementById('audit-modal');
            const isSidePanel = modal.classList.contains('side-panel');
            const finishClose = () => {
                modal.classList.remove('side-panel');
                const r = document.getElementById('modal-remark'); if (r) r.value = '';
                const rb = document.getElementById('modal-remark-box'); if (rb) rb.style.display = 'block';
                const fcBanner = document.getElementById('fc-modal-ledger-banner'); if (fcBanner) fcBanner.remove();
                // Restore wide-layout-wrapper — put table-wrap and pagination back, then remove wrapper
                const wrapperEl = document.getElementById('wide-layout-wrapper');
                if (wrapperEl) {
                    const ws = document.getElementById('screen-workspace');
                    const tableWrap = wrapperEl.querySelector('.table-wrap');
                    const pagi = wrapperEl.querySelector('.pagination');
                    if (tableWrap) ws.appendChild(tableWrap);
                    if (pagi) ws.appendChild(pagi);
                    document.body.appendChild(modal);
                    wrapperEl.remove();
                }
            };
            _animateCloseOverlay(modal, isSidePanel ? 200 : 220, finishClose);
        }

        function openAuditModal(filteredIndex) {
            activeClaimRowIndex = filteredIndex; const row = currentFilteredData[filteredIndex];
            const claimNo = row[colMap.claim_no];

            // Check if claim already has a saved audit entry
            const existingEntry = currentAuditData[claimNo];
            if (existingEntry && existingEntry.audited) {
                const status = existingEntry.findings && existingEntry.findings[0]
                    ? (isClaimClean(existingEntry.findings) ? 'Clean' : 'Unclear')
                    : 'Audited';
                showAppConfirm(
                    `Claim ${claimNo} is already saved.\n\nStatus: ${status}\n\nRe-open to edit? (Press Enter to confirm)`,
                    () => _doOpenAuditModal(filteredIndex)
                );
                return;
            }
            _doOpenAuditModal(filteredIndex);
        }

        function _doOpenAuditModal(filteredIndex) {
            saveWorkspaceScrollPos();
            activeClaimRowIndex = filteredIndex; const row = currentFilteredData[filteredIndex];
            const claimNo = row[colMap.claim_no]; document.getElementById('modal-claim-no').innerText = claimNo;
            const partDesc = colMap.part_desc ? (row[colMap.part_desc] || '') : ''; const partSubtitle = document.getElementById('modal-part-subtitle'); if (partSubtitle) partSubtitle.innerText = partDesc;
            const prodDateEl = document.getElementById('modal-top-prod-date');
            const prodDateVal = colMap.prod_date ? (row[colMap.prod_date] || '') : '';
            if (prodDateEl) {
                if (prodDateVal) {
                    prodDateEl.textContent = 'Prod: ' + prodDateVal;
                    prodDateEl.style.display = 'inline-flex';
                } else {
                    prodDateEl.textContent = '';
                    prodDateEl.style.display = 'none';
                }
            }

            const displayKeys = ["ro_no", "claim_type", "causal_part", "part_desc", "amount"]; let detailsHtml = '';
            const modalRegNo = getNdmsRegNo(row, colMap);
            if (modalRegNo) {
                detailsHtml += `<div class="detail-item"><span class="detail-lbl">Reg No</span><span class="detail-val" style="color:var(--primary);font-weight:800;">${modalRegNo}</span></div>`;
            }
            displayKeys.forEach(k => { if (colMap[k]) { let val = row[colMap[k]] || "-"; let lbl = colMap[k].replace(/_/g, " "); detailsHtml += `<div class="detail-item"><span class="detail-lbl">${lbl}</span><span class="detail-val">${val}</span></div>`; } });
            const modalSubletAmt = getSubletAmount(row, colMap);
            if (modalSubletAmt > 0) {
                detailsHtml += `<div class="detail-item"><span class="detail-lbl">Sublet Amount</span><span class="detail-val" style="color:var(--success);font-weight:800;">${fmtAmt(modalSubletAmt)}</span></div>`;
            }
            document.getElementById('modal-all-details').innerHTML = detailsHtml;

            const entry = currentAuditData[claimNo];
            if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.loadEntry === 'function') {
                window.ClaimPhotosModule.loadEntry(claimNo, entry, {
                    onChanged: (cn, remaining) => {
                        if (currentAuditData[cn]) {
                            if (remaining.length > 0) currentAuditData[cn].photos = remaining;
                            else delete currentAuditData[cn].photos;
                            updateWorkspaceDirtyUI();
                            if (typeof renderTablePage === 'function') renderTablePage();
                            if (typeof renderDashTable === 'function') renderDashTable();
                        }
                    }
                });
            }

            document.getElementById('modal-extra-inputs').style.display = 'none';
            document.getElementById('modal-extra-text').value = '';

            // Ensure dropdown is populated and contains latest custom codes
            updateModalDropdown();

            // --- 100% DIRECT UI UPDATE ---
            const wrapper = document.getElementById('wrap-modal-disc');
            const hiddenDisc = document.getElementById('modal-discrepancy');

            // Set default: Clean (0)
            hiddenDisc.value = "0";
            wrapper.querySelector('.trigger-text').innerText = "Part is Clean (None Found)";
            wrapper.classList.add('has-value');
            wrapper.querySelectorAll('.custom-option').forEach(o => {
                o.classList.remove('selected');
                if (o.getAttribute('data-value') === "0") o.classList.add('selected');
            });

            if (entry && entry.audited) {
                // Priority 1: Use explicitly saved discrepancy_code
                // Priority 2: Fallback to string matching for backward compatibility
                let keyToSelect = entry.discrepancy_code;

                if (!keyToSelect) {
                    const f = entry.findings && entry.findings[0] ? entry.findings[0] : "";
                    for (let k in DISCREPANCY_TYPES) {
                        if (f.includes(DISCREPANCY_TYPES[k])) {
                            keyToSelect = k;
                            break;
                        }
                    }
                }

                if (keyToSelect) {
                    const opt = wrapper.querySelector(`.custom-option[data-value="${keyToSelect}"]`);
                    hiddenDisc.value = keyToSelect;
                    if (opt) {
                        wrapper.querySelector('.trigger-text').innerHTML = opt.innerHTML;
                        wrapper.querySelectorAll('.custom-option').forEach(o => o.classList.remove('selected'));
                        opt.classList.add('selected');
                    } else {
                        wrapper.querySelector('.trigger-text').innerText = DISCREPANCY_TYPES[keyToSelect] || "None Found";
                    }

                    if (keyToSelect === '1') {
                        document.getElementById('modal-extra-inputs').style.display = 'block';
                        document.getElementById('modal-extra-label').innerText = "POD Number (Optional)";
                        document.getElementById('modal-extra-text').value = entry.pod_number || '';
                    }
                    if (keyToSelect === '7') {
                        document.getElementById('modal-extra-inputs').style.display = 'block';
                        document.getElementById('modal-extra-label').innerText = "Missing Part Name (Required)";
                        document.getElementById('modal-extra-text').value = entry.missing_part_name || '';
                    }
                }
            }
            // Load existing optional remark
            const remarkBox = document.getElementById('modal-remark-box');
            const remarkInput = document.getElementById('modal-remark');
            if (remarkBox && remarkInput) {
                remarkInput.value = (entry && entry.optional_remark) ? entry.optional_remark : '';
                const discVal = document.getElementById('modal-discrepancy').value;
                const isClean = (discVal === '0' || (DISCREPANCY_TYPES[discVal] && (DISCREPANCY_TYPES[discVal].includes('None Found') || DISCREPANCY_TYPES[discVal].includes('[CLN]'))));
                remarkBox.style.display = 'block';
            }

            // Handle Suspense(P) claims
            const suspenseBox = document.getElementById('modal-suspense-box');
            const suspensePodInput = document.getElementById('suspense-pod');
            const claimStatus = colMap.status ? String(row[colMap.status] || '').toUpperCase() : '';
            const isSuspense = claimStatus.includes('SUSPENSE') && claimStatus.includes('(P)');

            if (isSuspense) {
                suspenseBox.style.display = 'block';
                // Load existing suspense data if available
                if (entry && entry.suspense_sent) {
                    selectSuspenseStatus(entry.suspense_sent);
                    if (entry.suspense_pod) suspensePodInput.value = entry.suspense_pod;
                } else {
                    // Reset to default
                    document.getElementById('suspense-done-btn').classList.remove('primary');
                    document.getElementById('suspense-no-btn').classList.remove('primary');
                    document.getElementById('suspense-pod-box').style.display = 'none';
                    suspensePodInput.value = '';
                    suspenseBox.removeAttribute('data-status');
                }
            } else {
                suspenseBox.style.display = 'none';
            }

            const oldFcBanner = document.getElementById('fc-modal-ledger-banner');
            if (oldFcBanner) oldFcBanner.remove();
            if (window.FreightClaimsModule && typeof window.FreightClaimsModule.onAuditModalOpened === 'function') {
                window.FreightClaimsModule.onAuditModalOpened(claimNo, entry);
            }

            // --- BATCH CODE RESET & INIT ---
            const bCode = document.getElementById('modal-batch-code');
            const bDecoded = document.getElementById('modal-prod-date-decoded');
            const bMsg = document.getElementById('modal-batch-val-msg');
            const bClaimDate = document.getElementById('modal-claim-table-date');

            if (bCode) bCode.value = entry && entry.batch_code ? entry.batch_code : '';

            // Snapshot initial modal state so Save/Discard only prompts if the user actually changes something
            _auditModalInitialSnapshot = getAuditModalSnapshot();

            // --- KEYBOARD FOCUS ENHANCEMENT ---
            // Small delay to ensure render is complete before focusing
            setTimeout(() => {
                const modalEl = document.getElementById('audit-modal');
                if (modalEl) {
                    modalEl.setAttribute('tabindex', '-1');
                    modalEl.focus();
                }
            }, 60);
            if (bDecoded) bDecoded.value = entry && entry.decoded_prod_date ? entry.decoded_prod_date : '';
            if (bMsg) bMsg.style.display = 'none';

            // Auto-fill Claim Table Date from Excel row
            if (bClaimDate) {
                let excelDate = row[colMap.prod_date] || '';
                // Try to format excelDate (often DD-MM-YYYY or DD.MM.YYYY) to YYYY-MM-DD
                if (excelDate && excelDate !== '-') {
                    const parts = excelDate.split(/[-./]/);
                    if (parts.length === 3) {
                        // Assume DD-MM-YYYY
                        let d = parts[0].padStart(2, '0');
                        let m = parts[1].padStart(2, '0');
                        let y = parts[2];
                        if (y.length === 2) y = '20' + y;
                        bClaimDate.value = `${y}-${m}-${d}`;
                    }
                } else {
                    bClaimDate.value = '';
                }
            }
            if (bCode && bCode.value) handleBatchCodeChange(); // Re-validate if editing

            // Scroll modal body to top on every open
            const modalBody = document.querySelector('#audit-modal .modal-body');
            if (modalBody) modalBody.scrollTop = 0;

            // Always show as centered popup — no side panel cutting
            const modal = document.getElementById('audit-modal');
            modal.classList.remove('side-panel');
            _cancelCloseTimer(modal);
            modal.classList.add('active');
        }

        async function saveClaimAudit() {
            const claimNo = currentFilteredData[activeClaimRowIndex][colMap.claim_no];

            const discCode = document.getElementById('modal-discrepancy').value || "0";
            const extraText = document.getElementById('modal-extra-text').value.trim();

            let finding = DISCREPANCY_TYPES[discCode];
            let entry = { audited: true, timestamp: new Date().toISOString(), discrepancy_code: discCode };

            if (discCode === '1') {
                entry.pod_number = extraText; entry.remarks = "Sent to Hmil Suspense (P)"; entry.courier_provider = "Track-On Couriers"; finding += extraText ? ` [POD: ${extraText}]` : "";
            } else if (discCode === '7') {
                if (!extraText) {
                    highlightError(document.getElementById('modal-extra-text'));
                    return showAppAlert("Missing Part Name is required for Code 7.");
                }
                entry.missing_part_name = extraText; finding += ` (${extraText})`;
            }

            entry.findings = [finding];
            // Save optional remark
            const optRemark = document.getElementById('modal-remark');
            if (optRemark && optRemark.value.trim()) entry.optional_remark = optRemark.value.trim();

            // Save Batch Code data
            const bCode = document.getElementById('modal-batch-code');
            const bDecoded = document.getElementById('modal-prod-date-decoded');
            if (bCode && bCode.value.trim()) {
                entry.batch_code = bCode.value.trim().toUpperCase();
                entry.decoded_prod_date = bDecoded.value;
            }

            // Save Claim Photos
            if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.getEntryPhotos === 'function') {
                const cpPhotos = window.ClaimPhotosModule.getEntryPhotos();
                if (cpPhotos && cpPhotos.length > 0) entry.photos = cpPhotos;
            }

            // Save Suspense(P) tracking data
            const suspenseBox = document.getElementById('modal-suspense-box');
            if (suspenseBox && suspenseBox.style.display !== 'none') {
                const suspenseStatus = suspenseBox.getAttribute('data-status');
                if (!suspenseStatus) {
                    highlightError(suspenseBox);
                    return showAppAlert('Please select Sent or Not Sent status for Suspense(P) before saving.');
                }
                if (suspenseStatus) {
                    entry.suspense_sent = suspenseStatus;
                    if (suspenseStatus === 'done') {
                        const suspensePod = document.getElementById('suspense-pod').value.trim();
                        if (suspensePod) entry.suspense_pod = suspensePod;
                    } else if (suspenseStatus === 'no') {
                        entry.suspense_pending = true; // Mark for urgent action
                    }
                }
            }

            currentAuditData[claimNo] = entry;

            closeModal(); updateStats(); updateWorkspaceDirtyUI();
            if (typeof showToast === 'function') {
                const isCleanSave = entry.discrepancy_code === '0' || entry.discrepancy_code === '1';
                showToast(`Entry saved for ${claimNo}.`, isCleanSave ? 'success' : 'info', 2200);
            }

            const nextInput = document.getElementById('search-claim');
            if (nextInput) {
                nextInput.value = '';
                applyWorkspaceFilters(true);
                nextInput.focus({ preventScroll: true });
            } else {
                applyWorkspaceFilters(true);
            }
        }

        async function clearClaimMarking() {
            if (activeClaimRowIndex === null || !currentFilteredData[activeClaimRowIndex]) return;
            const claimNo = currentFilteredData[activeClaimRowIndex][colMap.claim_no];

            showAppConfirm(
                `Are you sure you want to clear all markings for Claim ${claimNo}?`,
                async () => {
                    delete currentAuditData[claimNo];

                    // Reset modal fields
                    const wrapper = document.getElementById('wrap-modal-disc');
                    const hiddenDisc = document.getElementById('modal-discrepancy');
                    hiddenDisc.value = "0";
                    if (wrapper) {
                        wrapper.querySelector('.trigger-text').innerText = "Part is Clean (None Found)";
                        wrapper.classList.add('has-value');
                        wrapper.querySelectorAll('.custom-option').forEach(o => {
                            o.classList.remove('selected');
                            if (o.getAttribute('data-value') === "0") o.classList.add('selected');
                        });
                    }

                    document.getElementById('modal-extra-inputs').style.display = 'none';
                    document.getElementById('modal-extra-text').value = '';

                    const remarkInput = document.getElementById('modal-remark');
                    if (remarkInput) remarkInput.value = '';

                    const bCode = document.getElementById('modal-batch-code');
                    const bDecoded = document.getElementById('modal-prod-date-decoded');
                    const bMsg = document.getElementById('modal-batch-val-msg');
                    if (bCode) bCode.value = '';
                    if (bDecoded) bDecoded.value = '';
                    if (bMsg) bMsg.style.display = 'none';

                    const suspenseBox = document.getElementById('modal-suspense-box');
                    const suspensePod = document.getElementById('suspense-pod');
                    if (suspenseBox) {
                        suspenseBox.style.display = 'none';
                        suspenseBox.removeAttribute('data-status');
                        const sDone = document.getElementById('suspense-done-btn');
                        const sNo = document.getElementById('suspense-no-btn');
                        if (sDone) sDone.className = 'btn';
                        if (sNo) sNo.className = 'btn';
                    }
                    if (suspensePod) suspensePod.value = '';

                    closeModal();
                    updateStats();
                    updateWorkspaceDirtyUI();

                    applyWorkspaceFilters(true);
                }
            );
        }

        const BULK_MARK_CLEAN_SETTING_KEY = 'auditor_bulk_mark_clean_enabled';

        function isBulkMarkCleanEnabled() {
            try { return localStorage.getItem(BULK_MARK_CLEAN_SETTING_KEY) === 'true'; } catch (_) { return false; }
        }

        function syncBulkMarkCleanUI() {
            const enabled = isBulkMarkCleanEnabled();
            const row = document.getElementById('ws-bulk-mark-clean-row');
            if (row) row.style.display = enabled ? 'flex' : 'none';
            const toggle = document.getElementById('setting-bulk-mark-clean');
            if (toggle) toggle.checked = enabled;
            const status = document.getElementById('setting-bulk-mark-clean-status');
            if (status) {
                status.textContent = enabled ? 'Enabled' : 'Disabled';
                status.style.color = enabled ? 'var(--success)' : 'var(--text-muted)';
                status.style.background = enabled ? 'rgba(16,185,129,0.12)' : 'rgba(148,163,184,0.14)';
                status.style.borderColor = enabled ? 'rgba(16,185,129,0.35)' : 'rgba(148,163,184,0.30)';
            }
        }

        function setBulkMarkCleanEnabled(enabled) {
            try { localStorage.setItem(BULK_MARK_CLEAN_SETTING_KEY, enabled ? 'true' : 'false'); } catch (_) {}
            syncBulkMarkCleanUI();
            if (typeof showToast === 'function') {
                showToast(
                    enabled
                        ? 'Bulk Mark Claims as Clean enabled in Workspace.'
                        : 'Bulk Mark Claims as Clean disabled.',
                    enabled ? 'success' : 'info',
                    2600
                );
            }
        }

        // Bulk mark all Pending and Unclear claims in the active month as Clean (controlled from Settings, disabled by default)
        async function bulkMarkClaimsAsClean() {
            if (!isBulkMarkCleanEnabled()) {
                return showAppAlert('Bulk Mark Claims as Clean is disabled. Enable it from Settings first.');
            }
            if (!Array.isArray(currentData) || currentData.length === 0) {
                return showAppAlert('No claims are loaded in the current month.');
            }
            const cleanFinding = (typeof DISCREPANCY_TYPES === 'object' && DISCREPANCY_TYPES && DISCREPANCY_TYPES['0'])
                ? DISCREPANCY_TYPES['0']
                : 'Part is Clean (None Found)';
            const targets = [];
            let pendingCount = 0;
            let unclearCount = 0;
            const seen = new Set();
            currentData.forEach(row => {
                const claimNo = row && row[colMap.claim_no];
                if (!claimNo || seen.has(claimNo)) return;
                seen.add(claimNo);
                const entry = currentAuditData[claimNo] || {};
                const isClear = !!(entry.audited && isClaimClean(entry.findings));
                if (!isClear) {
                    targets.push(claimNo);
                    if (!entry.audited) pendingCount++;
                    else unclearCount++;
                }
            });
            if (targets.length === 0) {
                if (typeof showToast === 'function') showToast('All claims in this month are already marked Clean.', 'info', 3000);
                else showAppAlert('All claims in this month are already marked Clean.');
                return;
            }
            showAppConfirm(
                `Mark ${targets.length} claim${targets.length > 1 ? 's' : ''} as Clean (${pendingCount} Pending, ${unclearCount} Unclear)?`,
                async () => {
                    const nowIso = new Date().toISOString();
                    targets.forEach(claimNo => {
                        currentAuditData[claimNo] = {
                            audited: true,
                            timestamp: nowIso,
                            discrepancy_code: '0',
                            findings: [cleanFinding]
                        };
                    });
                    updateStats();
                    const session = await getSessionFromRamOrStorage(currentSessionKey);
                    if (session) {
                        session.audit_data = currentAuditData;
                        session.last_saved = new Date().toLocaleString();
                        await saveSessionToDB(session);
                    }
                    applyWorkspaceFilters(true);
                    if (typeof showToast === 'function') {
                        showToast(`Marked ${targets.length} claim${targets.length > 1 ? 's' : ''} as Clean!`, 'success', 3500);
                    }
                }
            );
        }

        // ◀◀ Audit Number Generation Helpers ◀◀
        function _generateAuditNumber() {
            // Format: W00[YY][seq] e.g. W0026001, W0027001
            let yearFull = new Date().getFullYear();
            // Prefer the active session's audit year when available (supports early 2027 audits)
            if (typeof currentSessionKey === 'string' && currentSessionKey) {
                const km = currentSessionKey.match(/(\d{4})-\d{2}-\d{2}/);
                if (km) yearFull = parseInt(km[1], 10);
                else if (dbIndex[currentSessionKey]?.month) {
                    const ym = String(dbIndex[currentSessionKey].month).match(/\b(20\d{2})\b/);
                    if (ym) yearFull = parseInt(ym[1], 10);
                }
            }
            const year = String(yearFull).slice(-2);
            const prefix = 'W00' + year;
            // Use max existing sequence (including cancelled history) + 1 so deleted/cancelled numbers never collide
            let maxSeq = 0;
            for (const key of Object.keys(dbIndex)) {
                const meta = dbIndex[key];
                const num = meta && meta.audit_number ? String(meta.audit_number).trim() : '';
                if (num.startsWith(prefix)) {
                    const tail = parseInt(num.slice(prefix.length), 10);
                    if (Number.isFinite(tail) && tail > maxSeq) maxSeq = tail;
                }
                const hist = meta && Array.isArray(meta.audit_cancel_history) ? meta.audit_cancel_history : [];
                hist.forEach(h => {
                    const cNum = h && h.cancelled_number ? String(h.cancelled_number).trim() : '';
                    if (cNum.startsWith(prefix)) {
                        const tail = parseInt(cNum.slice(prefix.length), 10);
                        if (Number.isFinite(tail) && tail > maxSeq) maxSeq = tail;
                    }
                });
            }
            return prefix + String(maxSeq + 1).padStart(3, '0');
        }

        async function finalizeAuditFlow() {
            if (!currentData || currentData.length === 0) return;
            let audited = 0; let clear = 0;
            const findingCounts = {};
            currentData.forEach(row => {
                const entry = currentAuditData[row[colMap.claim_no]];
                if (entry && entry.audited) {
                    audited++;
                    if (isClaimClean(entry.findings)) { clear++; }
                    else {
                        const f = (entry.findings[0] || '').split(' [')[0].split(' (')[0];
                        findingCounts[f] = (findingCounts[f] || 0) + 1;
                    }
                }
            });
            const pending = currentData.length - audited; const unclear = audited - clear;

            // Build findings summary
            let summary = `Audit Summary\n`;
            summary += `Clean:   ${clear}\n`;
            summary += `Unclear: ${unclear}\n`;
            summary += `Pending: ${pending}\n`;
            if (Object.keys(findingCounts).length > 0) {
                summary += `\nFindings Breakdown:\n`;
                for (const [f, c] of Object.entries(findingCounts)) {
                    summary += `  ${f}: ${c}\n`;
                }
            }
            if (pending > 0) summary += `\n⚠ ${pending} claim(s) are still pending.`;

            showLoader(true);
            let profiles = [];
            try {
                profiles = await loadAuditorProfiles(false, true);
            } catch (err) {
                console.warn('Could not load auditor profiles:', err);
            } finally {
                showLoader(false);
            }

            const modal = document.getElementById('close-audit-modal');
            const summaryEl = document.getElementById('close-audit-summary');
            const withAudEl = document.getElementById('close-audit-with-auditor');
            const noAudEl = document.getElementById('close-audit-no-auditor');
            const selectEl = document.getElementById('close-audit-auditor-select');
            const remarkEl = document.getElementById('close-audit-remark-input');

            if (summaryEl) summaryEl.innerText = summary;
            if (remarkEl) remarkEl.value = '';

            window._cachedCloseAuditProfiles = profiles || [];
            if (profiles && profiles.length > 0) {
                const wrapEl = document.getElementById('wrap-close-audit-auditor');
                const optsEl = document.getElementById('close-audit-auditor-options');
                const sess = await getSessionFromRamOrStorage(currentSessionKey);
                const defaultChoice = (sess && sess.auditor_id && profiles.find(p => p.auditorId === sess.auditor_id)) || profiles[0];
                if (selectEl) selectEl.value = defaultChoice.auditorId;
                if (optsEl) {
                    optsEl.innerHTML = profiles.map(p => {
                        const label = `${p.name} (${p.auditorId})${p.designation ? ' — ' + p.designation : ''}`;
                        const selCls = p.auditorId === defaultChoice.auditorId ? ' selected' : '';
                        return `<div class="custom-option${selCls}" data-value="${escapeAttr(p.auditorId)}">${escapeHtml(label)}</div>`;
                    }).join('');
                }
                if (wrapEl) {
                    const trigText = wrapEl.querySelector('.trigger-text');
                    const chosenLabel = `${defaultChoice.name} (${defaultChoice.auditorId})${defaultChoice.designation ? ' — ' + defaultChoice.designation : ''}`;
                    if (trigText) trigText.textContent = chosenLabel;
                    wrapEl.classList.add('has-value');
                    wrapEl.classList.remove('open');
                }
                if (withAudEl) withAudEl.style.display = 'block';
                if (noAudEl) noAudEl.style.display = 'none';
            } else {
                if (withAudEl) withAudEl.style.display = 'none';
                if (noAudEl) noAudEl.style.display = 'block';
            }
            if (modal) { _cancelCloseTimer(modal); modal.classList.add('active'); }
        }

        function closeCloseAuditModal() {
            const modal = document.getElementById('close-audit-modal');
            if (modal) _animateCloseOverlay(modal, 160);
        }

        async function confirmCloseAuditWithAuditor() {
            const selectEl = document.getElementById('close-audit-auditor-select');
            const remarkEl = document.getElementById('close-audit-remark-input');
            const selectedId = selectEl ? selectEl.value : '';
            const profiles = window._cachedCloseAuditProfiles || [];
            const chosen = profiles.find(p => p.auditorId === selectedId);
            if (!chosen) {
                return showAppAlert("Please select an Auditor Profile before closing the audit.");
            }
            const auditRemark = remarkEl ? remarkEl.value.trim() : '';
            closeCloseAuditModal();
            showLoader(true);
            try {
                const session = await getSessionFromRamOrStorage(currentSessionKey);
                if (!session) throw new Error("Active audit session not found.");
                const _closeIso = new Date().toISOString();
                session.finalized = true;
                session.audit_status = 'closed';
                session.closed_at = _closeIso;
                session.status_updated_at = _closeIso;
                session.auditor_id = chosen.auditorId;
                session.auditor_name = chosen.name;
                session.auditor_emp_code = chosen.employeeCode || chosen.auditorId || '';
                session.auditor_dealer_code = chosen.dealerCode || '';
                session.auditor_designation = chosen.designation || '';
                session.auditor_phone = chosen.phone || '';
                session.auditor_email = chosen.email || '';
                session.auditor_dob = chosen.dob || '';
                session.auditor_marital_status = chosen.maritalStatus || '';
                session.audit_data = JSON.parse(JSON.stringify(currentAuditData || {}));
                session.last_saved = new Date().toISOString();
                if (auditRemark) session.audit_remark = auditRemark;

                // Server must verify & approve closing before marking it closed locally
                if (!navigator.onLine) {
                    showLoader(false);
                    return showSaveResultDialog('error', "Internet Required to Close", "Closing an audit requires an active internet connection so we can verify your auditor profile and save the closing time.");
                }
                if (window.CloudSyncModule && typeof window.CloudSyncModule.commitAuditChanges === 'function') {
                    const res = await window.CloudSyncModule.commitAuditChanges(currentSessionKey, session, _sessionSnapshot || {});
                    if (!res || !res.ok) {
                        showLoader(false);
                        const msg = (res && res.offline)
                            ? "Please check your internet connection and try closing again."
                            : "Could not close this audit. Please confirm your Auditor Profile is registered and your session is active, then try again.";
                        return showSaveResultDialog('error', "Couldn't Close Audit", msg);
                    }
                }
                await saveSessionToDB(session);
                localforage.removeItem(currentSessionKey).catch(() => {});
                _sessionSnapshot = JSON.parse(JSON.stringify(currentAuditData || {}));
                updateWorkspaceDirtyUI();
                window._pendingDraftSessionKey = null;
                showSaveResultDialog('success', 'Audit Closed!', `This audit has been verified and closed.<br><b>Auditor:</b> ${escapeHtml(chosen.name)} (${escapeHtml(chosen.auditorId)})`, {
                    onClose: () => showScreen('screen-menu')
                });
            } catch (e) {
                showAppAlert(toFriendlySaveError(e && e.message ? e.message : e));
            } finally {
                showLoader(false);
            }
        }

        async function saveDraftAndCreateAuditor() {
            closeCloseAuditModal();
            showLoader(true);
            try {
                const session = await getSessionFromRamOrStorage(currentSessionKey);
                if (session) {
                    session.finalized = false;
                    session.last_saved = new Date().toISOString();
                    await saveSessionToDB(session);
                    if (getWorkspaceDirtyCount() > 0 && window.CloudSyncModule && typeof window.CloudSyncModule.saveTempDraft === 'function') {
                        const titleEl = document.getElementById('workspace-title');
                        await window.CloudSyncModule.saveTempDraft(currentSessionKey, currentAuditData, titleEl ? titleEl.innerText : '');
                    }
                    window._pendingDraftSessionKey = currentSessionKey;
                }
            } catch (e) {
                console.warn('Draft save warning:', e);
            } finally {
                showLoader(false);
            }
            openAuditorProfiles();
        }

        async function saveDraftAndExitFromClose() {
            closeCloseAuditModal();
            showLoader(true);
            try {
                const session = await getSessionFromRamOrStorage(currentSessionKey);
                if (session) {
                    session.finalized = false;
                    session.last_saved = new Date().toISOString();
                    await saveSessionToDB(session);
                    if (getWorkspaceDirtyCount() > 0 && window.CloudSyncModule && typeof window.CloudSyncModule.saveTempDraft === 'function') {
                        const titleEl = document.getElementById('workspace-title');
                        await window.CloudSyncModule.saveTempDraft(currentSessionKey, currentAuditData, titleEl ? titleEl.innerText : '');
                    }
                }
                showAppAlert("Audit saved as Draft. Your data is safe and can be resumed anytime.");
                showScreen('screen-menu');
            } catch (e) {
                showAppAlert(toFriendlySaveError(e && e.message ? e.message : e));
            } finally {
                showLoader(false);
            }
        }

        async function resumeDraftAuditAfterAuditorCreate() {
            const draftKey = window._pendingDraftSessionKey || currentSessionKey;
            if (!draftKey) return showScreen('screen-menu');
            showLoader(true);
            try {
                const session = await getSessionFromRamOrStorage(draftKey);
                if (!session) {
                    showAppAlert("Draft session not found.");
                    return showScreen('screen-menu');
                }
                currentSessionKey = draftKey;
                currentData = session.filtered_data || [];
                currentAuditData = session.audit_data || {};
                colMap = session.col_map || colMap;
                window._pendingDraftSessionKey = null;
                showScreen('screen-workspace');
                if (typeof applyWorkspaceFilters === 'function') applyWorkspaceFilters(true);
                if (typeof updateStats === 'function') updateStats();
                setTimeout(() => finalizeAuditFlow(), 150);
            } finally {
                showLoader(false);
            }
        }

        // ◀◀ Refresh Table from Saved Excel Data ◀◀
        // Helper — same filter rules applied at upload time
        window.reapplyAuditRulesToActiveSession = async function () {
            if (!currentSessionKey || !colMap) return { applied: false };
            const session = (typeof getSessionFromRamOrStorage === 'function')
                ? await getSessionFromRamOrStorage(currentSessionKey)
                : null;
            const raw = (session && Array.isArray(session.raw_data) && session.raw_data.length)
                ? session.raw_data
                : null;
            if (!raw) return { applied: false };
            const filtered = applyAuditFilter(raw, colMap);
            currentData = filtered;
            currentFilteredData = [...filtered];
            currentPage = 1;
            if (session) {
                session.filtered_data = filtered;
                if (window._sessionRamCache && window._sessionRamCache.audits) {
                    window._sessionRamCache.audits[currentSessionKey] = session;
                }
            }
            if (typeof renderTablePage === 'function') renderTablePage();
            if (typeof updateWorkspaceHeaderStats === 'function') updateWorkspaceHeaderStats();
            return { applied: true, kept: filtered.length, total: raw.length };
        };

        function applyAuditFilter(rows, cm) {
            if (window.AuditRulesModule && typeof window.AuditRulesModule.filterRows === 'function') {
                return window.AuditRulesModule.filterRows(rows, cm);
            }
            return rows.filter(row => {
                const type = String(row[cm.claim_type] || '').toUpperCase();
                const amt = parseFloat(row[cm.amount]) || 0;
                const desc = String(row[cm.part_desc] || '').toUpperCase();
                if (type.includes('FREE SERVICE') || type.includes('FSC')) return false;
                if (type.includes('CAMPAIGN') && amt < 300 && !desc.includes('POWER WINDOW') && !desc.includes('FUEL PUMP')) return false;
                return true;
            });
        }

        // ◀◀ Upload helper used by refresh for both old and new audits ◀◀
        function _doRefreshUpload(sessionRef, onSuccess) {
            const tmpInput = document.createElement('input');
            tmpInput.type = 'file'; tmpInput.accept = '.xlsx,.xls,.csv'; tmpInput.style.display = 'none';
            document.body.appendChild(tmpInput);
            tmpInput.onchange = async function () {
                const file = tmpInput.files[0]; document.body.removeChild(tmpInput);
                if (!file) return;
                showLoader(true);
                const rdr = new FileReader();
                rdr.onload = async function (ev) {
                    try {
                        const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
                        const jd = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
                        if (!jd.length) throw new Error('File empty.');
                        const cm = detectColumns(Object.keys(jd[0]));
                        if (!cm.claim_no) throw new Error('Could not detect Claim No column.');

                        // Month validation against session period
                        const parts = currentSessionKey.split('_');
                        if (parts.length >= 3) {
                            const dateCheck = detectFileDateMonth(jd, cm);
                            if (dateCheck) {
                                const fromDt = new Date(parts[1]); const toDt = new Date(parts[2]);
                                const fileDate = new Date(dateCheck.fileYear, dateCheck.fileMonth, 1);
                                const fromMonth = new Date(fromDt.getFullYear(), fromDt.getMonth(), 1);
                                const toMonth = new Date(toDt.getFullYear(), toDt.getMonth(), 1);
                                if (fileDate < fromMonth || fileDate > toMonth) {
                                    showLoader(false);
                                    const fileMon = new Date(dateCheck.fileYear, dateCheck.fileMonth, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
                                    return showAppAlert(`Wrong File!

This file: ${fileMon}
This audit: ${sessionRef.month}

Upload the correct file.`);
                                }
                            }
                        }

                        // Apply audit filter — never store or use unfiltered data
                        const filtJd = applyAuditFilter(jd, cm);
                        const sess = await getSessionFromRamOrStorage(currentSessionKey);
                        if (sess) {
                            sess.filtered_data = filtJd;
                            sess.col_map = cm;
                            if (!sess._syncedUpdatedAtMs) await localforage.setItem(currentSessionKey, sess);
                        }

                        onSuccess(filtJd, cm);
                    } catch (err) { showLoader(false); console.warn('Action failed:', err); showAppAlert(getFriendlyFirebaseError(err, 'Unable to complete this action right now. Please try again.')); }
                };
                rdr.readAsArrayBuffer(file);
            };
            tmpInput.click();
        }

        async function refreshTableFromSavedData() {
            if (!currentSessionKey) return showAppAlert("No active audit session.");
            showLoader(true);
            try {
                const session = await getSessionFromRamOrStorage(currentSessionKey);
                if (!session) { showLoader(false); return showAppAlert("Session not found."); }

                // Check: raw_data hai, aur usme saare current table columns hain?
                // Agar koi bhi column raw_data mein nahi mila → purana data hai, re-upload maango
                const hasRawData = session.raw_data && session.raw_data.length > 0;
                let missingCols = [];
                if (hasRawData) {
                    const sampleRow = session.raw_data[0];
                    const allExcelCols = Object.keys(sampleRow);
                    // Check karo ki colMap ke saare mapped columns raw_data mein hain
                    missingCols = Object.values(session.col_map || {}).filter(col => col && !allExcelCols.includes(col));
                }

                const needsUpload = !hasRawData || missingCols.length > 0;

                if (!needsUpload) {
                    // Always apply filter — never load raw/unfiltered data
                    currentData = applyAuditFilter(session.raw_data, session.col_map);
                    colMap = session.col_map;
                    currentFilteredData = [...currentData];
                    currentPage = 1; workspaceCurrentFilter = 'all';
                    document.querySelectorAll('.ws-filter-btn').forEach(b => b.classList.remove('active-filter'));
                    const allBtn = document.getElementById('ws-filter-all'); if (allBtn) allBtn.classList.add('active-filter');
                    updateStats(); renderTablePage();
                    showLoader(false);
                    showToast(`Table refreshed. ${currentData.length} filtered claims loaded.`, 'success', 3000);
                } else {
                    // No raw_data — try filtered_data fallback, then give up
                    const hasFilt = session.filtered_data && session.filtered_data.length > 0;
                    if (hasFilt) {
                        currentData = session.filtered_data;
                        colMap = session.col_map;
                        currentFilteredData = [...currentData]; currentPage = 1; workspaceCurrentFilter = 'all';
                        document.querySelectorAll('.ws-filter-btn').forEach(b => b.classList.remove('active-filter'));
                        const allBtn2 = document.getElementById('ws-filter-all'); if (allBtn2) allBtn2.classList.add('active-filter');
                        updateStats(); renderTablePage();
                        showLoader(false);
                        showToast(`Table loaded. ${currentData.length} filtered claims.`, 'success', 3000);
                    } else {
                        showLoader(false);
                        showToast('No saved data for this audit. Re-upload the Excel file via New Audit.', 'warning', 5000);
                    }
                }
            } catch (e) {
                showLoader(false);
                showAppAlert(getFriendlyFirebaseError(e, "Unable to refresh right now. Please try again."));
            }
        }

        // --- ARCHIVE ---
        let currentArchiveData = [];
        let currentArchivePage = 1;
        const archivePageSize = 50;
        let archiveShowFinalized = false;

        let _archiveAllEntries = [];
        let _archiveTempDrafts = {};

        let _archiveHasSearched = false;

        function _getAuditDateBounds(key, meta) {
            const km = String(key || '').match(/^audit_(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})/);
            if (km) return { start: km[1], end: km[2] };
            const raw = String((meta && meta.month) || '').trim();
            const mMap = { jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,sept:8,oct:9,nov:10,dec:11 };
            const m = raw.match(/([A-Za-z]{3,})\s+(\d{4})/);
            if (m) {
                const mi = mMap[m[1].toLowerCase().slice(0, 3)];
                const yr = parseInt(m[2], 10);
                if (mi !== undefined && yr > 2000) {
                    const pad = n => String(n).padStart(2, '0');
                    const last = new Date(yr, mi + 1, 0).getDate();
                    return { start: `${yr}-${pad(mi + 1)}-01`, end: `${yr}-${pad(mi + 1)}-${pad(last)}` };
                }
            }
            return null;
        }

        function _defaultSixMonthRange() {
            const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            const to = new Date();
            const from = new Date(to);
            from.setMonth(from.getMonth() - 6);
            return { from: iso(from), to: iso(to) };
        }

        async function openArchive(showFinalized) {
            document.getElementById('archive-title').innerText = showFinalized ? "Previous Audits" : "Drafts";
            const legendEl = document.getElementById('archive-legend-hint');
            if (legendEl) {
                legendEl.innerHTML = showFinalized
                    ? `<span><span class="legend-dot" style="background:var(--primary);"></span> <b>Generated</b> = Frozen with Audit No.</span>
                       <span><span class="legend-dot" style="background:#10b981;"></span> <b>Closed</b> = Closed Audit</span>
                       <span><span class="legend-dot" style="background:#b45309;"></span> <b>Reopened</b> = Reopened Audit</span>
                       <span><span class="legend-dot" style="background:rgba(245,158,11,0.35); border:1px solid #b45309;"></span> <b>Unsaved draft</b> = Local Temp Draft</span>`
                    : `<span><span class="legend-dot" style="background:#f59e0b;"></span> <b>Open</b> = Ongoing Draft</span>
                       <span><span class="legend-dot" style="background:rgba(245,158,11,0.35); border:1px solid #b45309;"></span> <b>Unsaved draft</b> = Local Temp Draft</span>`;
            }
            archiveShowFinalized = showFinalized;

            if (window.CloudSyncModule && typeof window.CloudSyncModule.getAllTempDrafts === 'function') {
                _archiveTempDrafts = await window.CloudSyncModule.getAllTempDrafts();
            } else {
                _archiveTempDrafts = {};
            }

            const sortedKeys = getSortedKeys(showFinalized);
            _archiveAllEntries = sortedKeys.map(k => [k, dbIndex[k]]);

            const slot = showFinalized ? 'prev' : 'draft';
            const cached = window._sessionRamCache && window._sessionRamCache.archive && window._sessionRamCache.archive[slot];
            const qEl = document.getElementById('archive-search-input');
            const fEl = document.getElementById('archive-date-from');
            const tEl = document.getElementById('archive-date-to');

            if (cached && cached.hasSearched) {
                _archiveHasSearched = true;
                if (qEl) qEl.value = cached.query || '';
                if (fEl) fEl.value = cached.from || '';
                if (tEl) tEl.value = cached.to || '';
                const q = (cached.query || '').trim().toLowerCase();
                const fVal = cached.from || '';
                const tVal = cached.to || '';
                currentArchiveData = _archiveAllEntries.filter(([key, meta]) => {
                    if (q) {
                        const hay = `${meta?.month || ''} ${formatFullMonthName(meta?.month || '')} ${meta?.audit_number || ''} ${meta?.audit_remark || ''} ${key}`.toLowerCase();
                        if (!hay.includes(q)) return false;
                    }
                    if (fVal || tVal) {
                        const b = _getAuditDateBounds(key, meta);
                        if (b) {
                            if (fVal && b.end < fVal) return false;
                            if (tVal && b.start > tVal) return false;
                        }
                    }
                    return true;
                });
                currentArchivePage = cached.page || 1;
                renderArchivePage();
                showLoader(false);
                showScreen('screen-archive');
                return;
            }

            _archiveHasSearched = false;
            currentArchiveData = [];
            currentArchivePage = 1;

            const defRange = _defaultSixMonthRange(_archiveAllEntries);
            if (qEl) qEl.value = '';
            if (fEl) fEl.value = defRange.from;
            if (tEl) tEl.value = defRange.to;

            renderArchivePage();
            showLoader(false);
            showScreen('screen-archive');
        }

        function applyArchiveSearchFilters() {
            _archiveHasSearched = true;
            const _archTbody = document.getElementById('archive-tbody');
            const _archCards = document.getElementById('archive-cards');
            const _spinHtml = '<div class="wa-table-loading"><span class="wa-table-spinner"></span><span>Searching records...</span></div>';
            if (_archTbody) _archTbody.innerHTML = `<tr><td colspan="10">${_spinHtml}</td></tr>`;
            if (_archCards) _archCards.innerHTML = _spinHtml;
            const q = (document.getElementById('archive-search-input')?.value || '').trim().toLowerCase();
            const fVal = document.getElementById('archive-date-from')?.value || '';
            const tVal = document.getElementById('archive-date-to')?.value || '';
            currentArchiveData = _archiveAllEntries.filter(([key, meta]) => {
                if (q) {
                    const hay = `${meta?.month || ''} ${formatFullMonthName(meta?.month || '')} ${meta?.audit_number || ''} ${meta?.audit_remark || ''} ${key}`.toLowerCase();
                    if (!hay.includes(q)) return false;
                }
                if (fVal || tVal) {
                    const b = _getAuditDateBounds(key, meta);
                    if (b) {
                        if (fVal && b.end < fVal) return false;
                        if (tVal && b.start > tVal) return false;
                    }
                }
                return true;
            });
            currentArchivePage = 1;
            if (window._sessionRamCache) {
                window._sessionRamCache.archive = window._sessionRamCache.archive || { prev: null, draft: null };
                const slot = archiveShowFinalized ? 'prev' : 'draft';
                window._sessionRamCache.archive[slot] = { hasSearched: true, query: q, from: fVal, to: tVal, page: 1 };
            }
            setTimeout(() => {
                renderArchivePage();
                if (currentArchiveData.length === 0) {
                    showToast(q ? `No records found matching "${q}".` : 'No records found in this date range.', 'warning', 3000);
                }
            }, 120);
        }

        function clearArchiveSearchFilters() {
            const defRange = _defaultSixMonthRange(_archiveAllEntries);
            const qEl = document.getElementById('archive-search-input');
            const fEl = document.getElementById('archive-date-from');
            const tEl = document.getElementById('archive-date-to');
            if (qEl) qEl.value = '';
            if (fEl) fEl.value = defRange.from;
            if (tEl) tEl.value = defRange.to;
            _archiveHasSearched = false;
            currentArchiveData = [];
            currentArchivePage = 1;
            if (window._sessionRamCache && window._sessionRamCache.archive) {
                window._sessionRamCache.archive[archiveShowFinalized ? 'prev' : 'draft'] = null;
            }
            renderArchivePage();
        }

        async function editAuditDateTime(key) {
            const meta = dbIndex[key];
            if (!meta) return;

            let defFrom = '', defTo = '', defTime = '12:00';
            const km = key.match(/^audit_(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})/);
            if (km) { defFrom = km[1]; defTo = km[2]; }
            if (meta.last_saved) {
                const tm = String(meta.last_saved).match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i);
                if (tm) {
                    let h = parseInt(tm[1], 10);
                    const m = tm[2];
                    const ap = (tm[3] || '').toLowerCase();
                    if (ap === 'pm' && h < 12) h += 12;
                    if (ap === 'am' && h === 12) h = 0;
                    defTime = String(h).padStart(2, '0') + ':' + m;
                }
            }

            const existing = document.getElementById('edit-audit-dt-modal');
            if (existing) existing.remove();

            const modal = document.createElement('div');
            modal.id = 'edit-audit-dt-modal';
            modal.style.cssText = 'position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,0.55);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;';
            modal.innerHTML = `
                <div style="background:var(--surface);color:var(--text-main);border:1px solid var(--border);border-radius:16px;padding:18px;width:100%;max-width:340px;box-shadow:0 20px 44px rgba(0,0,0,0.22);">
                    <div style="font-size:0.95rem;font-weight:800;margin-bottom:12px;">Edit Audit Date & Time</div>
                    <label style="font-size:0.72rem;font-weight:700;color:var(--text-muted);display:block;margin-bottom:4px;">From Date</label>
                    <input id="edit-aud-from" type="date" value="${defFrom}" class="input" style="margin-bottom:10px;">
                    <label style="font-size:0.72rem;font-weight:700;color:var(--text-muted);display:block;margin-bottom:4px;">To Date</label>
                    <input id="edit-aud-to" type="date" value="${defTo}" class="input" style="margin-bottom:10px;">
                    <label style="font-size:0.72rem;font-weight:700;color:var(--text-muted);display:block;margin-bottom:4px;">Audit Time</label>
                    <input id="edit-aud-time" type="time" value="${defTime}" class="input" style="margin-bottom:16px;">
                    <div style="display:flex;gap:8px;justify-content:flex-end;">
                        <button type="button" onclick="document.getElementById('edit-audit-dt-modal').remove()" class="btn" style="margin:0;padding:8px 14px;">Cancel</button>
                        <button type="button" id="save-aud-dt-btn" class="btn" style="margin:0;padding:8px 16px;background:var(--accent);color:#fff;border-color:var(--accent);font-weight:700;">Save</button>
                    </div>
                </div>`;
            document.body.appendChild(modal);

            document.getElementById('save-aud-dt-btn').onclick = async () => {
                const fVal = document.getElementById('edit-aud-from').value;
                const tVal = document.getElementById('edit-aud-to').value;
                const tmVal = document.getElementById('edit-aud-time').value;
                if (!fVal || !tVal) return showAppAlert('Please select both From and To dates.');

                const fmt = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
                const newPeriod = fmt(fVal) === fmt(tVal) ? fmt(fVal) : fmt(fVal) + ' – ' + fmt(tVal);
                const newSaved = fmt(tVal) + (tmVal ? ', ' + tmVal : '');

                meta.month = newPeriod;
                meta.last_saved = newSaved;
                dbIndex[key] = meta;
                await localforage.setItem('db_index', dbIndex);

                const sess = await getSessionFromRamOrStorage(key);
                if (sess) {
                    sess.month = newPeriod;
                    sess.last_saved = newSaved;
                    if (!sess._syncedUpdatedAtMs) await localforage.setItem(key, sess);
                }

                modal.remove();
                renderArchivePage();
                showToast('Audit date & time updated!', 'success', 2500);
            };
        }

        function _formatArchivePeriod(key, meta) {
            const mNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            const km = String(key || '').match(/^audit_(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})/);
            if (km) {
                const d1 = new Date(km[1] + 'T00:00:00');
                const d2 = new Date(km[2] + 'T00:00:00');
                if (!isNaN(d1) && !isNaN(d2)) {
                    // Handle legacy IST-shifted keys (e.g. 31 Jul – 30 Aug => Aug 2026)
                    const nextDay = new Date(d1.getFullYear(), d1.getMonth(), d1.getDate() + 1);
                    if (nextDay.getDate() === 1 && nextDay.getMonth() === d2.getMonth() && nextDay.getFullYear() === d2.getFullYear()) {
                        return `${mNames[nextDay.getMonth()]} ${nextDay.getFullYear()}`;
                    }
                    if (d1.getMonth() === d2.getMonth() && d1.getFullYear() === d2.getFullYear()) {
                        return `${mNames[d1.getMonth()]} ${d1.getFullYear()}`;
                    }
                    if (d1.getFullYear() === d2.getFullYear()) {
                        return `${mNames[d1.getMonth()]}–${mNames[d2.getMonth()]} ${d1.getFullYear()}`;
                    }
                    return `${mNames[d1.getMonth()]} ${d1.getFullYear()}–${mNames[d2.getMonth()]} ${d2.getFullYear()}`;
                }
            }
            const raw = (meta && meta.month) ? meta.month : '';
            return (typeof formatShortMonthTitle === 'function') ? formatShortMonthTitle(raw) : raw;
        }

        function _formatArchiveSavedDate(raw) {
            if (!raw) return '';
            const s = String(raw).trim();
            let dt = null;
            // Handle DD/MM/YYYY, HH:MM(:SS) am/pm saved by mobile/en-IN locales unambiguously
            const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:,\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?/i);
            if (dmy) {
                const day = parseInt(dmy[1], 10);
                const mon = parseInt(dmy[2], 10) - 1;
                const yr = parseInt(dmy[3], 10);
                let hr = dmy[4] ? parseInt(dmy[4], 10) : 0;
                const mn = dmy[5] ? parseInt(dmy[5], 10) : 0;
                const sc = dmy[6] ? parseInt(dmy[6], 10) : 0;
                const ap = (dmy[7] || '').toLowerCase();
                if (ap === 'pm' && hr < 12) hr += 12;
                if (ap === 'am' && hr === 12) hr = 0;
                dt = new Date(yr, mon, day, hr, mn, sc);
            } else {
                dt = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T00:00:00') : new Date(s);
            }
            if (!dt || isNaN(dt)) return s;
            return dt.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
        }

        function renderArchivePage() {
            const tbody = document.getElementById('archive-tbody');
            tbody.innerHTML = '';

            const pagination = document.getElementById('archive-pagination');
            const cardsContainer = document.getElementById('archive-cards');
            if (!pagination) return; // safety

            if (!_archiveHasSearched) {
                const promptMsg = 'Choose a date range above and tap <b>Search</b> to view records.';
                tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; color:var(--text-muted); padding: 28px 14px;">${promptMsg}</td></tr>`;
                if (cardsContainer) {
                    cardsContainer.innerHTML = `
                        <div class="archive-empty-table" style="border:1px solid var(--border);border-radius:12px;overflow:hidden;background:var(--surface);">
                            <div style="display:grid;grid-template-columns:1.4fr 0.9fr 0.8fr;gap:8px;padding:9px 12px;background:var(--bg-base);border-bottom:1px solid var(--border);font-size:0.68rem;font-weight:800;text-transform:uppercase;color:var(--text-muted);letter-spacing:0.3px;">
                                <span>Audit Period</span><span>Status</span><span style="text-align:right;">Actions</span>
                            </div>
                            <div class="archive-empty-body" style="text-align:center;color:var(--text-muted);padding:24px 14px;font-size:0.84rem;">${promptMsg}</div>
                        </div>`;
                }
                pagination.style.display = 'none';
                return;
            }
            if (currentArchiveData.length === 0) {
                const _qTxt = (document.getElementById('archive-search-input')?.value || '').trim();
                const _noMsg = _qTxt
                    ? `No audit records found matching "${escapeHtml(_qTxt)}".`
                    : 'No audit records found for the selected date range.';
                tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; color:var(--danger, #ef4444); font-weight:700; padding: 24px 14px;">${_noMsg}</td></tr>`;
                if (cardsContainer) {
                    cardsContainer.innerHTML = `
                        <div style="border:1px solid rgba(239,68,68,0.35);border-radius:12px;overflow:hidden;background:var(--surface);">
                            <div style="display:grid;grid-template-columns:1.4fr 0.9fr 0.8fr;gap:8px;padding:9px 12px;background:var(--bg-base);border-bottom:1px solid var(--border);font-size:0.68rem;font-weight:800;text-transform:uppercase;color:var(--text-muted);letter-spacing:0.3px;">
                                <span>Audit Period</span><span>Status</span><span style="text-align:right;">Actions</span>
                            </div>
                            <div style="text-align:center;color:var(--danger, #ef4444);font-weight:700;padding:24px 14px;font-size:0.84rem;">${_noMsg}</div>
                        </div>`;
                }
                pagination.style.display = 'none';
                return;
            }

            const totalPages = Math.ceil(currentArchiveData.length / archivePageSize);
            if (currentArchivePage > totalPages) currentArchivePage = totalPages;
            if (currentArchivePage < 1) currentArchivePage = 1;

            const start = (currentArchivePage - 1) * archivePageSize;
            const pageData = currentArchiveData.slice(start, start + archivePageSize);

            const frag = document.createDocumentFragment();

            for (const [key, meta] of pageData) {
                const tr = document.createElement('tr');
                const auditNum = meta.audit_number || '';
                const isFrozen = !!meta.audit_number;
                const isClosedDisplay = archiveShowFinalized || meta.finalized;

                // Determine status BEFORE buttons so Reopened shows Resume Audit (no PIN)
                const _st = meta.audit_status || (isFrozen ? 'generated' : (isClosedDisplay ? 'closed' : 'open'));
                const _isReopened = !isFrozen && _st === 'reopened';

                // Build action buttons based on state
                let actionBtns = '';
                if (archiveShowFinalized) {
                    if (!isFrozen) {
                        const _openBtnLabel = _isReopened ? 'Resume Audit' : 'Reopen';
                        actionBtns = `
                        <button class="btn primary archive-btn" style="padding:5px 10px; width:auto; margin:0; font-size:0.75rem;" onclick="resumeSession('${key}', ${meta.finalized})">${_openBtnLabel}</button>
                        <button class="btn archive-btn" style="padding:5px 10px; width:auto; margin:0; font-size:0.75rem; color:var(--accent); border-color:rgba(59,130,246,0.4);" onclick="generateAuditNumber('${key}')">
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg> Gen No.
                        </button>
                    <button class="btn danger archive-btn" style="padding:5px 10px; width:auto; margin:0; font-size:0.75rem;" onclick="deleteSession('${key}', ${meta.finalized})">Del</button>`;
                    } else {
                        actionBtns = `
                        <span style="display:inline-flex;align-items:center;gap:4px;padding:4px 11px;border-radius:999px;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.4);color:var(--success);font-size:0.7rem;font-weight:700;">
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> Frozen
                        </span>
                        <button class="btn danger archive-btn" style="padding:5px 10px; width:auto; margin:0; font-size:0.75rem;" onclick="cancelAuditNumber('${key}')">
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg> Cancel No.
                        </button>`;
                    }
                } else {
                    actionBtns = `
                    <button class="btn primary archive-btn" style="padding:5px 10px; width:auto; margin:0; font-size:0.75rem;" onclick="resumeSession('${key}', ${meta.finalized})">Resume Audit</button>
                    <button class="btn danger archive-btn" style="padding:5px 10px; width:auto; margin:0; font-size:0.75rem;" onclick="deleteSession('${key}', ${meta.finalized})">Del</button>`;
                }

                // Cancellation count badge
                const cancelCount = meta.audit_cancel_count || 0;
                const cancelBadge = cancelCount > 0
                    ? `<span style="display:inline-flex;align-items:center;gap:3px;margin-left:6px;padding:2px 7px;border-radius:10px;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.3);color:var(--danger);font-size:0.65rem;font-weight:700;" title="Audit number cancelled ${cancelCount} time(s)"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle;margin-right:3px;flex-shrink:0;"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>${cancelCount}x cancelled</span>` : '';

                const displayPeriod = _formatArchivePeriod(key, meta);
                const displaySavedDate = _formatArchiveSavedDate(meta.last_saved);
                const _stDateRaw = _isReopened ? (meta.reopened_at || meta.status_updated_at || '') : (_st === 'closed' ? (meta.closed_at || meta.status_updated_at || '') : '');
                const _stDateFmt = _stDateRaw ? _formatArchiveSavedDate(_stDateRaw) : '';
                const _jcNo = meta.job_card_no || (() => {
                    const m = (key || '').match(/(\d{4})-(\d{2})/) || (meta.month || '').match(/(\d{4})-(\d{2})/);
                    const ym = m ? `${m[1]}${m[2]}` : 'AUD';
                    let h = 0; const s = String(key || meta.month || '0');
                    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
                    const code = Math.abs(h).toString(36).toUpperCase().slice(0, 4).padStart(4, '0');
                    return `JC-${ym}-${code}`;
                })();
                const _jcBadge = ` <span style="font-family:monospace;font-size:0.65rem;color:var(--text-muted);background:var(--bg-base);border:1px solid var(--border);padding:1px 6px;border-radius:6px;">${_jcNo}</span>`;
                const revBadge = meta.revision_number ? ` <span style="font-size:0.72rem;font-weight:700;color:#6366f1;background:rgba(99,102,241,0.1);padding:1px 6px;border-radius:4px;">Audit ${meta.revision_number}</span>` : '';
                const tempDraftBadge = (_archiveTempDrafts && _archiveTempDrafts[key]) ? ` <span style="font-size:0.66rem;font-weight:700;color:#b45309;background:rgba(245,158,11,0.15);border:1px solid rgba(245,158,11,0.35);padding:1px 7px;border-radius:999px;">Unsaved draft</span>` : '';
                const _statusPillHtml = isFrozen
                    ? `<span class="badge" style="background:color-mix(in srgb, var(--primary) 14%, transparent);color:var(--primary);border:1px solid color-mix(in srgb, var(--primary) 35%, transparent);border-radius:999px;">Generated</span>`
                    : (_isReopened
                        ? `<span class="badge" style="background:rgba(245,158,11,0.15);color:#b45309;border:1px solid rgba(245,158,11,0.38);border-radius:999px;">Reopened</span>${_stDateFmt ? `<br><span style="font-size:0.64rem;color:#b45309;">${_stDateFmt}</span>` : ''}`
                        : (isClosedDisplay
                            ? `<span class="badge status-clear">Closed</span>${_stDateFmt ? `<br><span style="font-size:0.64rem;color:var(--text-muted);">${_stDateFmt}</span>` : ''}`
                            : `<span class="badge status-unclear">Open</span>`));
                tr.innerHTML = `
                <td style="font-weight:600;">${displayPeriod}${revBadge}${_jcBadge}${tempDraftBadge}<br>
                    <span style="font-size:0.7rem; color:var(--text-muted); font-weight:normal;">${displaySavedDate}</span>
                    ${meta.audit_remark ? `<br><span style="font-size:0.7rem; color:var(--accent); font-weight:600; font-style:italic;">"${escapeHtml(meta.audit_remark)}"</span>` : ''}
                </td>
                <td style="font-size:0.8rem;">
                    ${auditNum ? `<span style="font-family:monospace;font-weight:800;color:var(--success);background:rgba(16,185,129,0.1);padding:3px 10px;border-radius:999px;border:1px solid rgba(16,185,129,0.3);">${auditNum}</span>${cancelBadge}` : '<span style="color:var(--text-muted);font-size:0.72rem;">Not generated</span>'}
                </td>
                <td>${_statusPillHtml}</td>
                <td><div style="display:flex; gap:5px; flex-wrap:wrap;">${actionBtns}</div></td>
                `;
                frag.appendChild(tr);
            }
            tbody.appendChild(frag);

            // --- MOBILE CARDS ---
            if (cardsContainer) {
                cardsContainer.innerHTML = '';
                if (!_archiveHasSearched) {
                const promptMsg = 'Choose a date range above and tap <b>Search</b> to view records.';
                tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; color:var(--text-muted); padding: 28px 14px;">${promptMsg}</td></tr>`;
                if (cardsContainer) {
                    cardsContainer.innerHTML = `
                        <div class="archive-empty-table" style="border:1px solid var(--border);border-radius:12px;overflow:hidden;background:var(--surface);">
                            <div style="display:grid;grid-template-columns:1.4fr 0.9fr 0.8fr;gap:8px;padding:9px 12px;background:var(--bg-base);border-bottom:1px solid var(--border);font-size:0.68rem;font-weight:800;text-transform:uppercase;color:var(--text-muted);letter-spacing:0.3px;">
                                <span>Audit Period</span><span>Status</span><span style="text-align:right;">Actions</span>
                            </div>
                            <div class="archive-empty-body" style="text-align:center;color:var(--text-muted);padding:24px 14px;font-size:0.84rem;">${promptMsg}</div>
                        </div>`;
                }
                pagination.style.display = 'none';
                return;
            }
            if (currentArchiveData.length === 0) {
                    cardsContainer.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:20px;">No records found.</div>`;
                } else {
                    for (const [key, meta] of pageData) {
                        const auditNum = meta.audit_number || '';
                        const isFrozen = !!meta.audit_number;
                        const cancelCount = meta.audit_cancel_count || 0;
                        const isClosedDisplay = archiveShowFinalized || meta.finalized;
                        const displayPeriod = _formatArchivePeriod(key, meta);
                        const displaySavedDate = _formatArchiveSavedDate(meta.last_saved);
                        const _mSt = meta.audit_status || (isFrozen ? 'generated' : (isClosedDisplay ? 'closed' : 'open'));
                        const _mIsReopened = !isFrozen && _mSt === 'reopened';
                        let cardActions = '';
                        if (archiveShowFinalized) {
                            if (!isFrozen) {
                                const _mBtnLabel = _mIsReopened ? 'Resume Audit' : 'Reopen';
                                cardActions = `
                                <button class="btn primary archive-btn" onclick="resumeSession('${key}', ${meta.finalized})">${_mBtnLabel}</button>
                                <button class="btn archive-btn" style="color:var(--accent);border-color:rgba(59,130,246,0.4);" onclick="generateAuditNumber('${key}')">Gen No.</button>
                                <button class="btn danger archive-btn" onclick="deleteSession('${key}', ${meta.finalized})">Delete</button>`;
                            } else {
                                cardActions = `
                                <span style="display:inline-flex;align-items:center;gap:4px;padding:4px 11px;border-radius:999px;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.4);color:var(--success);font-size:0.75rem;font-weight:700;"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> Frozen</span>
                                <button class="btn danger archive-btn" onclick="cancelAuditNumber('${key}')">Cancel No.</button>`;
                            }
                        } else {
                            cardActions = `
                            <button class="btn primary archive-btn" onclick="resumeSession('${key}', ${meta.finalized})">Resume Audit</button>
                            <button class="btn danger archive-btn" onclick="deleteSession('${key}', ${meta.finalized})">Delete</button>`;
                        }
                        const cancelHtml = cancelCount > 0 ? `<span style="padding:2px 7px;border-radius:10px;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.3);color:var(--danger);font-size:0.68rem;font-weight:700;">${cancelCount}× cancelled</span>` : '';
                        const auditNumHtml = auditNum
                            ? `<span style="font-family:monospace;font-weight:800;color:var(--success);background:rgba(16,185,129,0.1);padding:3px 10px;border-radius:999px;border:1px solid rgba(16,185,129,0.3);">${auditNum}</span>${cancelHtml}`
                            : `<span style="color:var(--text-muted);font-size:0.75rem;">Not generated</span>`;
                        const _mStDateRaw = _mIsReopened ? (meta.reopened_at || meta.status_updated_at || '') : (_mSt === 'closed' ? (meta.closed_at || meta.status_updated_at || '') : '');
                        const _mStDateFmt = _mStDateRaw ? _formatArchiveSavedDate(_mStDateRaw) : '';
                        const _mBadge = isFrozen
                            ? `<span class="badge" style="flex-shrink:0;background:color-mix(in srgb, var(--primary) 14%, transparent);color:var(--primary);border:1px solid color-mix(in srgb, var(--primary) 35%, transparent);border-radius:999px;">Generated</span>`
                            : (_mIsReopened
                                ? `<span class="badge" style="flex-shrink:0;background:rgba(245,158,11,0.15);color:#b45309;border:1px solid rgba(245,158,11,0.38);border-radius:999px;">Reopened</span>`
                                : (isClosedDisplay
                                    ? `<span class="badge status-clear" style="flex-shrink:0;">Closed</span>`
                                    : `<span class="badge status-unclear" style="flex-shrink:0;">Open</span>`));
                        const _mJcNo = meta.job_card_no || (() => {
                            const m = (key || '').match(/(\d{4})-(\d{2})/) || (meta.month || '').match(/(\d{4})-(\d{2})/);
                            const ym = m ? `${m[1]}${m[2]}` : 'AUD';
                            let h = 0; const s = String(key || meta.month || '0');
                            for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
                            const code = Math.abs(h).toString(36).toUpperCase().slice(0, 4).padStart(4, '0');
                            return `JC-${ym}-${code}`;
                        })();
                        const _mJc = ` <span style="font-family:monospace;font-size:0.64rem;color:var(--text-muted);background:var(--bg-base);border:1px solid var(--border);padding:1px 6px;border-radius:6px;">${_mJcNo}</span>`;
                        const card = document.createElement('div');
                        card.className = 'archive-card';
                        card.innerHTML = `
                            <div class="archive-card-header">
                                <div>
                                    <div class="archive-card-period">${displayPeriod}${meta.revision_number ? ` <span style="font-size:0.75rem;font-weight:700;color:#6366f1;background:rgba(99,102,241,0.1);padding:1px 8px;border-radius:999px;">Audit ${meta.revision_number}</span>` : ''}${_mJc}${(_archiveTempDrafts && _archiveTempDrafts[key]) ? ` <span style="font-size:0.65rem;font-weight:700;color:#b45309;background:rgba(245,158,11,0.15);border:1px solid rgba(245,158,11,0.35);padding:1px 7px;border-radius:999px;">Unsaved draft</span>` : ''}</div>
                                    <div class="archive-card-date">${_mIsReopened && _mStDateFmt ? `Reopened: ${_mStDateFmt}` : (_mSt === 'closed' && _mStDateFmt ? `Closed: ${_mStDateFmt}` : displaySavedDate)}</div>
                                    ${meta.audit_remark ? `<div class="archive-card-remark">"${escapeHtml(meta.audit_remark)}"</div>` : ''}
                                </div>
                                ${_mBadge}
                            </div>
                            <div class="archive-card-meta">
                                <span style="font-size:0.72rem;color:var(--text-muted);font-weight:600;">Audit No:</span>
                                ${auditNumHtml}
                            </div>
                            <div class="archive-card-actions">${cardActions}</div>`;
                        cardsContainer.appendChild(card);
                    }
                }
            }

            pagination.style.display = totalPages > 1 ? 'flex' : 'none';
            document.getElementById('archive-page-indicator').innerText = `Page ${currentArchivePage} of ${totalPages}`;

            const prevBtn = document.getElementById('btn-archive-prev');
            const nextBtn = document.getElementById('btn-archive-next');
            if (prevBtn) {
                prevBtn.disabled = currentArchivePage === 1;
                prevBtn.style.opacity = prevBtn.disabled ? '0.5' : '1';
                prevBtn.style.cursor = prevBtn.disabled ? 'not-allowed' : 'pointer';
            }
            if (nextBtn) {
                nextBtn.disabled = currentArchivePage === totalPages;
                nextBtn.style.opacity = nextBtn.disabled ? '0.5' : '1';
                nextBtn.style.cursor = nextBtn.disabled ? 'not-allowed' : 'pointer';
            }
        }

        function changeArchivePage(dir) {
            currentArchivePage += dir;
            renderArchivePage();
        }

        async function getNextServerAuditNumber(sessionKey) {
            let yearFull = new Date().getFullYear();
            if (typeof sessionKey === 'string' && sessionKey) {
                const km = sessionKey.match(/(\d{4})-\d{2}-\d{2}/);
                if (km) yearFull = parseInt(km[1], 10);
                else if (dbIndex[sessionKey]?.month) {
                    const ym = String(dbIndex[sessionKey].month).match(/\b(20\d{2})\b/);
                    if (ym) yearFull = parseInt(ym[1], 10);
                }
            }
            const yy = String(yearFull).slice(-2);
            const prefix = 'W00' + yy;
            let seedMaxSeq = 0;
            for (const k of Object.keys(dbIndex || {})) {
                const num = String((dbIndex[k] && dbIndex[k].audit_number) || '').trim();
                if (num.startsWith(prefix)) {
                    const tail = parseInt(num.slice(prefix.length), 10);
                    if (Number.isFinite(tail) && tail > seedMaxSeq) seedMaxSeq = tail;
                }
            }
            if (!navigator.onLine || !window._fbRunTransaction || !window._fbDb || !window._fbDoc || !window._fbUser || !window._fbUser.email) {
                throw new Error('Internet connection is required to allocate the next Audit Number online.');
            }
            const dealerId = String(window._fbUser.email).split('@')[0].toUpperCase();
            const counterRef = window._fbDoc(window._fbDb, 'users', dealerId, 'counters', 'audit_number_' + yy);
            const nowIso = new Date().toISOString();
            return await window._fbRunTransaction(window._fbDb, async (tx) => {
                const cSnap = await tx.get(counterRef);
                const prevSeq = (cSnap && cSnap.exists())
                    ? Number((cSnap.data() || {}).lastSeq || 0)
                    : seedMaxSeq;
                const nextSeq = Math.max(0, prevSeq) + 1;
                const nextNum = prefix + String(nextSeq).padStart(3, '0');
                const payload = {
                    lastSeq: nextSeq,
                    lastAuditNumber: nextNum,
                    updatedAt: nowIso,
                    updatedByUid: window._fbUser.uid
                };
                if (cSnap && cSnap.exists()) tx.update(counterRef, payload);
                else tx.set(counterRef, payload);
                return nextNum;
            });
        }

        async function generateAuditNumber(key) {
            const meta = dbIndex[key];
            if (!meta) return;
            if (meta.audit_number) return showAppAlert("Audit number already generated: " + meta.audit_number);

            const previewNum = _generateAuditNumber(key);
            showAppConfirm(
                `Generate Audit Number?\n\nAudit: ${meta.month}\nNext Number (verified): ${previewNum}\n\nOnce generated, this audit will be FROZEN.\nNo changes can be made without cancelling the number.\n\nAre you sure?`,
                async () => {
                    showLoader(true);
                    try {
                        if (!navigator.onLine) {
                            showLoader(false);
                            return showSaveResultDialog('error', "Internet Required", "Generating an audit number requires an active internet connection so we can verify this closed audit and freeze it safely.");
                        }
                        let session = await getSessionFromRamOrStorage(key);
                        if (!session && window.CloudSyncModule && typeof window.CloudSyncModule.fetchFreshAuditSession === 'function') {
                            session = await window.CloudSyncModule.fetchFreshAuditSession(key);
                        }
                        if (!session) throw new Error('missing_session');
                        const newNum = await getNextServerAuditNumber(key);
                        const prevAuditData = JSON.parse(JSON.stringify(session.audit_data || {}));
                        const pendingSession = Object.assign({}, session, {
                            finalized: true,
                            audit_status: 'generated',
                            status_updated_at: new Date().toISOString(),
                            audit_number: newNum,
                            last_saved: new Date().toISOString(),
                            auditor_id: session.auditor_id || meta.auditor_id || ''
                        });
                        if (window.CloudSyncModule && typeof window.CloudSyncModule.commitAuditChanges === 'function') {
                            const res = await window.CloudSyncModule.commitAuditChanges(key, pendingSession, prevAuditData);
                            if (!res || !res.ok) {
                                showLoader(false);
                                const msg = (res && res.offline)
                                    ? "Please check your internet connection and try again."
                                    : "Could not approve this audit number. Make sure this audit is already closed with a valid Auditor Profile.";
                                return showSaveResultDialog('error', "Couldn't Generate Audit Number", msg);
                            }
                        }
                        dbIndex[key].audit_number = newNum;
                        dbIndex[key].audit_number_generated_at = new Date().toISOString();
                        if (!dbIndex[key].audit_cancel_history) dbIndex[key].audit_cancel_history = [];
                        await localforage.setItem('db_index', dbIndex);
                        session.audit_number = newNum;
                        if (window._sessionRamCache && window._sessionRamCache.audits) {
                            window._sessionRamCache.audits[key] = session;
                        }
                        localforage.removeItem(key).catch(() => {});
                        showLoader(false);
                        showSaveResultDialog('success', 'Audit Number Generated!', `Audit is now safely frozen.<br><b>Number:</b> ${escapeHtml(newNum)}`, {
                            onClose: () => openArchive(true)
                        });
                    } catch (e) {
                        showLoader(false);
                        showSaveResultDialog('error', "Couldn't Generate Audit Number", toFriendlySaveError(e && e.message ? e.message : e));
                    }
                }
            );
        }

        async function cancelAuditNumber(key) {
            const meta = dbIndex[key];
            if (!meta || !meta.audit_number) return showAppAlert("No audit number to cancel.");
            const numToCancel = meta.audit_number;

            // Require password to cancel
            showAppPrompt(`Cancel Audit Number: ${numToCancel}\n\nEnter Master Password to confirm:`, true, async (attempt) => {
                if (!secConfig.masterHash) return showAppAlert("No master password set. Please set a password in Security Settings first.");
                if (await sha256(attempt) !== secConfig.masterHash) return showAppAlert("Incorrect Password. Cancellation denied.");

                showAppConfirm(
                    `Confirm Cancel Audit Number?\n\nNumber: ${numToCancel}\nAudit: ${meta.month}\n\nThis will UNFREEZE the audit and remove the audit number.\nThis cancellation will be permanently recorded.`,
                    async () => {
                        showLoader(true);
                        try {
                            let session = await getSessionFromRamOrStorage(key);
                            if (!session && navigator.onLine && window.CloudSyncModule && typeof window.CloudSyncModule.fetchFreshAuditSession === 'function') {
                                session = await window.CloudSyncModule.fetchFreshAuditSession(key);
                            }
                            const nowIso = new Date().toISOString();
                            const cancelRecord = {
                                cancelled_number: numToCancel,
                                cancelled_at: nowIso,
                                cancelled_by: 'Master Password Verified'
                            };
                            const nextHistory = Array.isArray(session && session.audit_cancel_history)
                                ? [...session.audit_cancel_history, cancelRecord]
                                : [...(Array.isArray(dbIndex[key].audit_cancel_history) ? dbIndex[key].audit_cancel_history : []), cancelRecord];
                            const nextCount = (Number((session && session.audit_cancel_count) || dbIndex[key].audit_cancel_count || 0)) + 1;
                            if (window.CloudSyncModule && typeof window.CloudSyncModule.commitAuditChanges === 'function') {
                                if (!navigator.onLine) {
                                    showLoader(false);
                                    return showSaveResultDialog('error', "Internet Required to Cancel", "Cancelling an audit number requires an active internet connection so we can unfreeze this audit.");
                                }
                                const baseSession = session || { finalized: true, audit_data: {} };
                                const prevAd = JSON.parse(JSON.stringify(baseSession.audit_data || {}));
                                const cancelledObj = Object.assign({}, baseSession, {
                                    audit_status: 'closed',
                                    status_updated_at: nowIso,
                                    audit_cancel_history: nextHistory,
                                    audit_cancel_count: nextCount,
                                    _clearAuditNumber: true,
                                    last_saved: new Date().toLocaleString()
                                });
                                delete cancelledObj.audit_number;
                                const res = await window.CloudSyncModule.commitAuditChanges(key, cancelledObj, prevAd);
                                if (!res || !res.ok) {
                                    showLoader(false);
                                    const refTag = '';
                                    const friendly = (res && res.error)
                                        ? toFriendlySaveError(res.error) + refTag
                                        : "Could not cancel this audit number right now. Please try again." + refTag;
                                    return showSaveResultDialog('error', "Couldn't Cancel Audit Number", friendly);
                                }
                            }
                            dbIndex[key].audit_cancel_history = nextHistory;
                            dbIndex[key].audit_cancel_count = nextCount;
                            dbIndex[key].audit_status = 'closed';
                            dbIndex[key].status_updated_at = nowIso;
                            delete dbIndex[key].audit_number;
                            delete dbIndex[key].audit_number_generated_at;
                            await localforage.setItem('db_index', dbIndex);
                            if (session) {
                                delete session.audit_number;
                                session.audit_status = 'closed';
                                session.status_updated_at = nowIso;
                                session.audit_cancel_history = nextHistory;
                                session.audit_cancel_count = nextCount;
                                if (window._sessionRamCache && window._sessionRamCache.audits) {
                                    window._sessionRamCache.audits[key] = session;
                                }
                                localforage.removeItem(key).catch(() => {});
                            }
                            showLoader(false);
                            showToast(`Audit Number ${numToCancel} cancelled. Audit is now unfrozen. History recorded.`, 'warning', 5000);
                            openArchive(true);
                        } catch (e) {
                            showLoader(false);
                            showAppAlert(getFriendlyFirebaseError(e, "Unable to complete this action right now. Please try again."));
                        }
                    }
                );
            });
        }

        async function resumeSession(key, isFinalized) {
            const meta = dbIndex[key];
            if (meta && meta.audit_number) {
                return showAppAlert(`This audit is FROZEN.\nAudit Number: ${meta.audit_number}\n\nTo make changes, go to Previous Audits and cancel the audit number first.`);
            }
            // Already reopened audits open directly — NO repeated PIN prompt or re-reopen call!
            if (meta && meta.audit_status === 'reopened') {
                return loadSession(key);
            }
            const needsPassword = (secConfig.protectArchive && archiveShowFinalized) || isFinalized;
            const doOpen = async () => {
                let reopenedSession = null;
                if (isFinalized && archiveShowFinalized) {
                    // Record Reopen status & exact timestamp on the server FIRST
                    if (!navigator.onLine) {
                        return showSaveResultDialog('error', "Internet Required to Reopen", "Reopening a closed audit requires an active internet connection so we can record the Reopened status and time.");
                    }
                    showLoader(true);
                    try {
                        const fresh = (window.CloudSyncModule && typeof window.CloudSyncModule.fetchFreshAuditSession === 'function')
                            ? await window.CloudSyncModule.fetchFreshAuditSession(key)
                            : null;
                        const session = fresh || await localforage.getItem(key);
                        if (!session) throw new Error('missing_session');
                        const prevAd = JSON.parse(JSON.stringify(session.audit_data || {}));
                        const nowIso = new Date().toISOString();
                        const reopenedObj = Object.assign({}, session, {
                            audit_status: 'reopened',
                            reopened_at: nowIso,
                            status_updated_at: nowIso,
                            last_saved: new Date().toLocaleString()
                        });
                        if (window.CloudSyncModule && typeof window.CloudSyncModule.commitAuditChanges === 'function') {
                            const res = await window.CloudSyncModule.commitAuditChanges(key, reopenedObj, prevAd);
                            if (!res || !res.ok) {
                                showLoader(false);
                                const refTag = '';
                                const friendly = (res && res.error)
                                    ? toFriendlySaveError(res.error) + refTag
                                    : "Could not approve reopening this audit right now. Please check your connection and try again." + refTag;
                                return showSaveResultDialog('error', "Couldn't Reopen Audit", friendly);
                            }
                        }
                        await saveSessionToDB(reopenedObj, key);
                        reopenedSession = reopenedObj;
                        showLoader(false);
                    } catch (err) {
                        showLoader(false);
                        return showSaveResultDialog('error', "Couldn't Reopen Audit", toFriendlySaveError(err && err.message ? err.message : err));
                    }
                }
                loadSession(key, reopenedSession);
            };
            if (needsPassword) { verifyPasswordFlow(doOpen); } else { doOpen(); }
        }

        async function loadSession(key, prefetchedSession) {
            showLoader(true);
            if (window.FreightClaimsModule && typeof window.FreightClaimsModule.whenReady === 'function') {
                await window.FreightClaimsModule.whenReady();
            }
            // Reuse prefetched session when reopening to avoid a duplicate full /entries fetch
            let session = prefetchedSession || null;
            if (!session && navigator.onLine && window.CloudSyncModule && typeof window.CloudSyncModule.fetchFreshAuditSession === 'function') {
                session = await window.CloudSyncModule.fetchFreshAuditSession(key);
                if (session && window._sessionRamCache && window._sessionRamCache.audits) {
                    window._sessionRamCache.audits[key] = session;
                }
            }
            if (!session && window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[key]) {
                session = window._sessionRamCache.audits[key];
            }
            if (!session) session = await localforage.getItem(key);
            if (!session) { showLoader(false); return showAppAlert("Could not load this audit. Please check your internet connection and try again."); }
            currentSessionKey = key;
            // Use filtered_data if available (most reliable).
            // Only re-filter from raw_data if col_map is valid AND filtered_data is absent.
            const _hasFiltered = session.filtered_data && session.filtered_data.length > 0;
            const _hasRaw = session.raw_data && session.raw_data.length > 0;
            const _validColMap = session.col_map && session.col_map.claim_type && session.col_map.amount;
            if (_hasFiltered) {
                currentData = session.filtered_data;
            } else if (_hasRaw && _validColMap) {
                currentData = applyAuditFilter(session.raw_data, session.col_map);
            } else {
                currentData = [];
            }
            workspaceCurrentFilter = 'all'; currentFilteredData = [...currentData];
            currentAuditData = session.audit_data || {}; colMap = session.col_map || {}; currentPage = 1; _isNewSession = false;
            let loadSyncedCount = 0;
            let fcSynced = 0;
            if (window.FreightClaimsModule && typeof window.FreightClaimsModule.syncSession === 'function') {
                fcSynced = window.FreightClaimsModule.syncSession(session, currentData, colMap);
                loadSyncedCount += fcSynced;
            }
            const tmaSynced = autoMarkTmaLabourClaims(session, currentData, colMap);
            loadSyncedCount += tmaSynced;
            if (loadSyncedCount > 0) {
                currentAuditData = session.audit_data;
                session.last_saved = new Date().toLocaleString();
                await saveSessionToDB(session, key);
                if (typeof loadDashboardNotifications === 'function') loadDashboardNotifications();
                if (fcSynced > 0) {
                    showToast(`Auto-updated ${fcSynced} claim(s) to Sent (HMIL) with POD from Freight Ledger.`, 'success', 3500);
                } else if (tmaSynced > 0) {
                    showToast(`Auto-marked ${tmaSynced} TMA Labour Only claim(s) as Clean.`, 'success', 3500);
                }
            }
            _sessionSnapshot = JSON.parse(JSON.stringify(currentAuditData || {}));
            updateWorkspaceDirtyUI();
            if (window.CloudSyncModule && typeof window.CloudSyncModule.getTempDraft === 'function') {
                const td = await window.CloudSyncModule.getTempDraft(key);
                if (td && td.audit_data) {
                    showAppConfirm(
                        `You have a temporary offline draft saved on this device (${td.savedAtLabel || 'earlier'}).\n\nLoad those changes now so you can save or discard them?`,
                        () => {
                            currentAuditData = JSON.parse(JSON.stringify(td.audit_data));
                            updateStats();
                            applyWorkspaceFilters(true);
                            updateWorkspaceDirtyUI();
                            if (typeof showToast === 'function') showToast('Offline draft loaded — tap Save to finish saving.', 'info', 3500);
                        }
                    );
                }
            }
            { const _wt = document.getElementById('workspace-title'); _wt.innerText = formatShortMonthTitle(session.month); _wt.title = session.month || ''; } document.getElementById('search-claim').value = '';
            showLoader(false);
            if (currentData.length === 0) {
                showScreen('screen-workspace'); updateStats(); renderTablePage();
                showToast('No filtered data for this audit. Re-upload the Excel file via New Audit.', 'warning', 6000);
            } else {
                updateStats(); renderTablePage(); showScreen('screen-workspace');
            }
            if (window.RevisionAuditModule) window.RevisionAuditModule.initWorkspace(key);
            if (window.CloudSyncModule && typeof window.CloudSyncModule.watchActiveAudit === 'function') {
                window.CloudSyncModule.watchActiveAudit(key);
            }
        }

        async function deleteSession(key, isFinalized) {
            const meta = dbIndex[key];
            if (meta && meta.audit_number) {
                return showAppAlert(`Cannot delete a FROZEN audit.\nAudit Number: ${meta.audit_number}\n\nCancel the audit number first to delete.`);
            }
            const label = isFinalized ? 'Closed Audit' : 'Draft';
            const monthLabel = meta ? meta.month : key;
            const delOp = async () => {
                const targetMeta = dbIndex[key];
                const rootKey = targetMeta?.root_key || (key.includes('_rev_') ? key.split('_rev_')[0] : key);
                const deletedKeys = [];
                for (const k of Object.keys(dbIndex)) {
                    const kRoot = dbIndex[k]?.root_key || (k.includes('_rev_') ? k.split('_rev_')[0] : k);
                    if (kRoot === rootKey) {
                        deletedKeys.push(k);
                        delete dbIndex[k];
                        await localforage.removeItem(k);
                    }
                }
                await localforage.setItem('db_index', dbIndex);
                if (window.CloudSyncModule && typeof window.CloudSyncModule.deleteAuditWithPin === 'function') {
                    await window.CloudSyncModule.deleteAuditWithPin(deletedKeys, 'PIN-verified delete');
                }
                openArchive(document.getElementById('archive-title').innerText.includes('Previous'));
            };

            if (!secConfig.protectArchive) {
                // No protection — show a very stern warning
                showAppConfirm(
                    `WARNING: Archive Protection is OFF\n\nDeleting "${monthLabel}" (${label}) is PERMANENT and IRREVERSIBLE.\n\nThis audit data CANNOT be recovered.\n\nAre you absolutely sure you want to delete this?`,
                    () => showAppConfirm(`Final confirmation — delete "${monthLabel}" forever?`, delOp)
                );
            } else if (isFinalized) {
                verifyPasswordFlow(() => showAppConfirm(`Permanently delete "${monthLabel}"?`, delOp));
            } else {
                showAppConfirm(`Permanently delete this Draft?`, () => verifyPasswordFlow(delOp));
            }
        }

        // --- REPORTING & EXPORT ENGINE ---
