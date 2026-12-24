/**
 * Audit-it — NDMS Portal 8-Screen Specifications & Detail Renderers
 * (modules/ndms_portal/ndms_portal_screens.js)
 *
 * Built from full live CDP analysis of all 8 original NDMS (GDMS2.0) screens:
 *  1. Vehicle Management     (/ser/sera/selectVehicleManageMain.dms)
 *  2. Repair Order           (/ser/serc/selectRepairOrderListMain.dms & Main)
 *  3. Repair Order History   (/ser/serc/selectRepairOrderHistMain.dms)
 *  4. Warranty Claim         (/ser/sere/selectWarrantyClaimRequestMain.dms)
 *  5. Freight Claim          (/ser/sere/selectFreightClaimRequestMain.dms)
 *  6. PWA Request            (/ser/sere/selectPwaRequestMain.dms)
 *  7. ACL                    (/ser/sere/selectApplicationOfClaimListMain.dms)
 *  8. Repair Billing         (/ser/serd/selectRepairBillingListMain.dms & Main)
 */
(function (root, factory) {
    if (typeof define === 'function' && define.amd) define(['./ndms_codes.js'], factory);
    else if (typeof module === 'object' && module.exports) module.exports = factory(require('./ndms_codes.js'));
    else root.NdmsPortalScreens = factory(root.NdmsCodes);
}(typeof self !== 'undefined' ? self : this, function (C) {
    'use strict';

    const esc = C.esc;

    // ─── SHARED UI BUILDING BLOCKS ────────────────────────────────────────────
    function kvGrid(pairs) {
        const items = (pairs || []).filter(Boolean).map(([lbl, val, opts]) => {
            const o = opts || {};
            const raw = (val === null || val === undefined || val === '') ? '—' : val;
            let disp = o.html ? raw : esc(raw);
            if (o.jump && raw && raw !== '—') {
                disp = `<button type="button" class="np-link-chip" data-jump-screen="${esc(o.jump.screen)}" data-jump-payload='${esc(JSON.stringify(o.jump.payload))}'>${esc(raw)}</button>`;
            }
            const cls = 'np-kv' + (o.full ? ' full' : '') + (o.mono ? ' mono' : '');
            return `<div class="${cls}"><span class="np-kv-k">${esc(lbl)}</span><span class="np-kv-v">${disp}</span></div>`;
        });
        return `<div class="np-kv-grid">${items.join('')}</div>`;
    }

    function pill(text, tone) {
        if (!text) return '—';
        return `<span class="np-badge ${esc(tone || 'idle')}">${esc(text)}</span>`;
    }

    function section(title, bodyHtml, opts) {
        const o = opts || {};
        const badge = o.count !== undefined ? `<span class="np-sec-cnt">${esc(o.count)}</span>` : '';
        return `<details class="np-sec"${o.open === false ? '' : ' open'}>
            <summary class="np-sec-head"><span>${esc(title)}</span>${badge}</summary>
            <div class="np-sec-body">${bodyHtml}</div>
        </details>`;
    }

    function adaptiveTable(columns, rows, opts) {
        const o = opts || {};
        if (!Array.isArray(rows) || !rows.length) {
            return `<div class="np-empty-mini">${esc(o.emptyText || 'No records found.')}</div>`;
        }
        const thead = '<th scope="col" class="np-row-no">#</th>' + columns.map(col => `<th scope="col" class="${col.align === 'right' ? 'r' : ''}">${esc(col.label)}</th>`).join('');
        const tbody = rows.map((row, idx) => {
            const attrs = o.rowAttr ? o.rowAttr(row, idx) : '';
            const tds = columns.map(col => {
                const v = col.render ? col.render(row, idx) : esc(row[col.key] ?? '—');
                return `<td class="${col.align === 'right' ? 'r' : ''}">${v}</td>`;
            }).join('');
            return `<tr ${attrs}><td class="np-row-no">${(o.rowOffset || 0) + idx + 1}</td>${tds}</tr>`;
        }).join('');

        return `<div class="np-table-wrap" tabindex="0" role="region" aria-label="Scrollable records table"><table class="np-table"><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table></div>`;
    }

    function flagStrip(items) {
        return `<div class="np-flag-strip">${items.map(([label, val]) => {
            const on = val === 'Y' || val === true || val === 1 || val === '1';
            return `<span class="np-flag ${on ? 'on' : ''}">${on ? '✓ ' : ''}${esc(label)}</span>`;
        }).join('')}</div>`;
    }

    function subTabsShell(prefix, tabs, activeKey) {
        const cur = tabs.some(t => t.key === activeKey) ? activeKey : (tabs[0] && tabs[0].key);
        const nav = tabs.map(t => `<button type="button" class="np-subtab${t.key === cur ? ' active' : ''}" data-subtab-group="${esc(prefix)}" data-subtab-key="${esc(t.key)}">${esc(t.label)}${t.count !== undefined ? ` <span class="np-st-cnt">${t.count}</span>` : ''}</button>`).join('');
        const panels = tabs.map(t => `<div class="np-subpanel${t.key === cur ? ' active' : ''}" data-subpanel-group="${esc(prefix)}" data-subpanel-key="${esc(t.key)}">${t.html}</div>`).join('');
        return `<div class="np-subtabs">${nav}</div><div class="np-subpanels">${panels}</div>`;
    }

    function jumpBtn(label, screen, payload) {
        return `<button type="button" class="np-act-btn" data-jump-screen="${esc(screen)}" data-jump-payload='${esc(JSON.stringify(payload))}'>${esc(label)}</button>`;
    }

    function actionBtn(label, actName, payload, kind) {
        return `<button type="button" class="np-act-btn ${esc(kind || '')}" data-remote-act="${esc(actName)}" data-remote-payload='${esc(JSON.stringify(payload || {}))}'>${esc(label)}</button>`;
    }

    // Display the purchased plan text supplied by NDMS; never infer it from a scheme code.
    function planDescription(record, keys = []) {
        if (!record) return 'Not available in NDMS record';
        for (const key of [...keys, 'schmDesc', 'schmDsctn', 'schemeDesc', 'schemeDescription',
            'planDesc', 'planDescription', 'planName', 'productName', 'description']) {
            const value = record[key];
            if (typeof value === 'string' && value.trim() && value.trim() !== '-') return value.trim();
        }
        return 'Not available in NDMS record';
    }

    function planRows(...sources) {
        for (const source of sources) {
            if (Array.isArray(source) && source.length) return source;
            if (source && typeof source === 'object' && !Array.isArray(source) && Object.keys(source).length) return [source];
        }
        return [];
    }

    // ─── 1. VEHICLE MANAGEMENT ────────────────────────────────────────────────
    function renderVehicleDetail(d) {
        const v = d.vehicleInfo || {};
        const vin = v.vinNo || '';
        const usedWarranty = planRows(d.usedCarWarranty, d.usedCarWty);
        const bodyCare = planRows(d.bodyshopList, d.bodyCare);
        const bluelinkPlans = planRows(d.bluelinkInfo);
        const hmilAmcPlans = planRows(d.amcList);
        const actions = [
            vin ? jumpBtn('RO History', 'repair_order_hist', { sVinNo: vin, autoSearch: true }) : '',
            vin ? jumpBtn('Repair Orders', 'repair_order', { sVinNo: vin, autoSearch: true }) : '',
            vin ? jumpBtn('Warranty Claims', 'warranty_claim', { sClmVinNo: vin, autoSearch: true }) : '',
            vin ? jumpBtn('PWA Requests', 'pwa_request', { sVinNo: vin, autoSearch: true }) : '',
            vin ? actionBtn('Update Insurance', 'ui.vehicleInsurance', { vinNo: vin, vehicleInfo: v }, 'primary') : '',
            vin ? actionBtn('Edit Vehicle', 'ui.vehicleEdit', { vinNo: vin, vehicleInfo: v }) : ''
        ].filter(Boolean).join('');

        const mainInfo = section('Vehicle Core Details', kvGrid([
            ['VIN', vin, { mono: true }],
            ['Reg. No', v.rgstnNo],
            ['Reg. Date', C.fmtDate(v.rgstnDate)],
            ['Model', v.modelName || v.modelCode],
            ['Variant / Spec', v.vhclSpecName || v.vrntCode || v.specCode],
            ['Model Year', v.modelYear],
            ['Engine No', v.engneNo, { mono: true }],
            ['Chassis No', v.chssNo, { mono: true }],
            ['Maker', C.codeLabel(C.MAKER_TYPES, v.makerType) || v.makerName],
            ['Fuel Type', C.codeLabel(C.FUEL_TYPES, v.fuelType)],
            ['Emission Type', v.emissionType],
            ['Vehicle Type', C.codeLabel(C.VIN_TYPES, v.vhclUseType)],
            ['Basic Warranty', C.codeLabel(C.WARRANTY_TYPES, v.warrantyUseType)],
            ['Last Mileage', v.lastMilg ? C.fmtNum(v.lastMilg) + ' km' : '—'],
            ['Ext. Color', v.exColorCode],
            ['Int. Color', v.inColorCode],
            ['Selling Dealer', [v.saleDlrNo, v.saleDlrName].filter(Boolean).join(' · ')],
            ['Delivery / Sale Date', C.fmtDate(v.saleDate || v.dlvryDate)],
            ['Selling Y/N', v.saleYn],
            ['Pre-Owned Car', v.usedCarYn],
            ['Special Cust.', C.codeLabel(C.SPL_CUST_TYPES, v.splCustType)],
            ['Customer', [v.custNo, v.custName].filter(Boolean).join(' · ')],
            ['Invoice Confirm Date', C.fmtDate(v.invcCnfmDate || v.invcCnfmNewDate)],
            ['Delivery Note', v.dlivyNote],
            ['DGSND Dealer', v.dgsndDlrNo],
            ['myHyundai Verified', C.fmtDateTime(v.vinmMhVrfdDtime)],
            ['Attached File', v.fileDocName],
            ['Remarks', v.rmkrs, { full: true }]
        ]));

        const insInfo = section('Insurance & Leasing Details', kvGrid([
            ['Insurance Com.', v.insuCmpnName || C.codeLabel(C.INSU_COMPANIES, v.insuCmpnCode)],
            ['Policy No', v.insuPlcyNo, { mono: true }],
            ['Effective From', C.fmtDate(v.insuStrtDate)],
            ['Effective To', C.fmtDate(v.insuFnshDate)],
            ['HIIB Y/N', v.hapYn],
            ['Insurance GST', v.insuGstNo, { mono: true }],
            ['State / City', [C.codeLabel(C.STATES, v.insuStateCode), v.insuCityCode].filter(Boolean).join(' / ')],
            ['Address', v.insuAddr, { full: true }],
            ['Leasing Com.', v.leasCompName],
            ['Leasing State / City', [C.codeLabel(C.STATES, v.leasCompState), v.leasCompCity].filter(Boolean).join(' / ')],
            ['Leasing Address', v.leasCompAdd],
            ['Leasing GST', v.leasGstNo, { mono: true }]
        ]));

        const tabs = [
            {
                key: 'roHist', label: 'R/O History', count: (d.roHistory || []).length,
                html: adaptiveTable([
                    { key: 'roNo', label: 'R/O No', render: r => `<button type="button" class="np-link-chip" data-jump-screen="repair_order_hist" data-jump-payload='${esc(JSON.stringify({ roNo: r.roNo, dlrNo: r.dlrNo, vinNo: r.vinNo || vin, hstType: r.hstType, openDetail: true }))}'>${esc(r.roNo)}</button>` },
                    { key: 'roDate', label: 'Date', render: r => esc(C.fmtDate(r.roDate)) },
                    { key: 'dlrNo', label: 'Dealer', render: r => esc([r.dlrNo, r.dlrName].filter(Boolean).join(' ')) },
                    { key: 'hstType', label: 'Type' },
                    { key: 'milg', label: 'Mileage', align: 'right', render: r => esc(C.fmtNum(r.milg)) }
                ], d.roHistory || [], { cardTitleIdx: 0, cardBadgeIdx: 3, emptyText: 'No R/O history.' })
            },
            {
                key: 'extWty', label: 'Ext. Warranty',
                html: d.extInfo ? kvGrid([
                    ['Purchased Plan', planDescription(d.extInfo, ['extSchmDesc', 'extSchmDsctn', 'extSchmName']), { full: true }],
                    ['Sale Date', C.fmtDate(d.extInfo.extbCrteDtime || d.extInfo.extStartDate)],
                    ['Start Date', C.fmtDate(d.extInfo.extStartDate)],
                    ['End Date', C.fmtDate(d.extInfo.extFnshDate)],
                    ['Serial / Cert No', d.extInfo.extWrntyNo, { mono: true }],
                    ['Scheme', d.extInfo.extSchmNo],
                    ['Issue Dealer', d.extInfo.extDlrNo]
                ]) : '<div class="np-empty-mini">No Extended Warranty record.</div>'
            },
            {
                key: 'selling', label: 'Selling Info',
                html: d.selingInfo ? kvGrid([
                    ['GRN No', d.selingInfo.selDlrGrnNo], ['GRN Date', C.fmtDate(d.selingInfo.selDlrGrnDate)],
                    ['PDI No', d.selingInfo.selDlrPdiNo], ['PDI Date', C.fmtDate(d.selingInfo.selDlrPdiDtime)],
                    ['Dealer Inv. No', d.selingInfo.selDlrInvcNo], ['Dealer Inv. Date', C.fmtDate(d.selingInfo.selDlrInvcDate)],
                    ['Booking No', d.selingInfo.selDlrBkngNo], ['Booking Date', C.fmtDate(d.selingInfo.selDlrBkngDate)],
                    ['Order No', d.selingInfo.selOrdNo], ['HMI Inv. No', d.selingInfo.selHmiInvcNo],
                    ['HMI Inv. Date', C.fmtDate(d.selingInfo.selHmiInvcDate)], ['Colors', [d.selingInfo.selExtrlColrCode, d.selingInfo.selIntrlColrCode].filter(Boolean).join(' / ')]
                ]) : '<div class="np-empty-mini">No Selling Info record.</div>'
            },
            {
                key: 'ucDetail', label: 'UC Detail', count: (d.usedCarInfo || []).length,
                html: adaptiveTable([
                    { key: 'ucDlrNo', label: 'Dealer Code' }, { key: 'ucDlrName', label: 'Dealer Name' },
                    { key: 'ucSaleDate', label: 'UC Sale Date', render: r => esc(C.fmtDate(r.ucSaleDate)) },
                    { key: 'ucInvcNo', label: 'UC Invoice No' },
                    { key: 'ucDlvryDate', label: 'UC Delivery', render: r => esc(C.fmtDate(r.ucDlvryDate)) }
                ], d.usedCarInfo || [], { emptyText: 'No Used Car sale records.' })
            },
            {
                key: 'ucWty', label: 'UC Warranty', count: usedWarranty.length,
                html: adaptiveTable([
                    { key: 'schmNo', label: 'Scheme' }, { key: 'wrntyNo', label: 'Serial No' },
                    { key: 'applStrtMilg', label: 'KM From', align: 'right', render: r => esc(C.fmtNum(r.applStrtMilg)) },
                    { key: 'applFnshMilg', label: 'KM To', align: 'right', render: r => esc(C.fmtNum(r.applFnshMilg)) },
                    { key: 'applStrtDate', label: 'From', render: r => esc(C.fmtDate(r.applStrtDate)) },
                    { key: 'applFnshDate', label: 'To', render: r => esc(C.fmtDate(r.applFnshDate)) },
                    { key: 'schmDesc', label: 'Purchased Plan', render: r => esc(planDescription(r, ['schmDesc', 'schmDsctn'])) }
                ], usedWarranty, { emptyText: 'No Used Car Warranty records.' })
            },
            {
                key: 'tma', label: 'TMA / SOT',
                html: d.tmaInfo ? kvGrid([
                    ['Purchased Plan', planDescription(d.tmaInfo, ['tmaSchmDsctn', 'tmaSchmDesc', 'tmaSchmName']), { full: true }],
                    ['TMA From', C.fmtDate(d.tmaInfo.tmaFromDate)], ['TMA To', C.fmtDate(d.tmaInfo.tmaToDate)],
                    ['Serial No', d.tmaInfo.tmaWrntyNo], ['Scheme No', d.tmaInfo.tmaSchmNo], ['Issue Dealer', d.tmaInfo.tmaDlrNo]
                ]) : '<div class="np-empty-mini">No TMA / SOT record.</div>'
            },
            {
                key: 'rsa', label: 'Retail RSA',
                html: d.rsaInfo ? kvGrid([
                    ['Certificate No', d.rsaInfo.rsaCertiNo, { mono: true }],
                    ['Purchased Plan', planDescription(d.rsaInfo, ['rsaProductDesc', 'rsaProductName', 'rsaSchmDsctn']), { full: true }],
                    ['Selling Dealer', [d.rsaInfo.rsaSaleDlrNo, d.rsaInfo.rsaSaleDlrName].filter(Boolean).join(' · ')],
                    ['Policy Sale Date', C.fmtDate(d.rsaInfo.rsaPolicySaleDate)],
                    ['Start Date', C.fmtDate(d.rsaInfo.rsaPolicyStartDate)],
                    ['End Date', C.fmtDate(d.rsaInfo.rsaPolicyEndDate)]
                ]) : '<div class="np-empty-mini">No Retail RSA record.</div>'
            },
            {
                key: 'has', label: 'Hyundai Assurance',
                html: d.hasInfo ? kvGrid([
                    ['Purchased Plan', planDescription(d.hasInfo, ['hasPlanDesc', 'hasProductName', 'hasSchmDsctn', 'hasSchmDesc']), { full: true }],
                    ['Selling Dealer', d.hasInfo.hasSaleDlrNo], ['Add-on Cover', d.hasInfo.hasAddOn],
                    ['Start Date', C.fmtDate(d.hasInfo.hasPolicyStartDate)], ['End Date', C.fmtDate(d.hasInfo.hasPolicyEndDate)],
                    ['64VB Status', d.hasInfo.hasVbStatus], ['Current Status', d.hasInfo.hasCurrStatus],
                    ['Cancel Date', C.fmtDate(d.hasInfo.hasCancelDate)], ['Agency', d.hasInfo.hasAgency],
                    ['HIIB Policy No', d.hasInfo.hasPolicyNo]
                ]) : '<div class="np-empty-mini">No Hyundai Assurance record.</div>'
            },
            {
                key: 'cng', label: 'CNG',
                html: d.cngInfo ? kvGrid([
                    ['Selling Dealer', d.cngInfo.cngSaleDlrNo], ['Delivery Date', C.fmtDate(d.cngInfo.cngDeliverytDate)],
                    ['ECM No', d.cngInfo.cngEcmNo], ['Injector No', d.cngInfo.cngInjectorNo],
                    ['Cylinder No', d.cngInfo.cngCyliderNo], ['Valve No', d.cngInfo.cngValveNo],
                    ['Fire Ext. No', d.cngInfo.cngFireExtNo], ['Regulator No', d.cngInfo.cngRegulatorNo]
                ]) : '<div class="np-empty-mini">No CNG kit record.</div>'
            },
            {
                key: 'amcInfo', label: 'Anytime AMC',
                html: d.amcInfo ? kvGrid([
                    ['Purchased Plan', planDescription(d.amcInfo, ['amcSchmDsctn', 'amcSchmDesc', 'amcPlanName', 'amcDesc']), { full: true }],
                    ['AMC No', d.amcInfo.amcNo], ['VIN', d.amcInfo.amcVinNo], ['Dealer', d.amcInfo.amcDlrNo],
                    ['Start Date', C.fmtDate(d.amcInfo.amcFromDate)], ['End Date', C.fmtDate(d.amcInfo.amcToDate)],
                    ['Start KMS', C.fmtNum(d.amcInfo.amcStartKms)], ['End KMS', C.fmtNum(d.amcInfo.amcEndKms)],
                    ['Amount', C.fmtAmt(d.amcInfo.amcTotAmt)], ['PMS Covered', d.amcInfo.amcPmsCovCnt]
                ]) : '<div class="np-empty-mini">No Anytime AMC record.</div>'
            },
            {
                key: 'custHist', label: 'Customer History', count: (d.custHistory || []).length,
                html: adaptiveTable([
                    { key: 'custNo', label: 'Cust No' }, { key: 'custName', label: 'Customer Name' },
                    { key: 'custMoblNo', label: 'Mobile' }, { key: 'custEmail', label: 'E-mail' }, { key: 'dlrNo', label: 'Dealer' }
                ], d.custHistory || [], { emptyText: 'No customer history.' })
            },
            {
                key: 'sotSuper', label: 'SOT Super',
                html: d.sotInfo ? kvGrid([
                    ['Purchased Plan', planDescription(d.sotInfo, ['sotSchmDsctn', 'sotSchmDesc', 'sotSchmName']), { full: true }],
                    ['From', C.fmtDate(d.sotInfo.sotFromDate)], ['To', C.fmtDate(d.sotInfo.sotToDate)],
                    ['Serial No', d.sotInfo.sotWrntyNo], ['Scheme No', d.sotInfo.sotSchmNo], ['Issue Dealer', d.sotInfo.sotDlrNo]
                ]) : '<div class="np-empty-mini">No SOT Super record.</div>'
            },
            {
                key: 'bodycare', label: 'SOT BodyCare', count: bodyCare.length,
                html: adaptiveTable([
                    { key: 'bsWrntyNo', label: 'Cert No' }, { key: 'bsDlrNo', label: 'Dealer' }, { key: 'bsDlrName', label: 'Dealer Name' },
                    { key: 'bsFromDate', label: 'Start', render: r => esc(C.fmtDate(r.bsFromDate)) },
                    { key: 'bsToDate', label: 'End', render: r => esc(C.fmtDate(r.bsToDate)) },
                    { key: 'bsSchmNo', label: 'Scheme' }, { key: 'bsSchmDsctn', label: 'Purchased Plan', render: r => esc(planDescription(r, ['bsSchmDsctn', 'bsSchmDesc'])) }
                ], bodyCare, { emptyText: 'No SOT BodyCare records.' })
            },
            {
                key: 'bluelink', label: 'Bluelink', count: bluelinkPlans.length,
                html: adaptiveTable([
                    { key: 'blkRegDate', label: 'Reg. Date', render: r => esc(C.fmtDate(r.blkRegDate)) },
                    { key: 'blccsvinApplExpireDate', label: 'Plan Expiry', render: r => esc(C.fmtDate(r.blccsvinApplExpireDate)) },
                    { key: 'ccsStatus', label: 'Status' }, { key: 'blschmSchmNo', label: 'Scheme' },
                    { key: 'blccsvinSchmDsctn', label: 'Purchased Plan', render: r => esc(planDescription(r, ['blccsvinSchmDsctn', 'blschmSchmDsctn'])) }, { key: 'wrntyNo', label: 'Cert No' }
                ], bluelinkPlans, { emptyText: 'No Bluelink records.' })
            },
            {
                key: 'hmilAmc', label: 'HMIL Anytime AMC', count: hmilAmcPlans.length,
                html: adaptiveTable([
                    { key: 'bsWrntyNo', label: 'Cert No' }, { key: 'bsDlrNo', label: 'Dealer' }, { key: 'bsDlrName', label: 'Dealer Name' },
                    { key: 'bsFromDate', label: 'Start', render: r => esc(C.fmtDate(r.bsFromDate)) },
                    { key: 'bsToDate', label: 'End', render: r => esc(C.fmtDate(r.bsToDate)) },
                    { key: 'bsSchmNo', label: 'Scheme' }, { key: 'bsSchmDsctn', label: 'Purchased Plan', render: r => esc(planDescription(r, ['bsSchmDsctn', 'bsSchmDesc', 'amcDesc'])) },
                    { key: 'applStrMileage', label: 'Start KM', align: 'right', render: r => esc(C.fmtNum(r.applStrMileage)) },
                    { key: 'applFnshMileage', label: 'End KM', align: 'right', render: r => esc(C.fmtNum(r.applFnshMileage)) }
                ], hmilAmcPlans, { emptyText: 'No HMIL Anytime AMC records.' })
            }
        ];

        return {
            title: vin || 'Vehicle Details',
            subtitle: [v.rgstnNo, v.modelName || v.modelCode, v.custName].filter(Boolean).join(' · '),
            badge: v.usedCarYn === 'Y' ? pill('Pre-Owned', 'warn') : pill('Hyundai', 'info'),
            actions,
            bodyHtml: mainInfo + insInfo + section('All 15 Vehicle Tabs', subTabsShell('veh', tabs, 'roHist'))
        };
    }

    // ─── 2. REPAIR ORDER ──────────────────────────────────────────────────────
    function renderRoDetail(d) {
        const r = d.roInfo || {};
        const actions = [
            r.vinNo ? jumpBtn('Vehicle Mgmt', 'vehicle_manage', { sVinNo: r.vinNo, openDetail: true }) : '',
            r.vinNo ? jumpBtn('RO History', 'repair_order_hist', { sVinNo: r.vinNo, autoSearch: true }) : '',
            r.roNo ? jumpBtn('Repair Billing', 'repair_billing', { roNo: r.roNo, openDetail: true }) : '',
            r.roNo && r.roStat === 'O' ? actionBtn('Cancel RO', 'ui.roCancel', { roNo: r.roNo, dlrNo: r.dlrNo }, 'danger') : '',
            r.roNo && (r.roStat === 'E' || r.roStat === 'D') ? actionBtn('Reopen RO', 'ui.roReopen', { roNo: r.roNo, dlrNo: r.dlrNo }) : ''
        ].filter(Boolean).join('');

        const amounts = `<div class="np-kpi-strip">
            <div class="np-kpi"><span>Part Amt</span><b>${esc(C.fmtAmt(r.partAmt))}</b></div>
            <div class="np-kpi"><span>Labor Amt</span><b>${esc(C.fmtAmt(r.labrAmt))}</b></div>
            <div class="np-kpi"><span>Other Amt</span><b>${esc(C.fmtAmt(r.othrAmt))}</b></div>
            <div class="np-kpi accent"><span>Total Amt</span><b>${esc(C.fmtAmt(r.totAmt))}</b></div>
            <div class="np-kpi"><span>Est. / Approved</span><b>${esc(C.fmtAmt(r.estmtAmt))} / ${esc(C.fmtAmt(r.totAppAmt))}</b></div>
        </div>`;

        const core = section('Repair Order Details', kvGrid([
            ['R/O No', r.roNo, { mono: true }],
            ['R/O Date', C.fmtDateTime(r.roDate)],
            ['Status', C.codeLabel(C.RO_STATUSES, r.roStat)],
            ['New RO Status', r.roStatNew],
            ['Work Type', C.codeLabel(C.WORK_TYPES, r.workType)],
            ['Work Progress', C.codeLabel(C.WORK_PROC_STATUSES, r.procStat)],
            ['Visit Type / Seq', [r.vstName || r.vstType, r.vstSeq].filter(Boolean).join(' #')],
            ['Incident Type', r.inctType],
            ['Service Advisor', r.saEmpName || r.saEmpNo],
            ['Tech A / B / C', [r.tchnEmpNo, r.tchnEmpNo2, r.tchnEmpNo3].filter(Boolean).join(', ')],
            ['Mileage / Exit', `${C.fmtNum(r.milg)} / ${C.fmtNum(r.exitMilg)}`],
            ['Mileage Verified', r.milgVrfctStat],
            ['Estimate No', r.estmtNo],
            ['Booking No', r.bkngNo],
            ['Tag No', r.tagNo],
            ['Promised Time', C.fmtDateTime(r.promDate)],
            ['Revised Prom.', C.fmtDateTime(r.revPromDate)],
            ['Actual Finish', C.fmtDateTime(r.roFnshDate || r.clseDate)],
            ['FI Done / Name', [r.fiDone, r.fiName].filter(Boolean).join(' · ')],
            ['Road Test / Name', [r.rtDone, r.rtName].filter(Boolean).join(' · ')],
            ['Courtesy Car', r.ccYn],
            ['Pick & Drop', r.pickDrop],
            ['Mobile Service', C.codeLabel(C.MOBILE_SER_LIST, r.mobileSer)],
            ['Quick Service / Type', [r.qkSvc, r.qsType].filter(Boolean).join(' · ')],
            ['Customer Wait', r.custWaitYn],
            ['No Job Done', r.noJobYn],
            ['Delay Reason', [r.delayRsnCode, r.delayRsnRmkrs].filter(Boolean).join(' — ')],
            ['UC Category', C.codeLabel(C.USED_CAR_CATEGORIES, r.usedCarYn)],
            ['RO Open Reason', r.evhcReason],
            ['Surveyor Name', r.survName],
            ['Repair Type / Panels', [r.rpirType, r.totPanlCnt ? `${r.rpirPanlCnt||0} rep / ${r.rplcPanlCnt||0} rpl (${r.totPanlCnt} tot)` : ''].filter(Boolean).join(' · ')],
            ['Ins. Claim Taken', r.insComName || r.insCom],
            ['Complaint / Remarks', r.rmkrs, { full: true }],
            ['Special Message', r.spcMsgDsctn, { full: true }],
            ['Images (Odo / VIN / Camp)', [r.milgImgName, r.vinImgName, r.campaignImgName].filter(Boolean).join(' | '), { full: true }]
        ]) + flagStrip([
            ['HCCP', r.hccpYn], ['Ext. Wty', r.extWartYn], ['CNG', r.cngYn], ['RSA', r.rsaYn],
            ['TMA', r.tmaYn], ['HyBuy', r.hybuyYn], ['Referral', r.referralYn],
            ['Mob Svc', r.mobSvcYn], ['Dry Wash', r.dryWashYn], ['ERS', r.ersYn]
        ]));

        const infoTabs = [
            {
                key: 'car', label: 'Car / Owner / Ins.',
                html: kvGrid([
                    ['VIN', r.vinNo, { mono: true, jump: r.vinNo ? { screen: 'vehicle_manage', payload: { sVinNo: r.vinNo, openDetail: true } } : null }],
                    ['Reg. No', r.rgstnNo], ['Model', r.modelCode], ['Sale Date', C.fmtDate(r.saleDate)],
                    ['Owner No', r.custNo], ['Owner Name', r.custName], ['SA Mobile', r.saMobNo],
                    ['Insurance Com.', r.insComName || r.insCom], ['Dealer', [r.dlrNo, r.dlrName].filter(Boolean).join(' · ')],
                    ['Video Meeting', [r.ctdmStartDate, r.ctdmEndDate, r.ctdmVcLink].filter(Boolean).join(' | '), { full: true }],
                    ['Non-Genuine Acc. Remark', r.genRemks || '', { full: true }]
                ])
            },
            {
                key: 'labor', label: 'Labor', count: (d.labor || []).length,
                html: adaptiveTable([
                    { key: 'labrOrgCode', label: 'Labor Code', render: x => esc(x.labrOrgCode || x.labrCode) },
                    { key: 'labrName', label: 'Description' }, { key: 'techName', label: 'Tech' },
                    { key: 'issTypeCode', label: 'Issue', render: x => esc(C.codeLabel(C.ISSUE_TYPES, x.issTypeCode)) },
                    { key: 'labrRate', label: 'Rate', align: 'right' }, { key: 'labrQty', label: 'Qty', align: 'right' },
                    { key: 'labrTotAmt', label: 'Total', align: 'right', render: x => esc(C.fmtAmt(x.labrTotAmt || x.labrAmt)) },
                    { key: 'sacCode', label: 'SAC' }
                ], d.labor || [], { emptyText: 'No labor lines.' })
            },
            {
                key: 'parts', label: 'Parts', count: (d.parts || []).length,
                html: adaptiveTable([
                    { key: 'partNo', label: 'Part No' }, { key: 'partDesc', label: 'Description' },
                    { key: 'issTypeCode', label: 'Issue', render: x => esc(C.codeLabel(C.ISSUE_TYPES, x.issTypeCode)) },
                    { key: 'partQty', label: 'Qty', align: 'right' },
                    { key: 'partListPrce', label: 'List Price', align: 'right', render: x => esc(C.fmtAmt(x.partListPrce)) },
                    { key: 'partAmt', label: 'Amt', align: 'right', render: x => esc(C.fmtAmt(x.partAmt)) },
                    { key: 'taxPer', label: 'Tax %', align: 'right' }, { key: 'hsnCode', label: 'HSN' }
                ], d.parts || [], { emptyText: 'No part lines.' })
            },
            {
                key: 'demands', label: 'Cust. Demand', count: (d.demands || []).length,
                html: adaptiveTable([
                    { key: 'dmndGrpCode', label: 'Category', render: x => esc(C.codeLabel(C.ROAD_FLAGS, x.dmndGrpCode)) },
                    { key: 'dmndCode', label: 'Code' }, { key: 'dmndName', label: 'Description' }, { key: 'remark', label: 'Remark' }
                ], d.demands || [], { emptyText: 'No customer demands.' })
            },
            {
                key: 'consum', label: 'Consumables', count: (d.consumableParts || []).length,
                html: adaptiveTable([
                    { key: 'partNo', label: 'Part No' }, { key: 'partName', label: 'Name' },
                    { key: 'unitCode', label: 'Unit', render: x => esc(C.codeLabel(C.CONSUM_UNITS, x.unitCode)) },
                    { key: 'amt', label: 'Amt', align: 'right', render: x => esc(C.fmtAmt(x.amt)) },
                    { key: 'totAmt', label: 'Total', align: 'right', render: x => esc(C.fmtAmt(x.totAmt)) }
                ], d.consumableParts || [], { emptyText: 'No consumable parts.' })
            },
            {
                key: 'dfed', label: 'Deferred Jobs', count: (d.deferredJobs || []).length,
                html: adaptiveTable([
                    { key: 'grpCode', label: 'Category' }, { key: 'defdCode', label: 'Demand Code' },
                    { key: 'defdName', label: 'Description' }, { key: 'remark', label: 'Remark' }
                ], d.deferredJobs || [], { emptyText: 'No deferred jobs.' })
            },
            {
                key: 'svcCmpn', label: 'Service Camp.', count: (d.serviceCampaigns || []).length,
                html: adaptiveTable([
                    { key: 'campnNo', label: 'Campaign No' }, { key: 'campnDesc', label: 'Description' },
                    { key: 'applyStrtDate', label: 'TSB Date', render: x => esc(C.fmtDate(x.applyStrtDate)) },
                    { key: 'applyFnshDate', label: 'End Date', render: x => esc(C.fmtDate(x.applyFnshDate)) }
                ], d.serviceCampaigns || [], { emptyText: 'No service-based campaigns.' })
            },
            {
                key: 'cmplCmpn', label: 'Complaint Camp.', count: (d.complaintCampaigns || []).length,
                html: adaptiveTable([
                    { key: 'campnNo', label: 'Campaign No' }, { key: 'campnDesc', label: 'Description' },
                    { key: 'applyStrtDate', label: 'TSB Date', render: x => esc(C.fmtDate(x.applyStrtDate)) },
                    { key: 'applyFnshDate', label: 'End Date', render: x => esc(C.fmtDate(x.applyFnshDate)) }
                ], d.complaintCampaigns || [], { emptyText: 'No complaint-based campaigns.' })
            },
            {
                key: 'tma', label: 'TMA', count: (d.tmaCampaigns || []).length,
                html: adaptiveTable([
                    { key: 'schmNo', label: 'Scheme No' }, { key: 'campnDesc', label: 'Description' }
                ], d.tmaCampaigns || [], { emptyText: 'No TMA schemes.' })
            },
            {
                key: 'amc', label: 'AMC', count: (d.amcInfo || []).length,
                html: adaptiveTable([
                    { key: 'amcNo', label: 'AMC No' }, { key: 'startMilg', label: 'Start KM', align: 'right' },
                    { key: 'endMilg', label: 'End KM', align: 'right' }, { key: 'amcDesc', label: 'Remark' },
                    { key: 'applyStrtDate', label: 'Start', render: x => esc(C.fmtDate(x.applyStrtDate)) },
                    { key: 'applyFnshDate', label: 'End', render: x => esc(C.fmtDate(x.applyFnshDate)) }
                ], d.amcInfo || [], { emptyText: 'No AMC plans.' })
            },
            {
                key: 'fsv', label: 'Free Service', count: (d.freeServices || []).length,
                html: adaptiveTable([
                    { key: 'svcType', label: 'Type' }, { key: 'campnDesc', label: 'Description' }
                ], d.freeServices || [], { emptyText: 'No free service coupons.' })
            },
            {
                key: 'techs', label: 'Rec. Techs', count: (d.recommendedTechs || []).length,
                html: adaptiveTable([
                    { key: 'recSequence', label: 'Order' }, { key: 'empName', label: 'Technician' }, { key: 'empNo', label: 'Emp No' }
                ], d.recommendedTechs || [], { emptyText: 'No technician recommendations.' })
            }
        ];

        return {
            title: r.roNo || 'Repair Order',
            subtitle: [r.rgstnNo, r.vinNo, r.custName].filter(Boolean).join(' · '),
            badge: pill(C.codeLabel(C.RO_STATUSES, r.roStat), C.statusTone(r.roStat)),
            actions,
            bodyHtml: amounts + core + section('Sub-Tabs (Campaigns, Labor, Parts, Demand & More)', subTabsShell('ro', infoTabs, 'labor'))
        };
    }

    // ─── 3. REPAIR ORDER HISTORY ──────────────────────────────────────────────
    function renderRoHistDetail(d) {
        const r = d.roInfo || {};
        const actions = [
            r.vinNo ? jumpBtn('Vehicle Mgmt', 'vehicle_manage', { sVinNo: r.vinNo, openDetail: true }) : '',
            r.roNo ? jumpBtn('Open RO', 'repair_order', { roNo: r.roNo, openDetail: true }) : '',
            r.roNo ? jumpBtn('Repair Billing', 'repair_billing', { roNo: r.roNo, openDetail: true }) : ''
        ].filter(Boolean).join('');

        const head = section('History Header', kvGrid([
            ['R/O No', r.roNo, { mono: true }],
            ['R/O Date', C.fmtDateTime(r.roDate)],
            ['Dealer', [r.dlrNo, r.dlrName].filter(Boolean).join(' · ')],
            ['Bill No', r.bilngNo],
            ['Bill Date', C.fmtDate(r.bilngDate || r.clseDate)],
            ['VIN', r.vinNo, { mono: true }],
            ['Reg. No', r.rgstnNo],
            ['Mileage', r.milg ? C.fmtNum(r.milg) + ' km' : '—'],
            ['Customer', [r.custNo, r.custName].filter(Boolean).join(' · ')],
            ['Visit Type', r.vstName || r.vstType],
            ['Work Type', C.codeLabel(C.WORK_TYPES, r.workType)],
            ['Status', C.codeLabel(C.RO_STATUSES, r.roStat)],
            ['Service Advisor', r.saEmpName || r.saEmpNo],
            ['Amounts', `Part ${C.fmtAmt(r.partAmt)} · Labor ${C.fmtAmt(r.labrAmt)} · Total ${C.fmtAmt(r.totAmt)}`, { full: true }],
            ['Special Message', r.spcMsgDsctn, { full: true }],
            ['Remarks', r.rmkrs || r.nonAccRemark, { full: true }]
        ]));

        const tabs = [
            {
                key: 'labor', label: 'Labor', count: (d.labor || []).length,
                html: adaptiveTable([
                    { key: 'labrOrgCode', label: 'Labor Code', render: x => esc(x.labrOrgCode || x.labrCode) },
                    { key: 'labrName', label: 'Description' }, { key: 'techName', label: 'Tech' },
                    { key: 'labrRate', label: 'Rate', align: 'right' }, { key: 'labrQty', label: 'Qty', align: 'right' },
                    { key: 'labrTotAmt', label: 'Labor Amt', align: 'right', render: x => esc(C.fmtAmt(x.labrTotAmt || x.labrAmt)) },
                    { key: 'ownerType', label: 'Owner' }, { key: 'sacCode', label: 'SAC' }
                ], d.labor || [], { emptyText: 'No labor records.' })
            },
            {
                key: 'parts', label: 'Part', count: (d.parts || []).length,
                html: adaptiveTable([
                    { key: 'partNo', label: 'Part No' }, { key: 'partDesc', label: 'Description' },
                    { key: 'partQty', label: 'Qty', align: 'right' },
                    { key: 'partListPrce', label: 'List Price', align: 'right', render: x => esc(C.fmtAmt(x.partListPrce)) },
                    { key: 'partAmt', label: 'Part Amt', align: 'right', render: x => esc(C.fmtAmt(x.partAmt)) },
                    { key: 'basPrc', label: 'Base Price', align: 'right', render: x => esc(C.fmtAmt(x.basPrc)) },
                    { key: 'hsnCode', label: 'HSN' }
                ], d.parts || [], { emptyText: 'No part records.' })
            },
            {
                key: 'dmnd', label: 'Cust. Demand', count: (d.demands || []).length,
                html: adaptiveTable([
                    { key: 'dmndGrpCode', label: 'Category', render: x => esc(C.codeLabel(C.ROAD_FLAGS, x.dmndGrpCode)) },
                    { key: 'dmndCode', label: 'Code' }, { key: 'dmndName', label: 'Description' }, { key: 'remark', label: 'Remark' }
                ], d.demands || [], { emptyText: 'No customer demands.' })
            },
            {
                key: 'dfed', label: 'Deferred Jobs', count: (d.deferredJobs || []).length,
                html: adaptiveTable([
                    { key: 'grpCode', label: 'Category' }, { key: 'defdCode', label: 'Code' },
                    { key: 'defdName', label: 'Description' }, { key: 'remark', label: 'Remark' }
                ], d.deferredJobs || [], { emptyText: 'No deferred jobs.' })
            }
        ];

        return {
            title: r.roNo || 'RO History Detail',
            subtitle: [r.dlrNo, r.vinNo, r.rgstnNo].filter(Boolean).join(' · '),
            badge: pill(C.codeLabel(C.RO_STATUSES, r.roStat), C.statusTone(r.roStat)),
            actions,
            bodyHtml: head + section('Labor / Part / Demand / Deferred', subTabsShell('roh', tabs, 'labor'))
        };
    }

    // ─── 4. WARRANTY CLAIM ────────────────────────────────────────────────────
    function renderWarrantyDetail(d) {
        const c = d.clmInfo || {};
        const actions = [
            c.vinNo ? jumpBtn('Vehicle Mgmt', 'vehicle_manage', { sVinNo: c.vinNo, openDetail: true }) : '',
            c.roNo ? jumpBtn('Open RO', 'repair_order', { roNo: c.roNo, openDetail: true }) : '',
            c.vinNo ? jumpBtn('RO History', 'repair_order_hist', { sVinNo: c.vinNo, autoSearch: true }) : '',
            c.aclNo ? jumpBtn('Open ACL', 'acl', { aclNo: c.aclNo, openDetail: true }) : '',
            c.clmNo && ['O', 'R'].includes(c.clmStat) ? actionBtn('Cancel Claim', 'ui.wtyCancel', { clmNo: c.clmNo, dlrNo: c.clmDlrNo }, 'danger') : '',
            c.clmNo && c.clmStat === 'O' ? actionBtn('Mark Not Eligible', 'ui.wtyNotEligible', { clmNo: c.clmNo, dlrNo: c.clmDlrNo }, 'danger') : ''
        ].filter(Boolean).join('');

        const amounts = `<div class="np-kpi-strip">
            <div class="np-kpi"><span>Part (+Tax)</span><b>${esc(C.fmtAmt(c.partAmt))}</b><small>${esc(C.fmtAmt(c.partTax))}</small></div>
            <div class="np-kpi"><span>Labor (+Tax)</span><b>${esc(C.fmtAmt(c.labrAmt))}</b><small>${esc(C.fmtAmt(c.labrTax))}</small></div>
            <div class="np-kpi"><span>Sublet (+Tax)</span><b>${esc(C.fmtAmt(c.subltAmt))}</b><small>${esc(C.fmtAmt(c.subltTax))}</small></div>
            <div class="np-kpi"><span>Total Tax</span><b>${esc(C.fmtAmt(c.totalTax))}</b></div>
            <div class="np-kpi accent"><span>Grand Total</span><b>${esc(C.fmtAmt(c.totalAmt))}</b></div>
        </div>`;

        const form = section('Warranty Claim Form Details', kvGrid([
            ['Claim No', c.clmNo, { mono: true }],
            ['Claim Date', C.fmtDate(c.clmDate)],
            ['Claim Type', C.codeLabel(C.CLAIM_TYPES, c.clmType)],
            ['Claim Status', C.codeLabel(C.CLAIM_STATUSES, c.clmStat)],
            ['Invoice No / Status', [c.invcNo, c.invcStatus].filter(Boolean).join(' · ')],
            ['Invoice Date', C.fmtDate(c.invcDate)],
            ['IRN No', c.irnNo, { mono: true, full: !!c.irnNo }],
            ['VIN', c.vinNo, { mono: true }],
            ['Model / Variant', [c.modelCode, c.vrntCode].filter(Boolean).join(' / ')],
            ['Engine No', c.engneNo, { mono: true }],
            ['R/O No', c.roNo, { mono: true }],
            ['R/O Open / Close', `${C.fmtDate(c.roDate)} → ${C.fmtDate(c.roClseDate)}`],
            ['Sale / Prod Date', `${C.fmtDate(c.saleDate)} / ${C.fmtDate(c.prodDate)}`],
            ['Rcv. Date', C.fmtDate(c.rcveDate)],
            ['Mileage', c.milg ? C.fmtNum(c.milg) + ' km' : '—'],
            ['PWA Approval No', c.pwaAprvlNo, { mono: true }],
            ['Causal Part / Qty', `${c.causePartNo || '—'} × ${c.causePartQty || '—'}`],
            ['Main Labor / Qty', `${c.mainLabrOrgCode || c.mainLabrCode || '—'} × ${c.mainLabrQty || '—'}`],
            ['Nature Code', [c.ntrCode, c.ntrCodeName].filter(Boolean).join(' — ')],
            ['Cause Code', [c.causeCode, c.causeCodeName].filter(Boolean).join(' — ')],
            ['Sublet Type', C.codeLabel(C.SUBLET_TYPES, c.subltCode)],
            ['Sub Claim / Scheme', [c.subClaimName, c.schmNo].filter(Boolean).join(' · ')],
            ['Category', C.codeLabel(C.USED_CAR_CATEGORIES, c.usedFlag)],
            ['Vendor Code', C.codeLabel(C.TRANSPORTERS, c.vndrNo)],
            ['Batch Code', c.batchNo],
            ['DTC Codes', [c.dtcCode1, c.dtcCode2, c.dtcCode3].filter(Boolean).join(', ')],
            ['Versions Count', d.versionHistoryCnt || '0'],
            ['Files (Attach/VIN/Odo)', [c.fileName, c.vinImgName, c.milgImgName].filter(Boolean).join(' | '), { full: true }],
            ['Previous R/O', [c.prvsRoNo, C.fmtDate(c.prvRoDt), c.prvRoMilg ? C.fmtNum(c.prvRoMilg) + ' km' : ''].filter(Boolean).join(' · '), { full: true }]
        ]));

        const remarks = section('Remarks & Diagnosis', kvGrid([
            ['Problem Desc', c.prblmRmrks, { full: true }],
            ['Customer Complaints', c.custComplaints, { full: true }],
            ['Tech. Diagnosis', c.techDiagnosis, { full: true }],
            ['Repair Description', c.repairDescription, { full: true }],
            ['Rejection Remarks', c.rejectRemarks || c.wclmRejecRmark, { full: true }],
            ['Not Eligible Reason', c.claimRejectRemarks, { full: true }]
        ]));

        const tabs = [
            {
                key: 'labor', label: 'Labor', count: (d.labor || []).length,
                html: adaptiveTable([
                    { key: 'labrOrgCode', label: 'Labor Code', render: x => esc(x.labrOrgCode || x.labrCode) },
                    { key: 'labrName', label: 'Description' },
                    { key: 'mainYn', label: 'Main' },
                    { key: 'labrQty', label: 'Qty', align: 'right' },
                    { key: 'labrAmt', label: 'Amt', align: 'right', render: x => esc(C.fmtAmt(x.labrAmt)) },
                    { key: 'labrTaxAmt', label: 'Tax', align: 'right', render: x => esc(C.fmtAmt(x.labrTaxAmt)) },
                    { key: 'labrTotAmt', label: 'Total', align: 'right', render: x => esc(C.fmtAmt(x.labrTotAmt)) },
                    { key: 'sacCode', label: 'SAC' }
                ], d.labor || [], { emptyText: 'No claim labor.' })
            },
            {
                key: 'parts', label: 'Parts', count: (d.parts || []).length,
                html: adaptiveTable([
                    { key: 'partNo', label: 'Part No' }, { key: 'partDesc', label: 'Description' },
                    { key: 'causeYn', label: 'Causal' },
                    { key: 'partQty', label: 'Qty', align: 'right' },
                    { key: 'partAmt', label: 'Amt', align: 'right', render: x => esc(C.fmtAmt(x.partAmt)) },
                    { key: 'partTaxAmt', label: 'Tax', align: 'right', render: x => esc(C.fmtAmt(x.partTaxAmt)) },
                    { key: 'partTotAmt', label: 'Total', align: 'right', render: x => esc(C.fmtAmt(x.partTotAmt)) },
                    { key: 'hsnCode', label: 'HSN' }
                ], d.parts || [], { emptyText: 'No claim parts.' })
            },
            {
                key: 'irn', label: 'IRN Detail', count: (d.irnDetail || []).length,
                html: adaptiveTable([
                    { key: 'irnDmsSubTranScreen', label: 'Screen' }, { key: 'irnDmsSubIncidentno', label: 'Incident' },
                    { key: 'irnTrantype', label: 'Type' }, { key: 'irnIrnNo', label: 'IRN No' },
                    { key: 'irnDate', label: 'Date', render: x => esc(C.fmtDateTime(x.irnDate)) }
                ], d.irnDetail || [], { emptyText: 'No IRN details.' })
            }
        ];

        return {
            title: c.clmNo || c.roNo || 'Warranty Claim',
            subtitle: [c.vinNo, c.roNo, C.codeLabel(C.CLAIM_TYPES, c.clmType)].filter(Boolean).join(' · '),
            badge: pill(C.codeLabel(C.CLAIM_STATUSES, c.clmStat), C.statusTone(c.clmStat)),
            actions,
            bodyHtml: amounts + form + remarks + section('Claim Lines & IRN', subTabsShell('wty', tabs, 'labor'))
        };
    }

    // ─── 5. FREIGHT CLAIM ─────────────────────────────────────────────────────
    function renderFreightDetail(d) {
        const f = d.frghtInfo || {};
        const actions = [
            actionBtn('Edit Freight Claim', 'ui.freightEdit', { frghtInfo: f }, 'primary'),
            f.frghtClmNo && f.frghtClmStat === 'O' ? actionBtn('Cancel Claim', 'ui.freightCancel', { frghtClmNo: f.frghtClmNo }, 'danger') : ''
        ].filter(Boolean).join('');

        const amounts = `<div class="np-kpi-strip">
            <div class="np-kpi"><span>Claimed Amt</span><b>${esc(C.fmtAmt(f.frghtAmt))}</b></div>
            <div class="np-kpi"><span>Tax (${esc(f.taxRate || '18')}%)</span><b>${esc(C.fmtAmt(f.taxAmt))}</b></div>
            <div class="np-kpi"><span>SGST / CGST / IGST</span><b>${esc(C.fmtAmt(f.sgstTaxAmt))} / ${esc(C.fmtAmt(f.cgstTaxAmt))} / ${esc(C.fmtAmt(f.igstTaxAmt))}</b></div>
            <div class="np-kpi accent"><span>Approved Amt</span><b>${esc(C.fmtAmt(f.frghtAprvlAmt))}</b></div>
        </div>`;

        const form = section('Freight Claim Detail', kvGrid([
            ['Freight Claim No', f.frghtClmNo, { mono: true }],
            ['Claim Date', C.fmtDate(f.frghtDate)],
            ['Claim Status', C.codeLabel(C.CLAIM_STATUSES, f.frghtClmStat)],
            ['Freight Month', f.frghtMonth],
            ['Invoice No', f.invNo, { mono: true }],
            ['Invoice Date', C.fmtDate(f.invDate)],
            ['Transporter', C.codeLabel(C.TRANSPORTERS, f.trntrNo)],
            ['Send To', C.codeLabel(C.SEND_TO_LIST, f.sendToCode)],
            ['Consignment No', f.cnsmtNo, { mono: true }],
            ['Consignment Date', C.fmtDate(f.cnsmtDate)],
            ['No. of Packages', f.pcgkCnt],
            ['By Hand', f.byHandYn],
            ['SAC Code', f.sacCode || '996812'],
            ['Send To GSTN', f.sendToGstn],
            ['IRN No', f.irnNo, { mono: true, full: !!f.irnNo }],
            ['Attached File', f.fileDocName],
            ['Remarks', f.rmrks, { full: true }]
        ]));

        const parts = section('Pending / Dispatched Claim Parts', adaptiveTable([
            { key: 'clmNo', label: 'Claim No', render: r => `<button type="button" class="np-link-chip" data-jump-screen="warranty_claim" data-jump-payload='${esc(JSON.stringify({ clmNo: r.clmNo, openDetail: true }))}'>${esc(r.clmNo)}</button>` },
            { key: 'clmDate', label: 'Claim Date', render: r => esc(C.fmtDate(r.clmDate)) },
            { key: 'partNo', label: 'Part No' },
            { key: 'partDesc', label: 'Part Name' }
        ], d.parts || [], { emptyText: 'No parts attached to this freight claim.' }), { count: (d.parts || []).length });

        const irn = section('IRN Detail', adaptiveTable([
            { key: 'irnDmsSubTranScreen', label: 'Screen' }, { key: 'irnDmsSubIncidentno', label: 'Incident' },
            { key: 'irnTrantype', label: 'Type' }, { key: 'irnIrnNo', label: 'IRN No' },
            { key: 'irnDate', label: 'Date', render: x => esc(C.fmtDateTime(x.irnDate)) }
        ], d.irnDetail || [], { emptyText: 'No IRN details.' }), { count: (d.irnDetail || []).length, open: (d.irnDetail || []).length > 0 });

        return {
            title: f.frghtClmNo || 'Freight Claim',
            subtitle: [f.invNo, C.codeLabel(C.TRANSPORTERS, f.trntrNo), f.cnsmtNo].filter(Boolean).join(' · '),
            badge: pill(C.codeLabel(C.CLAIM_STATUSES, f.frghtClmStat), C.statusTone(f.frghtClmStat)),
            actions,
            bodyHtml: amounts + form + parts + irn
        };
    }

    // ─── 6. PWA REQUEST ───────────────────────────────────────────────────────
    function renderPwaDetail(d) {
        const p = d.pwaInfo || {};
        const pwaTypes = [p.pwaType1, p.pwaType2, p.pwaType3, p.pwaType4, p.pwaType5, p.pwaType6]
            .filter(Boolean).map(t => C.codeLabel(C.PWA_TYPES, t)).join(', ');

        const actions = [
            p.vinNo ? jumpBtn('Vehicle Mgmt', 'vehicle_manage', { sVinNo: p.vinNo, openDetail: true }) : '',
            p.roNo ? jumpBtn('Open RO', 'repair_order', { roNo: p.roNo, openDetail: true }) : '',
            p.pwaRqstNo && p.pwaStat === 'O' ? actionBtn('Cancel PWA', 'ui.pwaCancel', { pwaRqstNo: p.pwaRqstNo }, 'danger') : ''
        ].filter(Boolean).join('');

        const costRows = [
            { item: 'Part', dlr: C.fmtAmt(p.dlrRqstPartAmt), clm: C.fmtAmt(p.rqstPartAmt), ded: (p.ddtnPartPrcnt ?? '—') + '%', ref: C.fmtAmt(p.aprvlPartAmt) },
            { item: 'Labor', dlr: C.fmtAmt(p.dlrRqstLabrAmt), clm: C.fmtAmt(p.rqstLabrAmt), ded: (p.ddtnLabrPrcnt ?? '—') + '%', ref: C.fmtAmt(p.aprvlLabrAmt) },
            { item: 'Sublet', dlr: C.fmtAmt(p.dlrRqstSubltAmt), clm: C.fmtAmt(p.rqstSubltAmt), ded: (p.ddtnSubltPrcnt ?? '—') + '%', ref: C.fmtAmt(p.aprvlSubltAmt) },
            { item: 'Total', dlr: C.fmtAmt(p.dlrRqstTotAmt), clm: C.fmtAmt(p.rqstTotAmt), ded: (p.ddtnTotPrcnt ?? '—') + '%', ref: C.fmtAmt(p.aprvlTotAmt) }
        ];

        const costHtml = adaptiveTable([
            { key: 'item', label: 'Cost Head', render: x => `<b>${esc(x.item)}</b>` },
            { key: 'dlr', label: 'Dealer Amt', align: 'right' },
            { key: 'clm', label: 'Claimed (Inc. Tax)', align: 'right' },
            { key: 'ded', label: 'Deduction %', align: 'right' },
            { key: 'ref', label: 'Ref / Approved', align: 'right' }
        ], costRows, {});

        const detail = section('PWA Request Details', kvGrid([
            ['PWA No', p.pwaRqstNo, { mono: true }],
            ['PWA Date', C.fmtDate(p.pwaDate)],
            ['PWA Status', C.codeLabel(C.PWA_STATUSES, p.pwaStat)],
            ['Approval No', p.pwaAprvlNo, { mono: true }],
            ['Approval Date', C.fmtDate(p.pwaAprvlDate)],
            ['Approver / Send To', p.pwaAprvlName || p.aprvlHmiEmpNo],
            ['VIN', p.vinNo, { mono: true }],
            ['Reg. No', p.rgstnNo],
            ['Model', p.modelCode],
            ['Inspected Date', C.fmtDate(p.ispctDate)],
            ['Submission Date', C.fmtDate(p.submtDate)],
            ['Sale Date', C.fmtDate(p.saleDate)],
            ['R/O No', p.roNo, { mono: true }],
            ['R/O Date', C.fmtDate(p.roDate)],
            ['Mileage / Last', `${C.fmtNum(p.milg)} / ${C.fmtNum(p.lastMilg)}`],
            ['Causal Part', [p.causePartNo, p.causePartName].filter(Boolean).join(' — ')],
            ['Customer', [p.custNo, p.custName].filter(Boolean).join(' · ')],
            ['Service Advisor', p.saEmpName || p.saEmpNo],
            ['Category / Sub-Cat', [C.codeLabel(C.USED_CAR_CATEGORIES, p.usedCarYn1), C.codeLabel(C.USED_CAR_CATEGORIES, p.usedCarYn)].filter(Boolean).join(' / ')],
            ['Total Op of VIN / Tax%', `${p.vinDiff || '—'} / ${p.taxPrcnt || '—'}%`],
            ['Repeat Part Count', p.repeatPartCnt],
            ['PWA Types', pwaTypes || '—', { full: true }],
            ['Previous R/O', [p.prvRoNo, C.fmtDate(p.prvRoDate), p.prvMilg ? C.fmtNum(p.prvMilg) + ' km' : ''].filter(Boolean).join(' · '), { full: true }],
            ['Attached File', p.fileDocName, { full: true }]
        ]));

        const remarks = section('Remarks & Approval Chain', kvGrid([
            ['Condition', p.condDsctn, { full: true }],
            ['Cause', p.causeDsctn, { full: true }],
            ['Pre. Svc History', p.prvsSvcHstrDsctn, { full: true }],
            ['Dealer Remarks', p.dlrRmrks, { full: true }],
            ['TPSM / UPSM Comments', p.apsmRemark, { full: true }],
            ['HO Warranty Comments', p.hosRemark, { full: true }],
            ['RPSH Comments', p.rpsmRemark, { full: true }],
            ['ZPSH Comments', p.hodRemark, { full: true }],
            ['Vertical Head (Field Svc)', p.fghRemark, { full: true }]
        ]));

        const npn = (p.npnFailPartNo || p.npnRepPartNo || p.npnMfgCode || p.npnRejctRpt) ? section('NPN Causal Part Additional Info', kvGrid([
            ['Failed Make', p.npnFailPartNo], ['Replaced Make', p.npnRepPartNo],
            ['Qty', p.npnQty], ['Failed Battery MFG Code', p.npnMfgCode],
            ['Rejection Report', p.npnRejctRpt, { full: true }]
        ])) : '';

        return {
            title: p.pwaRqstNo || 'PWA Request',
            subtitle: [p.vinNo, p.roNo, p.pwaAprvlNo].filter(Boolean).join(' · '),
            badge: pill(C.codeLabel(C.PWA_STATUSES, p.pwaStat), C.statusTone(p.pwaStat)),
            actions,
            bodyHtml: section('PWA Type & Cost Breakdown', costHtml) + detail + remarks + npn
        };
    }

    // ─── 7. ACL (APPLICATION OF CLAIM LIST) ───────────────────────────────────
    function renderAclDetail(d) {
        const a = d.aclInfo || {};
        const actions = [
            a.aclNo && a.aclStat === 'O' ? actionBtn('Submit ACL', 'ui.aclSubmit', { aclNo: a.aclNo }, 'primary') : '',
            a.aclNo && a.aclStat === 'S' ? actionBtn('Submit Cancel', 'ui.aclSubmitCancel', { aclNo: a.aclNo }, 'danger') : '',
            a.aclNo && a.aclStat === 'O' ? actionBtn('Delete ACL', 'ui.aclDelete', { aclNo: a.aclNo }, 'danger') : ''
        ].filter(Boolean).join('');

        const head = section('ACL Detail', kvGrid([
            ['ACL No', a.aclNo, { mono: true }],
            ['ACL Date', C.fmtDate(a.aclDate)],
            ['Status', C.codeLabel(C.ACL_STATUSES, a.aclStat)],
            ['Submission Date', C.fmtDate(a.rqstDate)],
            ['No. of Selected Claims', a.rqstClmCnt ?? (d.claims ? d.claims.length : '—')],
            ['Submission Amount', C.fmtAmt(a.rqstClmAmt)],
            ['Used Flag', a.usedFlag],
            ['Remark', a.rmrks, { full: true }]
        ]));

        const list = section('Linked / Pending Claim Details', adaptiveTable([
            { key: 'clmNo', label: 'Claim No', render: r => `<button type="button" class="np-link-chip" data-jump-screen="warranty_claim" data-jump-payload='${esc(JSON.stringify({ clmNo: r.clmNo, openDetail: true }))}'>${esc(r.clmNo)}</button>` },
            { key: 'clmType', label: 'Type', render: r => esc(C.codeLabel(C.CLAIM_TYPES, r.clmType)) },
            { key: 'clmDate', label: 'Claim Date', render: r => esc(C.fmtDate(r.clmDate)) },
            { key: 'clmAmt', label: 'Claim Amt', align: 'right', render: r => esc(C.fmtAmt(r.clmAmt)) },
            { key: 'invcNo', label: 'Invoice No' },
            { key: 'invcDate', label: 'Invoice Date', render: r => esc(C.fmtDate(r.invcDate)) }
        ], d.claims || [], { emptyText: 'No linked claims in this ACL.' }), { count: (d.claims || []).length });

        return {
            title: a.aclNo || 'ACL Detail',
            subtitle: [C.fmtDate(a.aclDate), C.fmtAmt(a.rqstClmAmt)].filter(Boolean).join(' · '),
            badge: pill(C.codeLabel(C.ACL_STATUSES, a.aclStat), C.statusTone(a.aclStat)),
            actions,
            bodyHtml: head + list
        };
    }

    // ─── 8. REPAIR BILLING ────────────────────────────────────────────────────
    function renderBillingDetail(d) {
        const b = d.detail || {};
        const actions = [
            b.vinNo ? jumpBtn('Vehicle Mgmt', 'vehicle_manage', { sVinNo: b.vinNo, openDetail: true }) : '',
            b.roNo ? jumpBtn('Open RO', 'repair_order', { roNo: b.roNo, openDetail: true }) : '',
            b.vinNo ? jumpBtn('RO History', 'repair_order_hist', { sVinNo: b.vinNo, autoSearch: true }) : ''
        ].filter(Boolean).join('');

        const amounts = `<div class="np-kpi-strip">
            <div class="np-kpi"><span>Part Total</span><b>${esc(C.fmtAmt(b.billPartTotAmt))}</b></div>
            <div class="np-kpi"><span>Labor Total</span><b>${esc(C.fmtAmt(b.billLabrTotAmt))}</b></div>
            <div class="np-kpi"><span>Other / Round Off</span><b>${esc(C.fmtAmt(b.billOthrAmt))}</b><small>Rnd ${esc(b.rndOffAmt ?? b.billRndOffAmt ?? '0')}</small></div>
            <div class="np-kpi"><span>Discounts (Cpn/AMC)</span><b>${esc(C.fmtAmt((parseFloat(b.dscntAmt||0)+parseFloat(b.coupnAmt||0)+parseFloat(b.amcAmt||0))))}</b></div>
            <div class="np-kpi accent"><span>Bill Total</span><b>${esc(C.fmtAmt(b.billTotalAmt))}</b><small>Rcvd ${esc(C.fmtAmt(b.rcvdAmt))}</small></div>
        </div>`;

        const summary = section('Billing Summary (Amt Inc Tax)', kvGrid([
            ['Bill No', b.bilngNo, { mono: true }],
            ['Bill Date', C.fmtDateTime(b.billDate)],
            ['Bill Type', C.codeLabel(C.PMNT_TYPES, b.pmntType)],
            ['Bill Status', b.statNm || C.codeLabel(C.BILL_STATUSES, b.stat)],
            ['Original Bill Total', C.fmtAmt(b.billOrgTotalAmt)],
            ['RO Total Amt', C.fmtAmt(b.roTotalAmt)],
            ['Discount Amt', C.fmtAmt(b.dscntAmt ?? b.billDscntAmt)],
            ['Coupon (Part/Lbr/Tot)', `${C.fmtAmt(b.coupnPartAmt)} / ${C.fmtAmt(b.coupnLbrAmt)} / ${C.fmtAmt(b.coupnAmt)}`],
            ['AMC (Part/Lbr/Tot)', `${C.fmtAmt(b.amcPartAmt)} / ${C.fmtAmt(b.amcLbrAmt)} / ${C.fmtAmt(b.amcAmt)}`],
            ['TCS Tax', C.fmtAmt(b.tcsTax)],
            ['Cust. / Ins. TCS', `${C.fmtAmt(b.custPartTcs)} / ${C.fmtAmt(b.insuPartTcs)}`],
            ['Cust. / Ins. Liability', `${C.fmtAmt(b.custLiblty)} / ${C.fmtAmt(b.insLiblty)}`],
            ['Salvage / Ins Prem', `${C.fmtAmt(b.salvageAmt)} / ${C.fmtAmt(b.insPrem)}`],
            ['Cust. Self Repair', C.fmtAmt(b.custSelfRepairAmt)]
        ]));

        const roDetails = section('Repair Order, Gate Pass & IRN Info', kvGrid([
            ['R/O No', b.roNo, { mono: true }],
            ['R/O Date / Close', `${C.fmtDate(b.roDate || b.roOpenDate)} → ${C.fmtDate(b.roClseDate)}`],
            ['VIN', b.vinNo, { mono: true }],
            ['Reg. No', b.regNo],
            ['Model', b.modelCode],
            ['Work Type', b.workTypeNm || C.codeLabel(C.WORK_TYPES, b.workType)],
            ['Exit Mileage', b.exitMilg || b.milg ? C.fmtNum(b.exitMilg || b.milg) + ' km' : '—'],
            ['Customer', [b.custNo, b.custFullName].filter(Boolean).join(' · ')],
            ['Phone / Email', [b.custPhoneNo, b.email].filter(Boolean).join(' · ')],
            ['Cust. GST / Ins. GST', `${b.custGstNo || '—'} / ${b.insuGstNo || '—'}`],
            ['AR Payment Type', C.codeLabel(C.AR_PAYMENT_TYPES, b.arPaymntType)],
            ['TCS Consent', C.codeLabel(C.CONSENT_TYPES, b.consentType)],
            ['Ins. Com. / Claim No', [b.insCom, b.insClaimNo].filter(Boolean).join(' · ')],
            ['State / City', [b.stcdNm, b.cityNm].filter(Boolean).join(' / ')],
            ['Gate Pass No / Date', [b.gatpsNo, C.fmtDateTime(b.gatpsDtime || b.gatpsDate)].filter(Boolean).join(' · ')],
            ['Rep. / Delivered To', [b.drvrCustName, b.dlvryCustName].filter(Boolean).join(' → ')],
            ['Issued / Auth By', [b.issEmpNo, b.athrtEmpNo].filter(Boolean).join(' / ')],
            ['IRN Cust Part / Labr', [b.irnNoP, b.irnNoL].filter(Boolean).join(' | '), { full: !!(b.irnNoP || b.irnNoL), mono: true }],
            ['IRN Ins Part / Labr', [b.irnNoIp, b.irnNoIl].filter(Boolean).join(' | '), { full: !!(b.irnNoIp || b.irnNoIl), mono: true }],
            ['IRN HMI Part / Labr', [b.irnNoHcp, b.irnNoHcl].filter(Boolean).join(' | '), { full: !!(b.irnNoHcp || b.irnNoHcl), mono: true }],
            ['Remark / File', [b.remark, b.fileDocName2].filter(Boolean).join(' · '), { full: true }]
        ]));

        const tabs = [
            {
                key: 'labor', label: 'Labor', count: (d.labor || []).length,
                html: adaptiveTable([
                    { key: 'labrCode', label: 'Code' }, { key: 'labrDsctn', label: 'Description' },
                    { key: 'issTypeCode', label: 'Issue', render: x => esc(C.codeLabel(C.ISSUE_TYPES, x.issTypeCode)) },
                    { key: 'labrQty', label: 'Qty', align: 'right' },
                    { key: 'labrFlatAmt', label: 'Flat', align: 'right', render: x => esc(C.fmtAmt(x.labrFlatAmt)) },
                    { key: 'dscntAmt', label: 'Disc', align: 'right', render: x => esc(C.fmtAmt(x.dscntAmt)) },
                    { key: 'custContAmt', label: 'Cust', align: 'right', render: x => esc(C.fmtAmt(x.custContAmt)) },
                    { key: 'insContAmt', label: 'Ins', align: 'right', render: x => esc(C.fmtAmt(x.insContAmt)) },
                    { key: 'hmiContAmt', label: 'HMI', align: 'right', render: x => esc(C.fmtAmt(x.hmiContAmt)) },
                    { key: 'labrTax', label: 'Tax', align: 'right', render: x => esc(C.fmtAmt(x.labrTax)) },
                    { key: 'labrBillTotAmt', label: 'Total', align: 'right', render: x => esc(C.fmtAmt(x.labrBillTotAmt || x.labrAmt)) }
                ], d.labor || [], { emptyText: 'No billing labor lines.' })
            },
            {
                key: 'parts', label: 'Part', count: (d.parts || []).length,
                html: adaptiveTable([
                    { key: 'partNo', label: 'Part No' }, { key: 'partDesc', label: 'Description' },
                    { key: 'issTypeCode', label: 'Issue', render: x => esc(C.codeLabel(C.ISSUE_TYPES, x.issTypeCode)) },
                    { key: 'partQty', label: 'Qty', align: 'right' },
                    { key: 'partListPrce', label: 'Price', align: 'right', render: x => esc(C.fmtAmt(x.partListPrce)) },
                    { key: 'dscntAmt', label: 'Disc', align: 'right', render: x => esc(C.fmtAmt(x.dscntAmt)) },
                    { key: 'custContAmt', label: 'Cust', align: 'right', render: x => esc(C.fmtAmt(x.custContAmt)) },
                    { key: 'insContAmt', label: 'Ins', align: 'right', render: x => esc(C.fmtAmt(x.insContAmt)) },
                    { key: 'hmiContAmt', label: 'HMI', align: 'right', render: x => esc(C.fmtAmt(x.hmiContAmt)) },
                    { key: 'taxPer', label: 'Tax%', align: 'right' },
                    { key: 'partBillTotAmt', label: 'Total', align: 'right', render: x => esc(C.fmtAmt(x.partBillTotAmt || x.partAmt)) }
                ], d.parts || [], { emptyText: 'No billing part lines.' })
            },
            {
                key: 'coupon', label: 'Coupon', count: (d.coupons || []).length,
                html: adaptiveTable([
                    { key: 'couponNo', label: 'Coupon No', render: x => esc(x.couponNo || x.couponCode) },
                    { key: 'couponAmt', label: 'Amt', align: 'right', render: x => esc(C.fmtAmt(x.couponAmt)) },
                    { key: 'validFromDate', label: 'From', render: x => esc(C.fmtDate(x.validFromDate)) },
                    { key: 'validToDate', label: 'Till', render: x => esc(C.fmtDate(x.validToDate)) },
                    { key: 'refVin', label: 'Ref VIN' }
                ], d.coupons || [], { emptyText: 'No referral coupons.' })
            },
            {
                key: 'mmp', label: 'MMP Coupon', count: (d.mmpCoupons || []).length,
                html: adaptiveTable([
                    { key: 'subType', label: 'Offer Labor' },
                    { key: 'discountPercentage', label: 'Discount %', align: 'right' },
                    { key: 'couponType', label: 'Coupon Type' }
                ], d.mmpCoupons || [], { emptyText: 'No MMP coupons.' })
            },
            {
                key: 'irn', label: 'IRN Detail', count: (d.irnDetail || []).length,
                html: adaptiveTable([
                    { key: 'irnDmsSubTranScreen', label: 'Screen' }, { key: 'irnDmsSubIncidentno', label: 'Incident' },
                    { key: 'irnTrantype', label: 'Type' }, { key: 'irnIrnNo', label: 'IRN No' },
                    { key: 'irnDate', label: 'Date', render: x => esc(C.fmtDateTime(x.irnDate)) }
                ], d.irnDetail || [], { emptyText: 'No IRN details.' })
            },
            {
                key: 'err', label: 'Errors', count: (d.errors || []).length,
                html: adaptiveTable([
                    { key: 'errDmsSubTranScreen', label: 'Screen' }, { key: 'errTrantype', label: 'Type' },
                    { key: 'errLogdate', label: 'Date', render: x => esc(C.fmtDateTime(x.errLogdate)) },
                    { key: 'errErrMsg', label: 'Error Message' }
                ], d.errors || [], { emptyText: 'No billing errors.' })
            }
        ];

        return {
            title: b.bilngNo || b.roNo || 'Repair Billing',
            subtitle: [b.roNo, b.regNo, b.custFullName].filter(Boolean).join(' · '),
            badge: pill(b.statNm || C.codeLabel(C.BILL_STATUSES, b.stat), C.statusTone(b.stat)),
            actions,
            bodyHtml: amounts + summary + roDetails + section('Labor / Part / Coupons / IRN / Errors', subTabsShell('bill', tabs, 'labor'))
        };
    }

    // ─── SCREEN DEFINITIONS REGISTRY (ALL 8 SCREENS) ──────────────────────────
    const SCREEN_DEFS = [
        {
            key: 'vehicle_manage',
            label: 'Vehicle Mgmt',
            short: 'Vehicle',
            action: 'vehicle.search',
            detailAction: 'vehicle.detail',
            defaultFilters: () => ({ sMakerType: 'H', sSaleStrtDate: '', sSaleFnshDate: '', sVinNo: '', sRgstnNo: '', sCustName: '', sSaleDlrNo: '' }),
            filters: [
                { name: 'sMakerType', label: 'Maker Type', type: 'select', options: C.MAKER_TYPES, allLabel: 'All' },
                { name: 'sVinNo', label: 'VIN', type: 'text', placeholder: 'Full or last 6+ chars', upper: true },
                { name: 'sRgstnNo', label: 'Reg. No', type: 'text', placeholder: 'e.g. DL01AB1234', upper: true },
                { name: 'sCustName', label: 'Customer Name', type: 'text', placeholder: 'Customer name' },
                { name: 'sSaleDlrNo', label: 'Sale Dealer', type: 'text', placeholder: 'Dealer code', upper: true },
                { name: 'sSaleStrtDate', label: 'Sale From', type: 'date' },
                { name: 'sSaleFnshDate', label: 'Sale To', type: 'date' }
            ],
            columns: [
                { key: 'vinNo', label: 'VIN', render: r => `<b>${esc(r.vinNo)}</b>` },
                { key: 'rgstnNo', label: 'Reg. No' },
                { key: 'custName', label: 'Customer' },
                { key: 'modelCode', label: 'Model' },
                { key: 'saleDate', label: 'Sale Date', render: r => esc(C.fmtDate(r.saleDate)) },
                { key: 'saleDlrName', label: 'Sale Dealer' },
                { key: 'bluelinkFlag', label: 'Bluelink', render: r => r.bluelinkFlag === 'Y' ? pill('Bluelink', 'info') : '—' }
            ],
            cardBadgeIdx: 6,
            detailPayload: r => ({ vinNo: r.vinNo }),
            renderDetail: renderVehicleDetail
        },
        {
            key: 'repair_order',
            label: 'Repair Order',
            short: 'RO',
            action: 'ro.list',
            detailAction: 'ro.detail',
            defaultFilters: () => ({ sRoStrtDate: C.todayIso(-7), sRoFnshDate: C.todayIso(0), sRoStat: '', sWorkType: '', sModelCode: '', sUsedCarYn: '', sRoNo: '', sRgstnNo: '', sVinNo: '', sSaEmpNo: '', mobileSer: '', isNightService: '', vhclUseType: '' }),
            filters: [
                { name: 'sRoStrtDate', label: 'R/O From*', type: 'date' },
                { name: 'sRoFnshDate', label: 'R/O To*', type: 'date' },
                { name: 'sRoNo', label: 'R/O No', type: 'text', placeholder: 'e.g. R2026...', upper: true },
                { name: 'sRgstnNo', label: 'Reg. No', type: 'text', placeholder: 'Registration', upper: true },
                { name: 'sVinNo', label: 'VIN', type: 'text', placeholder: 'VIN', upper: true },
                { name: 'sRoStat', label: 'Status', type: 'select', options: C.RO_STATUSES },
                { name: 'sWorkType', label: 'Work Type', type: 'select', options: C.WORK_TYPES },
                { name: 'sModelCode', label: 'Model', type: 'select', options: C.MODELS },
                { name: 'sUsedCarYn', label: 'UC Category', type: 'select', options: C.USED_CAR_CATEGORIES },
                { name: 'mobileSer', label: 'Mobile Svc', type: 'select', options: C.MOBILE_SER_LIST },
                { name: 'vhclUseType', label: 'Vehicle Type', type: 'select', options: C.VIN_TYPES }
            ],
            columns: [
                { key: 'roNo', label: 'R/O No', render: r => `<b>${esc(r.roNo)}</b>` },
                { key: 'roDate', label: 'R/O Date', render: r => esc(C.fmtDate(r.roDate)) },
                { key: 'rgstnNo', label: 'Reg. No' },
                { key: 'vinNo', label: 'VIN' },
                { key: 'workType', label: 'Work Type', render: r => esc(C.codeLabel(C.WORK_TYPES, r.workType)) },
                { key: 'saEmpName', label: 'Svc Adv.' },
                { key: 'milg', label: 'Mileage', align: 'right', render: r => esc(C.fmtNum(r.milg)) },
                { key: 'totAmt', label: 'Total', align: 'right', render: r => esc(C.fmtAmt(r.totAmt)) },
                { key: 'roStat', label: 'Status', render: r => pill(C.codeLabel(C.RO_STATUSES, r.roStat), C.statusTone(r.roStat)) }
            ],
            cardBadgeIdx: 8,
            detailPayload: r => ({ roNo: r.roNo, vinNo: r.vinNo, dlrNo: r.dlrNo }),
            renderDetail: renderRoDetail
        },
        {
            key: 'repair_order_hist',
            label: 'RO History',
            short: 'RO Hist',
            action: 'roHist.list',
            detailAction: 'roHist.detail',
            defaultFilters: () => ({ sVinNo: '', sRgstnNo: '', sCustNo: '', sOurDlrYn: 'N', sLastVistYn: 'N', sRfRoYn: 'N' }),
            filters: [
                { name: 'sVinNo', label: 'VIN No.', type: 'text', placeholder: 'Enter VIN', upper: true },
                { name: 'sRgstnNo', label: 'Reg. No', type: 'text', placeholder: 'Registration', upper: true },
                { name: 'sCustNo', label: 'Customer No', type: 'text', placeholder: 'Customer code' },
                { name: 'sOurDlrYn', label: 'Our Dealer Only', type: 'check' },
                { name: 'sLastVistYn', label: 'Last 5 Visits', type: 'check' },
                { name: 'sRfRoYn', label: 'Refurbishment RO', type: 'check' }
            ],
            columns: [
                { key: 'roNo', label: 'R/O No', render: r => `<b>${esc(r.roNo)}</b>` },
                { key: 'roDate', label: 'R/O Date', render: r => esc(C.fmtDate(r.roDate)) },
                { key: 'dlrNo', label: 'Dealer', render: r => esc([r.dlrNo, r.dlrName].filter(Boolean).join(' ')) },
                { key: 'hstType', label: 'Type' },
                { key: 'rgstnNo', label: 'Reg. No' },
                { key: 'vinNo', label: 'VIN' },
                { key: 'milg', label: 'Mileage', align: 'right', render: r => esc(C.fmtNum(r.milg)) },
                { key: 'custName', label: 'Customer' },
                { key: 'totAmt', label: 'Billable Amt', align: 'right', render: r => esc(C.fmtAmt(r.totAmt)) }
            ],
            cardBadgeIdx: 3,
            detailPayload: r => ({ roNo: r.roNo, dlrNo: r.dlrNo, vinNo: r.vinNo, hstType: r.hstType }),
            renderDetail: renderRoHistDetail
        },
        {
            key: 'warranty_claim',
            label: 'Warranty Claim',
            short: 'Warranty',
            listModes: [
                { key: 'status', label: 'Claim Status', action: 'wty.list' },
                { key: 'ytp', label: 'Claim YTP', action: 'wty.ytpList' },
                { key: 'not_eligible', label: 'Not Eligible', action: 'wty.notEligibleList' }
            ],
            action: 'wty.list',
            detailAction: 'wty.detail',
            defaultFilters: () => ({ sClaimFromDate: C.todayIso(-30), sClaimToDate: C.todayIso(0), sRoFromDate: C.todayIso(-30), sRoToDate: C.todayIso(0), sClmStat: '', sClmType: '', sClmUsedFlag: '', sClmNo: '', sClmRoNo: '', sClmVinNo: '', sRoNo: '', sRoVinNo: '', sRoClmType: '', sRoUsedFlag: '' }),
            filters: [
                { name: 'sClaimFromDate', label: 'From Date*', type: 'date' },
                { name: 'sClaimToDate', label: 'To Date*', type: 'date' },
                { name: 'sClmStat', label: 'Status', type: 'select', options: C.CLAIM_STATUSES },
                { name: 'sClmType', label: 'Claim Type', type: 'select', options: C.CLAIM_TYPES },
                { name: 'sClmUsedFlag', label: 'Category', type: 'select', options: C.USED_CAR_CATEGORIES },
                { name: 'sClmNo', label: 'Claim No', type: 'text', placeholder: 'Claim No', upper: true },
                { name: 'sClmRoNo', label: 'R/O No', type: 'text', placeholder: 'R/O No', upper: true },
                { name: 'sClmVinNo', label: 'VIN', type: 'text', placeholder: 'VIN', upper: true }
            ],
            columns: [
                { key: 'clmNo', label: 'Claim No', render: r => `<b>${esc(r.clmNo || r.roNo)}</b>` },
                { key: 'clmDate', label: 'Date', render: r => esc(C.fmtDate(r.clmDate || r.roDate)) },
                { key: 'clmType', label: 'Type', render: r => esc(C.codeLabel(C.CLAIM_TYPES, r.clmType || r.clmTypeCode)) },
                { key: 'vinNo', label: 'VIN' },
                { key: 'roNo', label: 'R/O No' },
                { key: 'aclNo', label: 'ACL No' },
                { key: 'total', label: 'Est. Amt', align: 'right', render: r => esc(C.fmtAmt((parseFloat(r.labrAmt||0)+parseFloat(r.partAmt||0)+parseFloat(r.subltAmt||0)) || '')) },
                { key: 'clmStat', label: 'Status', render: r => pill(C.codeLabel(C.CLAIM_STATUSES, r.clmStat || r.roStat), C.statusTone(r.clmStat || r.roStat)) }
            ],
            cardBadgeIdx: 7,
            detailPayload: r => r.clmNo ? { clmNo: r.clmNo, clmDlrNo: r.clmDlrNo, roNo: r.roNo } : { roNo: r.roNo, clmType: r.clmTypeCode },
            renderDetail: renderWarrantyDetail
        },
        {
            key: 'freight_claim',
            label: 'Freight Claim',
            short: 'Freight',
            action: 'freight.list',
            detailAction: 'freight.detail',
            defaultFilters: () => ({ sFromDate: C.todayIso(-90), sToDate: C.todayIso(0), sFrghtClmNo: '', sFrghtClmStat: '' }),
            filters: [
                { name: 'sFromDate', label: 'From Date', type: 'date' },
                { name: 'sToDate', label: 'To Date', type: 'date' },
                { name: 'sFrghtClmStat', label: 'Status', type: 'select', options: C.CLAIM_STATUSES },
                { name: 'sFrghtClmNo', label: 'Claim No', type: 'text', placeholder: 'Freight Claim No', upper: true }
            ],
            columns: [
                { key: 'frghtClmNo', label: 'Freight Claim No', render: r => `<b>${esc(r.frghtClmNo)}</b>` },
                { key: 'frghtDate', label: 'Claim Date', render: r => esc(C.fmtDate(r.frghtDate)) },
                { key: 'frghtAmt', label: 'Claim Amt', align: 'right', render: r => esc(C.fmtAmt(r.frghtAmt)) },
                { key: 'frghtClmStat', label: 'Status', render: r => pill(C.codeLabel(C.CLAIM_STATUSES, r.frghtClmStat), C.statusTone(r.frghtClmStat)) }
            ],
            cardBadgeIdx: 3,
            detailPayload: r => ({ frghtClmNo: r.frghtClmNo }),
            renderDetail: renderFreightDetail
        },
        {
            key: 'pwa_request',
            label: 'PWA Request',
            short: 'PWA',
            action: 'pwa.list',
            detailAction: 'pwa.detail',
            defaultFilters: () => ({ sPwaStrtDate: C.todayIso(-90), sPwaFnshDate: C.todayIso(0), sVinNo: '', sPwaStat: '', sUsedCarYn: '' }),
            filters: [
                { name: 'sPwaStrtDate', label: 'From Date*', type: 'date' },
                { name: 'sPwaFnshDate', label: 'To Date*', type: 'date' },
                { name: 'sVinNo', label: 'VIN', type: 'text', placeholder: 'VIN', upper: true },
                { name: 'sPwaStat', label: 'PWA Status', type: 'select', options: C.PWA_STATUSES },
                { name: 'sUsedCarYn', label: 'Category', type: 'select', options: C.USED_CAR_CATEGORIES }
            ],
            columns: [
                { key: 'pwaRqstNo', label: 'PWA No', render: r => `<b>${esc(r.pwaRqstNo)}</b>` },
                { key: 'pwaDate', label: 'PWA Date', render: r => esc(C.fmtDate(r.pwaDate)) },
                { key: 'vinNo', label: 'VIN' },
                { key: 'roNo', label: 'R/O No' },
                { key: 'clmTotAmt', label: 'Claimed Amt', align: 'right', render: r => esc(C.fmtAmt(r.clmTotAmt)) },
                { key: 'refTotAmt', label: 'Ref. Amt', align: 'right', render: r => esc(C.fmtAmt(r.refTotAmt)) },
                { key: 'pwaAprvlNo', label: 'Approval No' },
                { key: 'pwaStat', label: 'Status', render: r => pill(C.codeLabel(C.PWA_STATUSES, r.pwaStat), C.statusTone(r.pwaStat)) }
            ],
            cardBadgeIdx: 7,
            detailPayload: r => ({ pwaRqstNo: r.pwaRqstNo }),
            renderDetail: renderPwaDetail
        },
        {
            key: 'acl',
            label: 'ACL',
            short: 'ACL',
            action: 'acl.list',
            detailAction: 'acl.detail',
            defaultFilters: () => ({ sFromDate: C.todayIso(-90), sToDate: C.todayIso(0), sAclStat: '', sAclNo: '' }),
            filters: [
                { name: 'sFromDate', label: 'From Date*', type: 'date' },
                { name: 'sToDate', label: 'To Date*', type: 'date' },
                { name: 'sAclStat', label: 'Status', type: 'select', options: C.ACL_STATUSES },
                { name: 'sAclNo', label: 'ACL No', type: 'text', placeholder: 'ACL No', upper: true }
            ],
            columns: [
                { key: 'aclNo', label: 'ACL No', render: r => `<b>${esc(r.aclNo)}</b>` },
                { key: 'aclDate', label: 'ACL Date', render: r => esc(C.fmtDate(r.aclDate)) },
                { key: 'rqstClmAmt', label: 'Claim Amt', align: 'right', render: r => esc(C.fmtAmt(r.rqstClmAmt)) },
                { key: 'aclStat', label: 'Status', render: r => pill(C.codeLabel(C.ACL_STATUSES, r.aclStat), C.statusTone(r.aclStat)) }
            ],
            cardBadgeIdx: 3,
            detailPayload: r => ({ aclNo: r.aclNo }),
            renderDetail: renderAclDetail
        },
        {
            key: 'repair_billing',
            label: 'Repair Billing',
            short: 'Billing',
            action: 'billing.list',
            detailAction: 'billing.detail',
            defaultFilters: () => ({ sFromBillDate: C.todayIso(-15), sToBillDate: C.todayIso(0), sPmntType: '', sWorkType: '', sStat: '', sBilngNo: '', sRoNo: '', sVin: '', sRegNo: '', sCustNo: '', sCategory: '', sModelCode: '' }),
            filters: [
                { name: 'sFromBillDate', label: 'Bill From*', type: 'date' },
                { name: 'sToBillDate', label: 'Bill To*', type: 'date' },
                { name: 'sBilngNo', label: 'Bill No', type: 'text', placeholder: 'Bill No', upper: true },
                { name: 'sRoNo', label: 'R/O No', type: 'text', placeholder: 'R/O No', upper: true },
                { name: 'sRegNo', label: 'Reg. No', type: 'text', placeholder: 'Registration', upper: true },
                { name: 'sVin', label: 'VIN', type: 'text', placeholder: 'VIN', upper: true },
                { name: 'sPmntType', label: 'Bill Type', type: 'select', options: C.PMNT_TYPES },
                { name: 'sWorkType', label: 'Work Type', type: 'select', options: C.WORK_TYPES },
                { name: 'sStat', label: 'Bill Status', type: 'select', options: C.BILL_STATUSES },
                { name: 'sCategory', label: 'Category', type: 'select', options: C.USED_CAR_CATEGORIES },
                { name: 'sModelCode', label: 'Model', type: 'select', options: C.MODELS },
                { name: 'sCustNo', label: 'Customer No', type: 'text', placeholder: 'Customer No' }
            ],
            columns: [
                { key: 'bilngNo', label: 'Bill No', render: r => `<b>${esc(r.bilngNo)}</b>` },
                { key: 'billDate', label: 'Bill Date', render: r => esc(C.fmtDate(r.billDate)) },
                { key: 'roNo', label: 'R/O No' },
                { key: 'regNo', label: 'Reg. No' },
                { key: 'vin', label: 'VIN', render: r => esc(r.vin || r.vinNo) },
                { key: 'custName', label: 'Customer' },
                { key: 'workType', label: 'Work Type', render: r => esc(C.codeLabel(C.WORK_TYPES, r.workType)) },
                { key: 'totalAmt', label: 'Total', align: 'right', render: r => esc(C.fmtAmt(r.totalAmt)) },
                { key: 'receivedAmt', label: 'Received', align: 'right', render: r => esc(C.fmtAmt(r.receivedAmt)) },
                { key: 'stat', label: 'Status', render: r => pill(C.codeLabel(C.BILL_STATUSES, r.stat), C.statusTone(r.stat)) }
            ],
            cardBadgeIdx: 9,
            detailPayload: r => ({ sCondition: 'sBillNo', sKeyword: r.bilngNo, bilngNo: r.bilngNo, roNo: r.roNo }),
            renderDetail: renderBillingDetail
        }
    ];

    function getScreen(key) {
        return SCREEN_DEFS.find(s => s.key === key) || SCREEN_DEFS[0];
    }

    return {
        name: 'NdmsPortalScreens',
        version: '1.0.2',
        SCREEN_DEFS,
        getScreen,
        adaptiveTable,
        kvGrid,
        pill,
        section,
        subTabsShell
    };
}));
