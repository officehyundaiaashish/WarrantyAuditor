// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 8 — ARCHIVE & REPORTING / EXPORT
        // ═══════════════════════════════════════════════════════ââ€¢
        function openReportingMenu() {
            const optContainer = document.getElementById('options-report-scope');
            optContainer.innerHTML = '<div class="custom-option selected" data-value="master">Master Report (All Dates)</div>';
            const sortedEntries = Object.entries(dbIndex).sort(([, a], [, b]) => {
                const parseMonth = m => {
                    if (!m) return 0;
                    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
                    const match = m.match(/([a-zA-Z]+)[^0-9]*(\d{4})/);
                    if (match) {
                        const mi = months.indexOf(match[1].toLowerCase().substring(0, 3));
                        return new Date(parseInt(match[2]), mi >= 0 ? mi : 0).getTime();
                    }
                    const d = new Date(m); return isNaN(d) ? 0 : d.getTime();
                };
                return parseMonth(b.month) - parseMonth(a.month); // newest first
            });
            for (const [key, meta] of sortedEntries) { optContainer.innerHTML += `<div class="custom-option" data-value="${key}">${formatSessionLabel(key, { shortStatus: true })}</div>`; }
            showScreen('screen-reports');
        }

        // Canonical export headers — fixed order, always the same regardless of source file column names.
        // Adding/removing a field here automatically updates both Excel and PDF exports.
        const EXPORT_HEADERS = [
            "Claim No", "R/O No", "Claim Type", "Causal Part", "Part Description",
            "Production Date", "Amount", "Sublet", "Sublet Amount",
            "Audit Status", "HMIL / Freight Status", "Freight Claim No",
            "Discrepancy Found", "Discrepancy Details",
            "Optional Remark", "POD Number", "Missing Part Name",
            "Suspense Status", "Suspense POD", "Urgent Action Required",
            "Audit Time", "Auditor"
        ];

        function formatRowForExport(row, auditEntry, colMapping, auditorDisplayName) {
            // Use canonical fixed keys so every row object has identical key order.
            // Source data is pulled via colMapping; audit data uses fixed field names.
            const claimNo = row[colMapping.claim_no] || "";
            const subletAmt = getSubletAmount(row, colMapping);
            const fcSummary = (window.FreightClaimsModule && typeof window.FreightClaimsModule.getClaimSummary === 'function')
                ? window.FreightClaimsModule.getClaimSummary(claimNo)
                : null;
            let hmilStatus = "";
            if (fcSummary) {
                const st = (fcSummary.stage || '').trim().toLowerCase();
                const sc = (fcSummary.status || '').trim().toUpperCase();
                if (st === 'part prepare') hmilStatus = "Send to HMI";
                else if (st === 'finished' || (sc === 'A' && !st)) hmilStatus = "Sent HMIL";
                else hmilStatus = fcSummary.stage || "";
            } else if (isCode1Claim(auditEntry)) {
                hmilStatus = "Sent HMIL";
            }
            const podVal = auditEntry.pod_number || (fcSummary && fcSummary.pod) || "";
            const suspPodVal = auditEntry.suspense_pod || (fcSummary && fcSummary.pod) || "";

            return {
                "Claim No": claimNo,
                "R/O No": row[colMapping.ro_no] || "",
                "Claim Type": row[colMapping.claim_type] || "",
                "Causal Part": row[colMapping.causal_part] || "",
                "Part Description": row[colMapping.part_desc] || "",
                "Production Date": row[colMapping.prod_date] || "",
                "Amount": row[colMapping.amount] || "",
                "Sublet": subletAmt > 0 ? "Yes" : "No",
                "Sublet Amount": subletAmt > 0 ? subletAmt : "",
                "Audit Status": auditEntry.audited ? "Audited" : "Pending",
                "HMIL / Freight Status": hmilStatus,
                "Freight Claim No": (fcSummary && fcSummary.freightClaimNo) || "",
                "Discrepancy Found": (!isClaimClean(auditEntry.findings) && auditEntry.audited) ? "Yes" : "No",
                "Discrepancy Details": formatEntryFindings(auditEntry),
                "Optional Remark": auditEntry.optional_remark || "",
                "POD Number": podVal,
                "Missing Part Name": auditEntry.missing_part_name || "",
                "Suspense Status": auditEntry.suspense_sent || "",
                "Suspense POD": suspPodVal,
                "Urgent Action Required": (auditEntry.suspense_pending && auditEntry.suspense_sent === 'no') ? "YES - SEND TO TECHNICAL CENTRE" : "",
                "Audit Time": auditEntry.timestamp ? new Date(auditEntry.timestamp).toLocaleString() : "",
                "Auditor": auditorDisplayName || "Aashish Giri H"
            };
        }

        function generateExportData(sessionData, filter) {
            let clearRows = []; let unclearRows = [];
            let aAud = 0, aUnc = 0, aPen = 0;
            // Always use filtered data — never raw
            const exportRows = sessionData.filtered_data && sessionData.filtered_data.length > 0
                ? sessionData.filtered_data
                : (sessionData.raw_data && sessionData.raw_data.length > 0
                    ? applyAuditFilter(sessionData.raw_data, sessionData.col_map) : []);

            if (window.FreightClaimsModule) {
                if (typeof window.FreightClaimsModule.syncSession === 'function') {
                    window.FreightClaimsModule.syncSession(sessionData, exportRows, sessionData.col_map);
                } else if (sessionData.finalized && typeof window.FreightClaimsModule.syncFinalizedSession === 'function') {
                    window.FreightClaimsModule.syncFinalizedSession(sessionData, exportRows, sessionData.col_map);
                }
            }
            autoMarkTmaLabourClaims(sessionData, exportRows, sessionData.col_map);

            exportRows.forEach(row => {
                const claimNo = row[sessionData.col_map.claim_no];
                const entry = (sessionData.audit_data && sessionData.audit_data[claimNo]) || {};
                const isClear = entry.audited && isClaimClean(entry.findings);
                const amt = parseAmt(row[sessionData.col_map.amount]);
                const subletAmt = getSubletAmount(row, sessionData.col_map);
                const fcSummary = (window.FreightClaimsModule && typeof window.FreightClaimsModule.getClaimSummary === 'function')
                    ? window.FreightClaimsModule.getClaimSummary(claimNo)
                    : null;
                const isSendToHmi = !!(fcSummary && (fcSummary.stage || '').trim().toLowerCase() === 'part prepare');
                const isSentHmil = !!(
                    isCode1Claim(entry) ||
                    (fcSummary && ((fcSummary.stage || '').trim().toLowerCase() === 'finished' || ((fcSummary.status || '').trim().toUpperCase() === 'A' && !fcSummary.stage)))
                );

                let matchesFilter = true;
                if (filter === 'CLEAR') matchesFilter = isClear;
                else if (filter === 'CLEAN_SENT_HMIL') matchesFilter = isCode1Claim(entry);
                else if (filter === 'UNCLEAR') matchesFilter = !isClear;
                else if (filter === 'PENDING') matchesFilter = !entry.audited;
                else if (filter === 'SUBLET') matchesFilter = subletAmt > 0;
                else if (filter === 'TMA_LABOUR') matchesFilter = isTmaLabourOnlyRow(row, sessionData.col_map);
                else if (filter === 'SEND_TO_HMI') matchesFilter = isSendToHmi;
                else if (filter === 'SENT_HMIL') matchesFilter = isSentHmil;
                if (!matchesFilter) return;

                if (entry.audited) {
                    aAud += amt;
                    if (!isClear) aUnc += amt;
                } else {
                    aPen += amt;
                }

                let fRow = formatRowForExport(row, entry, sessionData.col_map, sessionData.auditor_id ? `${sessionData.auditor_name || 'Auditor'} (${sessionData.auditor_id})` : sessionData.auditor_name);
                if (isClear) clearRows.push(fRow);
                else unclearRows.push(fRow);
            });
            const revNum = sessionData.revision_number || 1;
            const periodNameWithRev = sessionData.month + (revNum ? ` (Audit ${revNum})` : '');
            return { clearRows, unclearRows, periodName: periodNameWithRev, aAud, aUnc, aPen };
        }

        async function executeExport(format, _confirmed) {
            if (format === 'excel' && !_confirmed) {
                const scopeEl = document.getElementById('report-scope');
                const filterEl = document.getElementById('report-filter');
                const scopeLabel = (scopeEl && scopeEl.value === 'master') ? 'Master Report (All Dates)' : formatSessionLabel(scopeEl ? scopeEl.value : '', { hideStatus: true });
                const filterLabel = filterEl ? filterEl.value : 'ALL';
                return showAppConfirm(`Export Excel report?\n\nScope: ${scopeLabel}\nFilter: ${filterLabel}`, () => executeExport('excel', true));
            }
            const scope = document.getElementById('report-scope').value; const filter = document.getElementById('report-filter').value;
            // Reports (Excel & PDF) require live server verification before downloading
            if (!navigator.onLine || !window._fbUser) {
                return showSaveResultDialog('error', "Internet Required for Reports", "Please connect to the internet and sign in so we can verify your account before downloading this report.");
            }
            showLoader(true);
            try {
                let combinedClear = []; let combinedUnclear = [];
                let tAud = 0, tUnc = 0, tPen = 0;

                if (scope === 'master') {
                    for (const key of getSortedKeys(undefined, false)) {
                        let session = (window.CloudSyncModule && typeof window.CloudSyncModule.fetchFreshAuditSession === 'function')
                            ? await window.CloudSyncModule.fetchFreshAuditSession(key)
                            : null;
                        if (session) {
                            if (window._sessionRamCache && window._sessionRamCache.audits) {
                                window._sessionRamCache.audits[key] = session;
                            }
                        } else {
                            session = (window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[key])
                                || await localforage.getItem(key);
                        }
                        if (session) {
                            const data = generateExportData(session, filter);
                            combinedClear = combinedClear.concat(data.clearRows); combinedUnclear = combinedUnclear.concat(data.unclearRows);
                            tAud += data.aAud; tUnc += data.aUnc; tPen += data.aPen;
                        }
                    }
                } else {
                    let session = (window.CloudSyncModule && typeof window.CloudSyncModule.fetchFreshAuditSession === 'function')
                        ? await window.CloudSyncModule.fetchFreshAuditSession(scope)
                        : null;
                    if (session) {
                        if (window._sessionRamCache && window._sessionRamCache.audits) {
                            window._sessionRamCache.audits[scope] = session;
                        }
                    } else {
                        session = (window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[scope])
                            || await localforage.getItem(scope);
                    }
                    if (session) {
                        const data = generateExportData(session, filter);
                        combinedClear = data.clearRows; combinedUnclear = data.unclearRows;
                        tAud = data.aAud; tUnc = data.aUnc; tPen = data.aPen;
                    }
                }

                if (combinedClear.length === 0 && combinedUnclear.length === 0) { showLoader(false); return showAppAlert("No data matches this filter."); }
                const fileName = scope === 'master' ? `Master_Audit_${Date.now()}` : `Audit_${scope}`;

                if (format === 'excel') {
                    const wb = XLSX.utils.book_new();
                    // Always use the canonical fixed header list — never derive from row objects
                    // whose key insertion-order can vary across sessions or files.
                    const headers = EXPORT_HEADERS;
                    const periodLabel = scope === 'master' ? 'All Periods' : formatSessionLabel(scope, { hideStatus: true });
                    const scopeRemark = scope !== 'master' && dbIndex[scope] && dbIndex[scope].audit_remark ? dbIndex[scope].audit_remark : '';
                    const scopeAuditNum = scope !== 'master' && dbIndex[scope] && dbIndex[scope].audit_number ? dbIndex[scope].audit_number : '';

                    // ◀◀ Helper: apply cell style ◀◀
                    function cellStyle(ws, addr, s) { if (!ws[addr]) ws[addr] = { v: '', t: 's' }; ws[addr].s = s; }
                    function setRow(ws, r, values, styles) {
                        values.forEach((v, c) => {
                            const addr = XLSX.utils.encode_cell({ r, c });
                            if (!ws[addr]) ws[addr] = { v: v ?? '', t: typeof v === 'number' ? 'n' : 's' };
                            else { ws[addr].v = v ?? ''; ws[addr].t = typeof v === 'number' ? 'n' : 's'; }
                            if (styles && styles[c]) ws[addr].s = styles[c];
                        });
                    }

                    const darkBg = { fgColor: { rgb: '1E293B' } }; const greenBg = { fgColor: { rgb: '16A34A' } }; const amberBg = { fgColor: { rgb: 'D97706' } };
                    const whiteTxt = { color: { rgb: 'FFFFFF' } }; const boldWhite = { bold: true, color: { rgb: 'FFFFFF' } };
                    const thinBorder = {
                        top: { style: 'thin', color: { rgb: 'CBD5E1' } },
                        bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
                        left: { style: 'thin', color: { rgb: 'CBD5E1' } },
                        right: { style: 'thin', color: { rgb: 'CBD5E1' } }
                    };
                    const thickBorderB = {
                        top: { style: 'thin', color: { rgb: 'CBD5E1' } },
                        bottom: { style: 'medium', color: { rgb: '64748B' } },
                        left: { style: 'thin', color: { rgb: 'CBD5E1' } },
                        right: { style: 'thin', color: { rgb: 'CBD5E1' } }
                    };
                    const outerBorder = {
                        top: { style: 'medium', color: { rgb: '64748B' } },
                        bottom: { style: 'medium', color: { rgb: '64748B' } },
                        left: { style: 'medium', color: { rgb: '64748B' } },
                        right: { style: 'medium', color: { rgb: '64748B' } }
                    };
                    const centreAlign = { horizontal: 'center', vertical: 'center', wrapText: true };
                    const centreAlignNoWrap = { horizontal: 'center', vertical: 'center' };

                    const aoa = []; let r = 0;

                    const scopeMeta = scope !== 'master' && dbIndex[scope] ? dbIndex[scope] : null;
                    const scopeAuditorName = scopeMeta && scopeMeta.auditor_name ? scopeMeta.auditor_name : 'Aashish Giri H';
                    const scopeAuditorId = scopeMeta && scopeMeta.auditor_id ? scopeMeta.auditor_id : '';
                    const scopeAudMetaParts = [];
                    if (scopeAuditorId) scopeAudMetaParts.push(`ID: ${scopeAuditorId}`);
                    if (scopeMeta && scopeMeta.auditor_dealer_code) scopeAudMetaParts.push(`Dealer: ${scopeMeta.auditor_dealer_code}`);
                    if (scopeMeta && scopeMeta.auditor_designation) scopeAudMetaParts.push(scopeMeta.auditor_designation);
                    if (scopeMeta && scopeMeta.auditor_phone) scopeAudMetaParts.push(`Ph: ${scopeMeta.auditor_phone}`);
                    if (scopeMeta && scopeMeta.auditor_email) scopeAudMetaParts.push(scopeMeta.auditor_email);
                    if (scopeMeta && scopeMeta.auditor_dob) scopeAudMetaParts.push(`DOB: ${scopeMeta.auditor_dob}`);
                    if (scopeMeta && scopeMeta.auditor_marital_status) scopeAudMetaParts.push(scopeMeta.auditor_marital_status);
                    const scopeAudProfileLine = scopeAudMetaParts.join('  |  ');
                    // Row 0: Title
                    aoa.push([`WARRANTY AUDIT REPORT — ${periodLabel}${scopeAuditNum ? '  |  Audit No: ' + scopeAuditNum : ''}`]);
                    // Row 1: Meta
                    aoa.push([`Generated: ${new Date().toLocaleString()}   |   Auditor: ${scopeAuditorName}${scopeAuditorId ? ' (' + scopeAuditorId + ')' : ''}   |   Filter: ${filter}`]);
                    // Row 2: Auditor Details & Remark
                    const row2Parts = [];
                    if (scopeAudProfileLine) row2Parts.push(`Auditor Details: ${scopeAudProfileLine}`);
                    if (scopeRemark) row2Parts.push(`Auditor Remark: ${scopeRemark}`);
                    aoa.push([row2Parts.join('   |   ')]);
                    // Row 3: blank
                    aoa.push(['']);
                    // Row 4: Amount summary labels
                    aoa.push(['TOTAL AMOUNT', '', 'AUDITED AMOUNT', '', 'UNCLEAR AMOUNT', '', 'PENDING AMOUNT', '']);
                    // Row 5: Amount values
                    aoa.push([Math.round(tAud + tPen), '', Math.round(tAud), '', Math.round(tUnc), '', Math.round(tPen), '']);
                    // Row 6: blank
                    aoa.push(['']);

                    let dataStartRow = aoa.length;

                    // Clear section
                    if (combinedClear.length > 0) {
                        aoa.push([`CLEAR CLAIMS (${combinedClear.length})`]);
                        aoa.push(headers);
                        combinedClear.forEach(row => aoa.push(headers.map(h => row[h] ?? "")));
                        aoa.push(['']);
                    }
                    // Unclear section
                    if (combinedUnclear.length > 0) {
                        aoa.push([`UNCLEAR / PENDING CLAIMS (${combinedUnclear.length})`]);
                        aoa.push(headers);
                        combinedUnclear.forEach(row => aoa.push(headers.map(h => row[h] ?? "")));
                    }

                    const ws = XLSX.utils.aoa_to_sheet(aoa);
                    const numRows = aoa.length; const numCols = headers.length;
                    if (!ws['!ref']) ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: numRows - 1, c: numCols - 1 } });

                    // Column widths — auto based on header length
                    ws['!cols'] = headers.map(h => ({ wch: Math.max(String(h).length + 4, 12) }));
                    ws['!cols'][0] = { wch: 16 }; // Claim No

                    // Row heights
                    ws['!rows'] = [];
                    ws['!rows'][0] = { hpt: 28 }; // Title
                    ws['!rows'][1] = { hpt: 18 };
                    ws['!rows'][4] = { hpt: 20 }; // Amount labels
                    ws['!rows'][5] = { hpt: 24 }; // Amount values

                    // Style title row
                    const titleCell = XLSX.utils.encode_cell({ r: 0, c: 0 });
                    if (ws[titleCell]) ws[titleCell].s = { font: { bold: true, sz: 14, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '1E293B' } }, alignment: { horizontal: 'center', vertical: 'center' }, border: outerBorder };

                    // Style meta row
                    const metaCell = XLSX.utils.encode_cell({ r: 1, c: 0 });
                    if (ws[metaCell]) ws[metaCell].s = { font: { italic: true, sz: 9, color: { rgb: '64748B' } }, fill: { fgColor: { rgb: 'F8FAFC' } }, alignment: centreAlignNoWrap, border: thinBorder };

                    // Style remark row
                    const remCell = XLSX.utils.encode_cell({ r: 2, c: 0 });
                    if (ws[remCell]) ws[remCell].s = { font: { italic: true, sz: 9, color: { rgb: '6366F1' } }, fill: { fgColor: { rgb: 'F8FAFC' } }, alignment: centreAlignNoWrap, border: thinBorder };

                    // Style amount summary — all cells bordered and centred
                    const amtLabelStyle = { font: { bold: true, sz: 9, color: { rgb: 'FFFFFF' } }, alignment: centreAlign };
                    const amtValStyle = { font: { bold: true, sz: 13, color: { rgb: 'FFFFFF' } }, alignment: centreAlign };
                    const amtColors = ['1E293B', '16A34A', 'D97706', '64748B'];
                    [0, 2, 4, 6].forEach((c, i) => {
                        const lAddr = XLSX.utils.encode_cell({ r: 4, c });
                        const vAddr = XLSX.utils.encode_cell({ r: 5, c });
                        if (ws[lAddr]) ws[lAddr].s = { ...amtLabelStyle, fill: { fgColor: { rgb: amtColors[i] } }, border: thinBorder };
                        if (ws[vAddr]) ws[vAddr].s = { ...amtValStyle, fill: { fgColor: { rgb: amtColors[i] } }, border: thinBorder };
                        // Fill the adjacent (odd) column with same colour for visual block
                        const lAdj = XLSX.utils.encode_cell({ r: 4, c: c + 1 });
                        const vAdj = XLSX.utils.encode_cell({ r: 5, c: c + 1 });
                        if (!ws[lAdj]) ws[lAdj] = { v: '', t: 's' };
                        if (!ws[vAdj]) ws[vAdj] = { v: '', t: 's' };
                        ws[lAdj].s = { fill: { fgColor: { rgb: amtColors[i] } }, border: thinBorder };
                        ws[vAdj].s = { fill: { fgColor: { rgb: amtColors[i] } }, border: thinBorder };
                    });

                    // Style data sections
                    let curRow = dataStartRow;
                    const applySectionStyles = (sectionLabel, dataRows, isClr) => {
                        // Section header row — bold, full-width, centred
                        const shAddr = XLSX.utils.encode_cell({ r: curRow, c: 0 });
                        if (ws[shAddr]) ws[shAddr].s = { font: { bold: true, sz: 11, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: isClr ? '16A34A' : 'DC2626' } }, alignment: { horizontal: 'center', vertical: 'center' }, border: outerBorder };
                        // Fill blank cells in section header row with same colour
                        for (let c = 1; c < headers.length; c++) {
                            const fAddr = XLSX.utils.encode_cell({ r: curRow, c });
                            if (!ws[fAddr]) ws[fAddr] = { v: '', t: 's' };
                            ws[fAddr].s = { fill: { fgColor: { rgb: isClr ? '16A34A' : 'DC2626' } }, border: thinBorder };
                        }
                        ws['!rows'][curRow] = { hpt: 22 };
                        curRow++;
                        // Column headers — centred, bold
                        for (let c = 0; c < headers.length; c++) {
                            const hAddr = XLSX.utils.encode_cell({ r: curRow, c });
                            if (ws[hAddr]) ws[hAddr].s = { font: { bold: true, sz: 8, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: isClr ? '166534' : '991B1B' } }, border: thickBorderB, alignment: centreAlign };
                        }
                        ws['!rows'][curRow] = { hpt: 20 };
                        curRow++;
                        // Data rows — all cells centre-aligned with full border
                        dataRows.forEach((row, ri) => {
                            const isUrgent = row["Urgent Action Required"] && row["Urgent Action Required"].includes("YES");
                            const altFill = isUrgent ? 'FECACA' : (isClr ? (ri % 2 === 0 ? 'F0FDF4' : 'DCFCE7') : (ri % 2 === 0 ? 'FFFBEB' : 'FEF3C7'));
                            for (let c = 0; c < headers.length; c++) {
                                const dAddr = XLSX.utils.encode_cell({ r: curRow, c });
                                if (ws[dAddr]) ws[dAddr].s = { font: { sz: 8, bold: isUrgent }, fill: { fgColor: { rgb: altFill } }, border: thinBorder, alignment: centreAlign };
                            }
                            ws['!rows'][curRow] = { hpt: 16 };
                            curRow++;
                        });
                        curRow++; // blank separator row
                    };

                    if (combinedClear.length > 0) applySectionStyles('clear', combinedClear, true);
                    if (combinedUnclear.length > 0) applySectionStyles('unclear', combinedUnclear, false);

                    // Apply border to ALL cells in rows 0-3 and amount rows (4-5) for complete coverage
                    for (let rr = 0; rr <= 5; rr++) {
                        for (let cc = 0; cc < numCols; cc++) {
                            const addr = XLSX.utils.encode_cell({ r: rr, c: cc });
                            if (!ws[addr]) ws[addr] = { v: '', t: 's' };
                            if (!ws[addr].s) ws[addr].s = {};
                            if (!ws[addr].s.border) ws[addr].s.border = thinBorder;
                            if (!ws[addr].s.alignment) ws[addr].s.alignment = { horizontal: 'center', vertical: 'center' };
                        }
                    }

                    // Merges for title and section headers
                    if (!ws['!merges']) ws['!merges'] = [];
                    ws['!merges'].push({ s: { r: 0, c: 0 }, e: { r: 0, c: numCols - 1 } });
                    ws['!merges'].push({ s: { r: 1, c: 0 }, e: { r: 1, c: numCols - 1 } });
                    ws['!merges'].push({ s: { r: 2, c: 0 }, e: { r: 2, c: numCols - 1 } });

                    XLSX.utils.book_append_sheet(wb, ws, "Audit Report");
                    XLSX.writeFile(wb, fileName + ".xlsx");
                }
                else if (format === 'pdf') {
                    const btn = document.querySelector('button[onclick="executeExport(\'pdf\')"]');
                    const originalHTML = btn.innerHTML;
                    btn.innerHTML = 'Exporting...';
                    btn.disabled = true;

                    try {
                        const { jsPDF } = window.jspdf;
                        const doc = new jsPDF('l', 'mm', 'a4');
                        const pageW = doc.internal.pageSize.getWidth();
                        const now = new Date().toLocaleString();
                        const periodLabel = scope === 'master' ? 'All Periods (Master)' : formatSessionLabel(scope, { hideStatus: true });
                        const totalClaims = combinedClear.length + combinedUnclear.length;
                        const tTotal = tAud + tPen;
                        const allExportRows = [...combinedUnclear, ...combinedClear];
                        const subletRows = allExportRows.filter(r => r['Sublet'] === 'Yes');
                        const subletCount = subletRows.length;
                        const tSublet = subletRows.reduce((sum, r) => sum + (parseAmt(r['Sublet Amount']) || 0), 0);

                        // ◀◀ Modern Header Bar with Teal Accent Stripe ◀◀
                        const scopeMetaPdf = scope !== 'master' && dbIndex[scope] ? dbIndex[scope] : null;
                        const scopeAuditNum = scopeMetaPdf && scopeMetaPdf.audit_number ? scopeMetaPdf.audit_number : null;
                        const scopeAuditorName = scopeMetaPdf && scopeMetaPdf.auditor_name ? scopeMetaPdf.auditor_name : 'Aashish Giri H';
                        const scopeAuditorId = scopeMetaPdf && scopeMetaPdf.auditor_id ? scopeMetaPdf.auditor_id : '';
                        const pdfAudDetailParts = [];
                        if (scopeMetaPdf && scopeMetaPdf.auditor_dealer_code) pdfAudDetailParts.push(`Dealer: ${scopeMetaPdf.auditor_dealer_code}`);
                        if (scopeMetaPdf && scopeMetaPdf.auditor_designation) pdfAudDetailParts.push(scopeMetaPdf.auditor_designation);
                        if (scopeMetaPdf && scopeMetaPdf.auditor_phone) pdfAudDetailParts.push(`Ph: ${scopeMetaPdf.auditor_phone}`);
                        if (scopeMetaPdf && scopeMetaPdf.auditor_email) pdfAudDetailParts.push(scopeMetaPdf.auditor_email);
                        if (scopeMetaPdf && scopeMetaPdf.auditor_dob) pdfAudDetailParts.push(`DOB: ${scopeMetaPdf.auditor_dob}`);
                        if (scopeMetaPdf && scopeMetaPdf.auditor_marital_status) pdfAudDetailParts.push(scopeMetaPdf.auditor_marital_status);
                        const scopeAudDetailsStr = pdfAudDetailParts.join('  |  ');
                        const headerH = (scopeAuditNum || scopeAudDetailsStr) ? 35 : 28;
                        doc.setFillColor(15, 23, 42);
                        doc.rect(0, 0, pageW, headerH, 'F');
                        doc.setFillColor(42, 181, 165);
                        doc.rect(0, headerH - 1.5, pageW, 1.5, 'F');
                        doc.setTextColor(255, 255, 255);
                        doc.setFontSize(18); doc.setFont(undefined, 'bold');
                        doc.text('WARRANTY AUDIT REPORT', 14, 11.5);
                        doc.setFontSize(9.5); doc.setFont(undefined, 'normal');
                        doc.text(`Period: ${periodLabel}`, 14, 18.5);
                        doc.text(`Generated: ${now}`, 14, 24);
                        if (scopeAuditNum) {
                            doc.setFontSize(10.5); doc.setFont(undefined, 'bold');
                            doc.setTextColor(250, 204, 21);
                            doc.text(`Audit No: ${scopeAuditNum}`, 14, 30.5);
                            doc.setFont(undefined, 'normal');
                            doc.setTextColor(255, 255, 255);
                        }
                        doc.setFontSize(9.5);
                        doc.text(`Auditor: ${scopeAuditorName}${scopeAuditorId ? ' (' + scopeAuditorId + ')' : ''}`, pageW - 14, 18.5, { align: 'right' });
                        doc.text(`Filter: ${filter}  |  Total Claims: ${totalClaims}`, pageW - 14, 24, { align: 'right' });
                        if (scopeAudDetailsStr) {
                            doc.setFontSize(8);
                            doc.setTextColor(203, 213, 225);
                            doc.text(scopeAudDetailsStr, pageW - 14, 30.5, { align: 'right' });
                            doc.setTextColor(255, 255, 255);
                        }

                        // ◀◀ Modern 5-Card Amount Summary (TCA, ACA, UCA, PCA, SUBLET) ◀◀
                        doc.setTextColor(30, 41, 59);
                        const cardY = headerH + 5; const cardH = 28;
                        const cardGap = 3.5;
                        const cardW = (pageW - 28 - cardGap * 4) / 5;
                        const cardX = [0, 1, 2, 3, 4].map(i => 14 + i * (cardW + cardGap));
                        const cards = [
                            { abbr: 'TCA', label: 'Total Claim Amount', value: pdfAmt(tTotal), color: [30, 41, 59], text: [255, 255, 255] },
                            { abbr: 'ACA', label: 'Audited Claim Amount', value: pdfAmt(tAud), color: [16, 185, 129], text: [255, 255, 255] },
                            { abbr: 'UCA', label: 'Unclear Claim Amount', value: pdfAmt(tUnc), color: [245, 158, 11], text: [255, 255, 255] },
                            { abbr: 'PCA', label: 'Pending Claim Amount', value: pdfAmt(tPen), color: [100, 116, 139], text: [255, 255, 255] },
                            { abbr: `SUB (${subletCount})`, label: 'Sublet Claim Amount', value: pdfAmt(tSublet), color: [14, 116, 144], text: [255, 255, 255] },
                        ];
                        cards.forEach((c, i) => {
                            doc.setFillColor(...c.color);
                            doc.roundedRect(cardX[i], cardY, cardW, cardH, 2.5, 2.5, 'F');
                            doc.setTextColor(...c.text);
                            doc.setFontSize(9); doc.setFont(undefined, 'bold');
                            doc.text(c.abbr, cardX[i] + 3.5, cardY + 7);
                            doc.setFontSize(8.5); doc.setFont(undefined, 'normal');
                            doc.text(c.label, cardX[i] + cardW / 2, cardY + 14.5, { align: 'center' });
                            doc.setFontSize(14); doc.setFont(undefined, 'bold');
                            doc.text(c.value, cardX[i] + cardW / 2, cardY + 23.5, { align: 'center' });
                        });

                        // ◀◀ Readable Abbreviation + Status Legend (9pt standard) ◀◀
                        const legendY = cardY + cardH + 5;
                        doc.setFillColor(241, 245, 249);
                        doc.roundedRect(14, legendY - 3, pageW - 28, 20, 2, 2, 'F');
                        doc.setFontSize(9); doc.setFont(undefined, 'bold'); doc.setTextColor(30, 41, 59);
                        doc.text('Abbreviations:', 17, legendY + 3.5);
                        doc.setFont(undefined, 'normal'); doc.setTextColor(71, 85, 105);
                        doc.text('TCA = Total  |  ACA = Audited  |  UCA = Unclear  |  PCA = Pending  |  SUB = Sublet', 48, legendY + 3.5);
                        doc.setFont(undefined, 'bold'); doc.setTextColor(30, 41, 59);
                        doc.text('Status Key:', 17, legendY + 12);
                        doc.setFont(undefined, 'normal');
                        doc.setTextColor(16, 185, 129);
                        doc.text('Clear = Audited', 48, legendY + 12);
                        doc.setTextColor(217, 119, 6);
                        doc.text('Unclear = Review required', 98, legendY + 12);
                        doc.setTextColor(100, 116, 139);
                        doc.text('Pending = Not audited', 165, legendY + 12);
                        doc.setTextColor(14, 116, 144);
                        doc.text('Sublet = Sublet charges included', pageW - 18, legendY + 12, { align: 'right' });

                        // ◀◀ Claim Count Summary Bar ◀◀
                        doc.setTextColor(30, 41, 59); doc.setFont(undefined, 'bold'); doc.setFontSize(10);
                        const clrCount = combinedClear.length; const uncCount = combinedUnclear.length;
                        doc.text(`Clear: ${clrCount}   |   Unclear/Pending: ${uncCount}   |   Sublet: ${subletCount}   |   Total: ${totalClaims}`, 14, legendY + 24);

                        // Audit finalization remark (if any)
                        let startY = legendY + 31.5;
                        const scopeRemark = scope !== 'master' && dbIndex[scope] && dbIndex[scope].audit_remark ? dbIndex[scope].audit_remark : null;
                        if (scopeRemark) {
                            doc.setFontSize(10); doc.setFont(undefined, 'italic'); doc.setTextColor(79, 70, 229);
                            doc.text(`Auditor Remark: "${scopeRemark}"`, 14, startY);
                            startY += 8;
                            doc.setFont(undefined, 'normal');
                        }
                        // Standard, print-ready A4 Landscape table (281mm printable width, 9.5pt readable font)
                        const pdfMarginX = 8;
                        const pdfPrintableW = pageW - (pdfMarginX * 2); // 281mm on A4 landscape
                        const pdfColumns = [
                            { key: 'Claim No', label: 'Claim No', width: 25, align: 'left' },
                            { key: 'R/O No', label: 'R/O No', width: 24, align: 'left' },
                            { key: 'Claim Type', label: 'Type', width: 18, align: 'center' },
                            { key: 'Causal Part', label: 'Causal Part', width: 28, align: 'left' },
                            { key: 'Part Description', label: 'Part Description', width: 46, align: 'left' },
                            { key: 'Production Date', label: 'Prod. Date', width: 23, align: 'center' },
                            { key: 'Amount', label: 'Amount', width: 22, align: 'right' },
                            { key: '_status', label: 'Status', width: 25, align: 'center' },
                            { key: '_details', label: 'Findings & Remarks', width: 70, align: 'left' }
                        ];
                        // Total fixed widths = 281mm (exact fit for A4 landscape with 8mm margins)
                        const pdfHeaders = pdfColumns.map(c => c.label);
                        const tableStyles = {
                            fontSize: 9.5,
                            cellPadding: 2.4,
                            overflow: 'linebreak',
                            lineColor: [203, 213, 225],
                            lineWidth: 0.15,
                            valign: 'middle'
                        };
                        const tableHeadStyles = {
                            fontSize: 9.5,
                            fontStyle: 'bold',
                            halign: 'center',
                            valign: 'middle',
                            cellPadding: 2.6
                        };
                        const colStyles = {};
                        pdfColumns.forEach((col, idx) => {
                            colStyles[idx] = { cellWidth: col.width, halign: col.align };
                            if (col.key === '_status') colStyles[idx].fontStyle = 'bold';
                        });

                        const mapPdfRow = (r) => pdfColumns.map(col => {
                            if (col.key === '_status') {
                                const parts = [r['Audit Status'] || 'Pending'];
                                if (r['HMIL / Freight Status']) parts.push(r['HMIL / Freight Status']);
                                if (r['Sublet'] === 'Yes') parts.push('Sublet');
                                return parts.join('\n');
                            }
                            if (col.key === '_details') {
                                const parts = [];
                                if (r['Discrepancy Details']) parts.push(r['Discrepancy Details']);
                                if (r['Optional Remark']) parts.push(`Remark: ${r['Optional Remark']}`);
                                if (r['Sublet'] === 'Yes' && r['Sublet Amount']) parts.push(`Sublet: Rs. ${r['Sublet Amount']}`);
                                if (r['Freight Claim No']) {
                                    const pod = r['POD Number'] || r['Suspense POD'] || '';
                                    const susp = r['Suspense Status'] ? ` (${r['Suspense Status']})` : '';
                                    parts.push(`Freight: ${r['Freight Claim No']}${pod ? ` | POD: ${pod}` : ''}${susp}`);
                                } else if (r['POD Number'] || r['Suspense POD']) {
                                    const susp = r['Suspense Status'] ? ` (${r['Suspense Status']})` : '';
                                    parts.push(`POD: ${r['POD Number'] || r['Suspense POD']}${susp}`);
                                }
                                if (r['Urgent Action Required']) parts.push(r['Urgent Action Required']);
                                if (r['Audit Time']) parts.push(`Audited: ${r['Audit Time']}`);
                                return parts.join('\n');
                            }
                            return r[col.key] ?? '';
                        });

                        const auditStatusIdx = pdfColumns.findIndex(c => c.key === '_status');

                        // Color "Status" cells by value
                        const didParseCell = (data) => {
                            if (data.section !== 'body') return;
                            if (data.column.index === auditStatusIdx) {
                                const val = String(data.cell.raw || '');
                                if (val.includes('Pending')) { data.cell.styles.textColor = [100, 116, 139]; data.cell.styles.fontStyle = 'bold'; }
                                else if (val.includes('Sent HMIL')) { data.cell.styles.textColor = [79, 70, 229]; data.cell.styles.fontStyle = 'bold'; }
                                else if (val.includes('Send to HMI')) { data.cell.styles.textColor = [217, 119, 6]; data.cell.styles.fontStyle = 'bold'; }
                                else if (val.includes('Audited')) { data.cell.styles.textColor = [16, 185, 129]; data.cell.styles.fontStyle = 'bold'; }
                            }
                        };

                        // ◀◀ UNCLEAR / PENDING first (priority view) ◀◀
                        if (combinedUnclear.length > 0) {
                            doc.setFontSize(10); doc.setFont(undefined, 'bold'); doc.setTextColor(245, 158, 11);
                            doc.text(`UNCLEAR / PENDING CLAIMS  (${combinedUnclear.length})`, pdfMarginX, startY);
                            doc.autoTable({
                                startY: startY + 4,
                                head: [pdfHeaders],
                                body: combinedUnclear.map(mapPdfRow),
                                tableWidth: pdfPrintableW,
                                rowPageBreak: 'avoid',
                                showHead: 'everyPage',
                                styles: tableStyles,
                                headStyles: { ...tableHeadStyles, fillColor: [220, 38, 38], textColor: 255 },
                                alternateRowStyles: { fillColor: [255, 251, 235] },
                                columnStyles: colStyles,
                                didParseCell: didParseCell,
                                margin: { left: pdfMarginX, right: pdfMarginX, top: 10, bottom: 11 }
                            });
                            startY = doc.lastAutoTable.finalY + 10;
                        }
                        // ◀◀ CLEAR CLAIMS second ◀◀
                        if (combinedClear.length > 0) {
                            if (startY > doc.internal.pageSize.getHeight() - 32) {
                                doc.addPage();
                                startY = 12;
                            }
                            doc.setFontSize(10); doc.setFont(undefined, 'bold'); doc.setTextColor(16, 185, 129);
                            doc.text(`CLEAR CLAIMS  (${combinedClear.length})`, pdfMarginX, startY);
                            doc.autoTable({
                                startY: startY + 4,
                                head: [pdfHeaders],
                                body: combinedClear.map(mapPdfRow),
                                tableWidth: pdfPrintableW,
                                rowPageBreak: 'avoid',
                                showHead: 'everyPage',
                                styles: tableStyles,
                                headStyles: { ...tableHeadStyles, fillColor: [16, 185, 129], textColor: 255 },
                                alternateRowStyles: { fillColor: [240, 253, 244] },
                                columnStyles: colStyles,
                                didParseCell: didParseCell,
                                margin: { left: pdfMarginX, right: pdfMarginX, top: 10, bottom: 11 }
                            });
                        }

                        // ◀◀ Footer on every page ◀◀
                        const pageCount = doc.getNumberOfPages();
                        for (let i = 1; i <= pageCount; i++) {
                            doc.setPage(i);
                            doc.setFontSize(7); doc.setFont(undefined, 'normal'); doc.setTextColor(148, 163, 184);
                            doc.text(`Audit-it  |  ${scopeAuditorName}${scopeAuditorId ? ' (' + scopeAuditorId + ')' : ''}  |  Page ${i} of ${pageCount}`, pageW / 2, doc.internal.pageSize.getHeight() - 5, { align: 'center' });
                        }

                        doc.save(fileName + ".pdf");
                    } catch (e) {
                        showAppAlert(getFriendlyFirebaseError(e, "Unable to complete this action right now. Please try again."));
                    } finally {
                        btn.innerHTML = originalHTML;
                        btn.disabled = false;
                    }
                }
            } catch (e) { showAppAlert(getFriendlyFirebaseError(e, "Unable to complete this action right now. Please try again.")); } finally { showLoader(false); }
        }

        // --- CUSTOM CODES & CHART ENGINE ---
