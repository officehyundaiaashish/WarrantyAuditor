// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 6 — DASHBOARD
        // ═══════════════════════════════════════════════════════ââ€¢
        function detectColumns(headers) {
            const map = {};
            const lowerHeaders = headers.map(h => h.toString().toLowerCase().replace(/[\s_]/g, ''));
            const used = new Set(); // prevent two keys from grabbing same column
            const fuzzy = { "claim_no": ["claimno", "claimnumber", "clmno", "clm#"], "ro_no": ["rono", "r/ono", "repairorderno", "ronumber"], "claim_type": ["claimtype", "clmtype", "typeofclaim"], "causal_part": ["causalpart", "causalpartno", "causalpartnumber", "causalpno"], "amount": ["totalamt", "totalamount", "claimamount", "netamount", "netamt", "amount", "amt"], "sublet_amt": ["subletamt", "subletamount", "subletcharge", "subletcharges", "sublet"], "part_desc": ["partdesc", "partdescription", "partname", "partsname", "itemdesc", "itemdescription", "description"], "prod_date": ["pdctndate", "proddate", "productiondate", "mfgdate", "manufacturedate", "dateofmanufacture", "prod.date", "mfg.date", "proddt", "mfgdt", "dateofmfg"], "status": ["status", "claimstatus", "clmstatus", "state"] };
            for (const [key, terms] of Object.entries(fuzzy)) {
                const idx = lowerHeaders.findIndex((h, i) => !used.has(i) && terms.some(t => h.includes(t)));
                if (idx !== -1) { map[key] = headers[idx]; used.add(idx); }
            }
            return map;
        }

        function getSubletAmount(row, colMapObj) {
            if (!row) return 0;
            if (colMapObj && colMapObj.sublet_amt && row[colMapObj.sublet_amt] !== undefined) {
                return parseAmt(row[colMapObj.sublet_amt]);
            }
            for (const k of Object.keys(row)) {
                const nk = k.toLowerCase().replace(/[\s_.\-/]/g, '');
                if (nk.includes('sublet')) {
                    const n = parseAmt(row[k]);
                    if (n > 0) return n;
                }
            }
            return 0;
        }

        function isSubletRow(row, colMapObj) {
            return getSubletAmount(row, colMapObj) > 0;
        }

        function isTmaLabourOnlyRow(row, cm) {
            if (!row || typeof row !== 'object') return false;
            const keys = Object.keys(row);
            const findVal = (colKey, patterns) => {
                if (colKey && row[colKey] !== undefined) return row[colKey];
                for (const k of keys) {
                    const nk = k.toLowerCase().replace(/[\s_.\-/]/g, '');
                    if (patterns.some(p => nk.includes(p))) return row[k];
                }
                return undefined;
            };

            const claimTypeRaw = findVal(cm && cm.claim_type, ['claimtype', 'clmtype', 'typeofclaim']);
            const claimTypeStr = String(claimTypeRaw || '').trim().toUpperCase();
            if (!/\bTMA\b/.test(claimTypeStr)) return false;

            let hasPartAmtCol = false;
            let partAmtVal = 0;
            let hasLabourAmtCol = false;
            let labourAmtVal = 0;

            for (const k of keys) {
                const nk = k.toLowerCase().replace(/[\s_.\-/]/g, '');
                if (!hasPartAmtCol && (nk === 'partamt' || nk === 'partamount' || nk === 'partsamt' || nk === 'partsamount' || nk === 'partcost' || nk === 'parttotal')) {
                    hasPartAmtCol = true;
                    partAmtVal = parseAmt(row[k]);
                }
                if (!hasLabourAmtCol && (nk === 'labouramt' || nk === 'labouramount' || nk === 'laboramt' || nk === 'laboramount' || nk === 'labourcharge' || nk === 'laborcharge' || nk === 'labourcharges' || nk === 'laborcharges' || nk === 'labourcost' || nk === 'laborcost' || nk === 'labourtotal' || nk === 'labortotal')) {
                    hasLabourAmtCol = true;
                    labourAmtVal = parseAmt(row[k]);
                }
            }

            if (hasPartAmtCol && partAmtVal > 0) return false;
            if (hasPartAmtCol && hasLabourAmtCol) {
                return partAmtVal <= 0 && labourAmtVal > 0;
            }

            const causalRaw = findVal(cm && cm.causal_part, ['causalpart']);
            const descRaw = findVal(cm && cm.part_desc, ['partdesc', 'partdescription', 'partname', 'itemdesc']);
            const causalStr = String(causalRaw || '').trim().toUpperCase();
            const descStr = String(descRaw || '').trim().toUpperCase();

            const emptyTokens = new Set(['', '-', '—', '0', 'NA', 'N/A', 'NONE', 'NIL', 'NULL']);
            const isCausalEmpty = emptyTokens.has(causalStr) || causalStr.includes('LABOUR') || causalStr.includes('LABOR');
            const isDescEmptyOrLabour = emptyTokens.has(descStr) || descStr.includes('LABOUR ONLY') || descStr.includes('LABOR ONLY') || descStr === 'LABOUR' || descStr === 'LABOR';

            if (hasLabourAmtCol && labourAmtVal > 0 && isCausalEmpty) {
                return true;
            }
            if (descStr.includes('LABOUR ONLY') || descStr.includes('LABOR ONLY') || causalStr.includes('LABOUR ONLY') || causalStr.includes('LABOR ONLY')) {
                return true;
            }
            if (hasPartAmtCol && partAmtVal <= 0 && isCausalEmpty) {
                return true;
            }
            if (isCausalEmpty && isDescEmptyOrLabour) {
                const totalAmt = cm && cm.amount ? parseAmt(row[cm.amount]) : 0;
                return totalAmt > 0 || (hasLabourAmtCol && labourAmtVal > 0);
            }
            return false;
        }

        function autoMarkTmaLabourClaims(session, rows, colMapObj) {
            if (!session || !Array.isArray(rows) || rows.length === 0) return 0;
            const cm = colMapObj || session.col_map || {};
            if (!cm.claim_no) return 0;
            if (!session.audit_data) session.audit_data = {};
            let updatedCount = 0;

            for (const row of rows) {
                const claimNo = row[cm.claim_no];
                if (!claimNo) continue;
                const existing = session.audit_data[claimNo];
                if (existing && existing.audited) continue;
                if (!isTmaLabourOnlyRow(row, cm)) continue;

                const label = (typeof DISCREPANCY_TYPES !== 'undefined' && DISCREPANCY_TYPES['11']) || 'Labour Only Claim [CLN]';
                session.audit_data[claimNo] = {
                    audited: true,
                    timestamp: new Date().toISOString(),
                    discrepancy_code: '11',
                    findings: [label],
                    remarks: 'Auto-marked: TMA Labour Only Claim'
                };
                updatedCount++;
            }
            return updatedCount;
        }
        window.isTmaLabourOnlyRow = isTmaLabourOnlyRow;
        window.autoMarkTmaLabourClaims = autoMarkTmaLabourClaims;

        function renderClaimStatusPill(rawStatus) {
            const st = String(rawStatus || '').trim();
            if (!st) return '<span style="color:var(--text-muted);">-</span>';
            const sl = st.toLowerCase();
            let stStyle = 'background:rgba(100,116,139,0.12);color:#475569;border:1px solid rgba(100,116,139,0.35);';
            if (sl.includes('accept')) stStyle = 'background:rgba(6,182,212,0.14);color:#0e7490;border:1px solid rgba(6,182,212,0.4);';
            else if (sl.includes('suspense')) stStyle = 'background:rgba(249,115,22,0.14);color:#c2410c;border:1px solid rgba(249,115,22,0.4);';
            else if (sl.includes('deni') || sl.includes('reject') || sl.includes('cancel')) stStyle = 'background:rgba(225,29,72,0.14);color:#be123c;border:1px solid rgba(225,29,72,0.4);';
            else if (sl.includes('return')) stStyle = 'background:rgba(168,85,247,0.14);color:#7e22ce;border:1px solid rgba(168,85,247,0.4);';
            else if (sl.includes('submit')) stStyle = 'background:rgba(79,70,229,0.12);color:#4338ca;border:1px solid rgba(79,70,229,0.35);';
            const pill = document.createElement('span');
            pill.className = 'claim-status-pill';
            pill.style.cssText = stStyle;
            pill.textContent = st;
            return pill.outerHTML;
        }

        function openReopenedNotification() {
            const keys = Array.isArray(window._reopenedNotifKeys) ? window._reopenedNotifKeys : [];
            if (keys.length === 1 && typeof loadSession === 'function') {
                return loadSession(keys[0]);
            }
            if (typeof openArchive === 'function') {
                return openArchive(true);
            }
            if (typeof openUnclearPendingDashboard === 'function') {
                return openUnclearPendingDashboard();
            }
        }

        // --- READ-ONLY DASHBOARD ENGINE ---
        let _notifLoadInFlight = null;
        async function loadDashboardNotifications() {
            if (_notifLoadInFlight) return _notifLoadInFlight;
            _notifLoadInFlight = _doLoadDashboardNotifications().finally(() => { _notifLoadInFlight = null; });
            return _notifLoadInFlight;
        }
        async function _doLoadDashboardNotifications() {
            if (window.FreightClaimsModule && typeof window.FreightClaimsModule.whenReady === 'function') {
                await window.FreightClaimsModule.whenReady();
            }
            let totalAllClear = 0; let totalAllUnclear = 0; let totalAllPending = 0; let totalAllClaims = 0; let countedAudits = 0;
            let actionUnclear = 0; let actionPending = 0; let pendingDrafts = 0;
            let tsuspense = 0; // Track urgent Suspense(P) items
            let actionMonths = [];
            let actionMonthKeys = []; // track session keys for smart click
            let suspenseMonths = [];
            let unsyncedMonths = [];
            let unsyncedKeys = [];
            let reopenedCount = 0;
            let reopenedClear = 0; let reopenedUnclear = 0; let reopenedPending = 0;
            let reopenedMonths = [];
            let reopenedKeys = [];

            const _readEntryForRow = (ad, colMapObj, row) => {
                if (!ad || !row) return null;
                const claimCol = (colMapObj && colMapObj.claim_no) || 'Claim No';
                const rawCn = row[claimCol] !== undefined ? row[claimCol] : row['Claim No'];
                if (rawCn === undefined || rawCn === null || rawCn === '') return null;
                return ad[rawCn] || ad[String(rawCn).trim()] || null;
            };

            // Always consider only the latest revision (Rev 1, 2, 3, 4, ...) per audit family
            for (const key of getSortedKeys(undefined, false)) {
                const idxMeta = dbIndex[key] || {};
                // Latest revision defaults ON unless explicitly toggled off
                const notifyOn = (idxMeta.notify_in_dashboard !== undefined)
                    ? idxMeta.notify_in_dashboard
                    : true;

                // Exclude reopened audits from All Closed totals and Action Required banners
                if (idxMeta.finalized && idxMeta.audit_status !== 'reopened') {
                    const ramSession = (window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[key]) || null;
                    const idxHasSummary = idxMeta.notif_total !== undefined && idxMeta.notif_total !== null && Number.isFinite(Number(idxMeta.notif_total));
                    const ramHasFreshEntries = !!(
                        ramSession
                        && ramSession._entriesLoaded === true
                        && ramSession._rowsLoaded !== false
                        && (Number(ramSession._syncedUpdatedAtMs || 0) >= Number(idxMeta._remoteUpdatedAtMs || 0) || !idxHasSummary)
                    );

                    let total = 0; let clr = 0; let u = 0; let p = 0; let susp = 0; let hasCounts = false;

                    if (ramHasFreshEntries) {
                        // Exact live calculation strictly from verified in-RAM session
                        const notifRows = ramSession.filtered_data && ramSession.filtered_data.length > 0
                            ? ramSession.filtered_data
                            : (ramSession.raw_data && ramSession.raw_data.length > 0 ? applyAuditFilter(ramSession.raw_data, ramSession.col_map) : []);
                        let notifSynced = 0;
                        if (ramSession.finalized && window.FreightClaimsModule && typeof window.FreightClaimsModule.syncFinalizedSession === 'function') {
                            notifSynced += window.FreightClaimsModule.syncFinalizedSession(ramSession, notifRows, ramSession.col_map);
                        }
                        notifSynced += autoMarkTmaLabourClaims(ramSession, notifRows, ramSession.col_map);
                        if (notifSynced > 0) {
                            ramSession.last_saved = new Date().toLocaleString();
                            await saveSessionToDB(ramSession, key);
                        }
                        let aud = 0;
                        notifRows.forEach(row => {
                            const entry = _readEntryForRow(ramSession.audit_data, ramSession.col_map, row);
                            if (entry && entry.audited) {
                                aud++;
                                if (isClaimClean(entry.findings)) clr++;
                                if (isSuspenseUrgentEntry(entry)) susp++;
                            }
                        });
                        total = notifRows.length;
                        p = Math.max(0, total - aud);
                        u = Math.max(0, aud - clr);
                        hasCounts = true;
                    } else if (idxHasSummary) {
                        // Authoritative lightweight server-synced summary (0 extra Firestore reads!)
                        total = Math.max(0, Math.floor(Number(idxMeta.notif_total || 0)));
                        clr = Math.max(0, Math.floor(Number(idxMeta.notif_clear || 0)));
                        u = Math.max(0, Math.floor(Number(idxMeta.notif_unclear || 0)));
                        p = Math.max(0, Math.floor(Number(idxMeta.notif_pending || 0)));
                        susp = Math.max(0, Math.floor(Number(idxMeta.notif_suspense || 0)));
                        // Guard against corrupt 0-total summary saved from an older empty stub
                        const expectedRows = Number(idxMeta.base_row_count || 0);
                        hasCounts = !(total === 0 && expectedRows > 0);
                    } else {
                        // Only check localforage when server summary is absent, and require explicit _entriesLoaded === true
                        const diskSession = await localforage.getItem(key);
                        if (diskSession && diskSession._entriesLoaded === true && diskSession._rowsLoaded !== false) {
                            const notifRows = Array.isArray(diskSession.filtered_data) ? diskSession.filtered_data : [];
                            let aud = 0;
                            notifRows.forEach(row => {
                                const entry = _readEntryForRow(diskSession.audit_data, diskSession.col_map, row);
                                if (entry && entry.audited) {
                                    aud++;
                                    if (isClaimClean(entry.findings)) clr++;
                                    if (isSuspenseUrgentEntry(entry)) susp++;
                                }
                            });
                            total = notifRows.length;
                            p = Math.max(0, total - aud);
                            u = Math.max(0, aud - clr);
                            hasCounts = !(total === 0 && Number(idxMeta.base_row_count || 0) > 0);
                        }
                    }

                    if (notifyOn) {
                        const shortMonthLabel = (typeof formatShortMonthTitle === 'function')
                            ? formatShortMonthTitle(idxMeta.month)
                            : (idxMeta.month || '');
                        if (!hasCounts) {
                            unsyncedKeys.push(key);
                            if (shortMonthLabel && !unsyncedMonths.includes(shortMonthLabel)) {
                                unsyncedMonths.push(shortMonthLabel);
                            }
                        } else {
                            countedAudits++;
                            totalAllClaims += total;
                            totalAllClear += clr;
                            totalAllUnclear += u;
                            totalAllPending += p;
                            if (p > 0 || u > 0) {
                                actionUnclear += u;
                                actionPending += p;
                                if (shortMonthLabel && !actionMonths.includes(shortMonthLabel)) {
                                    actionMonths.push(shortMonthLabel);
                                    actionMonthKeys.push(key);
                                } else if (!actionMonthKeys.includes(key)) {
                                    actionMonthKeys.push(key);
                                }
                            }
                            if (susp > 0) {
                                tsuspense += susp;
                                if (shortMonthLabel && !suspenseMonths.includes(shortMonthLabel)) {
                                    suspenseMonths.push(shortMonthLabel);
                                }
                            }
                        }
                    }
                } else if (idxMeta.finalized && idxMeta.audit_status === 'reopened') {
                    // Track reopened audits in their own separate notification group (excluded from All Closed & Drafts)
                    const shortMonthLabel = (typeof formatShortMonthTitle === 'function')
                        ? formatShortMonthTitle(idxMeta.month)
                        : (idxMeta.month || '');
                    let rClr = 0; let rUnc = 0; let rPen = 0; let rSusp = 0; let rHasCounts = false;
                    const ramSession = (window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[key]) || null;
                    const idxHasSummary = idxMeta.notif_total !== undefined && idxMeta.notif_total !== null && Number.isFinite(Number(idxMeta.notif_total));
                    if (ramSession && ramSession._entriesLoaded === true && ramSession._rowsLoaded !== false) {
                        const rRows = ramSession.filtered_data && ramSession.filtered_data.length > 0
                            ? ramSession.filtered_data
                            : (ramSession.raw_data && ramSession.raw_data.length > 0 ? applyAuditFilter(ramSession.raw_data, ramSession.col_map) : []);
                        let rAud = 0;
                        rRows.forEach(row => {
                            const entry = _readEntryForRow(ramSession.audit_data, ramSession.col_map, row);
                            if (entry && entry.audited) {
                                rAud++;
                                if (isClaimClean(entry.findings)) rClr++;
                                if (isSuspenseUrgentEntry(entry)) rSusp++;
                            }
                        });
                        rPen = Math.max(0, rRows.length - rAud);
                        rUnc = Math.max(0, rAud - rClr);
                        rHasCounts = true;
                    } else if (idxHasSummary) {
                        rClr = Math.max(0, Math.floor(Number(idxMeta.notif_clear || 0)));
                        rUnc = Math.max(0, Math.floor(Number(idxMeta.notif_unclear || 0)));
                        rPen = Math.max(0, Math.floor(Number(idxMeta.notif_pending || 0)));
                        rSusp = Math.max(0, Math.floor(Number(idxMeta.notif_suspense || 0)));
                        rHasCounts = !(Number(idxMeta.notif_total || 0) === 0 && Number(idxMeta.base_row_count || 0) > 0);
                    }
                    if (notifyOn) {
                        reopenedCount++;
                        reopenedKeys.push(key);
                        if (shortMonthLabel && !reopenedMonths.includes(shortMonthLabel)) {
                            reopenedMonths.push(shortMonthLabel);
                        }
                        if (rHasCounts) {
                            reopenedClear += rClr;
                            reopenedUnclear += rUnc;
                            reopenedPending += rPen;
                            if (rSusp > 0) {
                                tsuspense += rSusp;
                                if (shortMonthLabel && !suspenseMonths.includes(shortMonthLabel)) {
                                    suspenseMonths.push(shortMonthLabel);
                                }
                            }
                        }
                    }
                } else {
                    pendingDrafts++;
                    // Also count urgent Suspense(P) parts inside open Draft audits
                    if (notifyOn) {
                        const shortMonthLabel = (typeof formatShortMonthTitle === 'function')
                            ? formatShortMonthTitle(idxMeta.month)
                            : (idxMeta.month || '');
                        let dSusp = 0;
                        const ramDraft = (window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[key]) || null;
                        if (ramDraft && ramDraft.audit_data) {
                            Object.values(ramDraft.audit_data).forEach(entry => {
                                if (isSuspenseUrgentEntry(entry)) dSusp++;
                            });
                        } else if (Number(idxMeta.notif_suspense || 0) > 0) {
                            dSusp = Math.max(0, Math.floor(Number(idxMeta.notif_suspense || 0)));
                        }
                        if (dSusp > 0) {
                            tsuspense += dSusp;
                            if (shortMonthLabel && !suspenseMonths.includes(shortMonthLabel)) {
                                suspenseMonths.push(shortMonthLabel);
                            }
                        }
                    }
                }
            }

            window._unsyncedNotifKeys = unsyncedKeys;
            window._reopenedNotifKeys = reopenedKeys;

            const banner = document.getElementById('main-notification');
            const suspenseBanner = document.getElementById('suspense-notification');

            // Update MRS Assigner Notifications (Real-time Integration)
            try {
                const mrsLedger = await localforage.getItem('mrs_ledger') || [];
                const pendingItems = mrsLedger.filter(r =>
                    (!r['AMT RECEIVED'] || r['AMT RECEIVED'] === 0) &&
                    (!r['PAYMENT DATE'] || r['PAYMENT DATE'] === '' || r['PAYMENT DATE'] === '—')
                );
                const mrsPendings = pendingItems.length;
                const mrsNotif = document.getElementById('mrs-notif-count');
                const mrsDash = document.getElementById('dash-mrs-pending');
                const mrsSummaryRow = document.getElementById('dash-mrs-summary');
                const mrsList = document.getElementById('dash-mrs-list');

                if (mrsNotif) {
                    mrsNotif.textContent = mrsPendings;
                    mrsNotif.style.display = mrsPendings > 0 ? 'flex' : 'none';
                }
                if (mrsDash) mrsDash.textContent = mrsPendings;
                if (mrsList) {
                    if (mrsPendings > 0) {
                        mrsSummaryRow.style.display = 'block';
                        mrsList.innerHTML = pendingItems.slice(0, 8).map(r => `
                            <div class="mini-card" style="background:var(--bg-base); padding:10px; border-radius:10px; border:1px solid var(--border); font-size:0.75rem; cursor:pointer;" onclick="openMRSPendingFilter()">
                                <div style="font-weight:800; color:var(--primary);">${r['R/O No'] || '—'}</div>
                                <div style="color:var(--text-muted); font-weight:600;">MRS: ${r['MRS'] || 'Not Set'}</div>
                                <div style="margin-top:4px; font-weight:700;">ââ€š¹${r['Total Amt'] || 0}</div>
                            </div>
                        `).join('');
                    } else { mrsSummaryRow.style.display = 'none'; }
                }
            } catch (e) { console.error('MRS Notif Error:', e); }

            // Show Suspense(P) urgent notification
            if (tsuspense > 0) {
                const suspenseMonthsStr = suspenseMonths.join(', ');
                document.getElementById('suspense-notif-text').innerHTML = `<strong style="font-size:0.78rem; display:block; margin-bottom:2px; color:var(--danger);">Suspense(P) — Action Required</strong> <span style="color:var(--text-muted);">You have <b>${tsuspense}</b> Suspense(P) part(s) not yet sent to Technical Centre in <b>${suspenseMonthsStr}</b>. Click to view.</span>`;
                suspenseBanner.style.display = 'flex'; // Permanent — cannot be dismissed
            } else {
                suspenseBanner.style.display = 'none';
            }

            const reopenedGroupHtml = reopenedCount > 0
                ? `<div style="margin-top:6px; padding-top:5px; border-top:1px dashed rgba(217,119,6,0.35); color:#b45309; font-size:0.74rem; line-height:1.35;" onclick="event.stopPropagation(); openReopenedNotification();"><strong style="font-weight:800;">Reopened (${reopenedCount}):</strong> <span style="color:var(--text-muted);"><b>${reopenedUnclear}</b> Unclear &amp; <b>${reopenedPending}</b> Pending &nbsp;·&nbsp; <b>${reopenedClear}</b> Clear in <b>${reopenedMonths.join(', ')}</b></span></div>`
                : '';

            const syncBtnHtml = unsyncedKeys.length > 0
                ? ` <button type="button" onclick="syncMissingNotifSummaries(event)" style="margin-left:6px;padding:2px 8px;border-radius:999px;border:1px solid rgba(59,130,246,0.45);background:rgba(59,130,246,0.12);color:var(--accent);font-size:0.7rem;font-weight:700;cursor:pointer;vertical-align:middle;">Sync Once (${unsyncedKeys.length})</button>`
                : '';
            const unsyncedNoteHtml = unsyncedKeys.length > 0
                ? ` <span style="color:var(--warning,#d97706);font-weight:600;">(+${unsyncedKeys.length} older audit${unsyncedKeys.length === 1 ? '' : 's'} not synced yet)</span>${syncBtnHtml}`
                : '';

            if (actionUnclear > 0 || actionPending > 0) {
                const monthsStr = actionMonths.join(', ');
                const allLine = countedAudits > 0
                    ? ` &nbsp;·&nbsp; All Closed (${countedAudits}): <b>${totalAllClear}</b> Clear, <b>${totalAllUnclear}</b> Unclear, <b>${totalAllPending}</b> Pending`
                    : '';
                document.getElementById('notif-text').innerHTML = `<strong style="font-size:0.78rem; display:block; margin-bottom:2px; color:var(--danger);">Action Required</strong> <span style="color:var(--text-muted);"><b>${actionUnclear}</b> Unclear &amp; <b>${actionPending}</b> Pending in <b>${monthsStr}</b>.${allLine}${unsyncedNoteHtml}</span>${reopenedGroupHtml}`;
                banner.className = 'notification-banner notif-shimmer shimmer-critical alert-mode';
                banner.dataset.monthKeys = JSON.stringify(actionMonthKeys);
                banner.style.display = 'flex'; // Permanent — cannot be dismissed until resolved
            } else if (reopenedCount > 0) {
                const closedLine = countedAudits > 0
                    ? `<span style="color:var(--text-muted);">All Closed (${countedAudits}): <b>${totalAllClear}</b> Clear, 0 Unclear, 0 Pending.</span>`
                    : '';
                document.getElementById('notif-text').innerHTML = `<strong style="font-size:0.78rem; display:block; margin-bottom:2px; color:#b45309;">Reopened Audit${reopenedCount === 1 ? '' : 's'} (${reopenedCount})</strong> ${closedLine}${reopenedGroupHtml}`;
                banner.className = 'notification-banner notif-shimmer shimmer-general info-mode';
                banner.dataset.monthKeys = JSON.stringify(reopenedKeys);
                banner.style.display = 'flex';
            } else if (unsyncedKeys.length > 0) {
                const unStr = unsyncedMonths.join(', ') || `${unsyncedKeys.length} audit(s)`;
                const syncedPrefix = countedAudits > 0
                    ? `Synced (${countedAudits}): <b>${totalAllClear}</b> Clear, 0 Unclear, 0 Pending. `
                    : '';
                document.getElementById('notif-text').innerHTML = `<strong style="font-size:0.78rem; display:block; margin-bottom:2px; color:var(--accent);">Summary Sync Needed</strong> <span style="color:var(--text-muted);">${syncedPrefix}Sync <b>${unStr}</b> once for accurate totals on every login (0 extra reads afterward).${syncBtnHtml}</span>`;
                banner.className = 'notification-banner notif-shimmer shimmer-general info-mode';
                banner.style.display = 'flex';
            } else if (pendingDrafts > 0) {
                document.getElementById('notif-text').innerHTML = `<strong style="font-size:0.78rem; display:block; margin-bottom:2px; color:var(--accent);">Draft Pending</strong> <span style="color:var(--text-muted);">You have ${pendingDrafts} Draft session(s) pending completion. Click to view.</span>`;
                banner.className = 'notification-banner notif-shimmer shimmer-general info-mode';
                if (!sessionStorage.getItem('notif_main_dismissed')) banner.style.display = 'flex';
            } else {
                banner.style.display = 'none';
            }
        }

        async function syncMissingNotifSummaries(ev) {
            if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
            if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
            const keys = Array.isArray(window._unsyncedNotifKeys) ? [...window._unsyncedNotifKeys] : [];
            if (keys.length === 0) return;
            if (!navigator.onLine || !window._fbUser) {
                return showAppAlert("Please connect to the internet to sync audit summaries once.");
            }
            if (!window.CloudSyncModule || typeof window.CloudSyncModule.fetchFreshAuditSession !== 'function') return;
            showLoader(true);
            let syncedCount = 0;
            let ruleErr = false;
            try {
                for (let i = 0; i < keys.length; i++) {
                    const sess = await window.CloudSyncModule.fetchFreshAuditSession(keys[i], { waitForBackfill: true });
                    if (sess && sess._backfillError) {
                        const code = String((sess._backfillError && sess._backfillError.code) || '').toLowerCase();
                        if (code === 'permission-denied') {
                            ruleErr = true;
                            break;
                        }
                    } else if (sess) {
                        syncedCount++;
                    }
                }
            } finally {
                showLoader(false);
            }
            await loadDashboardNotifications();
            if (ruleErr) {
                showAppAlert("Firebase Rules Need Publishing\n\nPlease open Firebase Console → Firestore Database → Rules, paste the latest firestore.rules, and click Publish — then tap Sync Once again.");
            } else if (typeof showToast === 'function') {
                showToast(`Synced summaries for ${syncedCount} audit(s)! Future logins need 0 extra reads.`, 'success', 3800);
            }
        }

        // ── Session RAM Cache (clears on logout or page reload — stays warm while minimized or navigating back) ──
        window._sessionRamCache = { audits: {}, lastDashKey: '', archive: { prev: null, draft: null } };
        function clearSessionRamCache() {
            window._sessionRamCache = { audits: {}, lastDashKey: '', archive: { prev: null, draft: null } };
            try { if (window.SubletClaimsModule && typeof window.SubletClaimsModule.resetSessionCache === 'function') window.SubletClaimsModule.resetSessionCache(); } catch (_) {}
            try { if (window.FreightClaimsModule && typeof window.FreightClaimsModule.resetSessionCache === 'function') window.FreightClaimsModule.resetSessionCache(); } catch (_) {}
            try { if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.resetSessionCache === 'function') window.ClaimPhotosModule.resetSessionCache(); } catch (_) {}
            try { if (window.PhotoStorageModule && typeof window.PhotoStorageModule.resetSessionCache === 'function') window.PhotoStorageModule.resetSessionCache(); } catch (_) {}
        }

        function buildDashScopeOptionsHtml(keys) {
            const latestCount = (typeof getSortedKeys === 'function') ? getSortedKeys(undefined, false).length : keys.length;
            let html = `<div class="custom-option dash-scope-item dash-scope-all" data-value="__all__">
                <div class="dash-scope-main">
                    <div class="dash-scope-title-row">All Months Combined</div>
                    <div class="dash-scope-sub">Latest revision only (${latestCount} periods) · Older revisions excluded</div>
                </div>
                <span class="dash-scope-pill is-all">All</span>
            </div>`;
            keys.forEach(k => {
                const meta = dbIndex[k] || {};
                const revNum = meta.revision_number || (k.includes('_rev_') ? parseInt(k.split('_rev_')[1].split('_')[0], 10) : 1);
                const root = meta.root_key || (k.includes('_rev_') ? k.split('_rev_')[0] : k);
                let familyCount = 0;
                for (const ok of Object.keys(dbIndex)) {
                    const oRoot = dbIndex[ok]?.root_key || (ok.includes('_rev_') ? ok.split('_rev_')[0] : ok);
                    if (oRoot === root) familyCount++;
                }
                const showRev = revNum > 1 || familyCount > 1;
                const isFrozen = !!meta.audit_number;
                const isReopened = !isFrozen && meta.audit_status === 'reopened';
                const statusLabel = isFrozen ? 'Frozen' : (isReopened ? 'Reopened' : (meta.finalized ? 'Closed' : 'Draft'));
                const statusCls = isFrozen ? 'is-frozen' : (isReopened ? 'is-reopened' : (meta.finalized ? 'is-closed' : 'is-draft'));
                const cleanPeriod = escapeHtml(formatFullMonthName(meta.month) || k);
                const revHtml = showRev ? `<span class="dash-scope-rev">Audit ${revNum}</span>` : '';
                const numHtml = meta.audit_number ? `<span class="dash-scope-num">${escapeHtml(meta.audit_number)}</span>` : '';
                const totalClaims = Number(meta.notif_total || meta.base_row_count || 0);
                const subParts = [];
                if (totalClaims > 0) subParts.push(`${totalClaims} claims`);
                if (meta.notif_unclear !== undefined && Number(meta.notif_unclear) > 0) subParts.push(`${meta.notif_unclear} unclear`);
                if (meta.notif_pending !== undefined && Number(meta.notif_pending) > 0) subParts.push(`${meta.notif_pending} pending`);
                const subHtml = subParts.length ? `<div class="dash-scope-sub">${escapeHtml(subParts.join(' · '))}</div>` : '';
                html += `<div class="custom-option dash-scope-item" data-value="${escapeAttr(k)}">
                    <div class="dash-scope-main">
                        <div class="dash-scope-title-row">${cleanPeriod}${revHtml}${numHtml}</div>
                        ${subHtml}
                    </div>
                    <span class="dash-scope-pill ${statusCls}">${statusLabel}</span>
                </div>`;
            });
            return html;
        }

        function buildDashboard() {
            const optContainer = document.getElementById('options-dash-scope'); optContainer.innerHTML = '';
            const keys = getSortedKeys(undefined, true);
            if (keys.length === 0) return showAppAlert("No audits saved. Please create an audit first.");

            optContainer.innerHTML = buildDashScopeOptionsHtml(keys);

            showScreen('screen-dashboard');

            const wrapper = document.getElementById('wrap-dash-scope');
            const cachedKey = window._sessionRamCache && window._sessionRamCache.lastDashKey;
            const hasCached = cachedKey && (
                (cachedKey === '__all__' && dashCurrentData && dashCurrentData.length > 0) ||
                (window._sessionRamCache.audits && window._sessionRamCache.audits[cachedKey])
            );
            if (hasCached && (cachedKey === '__all__' || keys.includes(cachedKey))) {
                document.getElementById('dash-scope').value = cachedKey;
                const label = cachedKey === '__all__' ? 'All Months Combined' : formatSessionLabel(cachedKey);
                wrapper.querySelector('.trigger-text').innerText = label;
                wrapper.classList.add('has-value');
                optContainer.querySelectorAll('.custom-option').forEach(o => {
                    o.classList.toggle('selected', o.getAttribute('data-value') === cachedKey);
                });
                const area = document.getElementById('dash-content-area');
                if (area) area.style.display = 'block';
                const periodBadge = document.getElementById('dash-period-badge');
                const rangeBar = document.getElementById('dash-range-bar');
                if (rangeBar) rangeBar.style.display = cachedKey === '__all__' ? 'block' : 'none';
                if (periodBadge) {
                    periodBadge.textContent = cachedKey === '__all__' ? 'All Months Combined' : formatSessionLabel(cachedKey, { hideStatus: true });
                    periodBadge.style.display = 'inline-flex';
                }
                return;
            }

            // First time this session: keep the FULL empty dashboard layout visible (no auto-fetch until user picks a month)
            const area = document.getElementById('dash-content-area');
            if (area) area.style.display = 'block';
            document.getElementById('dash-scope').value = "";
            wrapper.querySelector('.trigger-text').innerText = "Select a Month to View...";
            wrapper.classList.remove('has-value');
            optContainer.querySelectorAll('.custom-option').forEach(o => o.classList.remove('selected'));
            const periodBadge = document.getElementById('dash-period-badge');
            if (periodBadge) periodBadge.style.display = 'none';
            const dtbody = document.getElementById('dash-tbody');
            const _dashColCount = document.querySelectorAll('#dash-table thead th').length || 12;
            if (dtbody) dtbody.innerHTML = `<tr><td colspan="${_dashColCount}" class="wa-table-empty-cell"><div class="wa-table-empty-inner">Choose a month above to load insights.</div></td></tr>`;
            const dpag = document.getElementById('dash-pagination');
            if (dpag) dpag.style.display = 'none';
        }

        // Opens dashboard with "All Months Combined" pre-selected (used by analytics notification)
        function buildDashboardAllMonths() {
            const keys = getSortedKeys();
            if (keys.length === 0) return showAppAlert("No audits saved. Please create an audit first.");

            // Build options
            const optContainer = document.getElementById('options-dash-scope');
            optContainer.innerHTML = buildDashScopeOptionsHtml(keys);

            // Set trigger text directly — no DOM read
            const wrapper = document.getElementById('wrap-dash-scope');
            wrapper.querySelector('.trigger-text').innerText = 'All Months Combined';
            wrapper.classList.add('has-value');
            document.getElementById('dash-scope').value = '__all__';

            showScreen('screen-dashboard');

            setTimeout(() => {
                optContainer.querySelectorAll('.custom-option').forEach(o => {
                    o.classList.remove('selected');
                    if (o.getAttribute('data-value') === '__all__') o.classList.add('selected');
                });
                loadDashboardMonth('__all__');
            }, 80);
        }

        // Smart click for unclear/pending notification: single month → that month; multiple → All Months Combined
        async function openUnclearPendingDashboard() {
            const banner = document.getElementById('main-notification');
            let monthKeys = [];
            try { monthKeys = JSON.parse(banner.dataset.monthKeys || '[]'); } catch (e) { }

            const keys = getSortedKeys();
            if (keys.length === 0) return showAppAlert("No audits saved. Please create an audit first.");

            // Determine target BEFORE building DOM — so label comes from data, not from hidden DOM
            const targetKey = (monthKeys.length === 1 && dbIndex[monthKeys[0]]) ? monthKeys[0] : '__all__';
            const targetLabel = formatSessionLabel(targetKey);

            // Build options
            const optContainer = document.getElementById('options-dash-scope');
            optContainer.innerHTML = buildDashScopeOptionsHtml(keys);

            // Set trigger text directly from data — no DOM read, no timing issue
            const wrapper = document.getElementById('wrap-dash-scope');
            wrapper.querySelector('.trigger-text').innerText = targetLabel;
            wrapper.classList.add('has-value');
            document.getElementById('dash-scope').value = targetKey;

            showScreen('screen-dashboard');

            // Mark selected option in list and load data
            setTimeout(() => {
                optContainer.querySelectorAll('.custom-option').forEach(o => {
                    o.classList.remove('selected');
                    if (o.getAttribute('data-value') === targetKey) o.classList.add('selected');
                });
                sessionStorage.setItem('dash_last_key', targetKey);
                loadDashboardMonth(targetKey);
            }, 80);
        }

        async function fetchSelectedDashPeriod() {
            const scopeEl = document.getElementById('dash-scope');
            const sessionKey = (scopeEl && scopeEl.value) || (window._sessionRamCache && window._sessionRamCache.lastDashKey) || '';
            if (!sessionKey) {
                if (typeof showToast === 'function') showToast('Please select an audit period first.', 'warning', 2500);
                if (typeof toggleDashPeriodPanel === 'function') toggleDashPeriodPanel(true);
                return;
            }
            const btn = document.getElementById('btn-dash-period-fetch');
            const origHtml = btn ? btn.innerHTML : '';
            const reqSeq = (window._dashFetchSeq = (window._dashFetchSeq || 0) + 1);
            if (btn) {
                btn.innerHTML = '<span class="wa-table-spinner" style="width:13px;height:13px;border-width:2px;"></span><span>Searching...</span>';
            }
            const dashContent = document.getElementById('dash-content-area');
            if (dashContent) dashContent.style.display = 'block';
            const dashTbody = document.getElementById('dash-tbody');
            if (dashTbody) {
                dashTbody.innerHTML = '<tr><td colspan="12"><div class="wa-table-loading"><span class="wa-table-spinner"></span><span>Fetching selected audit period...</span></div></td></tr>';
            }
            try {
                // Fetch completely fresh from server (skips RAM & local cache)
                await loadDashboardMonth(sessionKey, true, true);
                if (reqSeq !== window._dashFetchSeq) return;
                if (typeof toggleDashPeriodPanel === 'function') toggleDashPeriodPanel(false);
                if (typeof showToast === 'function') {
                    showToast(navigator.onLine ? 'Audit period synced.' : 'Loaded saved data (offline).', 'success', 2200);
                }
            } catch (err) {
                if (reqSeq !== window._dashFetchSeq) return;
                if (typeof showToast === 'function') showToast('Search failed. Tap Search again to retry.', 'warning', 3200);
            } finally {
                if (btn && reqSeq === window._dashFetchSeq) btn.innerHTML = origHtml;
            }
        }

        function toggleDashPeriodPanel(forceOpen) {
            const body = document.getElementById('dash-period-body');
            const head = document.getElementById('dash-period-toggle');
            const chev = document.getElementById('dash-period-chevron');
            if (!body) return;
            const willOpen = typeof forceOpen === 'boolean' ? forceOpen : (body.style.display === 'none');
            body.style.display = willOpen ? 'block' : 'none';
            if (head) head.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
            if (chev) chev.style.transform = willOpen ? 'rotate(180deg)' : 'rotate(0deg)';
        }

        async function refreshInsights() {
            const scopeEl = document.getElementById('dash-scope');
            const sessionKey = (scopeEl && scopeEl.value) || (window._sessionRamCache && window._sessionRamCache.lastDashKey) || '__all__';
            if (!navigator.onLine) {
                if (typeof showToast === 'function') showToast('Connect to the internet to refresh Insights online.', 'warning', 3000);
                return;
            }
            const btn = document.getElementById('btn-refresh-insights');
            if (btn) btn.disabled = true;
            try {
                // Keep window._sessionRamCache.audits intact so fetchFreshAuditSession() uses its
                // 1-read version gate (checks updatedAtMs on header doc and skips /entries if unchanged!).
                await loadDashboardMonth(sessionKey, false, true);
                if (typeof loadDashboardNotifications === 'function') {
                    loadDashboardNotifications();
                }
                if (typeof showToast === 'function') showToast('Insights synced (only changed audits re-fetched).', 'success', 2500);
            } finally {
                if (btn) btn.disabled = false;
            }
        }

        async function loadDashboardMonth(sessionKey, silent, forceRefresh = false) {
            if (!sessionKey) return;
            sessionStorage.setItem('dash_last_key', sessionKey);
            if (window._sessionRamCache) window._sessionRamCache.lastDashKey = sessionKey;
            const periodBadge = document.getElementById('dash-period-badge');
            const rangeBar = document.getElementById('dash-range-bar');
            if (rangeBar) rangeBar.style.display = sessionKey === '__all__' ? 'block' : 'none';
            if (periodBadge) {
                let badgeText = '';
                if (sessionKey === '__all__') {
                    const _fl = document.getElementById('mp-dash-from-label')?.innerText || '';
                    const _tl = document.getElementById('mp-dash-to-label')?.innerText || '';
                    const _hasF = _fl && _fl !== 'Select month';
                    const _hasT = _tl && _tl !== 'Select month';
                    badgeText = (_hasF || _hasT)
                        ? `Combined (${_hasF ? _fl : 'Start'} → ${_hasT ? _tl : 'Latest'})`
                        : 'All Months Combined';
                    periodBadge.textContent = badgeText;
                    periodBadge.style.display = 'inline-flex';
                } else {
                    const label = (typeof formatSessionLabel === 'function')
                        ? formatSessionLabel(sessionKey, { hideStatus: true })
                        : ((dbIndex[sessionKey] && dbIndex[sessionKey].month) || '');
                    badgeText = label || '';
                    if (label) {
                        periodBadge.textContent = label;
                        periodBadge.style.display = 'inline-flex';
                    } else {
                        periodBadge.style.display = 'none';
                    }
                }
                const actionPill = document.getElementById('dash-period-action-pill');
                if (actionPill) actionPill.textContent = badgeText || 'Select Month';
            }
            if (!silent) {
                const dashTbody = document.getElementById('dash-tbody');
                if (dashTbody) {
                    dashTbody.innerHTML = '<tr><td colspan="12"><div class="wa-table-loading"><span class="wa-table-spinner"></span><span>Loading audit insights...</span></div></td></tr>';
                }
            }
            if (window.FreightClaimsModule && typeof window.FreightClaimsModule.whenReady === 'function') {
                await window.FreightClaimsModule.whenReady();
            }

            dashClaimMonthMap = {};
            if (sessionKey === '__all__') {
                // Merge all sessions (strictly filtered by optional Insights month range) — always use filtered data only
                dashCurrentData = []; dashAuditData = {}; dashColMap = null; dashCurrentPage = 1;
                let dFrom = (document.getElementById('dash-range-from')?.value || '').trim();
                let dTo = (document.getElementById('dash-range-to')?.value || '').trim();
                if (dFrom && dTo && dFrom > dTo) { const _tmp = dFrom; dFrom = dTo; dTo = _tmp; }
                const keys = getSortedKeys(undefined, false).filter(k => {
                    if (!dFrom && !dTo) return true;
                    if (typeof _getAuditDateBounds !== 'function') return true;
                    const b = _getAuditDateBounds(k, dbIndex[k]);
                    if (!b) return false;
                    if (dFrom && b.end < dFrom) return false;
                    if (dTo && b.start > dTo) return false;
                    return true;
                });
                for (const k of keys) {
                    let s = forceRefresh ? null : ((window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[k]) || null);
                    if (!s && !forceRefresh) s = await localforage.getItem(k);
                    const needsEntries = forceRefresh || !s || s._entriesLoaded !== true;
                    if (needsEntries && navigator.onLine && window.CloudSyncModule && typeof window.CloudSyncModule.fetchFreshAuditSession === 'function') {
                        const fresh = await window.CloudSyncModule.fetchFreshAuditSession(k);
                        if (fresh) {
                            fresh._entriesLoaded = true;
                            fresh._rowsLoaded = true;
                            s = fresh;
                            if (window._sessionRamCache && window._sessionRamCache.audits) {
                                window._sessionRamCache.audits[k] = fresh;
                            }
                        }
                    } else if (s && window._sessionRamCache && window._sessionRamCache.audits && !window._sessionRamCache.audits[k]) {
                        window._sessionRamCache.audits[k] = s;
                    }
                    if (!s) continue;
                    if (!dashColMap) dashColMap = { ...(s.col_map || {}) };
                    else Object.assign(dashColMap, s.col_map || {});
                    // Use filtered_data; fallback: apply filter to raw_data; never use raw_data directly
                    const rows = s.filtered_data && s.filtered_data.length > 0
                        ? s.filtered_data
                        : (s.raw_data && s.raw_data.length > 0 ? applyAuditFilter(s.raw_data, s.col_map) : []);
                    if (window.FreightClaimsModule && typeof window.FreightClaimsModule.whenReady === 'function') {
                        await window.FreightClaimsModule.whenReady();
                    }
                    let dashSyncedAll = 0;
                    if (window.FreightClaimsModule && typeof window.FreightClaimsModule.syncSession === 'function') {
                        dashSyncedAll += window.FreightClaimsModule.syncSession(s, rows, s.col_map);
                    }
                    dashSyncedAll += autoMarkTmaLabourClaims(s, rows, s.col_map);
                    if (dashSyncedAll > 0) {
                        s.last_saved = new Date().toLocaleString();
                        await saveSessionToDB(s, k);
                    }
                    const monthLabel = (dbIndex[k] && dbIndex[k].month) ? formatSessionLabel(k) : k;
                    rows.forEach(r => { const cn = r[s.col_map && s.col_map.claim_no]; if (cn) dashClaimMonthMap[cn] = monthLabel; });
                    dashCurrentData = dashCurrentData.concat(rows);
                    Object.assign(dashAuditData, s.audit_data || {});
                }
                document.getElementById('dash-search').value = '';
                if (dashCurrentData.length === 0) {
                    ['dash-total', 'dash-clean', 'dash-unclear', 'dash-pending', 'dash-clean-sent-hmil', 'dash-send-to-hmi', 'dash-sublet', 'dash-mrs-pending'].forEach(id => {
                        const el = document.getElementById(id);
                        if (el) el.innerText = '0';
                    });
                    const amtEl = document.getElementById('dash-amount-stats');
                    if (amtEl) amtEl.innerHTML = '';
                    const dtbody = document.getElementById('dash-tbody');
                    const _cols = document.querySelectorAll('#dash-table thead th').length || 12;
                    if (dtbody) dtbody.innerHTML = `<tr><td colspan="${_cols}" class="wa-table-empty-cell"><div class="wa-table-empty-inner">No audits found in the selected month range.</div></td></tr>`;
                    const dpag = document.getElementById('dash-pagination');
                    if (dpag) dpag.style.display = 'none';
                    showLoader(false);
                    return;
                }
            } else {
                // Check RAM session cache first for this single month; otherwise fetch fresh from server (single query!)
                let session = forceRefresh ? null : ((window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[sessionKey]) || null);
                if (!session && navigator.onLine && window.CloudSyncModule && typeof window.CloudSyncModule.fetchFreshAuditSession === 'function') {
                    session = await window.CloudSyncModule.fetchFreshAuditSession(sessionKey);
                }
                if (!session) session = await localforage.getItem(sessionKey);
                if (!session) { showLoader(false); return showAppAlert("Could not load this month. Please check your internet connection and try again."); }
                if (window._sessionRamCache && window._sessionRamCache.audits) {
                    window._sessionRamCache.audits[sessionKey] = session;
                }
                // Always use filtered data — never raw
                const rows = session.filtered_data && session.filtered_data.length > 0
                    ? session.filtered_data
                    : (session.raw_data && session.raw_data.length > 0 ? applyAuditFilter(session.raw_data, session.col_map) : []);
                let dashSyncedSingle = 0;
                if (window.FreightClaimsModule && typeof window.FreightClaimsModule.syncSession === 'function') {
                    dashSyncedSingle += window.FreightClaimsModule.syncSession(session, rows, session.col_map);
                }
                dashSyncedSingle += autoMarkTmaLabourClaims(session, rows, session.col_map);
                if (dashSyncedSingle > 0) {
                    session.last_saved = new Date().toLocaleString();
                    await saveSessionToDB(session, sessionKey);
                }
                if (rows.length === 0) { showLoader(false); return showAppAlert("No filtered data for this audit."); }
                const singleMonthLabel = (dbIndex[sessionKey] && dbIndex[sessionKey].month) ? formatSessionLabel(sessionKey) : '';
                rows.forEach(r => { const cn = r[session.col_map && session.col_map.claim_no]; if (cn && singleMonthLabel) dashClaimMonthMap[cn] = singleMonthLabel; });
                dashCurrentData = rows; dashAuditData = session.audit_data; dashColMap = session.col_map; dashCurrentPage = 1;
                document.getElementById('dash-search').value = '';
            }

            let aud = 0; let clr = 0; let cleanSentHmilCount = 0; let suspenseUrgent = 0; let sendToHmiCount = 0; let subletCount = 0;
            let amtAudited = 0, amtUnclear = 0, amtPending = 0;

            dashCurrentData.forEach(row => {
                const claimNo = row[dashColMap.claim_no];
                const entry = dashAuditData[claimNo];
                const amt = parseAmt(row[dashColMap.amount]);
                if (isCode1Claim(entry)) {
                    cleanSentHmilCount++;
                }
                if (window.FreightClaimsModule && typeof window.FreightClaimsModule.isSendToHmi === 'function' && window.FreightClaimsModule.isSendToHmi(claimNo)) {
                    sendToHmiCount++;
                }
                if (isSubletRow(row, dashColMap)) {
                    subletCount++;
                }

                if (entry && entry.audited) {
                    aud++;
                    amtAudited += amt;
                    if (isClaimClean(entry.findings)) { clr++; } else { amtUnclear += amt; }
                    // Count urgent suspense items
                    if (isSuspenseUrgentEntry(entry)) {
                        suspenseUrgent++;
                    }
                } else {
                    amtPending += amt;
                }
            });

            // Update dashboard suspense notification
            const dashSuspenseNotif = document.getElementById('dash-suspense-notif');
            if (suspenseUrgent > 0) {
                document.getElementById('dash-suspense-text').innerHTML = `<strong style="font-weight:700;">Action Required:</strong> ${suspenseUrgent} Suspense(P) part${suspenseUrgent > 1 ? 's' : ''} need${suspenseUrgent === 1 ? 's' : ''} to be sent to Technical Centre immediately!`;
                dashSuspenseNotif.style.display = 'flex';
            } else {
                dashSuspenseNotif.style.display = 'none';
            }

            document.getElementById('dash-total').innerText = dashCurrentData.length; document.getElementById('dash-clean').innerText = clr;
            const dashCleanSentHmilEl = document.getElementById('dash-clean-sent-hmil');
            if (dashCleanSentHmilEl) dashCleanSentHmilEl.innerText = cleanSentHmilCount;
            document.getElementById('dash-unclear').innerText = aud - clr; document.getElementById('dash-pending').innerText = dashCurrentData.length - aud;
            const dashSendHmiEl = document.getElementById('dash-send-to-hmi');
            if (dashSendHmiEl) dashSendHmiEl.innerText = sendToHmiCount;
            const dashSubletEl = document.getElementById('dash-sublet');
            if (dashSubletEl) dashSubletEl.innerText = subletCount;
            // Update suspense card
            const suspCard = document.getElementById('dash-card-suspense');
            const suspCountEl = document.getElementById('dash-suspense-count');
            if (suspCard && suspCountEl) {
                suspCountEl.innerText = suspenseUrgent;
                suspCard.style.display = suspenseUrgent > 0 ? 'block' : 'none';
            }

            document.getElementById('dash-amount-stats').innerHTML = `
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px;">
                <div class="stat-card" style="border-top: 2px solid var(--accent); min-width: 0; cursor:pointer;" onclick="setDashFilter('all')" title="Show All Claims">
                    <div class="stat-value">${fmtAmt(amtAudited)}</div><div class="stat-label">Amt Audited</div>
                </div>
                <div class="stat-card" style="border-top: 2px solid var(--warning); min-width: 0; cursor:pointer;" onclick="setDashFilter('unclear')" title="Show Unclear Claims">
                    <div class="stat-value" style="color:var(--warning);">${fmtAmt(amtUnclear)}</div><div class="stat-label">Amt Unclear</div>
                </div>
                <div class="stat-card" style="border-top: 2px solid var(--text-muted); min-width: 0; cursor:pointer;" onclick="setDashFilter('pending')" title="Show Pending Claims">
                    <div class="stat-value">${fmtAmt(amtPending)}</div><div class="stat-label">Amt Pending</div>
                </div>
            </div>
        `;

            setDashFilter(sessionStorage.getItem('dash_last_filter') || 'all');
            document.getElementById('dash-content-area').style.display = 'block';
            setTimeout(() => { renderDashChart(); }, 100);
            showLoader(false);
        }

        const FILTER_LABELS = {
            all: 'All',
            clean: 'Clean',
            unclear: 'Unclear',
            pending: 'Pending',
            clean_sent_hmil: 'Clean HMIL',
            send_to_hmi: 'Send to HMI',
            sublet: 'Sublet',
            mrs: 'MRS'
        };

        function applyFilterPanelState(panel) {
            const collapsed = localStorage.getItem('wa_filters_collapsed_' + panel) === '1';
            const toggle = document.getElementById(panel + '-filters-toggle');
            const body = document.getElementById(panel + '-filters-body');
            const label = document.getElementById(panel + '-filters-label');
            if (toggle) toggle.classList.toggle('is-collapsed', collapsed);
            if (body) body.classList.toggle('is-collapsed', collapsed);
            if (label) label.textContent = collapsed ? 'Show' : 'Hide';
        }

        function toggleFilterPanel(panel) {
            const key = 'wa_filters_collapsed_' + panel;
            const next = localStorage.getItem(key) === '1' ? '0' : '1';
            localStorage.setItem(key, next);
            applyFilterPanelState(panel);
        }

        function updateFilterPanelBadge(panel, filterType) {
            const badge = document.getElementById(panel + '-filters-badge');
            if (badge) badge.textContent = FILTER_LABELS[filterType] || filterType || 'All';
        }

        document.addEventListener('DOMContentLoaded', () => {
            applyFilterPanelState('dash');
            applyFilterPanelState('ws');
        });
        // Enable smooth Shift+Wheel & mouse drag horizontal scrolling on .table-wrap for PC
        (function enableDesktopTableHScroll() {
            let dragWrap = null, startX = 0, startScroll = 0, moved = false;
            document.addEventListener('mousedown', (e) => {
                if (e.button !== 0) return;
                const wrap = e.target.closest('.table-wrap, #dash-table-wrap');
                if (!wrap || wrap.scrollWidth <= wrap.clientWidth) return;
                if (e.target.closest('button, a, input, select, .custom-select-wrapper')) return;
                dragWrap = wrap;
                startX = e.pageX;
                startScroll = wrap.scrollLeft;
                moved = false;
            });
            document.addEventListener('mousemove', (e) => {
                if (!dragWrap) return;
                const dx = e.pageX - startX;
                if (Math.abs(dx) > 5) moved = true;
                if (moved) {
                    dragWrap.scrollLeft = startScroll - dx;
                }
            });
            document.addEventListener('mouseup', () => {
                if (dragWrap && moved) {
                    const suppress = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
                    dragWrap.addEventListener('click', suppress, { capture: true, once: true });
                    setTimeout(() => dragWrap && dragWrap.removeEventListener('click', suppress, { capture: true }), 0);
                }
                dragWrap = null;
            });
            document.addEventListener('wheel', (e) => {
                if (!e.shiftKey) return;
                const wrap = e.target.closest('.table-wrap, #dash-table-wrap');
                if (!wrap || wrap.scrollWidth <= wrap.clientWidth) return;
                wrap.scrollLeft += e.deltaY || e.deltaX;
                e.preventDefault();
            }, { passive: false });
        })();

        function setDashFilter(filterType) {
            dashCurrentFilter = filterType;
            updateFilterPanelBadge('dash', filterType);
            sessionStorage.setItem('dash_last_filter', filterType);
            document.querySelectorAll('#dash-content-area .stat-card.active-filter').forEach(c => c.classList.remove('active-filter'));
            const btn = document.getElementById('dash-card-' + filterType);
            if (btn) btn.classList.add('active-filter');

            const tableWrap = document.getElementById('dash-table-wrap');
            const pagination = document.querySelector('#screen-dashboard .pagination');
            const searchBar = document.getElementById('dash-search-row') || document.getElementById('dash-search').parentElement;
            const chartArea = document.getElementById('dash-chart-container');
            const chartBtn = document.getElementById('btn-toggle-chart');
            const mrsLedger = document.getElementById('dash-mrs-ledger-area');
            const amountStats = document.getElementById('dash-amount-stats');
            const suspenseNotif = document.getElementById('dash-suspense-notif');

            if (filterType === 'mrs') {
                if (tableWrap) tableWrap.style.display = 'none';
                if (pagination) pagination.style.display = 'none';
                if (searchBar) searchBar.style.display = 'none';
                if (chartArea) chartArea.style.display = 'none';
                if (chartBtn) chartBtn.style.display = 'none';
                if (amountStats) amountStats.style.display = 'none';
                if (suspenseNotif) suspenseNotif.style.display = 'none';
                if (mrsLedger) {
                    mrsLedger.style.display = 'block';
                    mrsLedger.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            } else {
                if (tableWrap) tableWrap.style.display = 'block';
                if (pagination) pagination.style.display = 'flex';
                if (searchBar) searchBar.style.display = 'block';
                // Restore chart only if user had it open (label = 'Hide Chart')
                const toggleLabel = document.getElementById('chart-toggle-label');
                const chartVisible = toggleLabel && toggleLabel.textContent.trim() === 'Hide Chart';
                if (chartArea) chartArea.style.display = chartVisible ? 'block' : 'none';
                if (chartBtn) chartBtn.style.display = 'inline-flex';
                if (amountStats) amountStats.style.display = 'block';
                // Only show suspense notif if it was meant to be shown (count > 0)
                if (suspenseNotif) {
                    const countEl = document.getElementById('dash-suspense-count');
                    const count = countEl ? (parseInt(countEl.innerText, 10) || 0) : 0;
                    suspenseNotif.style.display = (count > 0 || filterType === 'suspense') ? 'flex' : 'none';
                }
                if (mrsLedger) mrsLedger.style.display = 'none';
                applyDashFilters();
            }
        }

        function handleDashSearch() { applyDashFilters(); }

        let dashSortCol = -1; let dashSortAsc = true;
        function dashSortTable(colIdx) {
            if (dashSortCol === colIdx) { dashSortAsc = !dashSortAsc; } else { dashSortCol = colIdx; dashSortAsc = true; }
            const colKeys = [dashColMap.claim_no, null, null, null, dashColMap.ro_no, null, dashColMap.claim_type, dashColMap.causal_part, dashColMap.part_desc, dashColMap.prod_date, dashColMap.amount];

            dashFilteredData.sort((a, b) => {
                let va, vb;
                if (colIdx === 1) { // Status
                    const ea = dashAuditData[a[dashColMap.claim_no]] || {}; const eb = dashAuditData[b[dashColMap.claim_no]] || {};
                    const statusOrder = s => { if (s.audited && isClaimClean(s.findings)) return 1; if (s.audited) return 2; return 3; };
                    va = statusOrder(ea); vb = statusOrder(eb);
                } else {
                    const key = colKeys[colIdx]; if (!key) return 0;
                    va = a[key] || ''; vb = b[key] || '';
                    if (colIdx === 8) { va = parseFloat(va) || 0; vb = parseFloat(vb) || 0; }
                }
                if (va < vb) return dashSortAsc ? -1 : 1;
                if (va > vb) return dashSortAsc ? 1 : -1;
                return 0;
            });
            dashCurrentPage = 1;
            renderDashTable();
        }

        function updateSearchPlaceholder(inputId, fieldVal, fieldLabel) {
            const input = document.getElementById(inputId);
            if (!input) return;
            input.placeholder = fieldVal === 'all' ? 'Search all fields...' : `Search ${fieldLabel || 'Claim No'}...`;
        }

        function matchesSearchByField(row, cMap, entry, qUpper, field) {
            if (!qUpper) return true;
            const has = (val) => val !== undefined && val !== null && String(val).toUpperCase().includes(qUpper);
            if (field === 'claim_no' || !field) return has(row[cMap.claim_no]);
            if (field === 'ro_no') return has(cMap.ro_no ? row[cMap.ro_no] : '');
            if (field === 'part_no') return has(cMap.part_no ? row[cMap.part_no] : '');
            if (field === 'part_name') return has(cMap.part_name ? row[cMap.part_name] : '') || has(cMap.part_desc ? row[cMap.part_desc] : '');
            if (field === 'type') return has(cMap.type ? row[cMap.type] : '');
            if (field === 'status') return has(cMap.status ? row[cMap.status] : '');
            if (field === 'remark') {
                const findings = Array.isArray(entry && entry.findings) ? entry.findings.join(' ') : '';
                return has(entry && entry.optional_remark) || has(entry && entry.remarks) || has(entry && entry.pod_number) || has(findings);
            }
            if (field === 'all') {
                if (Object.values(row || {}).some(v => has(v))) return true;
                const findings = Array.isArray(entry && entry.findings) ? entry.findings.join(' ') : '';
                return has(entry && entry.optional_remark) || has(entry && entry.remarks) || has(entry && entry.pod_number) || has(findings);
            }
            return has(row[cMap.claim_no]);
        }

        function applyDashFilters() {
            const q = document.getElementById('dash-search').value.toUpperCase().trim();
            const fieldEl = document.getElementById('dash-search-field');
            const field = fieldEl ? fieldEl.value : 'claim_no';
            dashFilteredData = dashCurrentData.filter(row => {
                const claimNo = row[dashColMap.claim_no];
                const entry = dashAuditData[claimNo] || {};
                if (!matchesSearchByField(row, dashColMap, entry, q, field)) return false;
                const isClear = entry.audited && isClaimClean(entry.findings);
                const isAudited = entry.audited;

                if (dashCurrentFilter === 'clean') return isClear;
                if (dashCurrentFilter === 'clean_sent_hmil') return isCode1Claim(entry);
                if (dashCurrentFilter === 'unclear') return isAudited && !isClear;
                if (dashCurrentFilter === 'pending') return !isAudited;
                if (dashCurrentFilter === 'suspense') return isSuspenseUrgentEntry(entry);
                if (dashCurrentFilter === 'send_to_hmi') return !!(window.FreightClaimsModule && typeof window.FreightClaimsModule.isSendToHmi === 'function' && window.FreightClaimsModule.isSendToHmi(claimNo));
                if (dashCurrentFilter === 'sublet') return isSubletRow(row, dashColMap);
                return true;
            });
            dashCurrentPage = 1;
            renderDashTable();
        }

        function changeDashPage(dir) { const maxPage = Math.ceil(dashFilteredData.length / pageSize) || 1; dashCurrentPage = Math.max(1, Math.min(dashCurrentPage + dir, maxPage)); renderDashTable(); }

        function renderDashTable() {
            const tbody = document.getElementById('dash-tbody'); tbody.innerHTML = '';
            const start = (dashCurrentPage - 1) * pageSize; const pageData = dashFilteredData.slice(start, start + pageSize); const frag = document.createDocumentFragment();

            pageData.forEach((row, i) => {
                const claimNo = row[dashColMap.claim_no]; const entry = dashAuditData[claimNo] || {}; const isClear = entry.audited && isClaimClean(entry.findings);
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
                const dashSubletAmt = getSubletAmount(row, dashColMap);
                if (dashSubletAmt > 0) {
                    statusHtml += ` <span style="display:inline-flex;align-items:center;padding:2px 8px;font-size:0.68rem;font-weight:800;border-radius:999px;background:rgba(16,185,129,0.14);color:#059669;border:1px solid rgba(16,185,129,0.4);vertical-align:middle;" title="Sublet Amount: ${fmtAmt(dashSubletAmt)}">Sublet</span>`;
                }
                const dashClaimStatusHtml = renderClaimStatusPill(dashColMap && dashColMap.status ? row[dashColMap.status] : '');

                const tr = document.createElement('tr');
                // Highlight entire row if suspense pending
                if (isSuspensePending) tr.style.background = 'rgba(239, 68, 68, 0.08)';

                const dTooltip = [
                    entry.audited ? (isCode1 ? 'Clean (HMIL)' : (isClear ? 'Clean' : 'Unclear')) : 'Pending',
                    row[dashColMap.amount] ? fmtAmt(row[dashColMap.amount]) : '',
                    entry.findings && entry.findings[0] ? entry.findings[0].split(' [')[0].split(' (')[0] : ''
                ].filter(Boolean).join(' · ');
                const auditMonthLabel = dashClaimMonthMap[claimNo] || '-';
                tr.innerHTML = `
                    <td>${escapeHtml(claimNo)}</td>
                    <td class="audit-month"></td>
                    <td><div class="audit-status">${statusHtml}</div></td>
                    <td class="claim-status">${dashClaimStatusHtml}</td>
                    <td>${escapeHtml(row[dashColMap.ro_no] || '-')}</td>
                    <td class="claim-reg-no">${escapeHtml(getNdmsRegNo(row, dashColMap) || '-')}</td>
                    <td>${escapeHtml(row[dashColMap.claim_type] || '-')}</td>
                    <td>${escapeHtml(row[dashColMap.causal_part] || '-')}</td>
                    <td class="claim-part-desc" style="color:var(--text-muted);">${escapeHtml(row[dashColMap.part_desc] || '-')}</td>
                    <td>${escapeHtml(row[dashColMap.prod_date] || '-')}</td>
                    <td>${escapeHtml(row[dashColMap.amount] || '-')}</td>
                    <td class="claim-findings"></td>
                    <td class="claim-remarks"></td>`;
                tr.title = dTooltip;
                tr.querySelector('.audit-month').textContent = auditMonthLabel;
                const findCell = tr.querySelector('.claim-findings');
                findCell.textContent = formatEntryFindings(entry);
                if (window.ClaimPhotosModule && typeof window.ClaimPhotosModule.appendPhotoBadge === 'function') {
                    window.ClaimPhotosModule.appendPhotoBadge(findCell, entry, {
                        allowDelete: false,
                        details: {
                            claimNo: claimNo,
                            statusLabel: auditMonthLabel ? `Audit Month: ${auditMonthLabel}` : '',
                            regNo: getNdmsRegNo(row, dashColMap) || '-',
                            roNo: row[dashColMap.ro_no] || '-',
                            claimType: row[dashColMap.claim_type] || '-',
                            causalPart: row[dashColMap.causal_part] || '-',
                            partDesc: row[dashColMap.part_desc] || '-',
                            prodDate: row[dashColMap.prod_date] || '-',
                            amount: row[dashColMap.amount] || '-',
                            findings: formatEntryFindings(entry) || '-',
                            remark: entry.optional_remark || '-'
                        }
                    });
                }
                tr.querySelector('.claim-remarks').textContent = entry.optional_remark || '-';
                frag.appendChild(tr);
            }); tbody.appendChild(frag);
            ensureNdmsRegLoaded(() => { if (typeof renderDashTable === 'function') renderDashTable(); });

            const maxPage = Math.ceil(dashFilteredData.length / pageSize) || 1; document.getElementById('dash-page-indicator').innerText = `${dashCurrentPage} / ${maxPage}`;
            document.getElementById('dash-btn-prev').disabled = dashCurrentPage === 1; document.getElementById('dash-btn-next').disabled = dashCurrentPage === maxPage;
        }


        // ◀◀ Smart File Month Validator ◀◀
        // Scans ALL date-looking columns in the file, extracts majority month/year,
        // and compares with the selected audit period. Returns { valid, fileMonth, fileYear, colUsed } or throws.
        function detectFileDateMonth(jsonData, colMapping) {
            if (!jsonData || jsonData.length === 0) return null;

            const sampleRows = jsonData.slice(0, Math.min(80, jsonData.length));
            const allHeaders = Object.keys(jsonData[0]);

            // Step 1: Find all date-looking columns by keyword OR by actual value pattern
            const dateKeywords = ['date', 'dt', 'day', 'claimdt', 'clmdt', 'claimdate', 'clmdate', 'repairdate', 'servicedate', 'invoicedate', 'jobcarddate', 'rcvdate', 'receiveddate', 'entrydate', 'submissiondate', 'dealerdate', 'dealerdt', 'registrationdate', 'regdate', 'regdt', 'claimsubmission'];

            const dateCols = [];
            allHeaders.forEach(h => {
                const hl = h.toString().toLowerCase().replace(/[\s_\-\.]/g, '');
                if (dateKeywords.some(k => hl.includes(k))) {
                    dateCols.push(h);
                    return;
                }
                // Also detect by value pattern — check if >60% of sample rows have a date-like value
                let dateCount = 0;
                sampleRows.forEach(row => {
                    const v = String(row[h] || '').trim();
                    // Matches: dd/mm/yyyy, dd-mm-yyyy, yyyy-mm-dd, dd-Mon-yyyy, serial numbers (Excel date numbers)
                    if (/\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}/.test(v) || /\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}/.test(v) || /\d{1,2}[\/\-][A-Za-z]{3}[\/\-]\d{2,4}/.test(v) || (/^\d{5}$/.test(v) && parseInt(v) > 40000 && parseInt(v) < 60000)) {
                        dateCount++;
                    }
                });
                if (sampleRows.length > 0 && (dateCount / sampleRows.length) > 0.6) dateCols.push(h);
            });

            if (dateCols.length === 0) return null; // No date column found — skip validation

            // Step 2: Parse dates from each detected column, collect month/year counts
            const parseDate = (val) => {
                if (!val) return null;
                const v = String(val).trim();
                // Excel serial number
                if (/^\d{5}$/.test(v)) {
                    const serial = parseInt(v);
                    if (serial > 40000 && serial < 60000) {
                        const d = new Date((serial - 25569) * 86400 * 1000);
                        return { m: d.getUTCMonth(), y: d.getUTCFullYear() };
                    }
                }
                // dd/mm/yyyy or dd-mm-yyyy
                let m = v.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
                if (m) {
                    const day = parseInt(m[1]), mon = parseInt(m[2]), yr = parseInt(m[3]);
                    const year = yr < 100 ? 2000 + yr : yr;
                    if (mon >= 1 && mon <= 12) return { m: mon - 1, y: year };
                }
                // yyyy-mm-dd
                m = v.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
                if (m) return { m: parseInt(m[2]) - 1, y: parseInt(m[1]) };
                // dd-Mon-yyyy or dd/Mon/yyyy
                m = v.match(/^(\d{1,2})[\/\-]([A-Za-z]{3})[\/\-](\d{2,4})$/);
                if (m) {
                    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
                    const mi = months.indexOf(m[2].toLowerCase());
                    if (mi !== -1) { const yr = parseInt(m[3]); return { m: mi, y: yr < 100 ? 2000 + yr : yr }; }
                }
                // Native Date parse fallback
                const d = new Date(v);
                if (!isNaN(d.getTime())) return { m: d.getMonth(), y: d.getFullYear() };
                return null;
            };

            // Step 3: For each date column, count month/year combos
            let bestCol = null, bestMonthYear = null, bestCount = 0;
            dateCols.forEach(col => {
                const counts = {};
                sampleRows.forEach(row => {
                    const parsed = parseDate(row[col]);
                    if (!parsed) return;
                    const key = `${parsed.y}-${parsed.m}`;
                    counts[key] = (counts[key] || 0) + 1;
                });
                const topEntry = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
                if (topEntry && topEntry[1] > bestCount) {
                    bestCount = topEntry[1];
                    bestCol = col;
                    const [y, m] = topEntry[0].split('-').map(Number);
                    bestMonthYear = { y, m };
                }
            });

            if (!bestMonthYear || bestCount < 3) return null; // Too few parseable dates — skip

            return { fileMonth: bestMonthYear.m, fileYear: bestMonthYear.y, colUsed: bestCol, matchCount: bestCount };
        }

        // --- WORKSPACE CREATION ---
