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
        const right = o.headRight ? `<span class="np-sec-head-actions">${o.headRight}</span>` : '';
        return `<details class="np-sec"${o.open === false ? '' : ' open'}>
            <summary class="np-sec-head"><span class="np-sec-head-left"><span>${esc(title)}</span>${badge}</span>${right}</summary>
            <div class="np-sec-body">${bodyHtml}</div>
        </details>`;
    }

    function adaptiveTable(columns, rows, opts) {
        const o = opts || {};
        if (!Array.isArray(rows) || !rows.length) {
            return `<div class="np-empty-mini">${esc(o.emptyText || 'No records found.')}</div>`;
        }
        const dateKeys = ['clmDate', 'roDate', 'repmRoDate', 'saleDate', 'dlvryDate', 'invcDate', 'irnDate', 'rgstnDate', 'regDate', 'blkRegDate', 'ucSaleDate', 'applyStrtDate', 'bsFromDate', 'applStrtDate', 'validFromDate', 'errLogdate'];
        const hasDate = !o.preserveOrder && rows.some(r => r && typeof r === 'object' && dateKeys.some(k => r[k]));
        const parseTs = (val) => {
            if (val == null || val === '') return 0;
            const s = String(val).trim();
            let m = s.match(/^(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2}))?/);
            if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
            m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
            if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
            m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
            if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
            const t = Date.parse(s);
            return Number.isFinite(t) ? t : 0;
        };
        const displayRows = hasDate ? rows.slice().sort((a, b) => {
            for (const k of dateKeys) {
                if ((a && a[k]) || (b && b[k])) {
                    const ta = parseTs(a && a[k]), tb = parseTs(b && b[k]);
                    if (ta !== tb) return tb - ta;
                }
            }
            return 0;
        }) : rows;
        const thead = '<th scope="col" class="np-row-no">#</th>' + columns.map(col => `<th scope="col" class="${col.align === 'right' ? 'r' : ''}">${esc(col.label)}</th>`).join('');
        const tbody = displayRows.map((row, idx) => {
            const attrs = o.rowAttr ? o.rowAttr(row, idx) : '';
            const tds = columns.map(col => {
                const v = col.render ? col.render(row, idx) : esc(row[col.key] ?? '—');
                return `<td class="${col.align === 'right' ? 'r' : ''}">${v}</td>`;
            }).join('');
            return `<tr ${attrs}><td class="np-row-no">${(o.rowOffset || 0) + idx + 1}</td>${tds}</tr>`;
        }).join('');

        return `<div class="np-table-wrap" tabindex="0" role="region" aria-label="Scrollable records table"><table class="np-table"><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table></div>`;
    }

    function subTabsShell(prefix, tabs, activeKey) {
        const cur = tabs.some(t => t.key === activeKey) ? activeKey : (tabs[0] && tabs[0].key);
        const nav = tabs.map(t => `<button type="button" class="np-subtab${t.key === cur ? ' active' : ''}" data-subtab-group="${esc(prefix)}" data-subtab-key="${esc(t.key)}">${esc(t.label)}${t.count !== undefined ? ` <span class="np-st-cnt">${t.count}</span>` : ''}</button>`).join('');
        const panels = tabs.map(t => `<div class="np-subpanel${t.key === cur ? ' active' : ''}" data-subpanel-group="${esc(prefix)}" data-subpanel-key="${esc(t.key)}">${t.html}</div>`).join('');
        return `<div class="np-subtabs">${nav}</div><div class="np-subpanels">${panels}</div>`;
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

    // ─── NDMS DESK WARRANTY STATUS ENGINE (mirrors vehicle_warranty_status.js) ─
    const HYUNDAI_WARRANTY_TABLE = [
        { match: ['CRETA ELECTRIC', 'CRETA EV'], label: 'Creta Electric', years: 3, km_limit: null, note: 'HV Battery: 8Y / 1,60,000 km' },
        { match: ['IONIQ 5', 'IONIQ5', 'IONIQ'], label: 'Ioniq 5', years: 3, km_limit: null, note: 'HV Battery: 8Y / 1,60,000 km' },
        { match: ['KONA ELECTRIC', 'KONA EV', 'KONA'], label: 'Kona Electric', years: 3, km_limit: null, note: 'HV Battery: 8Y / 1,60,000 km' },
        { match: ['CRETA N LINE', 'CRETA N-LINE'], label: 'Creta N Line', years: 3, km_limit: null },
        { match: ['NEW CRETA', 'CRETA'], label: 'Creta', years: 3, km_limit: null },
        { match: ['VENUE N LINE', 'VENUE N-LINE'], label: 'Venue N Line', years: 3, km_limit: null },
        { match: ['VENUE'], label: 'Venue', years: 3, km_limit: null },
        { match: ['EXTER'], label: 'Exter', years: 3, km_limit: null },
        { match: ['ALCAZAR'], label: 'Alcazar', years: 3, km_limit: null },
        { match: ['NEW VERNA', 'FLUIDIC VERNA', 'VERNA TRANSFORM', 'VERNA'], label: 'Verna', years: 3, km_limit: null },
        { match: ['TUCSON'], label: 'Tucson', years: 3, km_limit: null },
        { match: ['GRAND I10 NIOS', 'I10 NIOS', 'NIOS'], label: 'Grand i10 Nios', years: 3, km_limit: 100000 },
        { match: ['GRAND I10', 'GRANDI10'], label: 'Grand i10', years: 3, km_limit: 100000 },
        { match: ['I20 N LINE', 'I20 N-LINE'], label: 'i20 N Line', years: 3, km_limit: 100000 },
        { match: ['ELITE I20', 'I20 ACTIVE', 'ACTIVE I20', 'ALL NEW I20', 'I20'], label: 'i20', years: 3, km_limit: 100000 },
        { match: ['AURA'], label: 'Aura', years: 3, km_limit: 100000 },
        { match: ['ELANTRA', 'NEO FLUIDIC ELANTRA'], label: 'Elantra (Disc.)', years: 3, km_limit: null },
        { match: ['SANTA FE', 'SANTAFE'], label: 'Santa Fe (Disc.)', years: 3, km_limit: null },
        { match: ['SONATA EMBERA', 'SONATA TRANSFORM', 'SONATA GOLD', 'SONATA'], label: 'Sonata (Disc.)', years: 3, km_limit: 100000 },
        { match: ['TERRACAN'], label: 'Terracan (Disc.)', years: 2, km_limit: 50000 },
        { match: ['XCENT PRIME'], label: 'Xcent Prime (Fleet/Disc.)', years: 3, km_limit: 100000 },
        { match: ['XCENT'], label: 'Xcent (Disc.)', years: 3, km_limit: 100000 },
        { match: ['SANTRO XING', 'NEW SANTRO', 'SANTRO'], label: 'Santro (Disc.)', years: 3, km_limit: 100000 },
        { match: ['I10'], label: 'i10 (Disc.)', years: 2, km_limit: 100000 },
        { match: ['EON'], label: 'Eon (Disc.)', years: 2, km_limit: 100000 },
        { match: ['GETZ PRIME', 'GETZ'], label: 'Getz (Disc.)', years: 2, km_limit: 50000 },
        { match: ['ACCENT VIVA', 'ACCENT'], label: 'Accent (Disc.)', years: 2, km_limit: 50000 }
    ];
    const DEFAULT_WTY_RULE = { label: 'Hyundai (Default)', years: 3, km_limit: 100000 };

    function parseNdmsDate(raw) {
        if (!raw) return null;
        if (raw instanceof Date && !isNaN(raw)) {
            const d = new Date(raw.getFullYear(), raw.getMonth(), raw.getDate());
            return d;
        }
        const s = String(raw).trim();
        let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
        m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
        if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
        m = s.match(/^(\d{2})[.\/](\d{2})[.\/](\d{4})/);
        if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
        const d = new Date(s);
        return isNaN(d) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }

    function extractKmFromScheme(desc) {
        const u = String(desc || '').toUpperCase();
        if (!u) return null;
        if (u.includes('UNLIMITED')) return -1;
        const m = u.match(/(\d[\d,]*)\s*(?:KMS?|KILOMET)/);
        if (m) {
            const n = parseInt(m[1].replace(/,/g, ''), 10);
            if (!isNaN(n) && n > 0) return n;
        }
        return null;
    }

    function findWtyRule(modelText) {
        const u = String(modelText || '').toUpperCase();
        for (const r of HYUNDAI_WARRANTY_TABLE) {
            if (r.match.some(tok => u.includes(tok))) return r;
        }
        return DEFAULT_WTY_RULE;
    }

    function evalPlanStatus(label, fromRaw, toRaw, desc, km, today, extra) {
        const ex = extra || {};
        const fromDt = parseNdmsDate(fromRaw);
        const toDt = parseNdmsDate(toRaw);
        const cancelDt = parseNdmsDate(ex.cancelRaw);
        const capRaw = extractKmFromScheme(desc);
        const kmCap = capRaw === -1 ? null : capRaw;
        const statusUpper = String(ex.statusRaw || '').toUpperCase();
        const isCancelled = Boolean(cancelDt) || statusUpper.includes('CANCEL');
        const timeOk = toDt ? today <= toDt : false;
        const kmOk = kmCap === null || km === null || km <= kmCap;
        const active = !isCancelled && Boolean(toDt && timeOk && kmOk);
        const daysLeft = toDt ? Math.ceil((toDt.getTime() - today.getTime()) / 86400000) : null;
        let state = 'Check Date';
        if (isCancelled) state = `Cancelled${cancelDt ? ' ' + C.fmtDate(cancelDt) : ''}`;
        else if (active) state = `Active (${daysLeft}d left)`;
        else if (toDt && !timeOk) state = `Expired ${C.fmtDate(toDt)}`;
        else if (!kmOk) state = 'KM Exceeded';
        return { label, active, isCancelled, state, fromDt, toDt, kmCap, desc };
    }

    function buildNdmsDeskInsights(d, v, usedInfoRows, usedWtyRows, bodyCareRows, hmilAmcRows, bluelinkRows) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const km = v.lastMilg !== null && v.lastMilg !== undefined && v.lastMilg !== '' ? Number(v.lastMilg) : null;
        const saleDate = parseNdmsDate(v.saleDate || v.dlvryDate);
        const modelText = [v.modelName, v.vhclSpecName, v.modelCode].filter(Boolean).join(' ');
        const rule = findWtyRule(modelText);

        let wtyTone = 'warn';
        let wtyHeadline = 'Sale Date Missing';
        let wtyDetail = `Model rule: ${rule.label} (${rule.years}Y / ${rule.km_limit ? C.fmtNum(rule.km_limit) + ' km' : 'Unlimited km'})`;
        let stdEnd = null;
        let ewStatus = 'None';
        let ucStatus = 'No';

        const isUsed = String(v.usedCarYn || '').toUpperCase() === 'Y' || usedInfoRows.length > 0;
        const ucSaleRaw = (usedInfoRows[0] && (usedInfoRows[0].ucSaleDate || usedInfoRows[0].ucDlvryDate)) || v.sellingDate || '';
        const ucDate = parseNdmsDate(ucSaleRaw);

        if (saleDate) {
            stdEnd = new Date(saleDate.getFullYear() + rule.years, saleDate.getMonth(), saleDate.getDate() - 1);
            const stdTimeOk = today <= stdEnd;
            const stdKmOk = rule.km_limit === null || km === null || km <= rule.km_limit;
            const stdIn = stdTimeOk && stdKmOk;

            const ew = d.extInfo;
            let ewIn = false;
            let ewEnd = null;
            if (ew && (ew.extWrntyNo || ew.extFnshDate || ew.extSchmDesc)) {
                ewEnd = parseNdmsDate(ew.extFnshDate);
                const capRaw = extractKmFromScheme(ew.extSchmDesc);
                const ewCap = capRaw === -1 ? null : capRaw;
                const ewTimeOk = ewEnd ? today <= ewEnd : false;
                const ewKmOk = ewCap === null || km === null || km <= ewCap;
                ewIn = Boolean(ewEnd && ewTimeOk && ewKmOk);
                const capTxt = ewCap ? C.fmtNum(ewCap) + ' km' : (capRaw === -1 ? 'Unlimited km' : 'per scheme');
                ewStatus = ewIn
                    ? `Active till ${C.fmtDate(ewEnd)} (${capTxt})`
                    : `Expired${ewEnd ? ' ' + C.fmtDate(ewEnd) : ''}${!ewKmOk && km !== null ? ' · KM exceeded' : ''}`;
            }

            let ucIn = false;
            if (isUsed) {
                if (usedWtyRows.length) {
                    const uw = usedWtyRows[0];
                    const uwEnd = parseNdmsDate(uw.applFnshDate);
                    const uwCap = uw.applFnshMilg ? Number(uw.applFnshMilg) : null;
                    ucIn = Boolean(uwEnd && today <= uwEnd && (uwCap === null || km === null || km <= uwCap));
                    ucStatus = `${ucIn ? 'Active' : 'Expired'}${uwEnd ? ' till ' + C.fmtDate(uwEnd) : ''}${uwCap ? ' / ' + C.fmtNum(uwCap) + ' km' : ''}`;
                } else if (!ucDate) {
                    ucStatus = 'Yes (UC Sale Date missing)';
                } else if (ucDate <= stdEnd) {
                    ucStatus = `Yes (sold ${C.fmtDate(ucDate)} within Standard)`;
                } else {
                    const ucEnd = new Date(ucDate.getFullYear() + 1, ucDate.getMonth(), ucDate.getDate() - 1);
                    ucIn = today <= ucEnd;
                    ucStatus = `${ucIn ? 'Active' : 'Expired'} till ${C.fmtDate(ucEnd)} (1Y / 20,000 km)`;
                }
            }

            const daysLeft = dt => Math.ceil((dt.getTime() - today.getTime()) / 86400000);
            if (stdIn) {
                wtyTone = 'ok';
                wtyHeadline = isUsed ? 'IN WARRANTY (Used Car)' : 'IN WARRANTY (Standard)';
                wtyDetail = `Valid till ${C.fmtDate(stdEnd)} (${daysLeft(stdEnd)}d left) · Limit: ${rule.km_limit ? C.fmtNum(rule.km_limit) + ' km' : 'Unlimited km'}`;
            } else if (ewIn) {
                wtyTone = 'ok';
                wtyHeadline = 'IN WARRANTY (Extended)';
                wtyDetail = `EW valid till ${C.fmtDate(ewEnd)} (${daysLeft(ewEnd)}d left) · Std expired ${C.fmtDate(stdEnd)}`;
            } else if (ucIn) {
                wtyTone = 'info';
                wtyHeadline = 'USED CAR WARRANTY';
                wtyDetail = ucStatus;
            } else {
                wtyTone = 'bad';
                wtyHeadline = 'OUT OF WARRANTY';
                const reasons = [];
                if (!stdTimeOk) reasons.push(`Std exp ${C.fmtDate(stdEnd)}`);
                if (!stdKmOk && km !== null) reasons.push(`KM ${C.fmtNum(km)} > ${C.fmtNum(rule.km_limit)}`);
                if (ew) reasons.push(`EW ${ewStatus}`);
                wtyDetail = reasons.join(' · ') || 'Coverage expired';
            }
        }

        const pkgs = [];
        if (d.extInfo && (d.extInfo.extWrntyNo || d.extInfo.extSchmNo || d.extInfo.extSchmDesc)) {
            pkgs.push(evalPlanStatus('Extended Warranty', d.extInfo.extStartDate, d.extInfo.extFnshDate, d.extInfo.extSchmDesc, km, today));
        }
        if (d.tmaInfo && (d.tmaInfo.tmaWrntyNo || d.tmaInfo.tmaSchmNo || d.tmaInfo.tmaSchmDsctn)) {
            const desc = d.tmaInfo.tmaSchmDsctn || d.tmaInfo.tmaSchmDesc || '';
            const lbl = /BODY\s*CARE/i.test(desc) ? 'SOT Body Care' : (/SUPER/i.test(desc) ? 'SOT Super' : 'SOT');
            pkgs.push(evalPlanStatus(lbl, d.tmaInfo.tmaFromDate, d.tmaInfo.tmaToDate, desc, km, today));
        }
        if (d.sotInfo && (d.sotInfo.sotWrntyNo || d.sotInfo.sotSchmNo || d.sotInfo.sotSchmDsctn)) {
            pkgs.push(evalPlanStatus('SOT Super', d.sotInfo.sotFromDate, d.sotInfo.sotToDate, d.sotInfo.sotSchmDsctn || d.sotInfo.sotSchmDesc, km, today));
        }
        if (bodyCareRows.length) {
            const b = bodyCareRows[0];
            pkgs.push(evalPlanStatus('SOT Body Care', b.bsFromDate, b.bsToDate, b.bsSchmDsctn || b.bsSchmDesc, km, today));
        }
        if (d.rsaInfo && (d.rsaInfo.rsaCertiNo || d.rsaInfo.rsaProductName || d.rsaInfo.rsaPolicyEndDate)) {
            pkgs.push(evalPlanStatus('Retail RSA', d.rsaInfo.rsaPolicyStartDate, d.rsaInfo.rsaPolicyEndDate, d.rsaInfo.rsaProductDesc || d.rsaInfo.rsaProductName, km, today));
        }
        if (d.amcInfo && (d.amcInfo.amcNo || d.amcInfo.amcSchmDsctn || d.amcInfo.amcToDate)) {
            pkgs.push(evalPlanStatus('Anytime AMC', d.amcInfo.amcFromDate, d.amcInfo.amcToDate, d.amcInfo.amcSchmDsctn || d.amcInfo.amcDesc, km, today));
        }
        if (hmilAmcRows.length) {
            const a = hmilAmcRows[0];
            pkgs.push(evalPlanStatus('HMIL AMC', a.bsFromDate, a.bsToDate, a.bsSchmDsctn || a.bsSchmDesc || a.amcDesc, km, today));
        }
        if (d.hasInfo && (d.hasInfo.hasPolicyNo || d.hasInfo.hasPolicyEndDate)) {
            pkgs.push(evalPlanStatus('Hyundai Assurance', d.hasInfo.hasPolicyStartDate, d.hasInfo.hasPolicyEndDate, d.hasInfo.hasPlanDesc || d.hasInfo.hasProductName, km, today, { cancelRaw: d.hasInfo.hasCancelDate, statusRaw: d.hasInfo.hasCurrStatus }));
        }
        if (bluelinkRows.length) {
            const bl = bluelinkRows[0];
            const blActive = String(bl.ccsStatus || bl.blExp || '').toUpperCase() === 'ACTIVE';
            pkgs.push({ label: 'Bluelink', active: blActive, isCancelled: false, state: bl.ccsStatus || bl.blExp || 'Present' });
        }

        const pkgSummary = pkgs.filter(p => p.active).map(p => p.label).join(' · ');
        const badgeTone = wtyTone === 'ok' ? 'ok' : (wtyTone === 'info' ? 'info' : (wtyTone === 'bad' ? 'err' : 'warn'));
        const badgeHtml = pill(wtyHeadline, badgeTone);
        const tipText = [
            wtyHeadline,
            wtyDetail,
            stdEnd ? `Std Expiry: ${C.fmtDate(stdEnd)}` : '',
            ewStatus !== 'None' ? `EW: ${ewStatus}` : '',
            isUsed ? `Used Car: ${ucStatus}` : '',
            rule.note || '',
            ...pkgs.map(p => `${p.label}: ${p.state}`)
        ].filter(Boolean).join('\n');

        const pkgPills = pkgs.length
            ? pkgs.map(p => `<span class="np-pkg-pill ${p.active ? 'active' : 'expired'}" title="${esc(p.state)}">${p.active ? '✓ ' : ''}${esc(p.label)} · ${esc(p.state)}</span>`).join('')
            : '<span class="np-pkg-pill none">No active schemes</span>';

        const headerSummaryHtml = `<div class="np-wty-inline ${wtyTone}">
            <div class="np-wty-inline-row">
                <span class="np-badge ${esc(badgeTone)}">${esc(wtyHeadline)}</span>
                <span class="np-wty-inline-detail">${esc(wtyDetail)}</span>
            </div>
            <div class="np-wty-inline-meta">
                <span>Std Exp: <b>${stdEnd ? esc(C.fmtDate(stdEnd)) : '—'}</b></span>
                <span>Last KM: <b>${km !== null ? esc(C.fmtNum(km)) + ' km' : '—'}</b></span>
                <span>EW: <b>${esc(ewStatus)}</b></span>
                <span>Used Car: <b>${isUsed ? esc(ucStatus) : 'No'}</b></span>
                ${rule.note ? `<span class="np-wty-ev">⚡ ${esc(rule.note)}</span>` : ''}
            </div>
            <div class="np-wty-inline-pkgs">${pkgPills}</div>
        </div>`;

        return {
            headline: wtyHeadline,
            detail: wtyDetail,
            badgeTone,
            badgeHtml: `<span class="np-badge ${esc(badgeTone)}">${esc(wtyHeadline)}</span>`,
            headerSummaryHtml,
            pkgSummary,
            tipText
        };
    }

    // ─── 1. VEHICLE MANAGEMENT ────────────────────────────────────────────────
    function renderVehicleDetail(d) {
        const v = d.vehicleInfo || {};
        const vin = v.vinNo || '';
        const usedInfoRows = planRows(d.usedCarInfo);
        const usedWarranty = planRows(d.usedCarWarranty, d.usedCarWty);
        const bodyCare = planRows(d.bodyshopList, d.bodyCare);
        const bluelinkPlans = planRows(d.bluelinkInfo);
        const hmilAmcPlans = planRows(d.amcList);
        const ext = d.extInfo || null;
        const extIssueDealer = ext
            ? ([ext.extDlrNo || ext.extbDlrNo, ext.extDlrName || ext.extbDlrName].filter(Boolean).join(' · ')
                || (v.saleDlrNo || v.saleDlrName ? `${[v.saleDlrNo, v.saleDlrName].filter(Boolean).join(' · ')} (Selling Dealer)` : 'Not provided by NDMS'))
            : '—';

        const actions = '';

        const coreHeadRight = [
            `<span class="np-vin-combo"><input type="text" id="npVehVinInput" class="np-input np-veh-vin-input" value="${esc(vin)}" maxlength="17" placeholder="VIN Number" aria-label="VIN Number"><button type="button" class="np-sec-btn primary" data-veh-act="inquire" title="Inquire by VIN">Inquire</button></span>`,
            `<button type="button" class="np-sec-btn" data-veh-act="clear" title="Clear VIN input">Clear</button>`,
            vin ? `<button type="button" class="np-sec-btn" id="npVehModifyBtn" data-veh-act="modify" data-vin="${esc(vin)}" title="Modify Reg. No, Reg. Date & Maker Type">Modify</button>` : '',
            vin ? `<button type="button" class="np-sec-btn primary" id="npVehSaveBtn" data-veh-act="save" data-vin="${esc(vin)}" style="display:none;" title="Save changes to NDMS">Save</button>` : '',
            vin ? `<button type="button" class="np-sec-btn" id="npVehCancelBtn" data-veh-act="cancel" style="display:none;" title="Cancel editing">Cancel</button>` : ''
        ].filter(Boolean).join('');

        const regIso = v.rgstnDate ? String(v.rgstnDate).slice(0, 10) : '';
        const regNoHtml = `<input type="text" id="npVehRegNoInput" class="np-input np-veh-inline-inp" data-orig="${esc(v.rgstnNo || '')}" value="${esc(v.rgstnNo || '')}" disabled style="text-transform:uppercase;">`;
        const regDateHtml = `<input type="date" id="npVehRegDateInput" class="np-input np-veh-inline-inp" data-orig="${esc(regIso)}" value="${esc(regIso)}" disabled>`;
        const makerHtml = `<select id="npVehMakerInput" class="np-input np-veh-inline-inp" data-orig="${esc(v.makerType || '')}" disabled>${C.optionsHtml(C.MAKER_TYPES, v.makerType, 'Select')}</select>`;

        const deskInsights = buildNdmsDeskInsights(d, v, usedInfoRows, usedWarranty, bodyCare, hmilAmcPlans, bluelinkPlans);

        const mainInfo = section('Vehicle Core Details', kvGrid([
            ['VIN', vin, { mono: true }],
            ['Vehicle Type', C.codeLabel(C.VIN_TYPES, v.vhclUseType)],
            ['Model', v.modelName || v.modelCode],
            ['Engine No', v.engneNo, { mono: true }],
            ['Selling Dealer', [v.saleDlrNo, v.saleDlrName].filter(Boolean).join(' · ')],
            ['Delivery Date', C.fmtDate(v.saleDate || v.dlvryDate)],
            ['Selling Y/N', v.saleYn],
            ['External Color', v.exColorCode],
            ['Internal Color', v.inColorCode],
            ['Last Mileage', v.lastMilg ? C.fmtNum(v.lastMilg) + ' km' : '—'],
            ['Fuel Type', C.codeLabel(C.FUEL_TYPES, v.fuelType)],
            ['Reg. No', regNoHtml, { html: true }],
            ['Reg. Date', regDateHtml, { html: true }],
            ['Spl. Cust', C.codeLabel(C.SPL_CUST_TYPES, v.splCustType)],
            ['Variant / Spec', v.vhclSpecName || v.vrntCode || v.specCode],
            ['Maker Type', makerHtml, { html: true }],
            ['Maker Name', v.makerName],
            ['Customer', [v.custNo, v.custName].filter(Boolean).join(' · ')],
            ['Delivery Note', v.dlivyNote],
            ['DGSND Dealer Code', v.dgsndDlrNo],
            ['myHyundai Verified Date', C.fmtDateTime(v.vinmMhVrfdDtime)],
            ['Pre-Owned Car', v.usedCarYn],
            ['Invoice Confirm Date', C.fmtDate(v.invcCnfmDate || v.invcCnfmNewDate)],
            ['Emission Type', v.emissionType]
        ]), { headRight: coreHeadRight });

        const usedCarCoreSummary = (v.usedCarYn === 'Y' || v.usedSaleDlrNo || v.byngDlrNo || v.preCustNo || v.preCustName || usedInfoRows.length || usedWarranty.length)
            ? kvGrid([
                ['Pre-Owned Flag', v.usedCarYn || (usedInfoRows.length ? 'Y' : 'N')],
                ['HyBuy Flag', v.isHybuy],
                ['UC Selling Dealer (Master)', v.usedSaleDlrNo],
                ['Buying Dealer', v.byngDlrNo],
                ['Buying Confirm Date', C.fmtDate(v.byngCnfmDate)],
                ['Selling Date', C.fmtDate(v.sellingDate)],
                ['Previous Customer', [v.preCustNo, v.preCustName].filter(Boolean).join(' · ')]
            ])
            : '';

        const wrapCell = val => `<span class="np-scheme-desc">${esc(val)}</span>`;

        const card = (title, html) => `<div class="np-tab-card">${title ? `<div class="np-tab-card-head">${esc(title)}</div>` : ''}<div class="np-tab-card-body">${html}</div></div>`;
        const tableCard = (title, html) => `<div class="np-tab-card np-tab-table-card">${title ? `<div class="np-tab-card-head">${esc(title)}</div>` : ''}<div class="np-tab-card-body">${html}</div></div>`;

        const roHistRows = Array.isArray(d.roHistory) ? d.roHistory : [];
        const roHistDownloadBar = roHistRows.length
            ? `<div class="np-table-foot"><button type="button" class="np-sec-btn primary" data-veh-dl-rohist="1" data-vin="${esc(vin)}">Download R/O History (CSV)</button></div>`
            : '';

        const tabs = [
            {
                key: 'roHist', label: 'R/O History', count: roHistRows.length,
                html: tableCard('Repair Order History', adaptiveTable([
                    { key: 'dlrNo', label: 'Dealer No' },
                    { key: 'dlrName', label: 'Dealer Name' },
                    { key: 'hstType', label: 'History Type' },
                    { key: 'roNo', label: 'R/O No', render: r => `<button type="button" class="np-link-chip" data-jump-screen="repair_order_hist" data-jump-payload='${esc(JSON.stringify({ roNo: r.roNo, dlrNo: r.dlrNo, vinNo: r.vinNo || vin, hstType: r.hstType, openDetail: true }))}'>${esc(r.roNo)}</button>` },
                    { key: 'roDate', label: 'R/O Date', render: r => esc(C.fmtDate(r.roDate)) },
                    { key: 'vinNo', label: 'VIN' },
                    { key: 'milg', label: 'Mileage', align: 'right', render: r => esc(C.fmtNum(r.milg)) },
                    { key: 'workType', label: 'Work Type', render: r => esc(C.codeLabel(C.WORK_TYPES, r.workType)) }
                ], roHistRows, { cardTitleIdx: 3, cardBadgeIdx: 2, emptyText: 'No R/O history.' }) + roHistDownloadBar)
            },
            {
                key: 'extWty', label: 'Ext. Warranty',
                html: card('Extended Warranty Details', ext ? kvGrid([
                    ['Scheme Description', planDescription(ext, ['extSchmDesc', 'extSchmDsctn', 'extSchmName']), { full: true }],
                    ['Issuing Dealer', extIssueDealer],
                    ['Scheme No', ext.extSchmNo, { mono: true }],
                    ['Serial / Cert No', ext.extWrntyNo, { mono: true }],
                    ['Sale Date', C.fmtDate(ext.extbCrteDtime || ext.extStartDate)],
                    ['Start Date', C.fmtDate(ext.extStartDate)],
                    ['End Date', C.fmtDate(ext.extFnshDate)],
                    ['Corp / Company', [ext.extbCorpNo, ext.extbCmpnNo].filter(Boolean).join(' · ')],
                    ['EW RSA Note', parseNdmsDate(ext.extbCrteDtime) >= new Date(2023, 6, 6) ? 'Eligible for EW RSA (Purchased on/after 06/07/2023)' : '—', { full: true }]
                ]) : '<div class="np-empty-mini">No Extended Warranty record.</div>')
            },
            {
                key: 'tma', label: 'SOT (TMA)',
                html: card('Shield of Trust (TMA)', d.tmaInfo ? kvGrid([
                    ['Scheme Description', planDescription(d.tmaInfo, ['tmaSchmDsctn', 'tmaSchmDesc', 'tmaSchmName']), { full: true }],
                    ['Issuing Dealer', [d.tmaInfo.tmaDlrNo, d.tmaInfo.tmaDlrName].filter(Boolean).join(' · ')],
                    ['Scheme No', d.tmaInfo.tmaSchmNo, { mono: true }],
                    ['Serial No', d.tmaInfo.tmaWrntyNo, { mono: true }],
                    ['From Date', C.fmtDate(d.tmaInfo.tmaFromDate)],
                    ['To Date', C.fmtDate(d.tmaInfo.tmaToDate)]
                ]) : '<div class="np-empty-mini">No SOT / TMA record.</div>')
            },
            {
                key: 'sotSuper', label: 'SOT Super',
                html: card('SOT Super Details', d.sotInfo ? kvGrid([
                    ['Scheme Description', planDescription(d.sotInfo, ['sotSchmDsctn', 'sotSchmDesc', 'sotSchmName']), { full: true }],
                    ['Issuing Dealer', [d.sotInfo.sotDlrNo, d.sotInfo.sotDlrName].filter(Boolean).join(' · ')],
                    ['Scheme No', d.sotInfo.sotSchmNo, { mono: true }],
                    ['Serial No', d.sotInfo.sotWrntyNo, { mono: true }],
                    ['From Date', C.fmtDate(d.sotInfo.sotFromDate)],
                    ['To Date', C.fmtDate(d.sotInfo.sotToDate)]
                ]) : '<div class="np-empty-mini">No SOT Super record.</div>')
            },
            {
                key: 'bodycare', label: 'SOT Body Care', count: bodyCare.length,
                html: tableCard('SOT Body Care Records', adaptiveTable([
                    { key: 'bsWrntyNo', label: 'Cert No' },
                    { key: 'bsDlrNo', label: 'Dealer' },
                    { key: 'bsDlrName', label: 'Dealer Name' },
                    { key: 'bsFromDate', label: 'Start', render: r => esc(C.fmtDate(r.bsFromDate)) },
                    { key: 'bsToDate', label: 'End', render: r => esc(C.fmtDate(r.bsToDate)) },
                    { key: 'bsSchmNo', label: 'Scheme' },
                    { key: 'bsSchmDsctn', label: 'Scheme Description', render: r => wrapCell(planDescription(r, ['bsSchmDsctn', 'bsSchmDesc'])) }
                ], bodyCare, { emptyText: 'No SOT Body Care records.' }))
            },
            {
                key: 'rsa', label: 'Retail RSA',
                html: card('Retail RSA Details', d.rsaInfo ? kvGrid([
                    ['Scheme Description', planDescription(d.rsaInfo, ['rsaProductDesc', 'rsaProductName', 'rsaSchmDsctn']), { full: true }],
                    ['Selling Dealer', [d.rsaInfo.rsaSaleDlrNo, d.rsaInfo.rsaSaleDlrName].filter(Boolean).join(' · ')],
                    ['Certificate No', d.rsaInfo.rsaCertiNo, { mono: true }],
                    ['Policy Sale Date', C.fmtDate(d.rsaInfo.rsaPolicySaleDate)],
                    ['Start Date', C.fmtDate(d.rsaInfo.rsaPolicyStartDate)],
                    ['End Date', C.fmtDate(d.rsaInfo.rsaPolicyEndDate)]
                ]) : '<div class="np-empty-mini">No Retail RSA record.</div>')
            },
            {
                key: 'amcInfo', label: 'Anytime AMC',
                html: card('Anytime AMC Details', d.amcInfo ? kvGrid([
                    ['Scheme Description', planDescription(d.amcInfo, ['amcSchmDsctn', 'amcSchmDesc', 'amcPlanName', 'amcDesc']), { full: true }],
                    ['AMC No', d.amcInfo.amcNo, { mono: true }],
                    ['VIN', d.amcInfo.amcVinNo, { mono: true }],
                    ['Dealer', [d.amcInfo.amcDlrNo, d.amcInfo.amcDlrName].filter(Boolean).join(' · ')],
                    ['Start Date', C.fmtDate(d.amcInfo.amcFromDate)],
                    ['End Date', C.fmtDate(d.amcInfo.amcToDate)],
                    ['Start KMS', C.fmtNum(d.amcInfo.amcStartKms)],
                    ['End KMS', C.fmtNum(d.amcInfo.amcEndKms)],
                    ['Amount', C.fmtAmt(d.amcInfo.amcTotAmt)],
                    ['PMS Covered', d.amcInfo.amcPmsCovCnt]
                ]) : '<div class="np-empty-mini">No Anytime AMC record.</div>')
            },
            {
                key: 'hmilAmc', label: 'HMIL AMC', count: hmilAmcPlans.length,
                html: tableCard('HMIL Anytime AMC Records', adaptiveTable([
                    { key: 'bsWrntyNo', label: 'Cert No' },
                    { key: 'bsDlrNo', label: 'Dealer' },
                    { key: 'bsDlrName', label: 'Dealer Name' },
                    { key: 'bsFromDate', label: 'Start', render: r => esc(C.fmtDate(r.bsFromDate)) },
                    { key: 'bsToDate', label: 'End', render: r => esc(C.fmtDate(r.bsToDate)) },
                    { key: 'bsSchmNo', label: 'Scheme' },
                    { key: 'bsSchmDsctn', label: 'Scheme Description', render: r => wrapCell(planDescription(r, ['bsSchmDsctn', 'bsSchmDesc', 'amcDesc'])) },
                    { key: 'applStrMileage', label: 'Start KM', align: 'right', render: r => esc(C.fmtNum(r.applStrMileage)) },
                    { key: 'applFnshMileage', label: 'End KM', align: 'right', render: r => esc(C.fmtNum(r.applFnshMileage)) }
                ], hmilAmcPlans, { emptyText: 'No HMIL Anytime AMC records.' }))
            },
            {
                key: 'has', label: 'Hyundai Assurance',
                html: card('Hyundai Assurance Details', d.hasInfo ? kvGrid([
                    ['Scheme Description', planDescription(d.hasInfo, ['hasPlanDesc', 'hasProductName', 'hasSchmDsctn', 'hasSchmDesc']), { full: true }],
                    ['Selling Dealer', [d.hasInfo.hasSaleDlrNo, d.hasInfo.hasSaleDlrName].filter(Boolean).join(' · ')],
                    ['Add-on Cover', d.hasInfo.hasAddOn],
                    ['Start Date', C.fmtDate(d.hasInfo.hasPolicyStartDate)],
                    ['End Date', C.fmtDate(d.hasInfo.hasPolicyEndDate)],
                    ['64VB Status', d.hasInfo.hasVbStatus],
                    ['Current Status', d.hasInfo.hasCurrStatus],
                    ['Cancel Date', C.fmtDate(d.hasInfo.hasCancelDate)],
                    ['Agency', d.hasInfo.hasAgency],
                    ['HIIB Policy No', d.hasInfo.hasPolicyNo, { mono: true }]
                ]) : '<div class="np-empty-mini">No Hyundai Assurance record.</div>')
            },
            {
                key: 'bluelink', label: 'Bluelink', count: bluelinkPlans.length,
                html: tableCard('Bluelink Plans', adaptiveTable([
                    { key: 'blkRegDate', label: 'Reg. Date', render: r => esc(C.fmtDate(r.blkRegDate)) },
                    { key: 'blccsvinApplExpireDate', label: 'Plan Expiry', render: r => esc(C.fmtDate(r.blccsvinApplExpireDate)) },
                    { key: 'ccsStatus', label: 'Status' },
                    { key: 'blExp', label: 'Bluelink Exp' },
                    { key: 'blschmSchmNo', label: 'Scheme' },
                    { key: 'blccsvinSchmDsctn', label: 'Scheme Description', render: r => wrapCell(planDescription(r, ['blccsvinSchmDsctn', 'blschmSchmDsctn'])) },
                    { key: 'wrntyNo', label: 'Cert No' }
                ], bluelinkPlans, { emptyText: 'No Bluelink records.' }))
            },
            {
                key: 'ucDetail', label: 'UC Detail', count: usedInfoRows.length,
                html: (usedCarCoreSummary ? card('Used Car Master Summary', usedCarCoreSummary) : '') +
                    tableCard('Used Car Sale Records', adaptiveTable([
                        { key: 'ucDlrNo', label: 'UC Dealer Code' },
                        { key: 'ucDlrName', label: 'UC Dealer Name' },
                        { key: 'ucSaleDate', label: 'UC Sale Date', render: r => esc(C.fmtDate(r.ucSaleDate)) },
                        { key: 'ucInvcNo', label: 'UC Invoice No' },
                        { key: 'ucDlvryDate', label: 'UC Delivery Date', render: r => esc(C.fmtDate(r.ucDlvryDate)) }
                    ], usedInfoRows, { emptyText: 'No Used Car sale records.' }))
            },
            {
                key: 'ucWty', label: 'UC Warranty', count: usedWarranty.length,
                html: tableCard('Used Car Warranty Records', adaptiveTable([
                    { key: 'schmNo', label: 'Scheme' },
                    { key: 'wrntyNo', label: 'Serial No' },
                    { key: 'applStrtMilg', label: 'KM From', align: 'right', render: r => esc(C.fmtNum(r.applStrtMilg)) },
                    { key: 'applFnshMilg', label: 'KM To', align: 'right', render: r => esc(C.fmtNum(r.applFnshMilg)) },
                    { key: 'applStrtDate', label: 'Period From', render: r => esc(C.fmtDate(r.applStrtDate)) },
                    { key: 'applFnshDate', label: 'Period To', render: r => esc(C.fmtDate(r.applFnshDate)) },
                    { key: 'schmDesc', label: 'Scheme Description', render: r => wrapCell(planDescription(r, ['schmDesc', 'schmDsctn'])) }
                ], usedWarranty, { emptyText: 'No Used Car Warranty records.' }))
            },
            {
                key: 'selling', label: 'Selling Info',
                html: card('Selling Info Details', d.selingInfo ? kvGrid([
                    ['GRN No', d.selingInfo.selDlrGrnNo], ['GRN Date', C.fmtDate(d.selingInfo.selDlrGrnDate)],
                    ['PDI No', d.selingInfo.selDlrPdiNo], ['PDI Date', C.fmtDate(d.selingInfo.selDlrPdiDtime)],
                    ['Dealer Inv. No', d.selingInfo.selDlrInvcNo], ['Dealer Inv. Date', C.fmtDate(d.selingInfo.selDlrInvcDate)],
                    ['Booking No', d.selingInfo.selDlrBkngNo], ['Booking Date', C.fmtDate(d.selingInfo.selDlrBkngDate)],
                    ['Order No', d.selingInfo.selOrdNo], ['HMI Inv. No', d.selingInfo.selHmiInvcNo],
                    ['HMI Inv. Date', C.fmtDate(d.selingInfo.selHmiInvcDate)], ['Colors', [d.selingInfo.selExtrlColrCode, d.selingInfo.selIntrlColrCode].filter(Boolean).join(' / ')]
                ]) : '<div class="np-empty-mini">No Selling Info record.</div>')
            },
            {
                key: 'custHist', label: 'Customer History', count: (d.custHistory || []).length,
                html: tableCard('Customer History Records', adaptiveTable([
                    { key: 'custNo', label: 'Cust No' }, { key: 'custName', label: 'Customer Name' },
                    { key: 'custMoblNo', label: 'Mobile' }, { key: 'custEmail', label: 'E-mail' }, { key: 'dlrNo', label: 'Dealer' }
                ], d.custHistory || [], { emptyText: 'No customer history.' }))
            },
            {
                key: 'cng', label: 'CNG',
                html: card('CNG Kit Details', d.cngInfo ? kvGrid([
                    ['Selling Dealer', d.cngInfo.cngSaleDlrNo], ['Delivery Date', C.fmtDate(d.cngInfo.cngDeliverytDate)],
                    ['ECM No', d.cngInfo.cngEcmNo], ['Injector No', d.cngInfo.cngInjectorNo],
                    ['Cylinder No', d.cngInfo.cngCyliderNo], ['Valve No', d.cngInfo.cngValveNo],
                    ['Fire Ext. No', d.cngInfo.cngFireExtNo], ['Regulator No', d.cngInfo.cngRegulatorNo]
                ]) : '<div class="np-empty-mini">No CNG kit record.</div>')
            }
        ];

        return {
            title: vin || 'Vehicle Details',
            subtitle: '',
            badge: deskInsights.badgeHtml,
            actions: deskInsights.headerSummaryHtml,
            bodyHtml: mainInfo + section('Vehicle Tabs — History, Warranties, Schemes & Sale Info', subTabsShell('veh', tabs, 'roHist'))
        };
    }

    // ─── 2. REPAIR ORDER ──────────────────────────────────────────────────────
    function renderRoDetail(d) {
        const r = d.roInfo || {};
        const roNo = r.roNo || '';
        const vinNo = r.vinNo || '';
        const modelCode = r.modelCode || '';
        const dlrNo = r.dlrNo || '';
        const isOpen = r.roStat === 'O';
        const actions = '';

        const card = (title, html, rightHtml = '') => `<div class="np-tab-card">${title ? `<div class="np-tab-card-head" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;"><span>${esc(title)}</span>${rightHtml ? `<span style="display:inline-flex;gap:5px;flex-wrap:wrap;">${rightHtml}</span>` : ''}</div>` : ''}<div class="np-tab-card-body">${html}</div></div>`;
        const tableCard = (title, html, rightHtml = '') => `<div class="np-tab-card np-tab-table-card">${title ? `<div class="np-tab-card-head" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;"><span>${esc(title)}</span>${rightHtml ? `<span style="display:inline-flex;gap:5px;flex-wrap:wrap;">${rightHtml}</span>` : ''}</div>` : ''}<div class="np-tab-card-body">${html}</div></div>`;

        const roHeadRight = [
            `<span class="np-vin-combo"><input type="text" id="npRoNoInput" class="np-input np-veh-vin-input" value="${esc(roNo)}" placeholder="R/O, VIN or Reg No" aria-label="R/O Number, VIN or Registration Number"><button type="button" class="np-sec-btn primary" data-ro-act="inquire" title="Inquire by R/O No, VIN, or Reg. No.">Inquire</button></span>`,
            `<button type="button" class="np-sec-btn" data-ro-act="clear" title="Clear input">Clear</button>`
        ].join('');

        const roToolbar = `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 10px;margin-bottom:10px;border-radius:10px;border:1px solid var(--border,#e2e8f0);background:var(--bg-base,#f8fafc);">
            <span style="display:inline-flex;gap:6px;flex-wrap:wrap;align-items:center;">
                <button type="button" class="np-sec-btn" data-ro-act="quickFill" data-ro="${esc(roNo)}" data-dlr="${esc(dlrNo)}"${isOpen ? '' : ' disabled'} title="F2/F3 Quick-Fill (Accidental Repair / General Checkup preset)">Quick Fill (F2/F3)</button>
                ${!roNo ? `<button type="button" class="np-sec-btn primary" data-ro-act="register" data-ro="${esc(roNo)}" data-dlr="${esc(dlrNo)}" title="Register new RO on live NDMS">Register</button>` : ''}
                ${roNo ? `<button type="button" class="np-sec-btn" id="npRoModifyBtn" data-ro-act="modify" data-ro="${esc(roNo)}" data-dlr="${esc(dlrNo)}"${isOpen ? '' : ' disabled'} title="${isOpen ? 'Modify editable RO fields' : 'Only Open ROs can be modified'}">Modify</button>` : ''}
                ${roNo ? `<button type="button" class="np-sec-btn primary" id="npRoSaveBtn" data-ro-act="save" data-ro="${esc(roNo)}" data-dlr="${esc(dlrNo)}" style="display:none;">Save</button>` : ''}
                ${roNo ? `<button type="button" class="np-sec-btn" id="npRoCancelEditBtn" data-ro-act="cancelEdit" style="display:none;">Cancel</button>` : ''}
            </span>
            <span style="display:inline-flex;gap:6px;flex-wrap:wrap;align-items:center;">
                ${roNo ? `<button type="button" class="np-sec-btn" data-ro-act="close" data-ro="${esc(roNo)}" data-dlr="${esc(dlrNo)}"${isOpen ? '' : ' disabled'} title="${isOpen ? 'Close RO (Normal / Clopen)' : 'Only Open ROs can be closed'}">Close</button>` : ''}
                ${roNo ? `<button type="button" class="np-sec-btn danger" data-remote-act="ui.roCancel" data-remote-payload='${esc(JSON.stringify({ roNo, dlrNo }))}'${isOpen ? '' : ' disabled'} title="${isOpen ? 'Cancel RO' : 'Only Open ROs can be cancelled'}">Cancel</button>` : ''}
                ${roNo ? `<button type="button" class="np-sec-btn" data-remote-act="ui.roReopen" data-remote-payload='${esc(JSON.stringify({ roNo, dlrNo }))}' title="Reopen RO (always enabled)">Reopen</button>` : ''}
                ${roNo ? `<button type="button" class="np-sec-btn primary" data-ro-act="downloadPdf" data-ro="${esc(roNo)}" data-dlr="${esc(dlrNo)}" title="Download Dealer Repair Order PDF">Dealer R/O PDF</button>` : ''}
            </span>
        </div>`;

        const amountsCard = section('Amounts', `<div class="np-kpi-strip" style="margin:0;">
            <div class="np-kpi"><span>Part Amt</span><b>${esc(C.fmtAmt(r.partAmt))}</b></div>
            <div class="np-kpi"><span>Labor Amt</span><b>${esc(C.fmtAmt(r.labrAmt))}</b></div>
            <div class="np-kpi"><span>Other Amt</span><b>${esc(C.fmtAmt(r.othrAmt))}</b></div>
            <div class="np-kpi accent"><span>Total Amt</span><b>${esc(C.fmtAmt(r.totAmt))}</b></div>
            <div class="np-kpi"><span>Total Approved Amt</span><b>${esc(C.fmtAmt(r.totAppAmt))}</b></div>
        </div>`);

        const isoDateTime = v => {
            if (!v) return '';
            const s = String(v).trim();
            const dmy = s.match(/^(\d{2})[.\/](\d{2})[.\/](\d{4})(?:[ T](\d{2}):(\d{2}))?/);
            if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}T${dmy[4] || '00'}:${dmy[5] || '00'}`;
            const d = (typeof v === 'number') ? new Date(v) : new Date(s.replace(' ', 'T'));
            if (isNaN(d.getTime())) return '';
            const pad = n => String(n).padStart(2, '0');
            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
        };
        const roInp = (id, val, type = 'text', extra = '') => `<input type="${type}" id="${id}" data-ro-field="1" class="np-input np-ro-inline-inp" data-orig="${esc(val)}" value="${esc(val)}" disabled ${extra}>`;
        const roSel = (id, opts, val, ddSrc = '', displayFallback = '') => {
            const srcAttr = ddSrc ? ` data-dd-src="${esc(ddSrc)}" data-dd-val="${esc(val)}" data-dd-fallback="${esc(displayFallback)}"` : '';
            return `<select id="${id}" data-ro-field="1" class="np-input np-ro-inline-inp" data-orig="${esc(val)}"${srcAttr} disabled>${opts}</select>`;
        };
        const imgSectionMap = {
            milg: 'ndms.file.ser.serc.romilgimg',
            vin: 'ndms.file.ser.serc.rovinimg',
            campaign: 'ndms.file.ser.serc.rocampaignimg',
            part: 'ndms.file.ser.serc.roclaimpartimg'
        };
        const imgUploadCell = (slot, fileName, docId = '', fileNo = '1', extraAttrs = '') => {
            const sectionKey = slot.startsWith('part_') ? 'part' : slot;
            const fSec = imgSectionMap[sectionKey] || '';
            const nameTxt = fileName ? esc(fileName) : (docId ? 'Uploaded' : 'No image');
            const btns = [];
            if (docId) {
                const payload = esc(JSON.stringify({ fileDocNo: docId, fileSection: fSec, fileNo: fileNo || '1', fileName: fileName || (slot + '.jpg'), slot, roNo, dlrNo, partJson: extraAttrs.includes('data-part-json') ? '1' : '' }));
                btns.push(`<button type="button" class="np-sec-btn" data-ro-preview-img='${payload}' title="Preview uploaded image" style="height:22px;padding:0 6px;font-size:10.5px;">Preview</button>`);
                btns.push(`<button type="button" class="np-sec-btn" data-ro-dl-img='${payload}' title="Download uploaded image" style="height:22px;padding:0 6px;font-size:10.5px;">Download</button>`);
                if (isOpen) {
                    btns.push(`<button type="button" class="np-sec-btn danger" data-ro-del-img='${payload}'${extraAttrs} title="Delete uploaded image" style="height:22px;padding:0 6px;font-size:10.5px;">Delete</button>`);
                }
            }
            if (roNo) {
                btns.push(`<button type="button" class="np-sec-btn" data-ro-upload-img="${esc(slot)}" data-ro="${esc(roNo)}" data-dlr="${esc(dlrNo)}"${extraAttrs}${isOpen ? '' : ' disabled'} style="height:22px;padding:0 7px;font-size:10.5px;">Upload</button>`);
            }
            return `<span style="display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap;"><span id="npImgLabel_${esc(slot)}" style="white-space:normal;overflow-wrap:anywhere;">${nameTxt}</span><span style="display:inline-flex;gap:3px;flex-wrap:wrap;">${btns.join('')}</span></span>`;
        };
        const singleOpt = (val, lbl) => `<option value="${esc(val)}" selected>${esc(lbl || val || 'Select')}</option>`;
        const roChk = (id, label, checked, editable = true) => {
            const on = checked === 'Y' || checked === true || checked === 1 || checked === '1';
            return `<label class="np-flag${on ? ' on' : ''}" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;line-height:1.25;white-space:nowrap;flex-shrink:0;cursor:${editable ? 'pointer' : 'default'};"><input type="checkbox" id="${id}"${editable ? ' data-ro-field="1"' : ''} data-orig="${on ? 'Y' : 'N'}"${on ? ' checked' : ''} disabled style="margin:0;width:13px;height:13px;flex-shrink:0;"><span>${esc(label)}</span></label>`;
        };
        const ynOpts = val => `<option value="N"${val !== 'Y' ? ' selected' : ''}>No</option><option value="Y"${val === 'Y' ? ' selected' : ''}>Yes</option>`;

        // Clean, organized grouped cards inside Repair Order Details (no read-only clutter or duplicate amounts!)
        const roCardStatus = card('Status & Assignment', kvGrid([
            ['R/O No', r.roNo, { mono: true }],
            ['R/O Date', C.fmtDateTime(r.roDate)],
            ['Status', C.codeLabel(C.RO_STATUSES, r.roStat)],
            ['New RO Status', roSel('npRoStatNew', singleOpt(r.roStatNew || '', r.roStatNew || '—'), r.roStatNew || '', 'roStatusNewList', r.roStatNew || ''), { html: true }],
            ['Work Type', roSel('npRoWorkType', C.optionsHtml(C.WORK_TYPES, r.workType, 'Select'), r.workType || '', 'workTypeList'), { html: true }],
            ['Visit Type', [r.vstName || r.vstType, r.vstSeq].filter(Boolean).join(' #')],
            ['Work in Progress', C.codeLabel(C.WORK_PROC_STATUSES, r.procStat)],
            ['Incident Type', roSel('npRoInctType', singleOpt(r.inctType || '', r.inctType || '—'), r.inctType || '', 'inctTypeList', r.inctType || ''), { html: true }],
            ['Svc Adv.', roSel('npRoSaEmp', singleOpt(r.saEmpNo || '', r.saEmpName || r.saEmpNo || '—'), r.saEmpNo || '', 'svcAdvList', r.saEmpName || r.saEmpNo || ''), { html: true }],
            ['Tech. Name', roSel('npRoTech1', singleOpt(r.tchnEmpNo || '', r.tchnEmpName || r.tchnEmpNo || '—'), r.tchnEmpNo || '', 'techList', r.tchnEmpName || r.tchnEmpNo || ''), { html: true }],
            ['Tech. Name B', roSel('npRoTech2', singleOpt(r.tchnEmpNo2 || '', r.tchnEmpNo2 || '—'), r.tchnEmpNo2 || '', 'techList', r.tchnEmpNo2 || ''), { html: true }],
            ['Tech. Name C', roSel('npRoTech3', singleOpt(r.tchnEmpNo3 || '', r.tchnEmpNo3 || '—'), r.tchnEmpNo3 || '', 'techList', r.tchnEmpNo3 || ''), { html: true }],
            ['UC Category', C.codeLabel(C.USED_CAR_CATEGORIES, r.usedCarYn) || '—']
        ]));

        const roCardTiming = card('Timing, Mileage & Estimates', kvGrid([
            ['Mileage', roInp('npRoMilg', r.milg ?? '', 'number'), { html: true }],
            ['Estimate No', r.estmtNo],
            ['Estimate Amt', roInp('npRoEstmtAmt', r.estmtAmt ?? '', 'number'), { html: true }],
            ['Prom. Time', roInp('npRoPromDate', isoDateTime(r.promDate), 'datetime-local'), { html: true }],
            ['Actual Time', C.fmtDateTime(r.roFnshDate) || '—'],
            ['Revised Prom. Time', roInp('npRoRevPromDate', isoDateTime(r.revPromDate), 'datetime-local'), { html: true }],
            ['Tag No', roInp('npRoTagNo', r.tagNo || ''), { html: true }],
            ['Delay Reason', roSel('npRoDelayCode', singleOpt(r.delayRsnCode || '', r.delayRsnRmkrs || r.delayRsnCode || '—'), r.delayRsnCode || '', 'delyRsnList', r.delayRsnRmkrs || r.delayRsnCode || ''), { html: true }],
            ['Courtesy Car', roSel('npRoCcYn', ynOpts(r.ccYn), r.ccYn || 'N'), { html: true }],
            ['RO Open Reason', r.evhcReason]
        ]));

        const roCardInspect = card('Inspection & Service Options', kvGrid([
            ['FI Done', roSel('npRoFiDone', ynOpts(r.fiDone), r.fiDone || 'N'), { html: true }],
            ['FI Name', roSel('npRoFiName', singleOpt(r.fiName || '', r.fiName || '—'), r.fiName || '', 'finalInsList', r.fiName || ''), { html: true }],
            ['Road Test', roSel('npRoRtDone', ynOpts(r.rtDone), r.rtDone || 'N'), { html: true }],
            ['Road Tester Name', roSel('npRoRtName', singleOpt(r.rtName || '', r.rtName || '—'), r.rtName || '', 'techAdvrList', r.rtName || ''), { html: true }],
            ['Pick - Drop', roSel('npRoPickDrop', ynOpts(r.pickDrop), r.pickDrop || 'N'), { html: true }],
            ['Mobile Service', roSel('npRoMobSer', C.optionsHtml(C.MOBILE_SER_LIST, r.mobileSer, 'Select'), r.mobileSer || ''), { html: true }],
            ['No Job Done', roSel('npRoNoJob', ynOpts(r.noJobYn), r.noJobYn || 'N'), { html: true }],
            ['Customer Wait', roSel('npRoCustWait', ynOpts(r.custWaitYn), r.custWaitYn || 'N'), { html: true }],
            ['Quick Service', roSel('npRoQkSvc', ynOpts(r.qkSvc), r.qkSvc || 'N'), { html: true }],
            ['QS Type Confirm', roSel('npRoQsType', singleOpt(r.qsType || '', r.qsType || '—'), r.qsType || '', 'quickSvcList', r.qsType || ''), { html: true }]
        ]) +
            `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;margin-top:9px;padding-top:8px;border-top:1px dashed var(--border,#e2e8f0);">` +
            `<div><div style="font-size:10.5px;font-weight:700;color:var(--text-muted,#64748b);margin-bottom:4px;">Service Info (Read-only)</div><div class="np-flag-strip" style="margin:0;">${[
                ['HCCP', r.hccpYn], ['Ext. Wty', r.extWartYn], ['CNG', r.cngYn], ['RSA', r.rsaYn],
                ['TMA', r.tmaYn], ['HyBuy', r.hybuyYn], ['Night Svc', r.nightServiceYn], ['Referral', r.referralYn]
            ].map(([lbl, v]) => roChk('npFlag_' + lbl.replace(/\W+/g, ''), lbl, v, false)).join('')}</div></div>` +
            `<div><div style="font-size:10.5px;font-weight:700;color:var(--text-muted,#64748b);margin-bottom:4px;">Additional Info (Editable)</div><div class="np-flag-strip" style="margin:0;">${[
                roChk('npRoMobSvcYn', 'Mobile Svc', r.mobSvcYn, true),
                roChk('npRoDryWashYn', 'Dry Wash', r.dryWashYn, true),
                roChk('npRoErsYn', 'ERS', r.ersYn, true),
                roChk('npRoNoneYn', 'None', r.noneYn, true)
            ].join('')}</div></div></div>`);

        const roCardImages = card('Uploaded Images', `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px;">
            <div class="np-kv"><div class="np-kv-k">Mileage Image</div><div class="np-kv-v">${imgUploadCell('milg', r.milgImgName || r.milgFileDocName, r.milgImgDocId || '', r.milgImgNo || '1')}</div></div>
            <div class="np-kv"><div class="np-kv-k">VIN Image</div><div class="np-kv-v">${imgUploadCell('vin', r.vinImgName || r.vinFileDocName, r.vinImgDocId || '', r.vinImgNo || '1')}</div></div>
            <div class="np-kv"><div class="np-kv-k">Campaign Image</div><div class="np-kv-v">${imgUploadCell('campaign', r.campaignImgName || r.campaignFileDocName, r.campaignImgDocId || '', r.campaignImgNo || '1')}</div></div>
        </div>`);

        const core = section('Repair Order Details', roToolbar + roCardStatus, { headRight: roHeadRight });

        // Tab Group 1: Car Info / Campaigns / TMA / AMC / Free Service (matches live NDMS tab strip 1)
        const addToLaborBtn = (row, srcType) => roNo
            ? `<button type="button" class="np-sec-btn primary" data-ro-add-scheme='${esc(JSON.stringify({ roNo, dlrNo, srcType, row }))}'${isOpen ? '' : ' disabled'}>+ Labor</button>`
            : '';

        const topTabs = [
            {
                key: 'car', label: 'Car Info',
                html: card('Car & Dealer Info', kvGrid([
                    ['VIN', r.vinNo, { mono: true }],
                    ['Reg. No', r.rgstnNo],
                    ['Model', r.modelCode],
                    ['Sale Date', C.fmtDate(r.saleDate)],
                    ['Dealer', [r.dlrNo, r.dlrName].filter(Boolean).join(' · ')],
                    ['Owner No', r.custNo],
                    ['Owner Name', r.custName],
                    ['SA Mobile', r.saMobNo]
                ]))
            },
            {
                key: 'svcCmpn', label: 'Service Based', count: (d.serviceCampaigns || []).length,
                html: tableCard('Service-Based Campaigns', adaptiveTable([
                    { key: 'campnNo', label: 'Campaign No' },
                    { key: 'campnDesc', label: 'Description', render: x => `<span class="np-scheme-desc">${esc(x.campnDesc || '')}</span>` },
                    { key: 'applyStrtDate', label: 'TSB Date', render: x => esc(C.fmtDate(x.applyStrtDate)) },
                    { key: 'applyFnshDate', label: 'End Date', render: x => esc(C.fmtDate(x.applyFnshDate)) },
                    { key: '_act', label: 'Add', render: x => addToLaborBtn(x, 'SVC_CAMP') }
                ], d.serviceCampaigns || [], { emptyText: 'No service-based campaigns.' }))
            },
            {
                key: 'cmplCmpn', label: 'Complaint Based', count: (d.complaintCampaigns || []).length,
                html: tableCard('Complaint-Based Campaigns', adaptiveTable([
                    { key: 'campnNo', label: 'Campaign No' },
                    { key: 'campnDesc', label: 'Description', render: x => `<span class="np-scheme-desc">${esc(x.campnDesc || '')}</span>` },
                    { key: 'applyStrtDate', label: 'TSB Date', render: x => esc(C.fmtDate(x.applyStrtDate)) },
                    { key: 'applyFnshDate', label: 'End Date', render: x => esc(C.fmtDate(x.applyFnshDate)) },
                    { key: '_act', label: 'Add', render: x => addToLaborBtn(x, 'CMPL_CAMP') }
                ], d.complaintCampaigns || [], { emptyText: 'No complaint-based campaigns.' }))
            },
            {
                key: 'tma', label: 'TMA', count: (d.tmaCampaigns || []).length,
                html: tableCard('TMA Schemes', adaptiveTable([
                    { key: 'schmNo', label: 'Scheme No' },
                    { key: 'campnDesc', label: 'Description', render: x => `<span class="np-scheme-desc">${esc(x.campnDesc || '')}</span>` },
                    { key: '_act', label: 'Add', render: x => addToLaborBtn(x, 'TMA') }
                ], d.tmaCampaigns || [], { emptyText: 'No TMA schemes.' }))
            },
            {
                key: 'amc', label: 'AMC', count: (d.amcInfo || []).length,
                html: tableCard('AMC Plans', adaptiveTable([
                    { key: 'amcNo', label: 'AMC No' },
                    { key: 'startMilg', label: 'Start KM', align: 'right' },
                    { key: 'endMilg', label: 'End KM', align: 'right' },
                    { key: 'amcDesc', label: 'Description', render: x => `<span class="np-scheme-desc">${esc(x.amcDesc || '')}</span>` },
                    { key: 'applyStrtDate', label: 'Start', render: x => esc(C.fmtDate(x.applyStrtDate)) },
                    { key: 'applyFnshDate', label: 'End', render: x => esc(C.fmtDate(x.applyFnshDate)) },
                    { key: '_act', label: 'Add', render: x => addToLaborBtn(x, 'AMC') }
                ], d.amcInfo || [], { emptyText: 'No AMC plans.' }))
            },
            {
                key: 'fsv', label: 'Free Service', count: (d.freeServices || []).length,
                html: tableCard('Free Service Coupons', adaptiveTable([
                    { key: 'svcType', label: 'Type' },
                    { key: 'campnDesc', label: 'Description', render: x => `<span class="np-scheme-desc">${esc(x.campnDesc || '')}</span>` },
                    { key: '_act', label: 'Add', render: x => addToLaborBtn(x, 'FSV') }
                ], d.freeServices || [], { emptyText: 'No free service coupons.' }))
            }
        ];

        // Tab Group 2: Cust. Demand / Labor / Part / Consumable Part / Deferred Jobs (matches live NDMS tab strip 3)
        const delRowBtn = (kind, row) => roNo
            ? `<button type="button" class="np-sec-btn danger" data-ro-del-row='${esc(JSON.stringify({ roNo, dlrNo, kind, row }))}'${isOpen ? '' : ' disabled'} title="Remove line">−</button>`
            : '';

        const roCtx = esc(JSON.stringify({ roNo, dlrNo, vinNo, modelCode, workType: r.workType || '' }));

        const jobTabs = [
            {
                key: 'demands', label: 'Cust. Demand', count: (d.demands || []).length,
                html: tableCard('Customer Demands', adaptiveTable([
                    { key: 'dmndGrpCode', label: 'Category', render: x => esc(C.codeLabel(C.ROAD_FLAGS, x.dmndGrpCode)) },
                    { key: 'dmndCode', label: 'Code' },
                    { key: 'dmndName', label: 'Description' },
                    { key: 'remark', label: 'Remark' },
                    { key: '_del', label: '', render: x => delRowBtn('dmnd', x) }
                ], d.demands || [], { emptyText: 'No customer demands.' }),
                roNo ? `<button type="button" class="np-sec-btn primary" data-ro-open-add="dmnd" data-ro-ctx='${roCtx}'${isOpen ? '' : ' disabled'}>+ Add Demand</button>` : '')
            },
            {
                key: 'labor', label: 'Labor', count: (d.labor || []).length,
                html: tableCard('Labor Lines', adaptiveTable([
                    { key: 'labrOrgCode', label: 'Labor Code', render: x => esc(x.labrOrgCode || x.labrCode) },
                    { key: 'labrName', label: 'Description' },
                    { key: 'techName', label: 'Tech' },
                    { key: 'issTypeCode', label: 'Issue', render: x => esc(C.codeLabel(C.ISSUE_TYPES, x.issTypeCode)) },
                    { key: 'clmTypeCode', label: 'Claim Type', render: x => esc(x.clmTypeCode ? C.codeLabel(C.CLAIM_TYPES, x.clmTypeCode) : '—') },
                    { key: 'labrRate', label: 'Rate', align: 'right' },
                    { key: 'labrQty', label: 'Qty', align: 'right' },
                    { key: 'labrTotAmt', label: 'Total', align: 'right', render: x => esc(C.fmtAmt(x.labrTotAmt || x.labrAmt)) },
                    { key: 'sacCode', label: 'SAC' },
                    { key: '_act', label: 'Edit / Del', render: x => `<span style="display:inline-flex;gap:3px;">${roNo ? `<button type="button" class="np-sec-btn" data-ro-edit-line='${esc(JSON.stringify({ roNo, dlrNo, kind: 'labr', row: x }))}'${isOpen ? '' : ' disabled'} style="height:22px;padding:0 6px;font-size:10.5px;">Edit</button>` : ''}${delRowBtn('labr', x)}</span>` }
                ], d.labor || [], { emptyText: 'No labor lines.' }),
                roNo ? `<button type="button" class="np-sec-btn primary" data-ro-open-add="labr" data-ro-ctx='${roCtx}'${isOpen ? '' : ' disabled'}>+ Add Labor</button>` : '')
            },
            {
                key: 'parts', label: 'Part', count: (d.parts || []).length,
                html: tableCard('Parts Lines', adaptiveTable([
                    { key: 'partNo', label: 'Part No' },
                    { key: 'partDesc', label: 'Description' },
                    { key: 'issTypeCode', label: 'Issue', render: x => esc(C.codeLabel(C.ISSUE_TYPES, x.issTypeCode)) },
                    { key: 'clmTypeCode', label: 'Claim Type', render: x => esc(x.clmTypeCode ? C.codeLabel(C.CLAIM_TYPES, x.clmTypeCode) : '—') },
                    { key: 'partQty', label: 'Qty', align: 'right' },
                    { key: 'partListPrce', label: 'List Price', align: 'right', render: x => esc(C.fmtAmt(x.partListPrce)) },
                    { key: 'partAmt', label: 'Amt', align: 'right', render: x => esc(C.fmtAmt(x.partAmt)) },
                    { key: 'taxPer', label: 'Tax %', align: 'right' },
                    { key: 'hsnCode', label: 'HSN' },
                    { key: '_img', label: 'Image', render: x => x.issTypeCode === 'C' ? imgUploadCell('part_' + (x.rnum || x.partNo || '0'), x.reppImgDocName || '', x.reppImgDocId || '', x.reppImgFileNo || '1', ` data-part-json='${esc(JSON.stringify(x))}'`) : '—' },
                    { key: '_edit', label: 'Edit', render: x => roNo ? `<button type="button" class="np-sec-btn" data-ro-edit-line='${esc(JSON.stringify({ roNo, dlrNo, kind: 'part', row: x }))}'${isOpen ? '' : ' disabled'} style="height:22px;padding:0 6px;font-size:10.5px;">Edit</button>` : '' }
                ], d.parts || [], { emptyText: 'No part lines.' }),
                roNo ? `<button type="button" class="np-sec-btn primary" data-ro-act="syncParts" data-ro="${esc(roNo)}" data-dlr="${esc(dlrNo)}"${isOpen ? '' : ' disabled'}>Sync Parts</button>` : '')
            },
            {
                key: 'consum', label: 'Consumable Part', count: (d.consumableParts || []).length,
                html: tableCard('Consumable Parts', adaptiveTable([
                    { key: 'partNo', label: 'Part No' },
                    { key: 'partName', label: 'Name' },
                    { key: 'unitCode', label: 'Unit', render: x => esc(C.codeLabel(C.CONSUM_UNITS, x.unitCode)) },
                    { key: 'amt', label: 'Amt', align: 'right', render: x => esc(C.fmtAmt(x.amt)) },
                    { key: 'totAmt', label: 'Total', align: 'right', render: x => esc(C.fmtAmt(x.totAmt)) },
                    { key: '_del', label: '', render: x => delRowBtn('consum', x) }
                ], d.consumableParts || [], { emptyText: 'No consumable parts.' }),
                roNo ? `<button type="button" class="np-sec-btn primary" data-ro-open-add="consum" data-ro-ctx='${roCtx}'${isOpen ? '' : ' disabled'}>+ Add Consumable</button>` : '')
            },
            {
                key: 'dfed', label: 'Deferred Jobs', count: (d.deferredJobs || []).length,
                html: tableCard('Deferred Jobs', adaptiveTable([
                    { key: 'grpCode', label: 'Category' },
                    { key: 'defdCode', label: 'Demand Code' },
                    { key: 'defdName', label: 'Description' },
                    { key: 'remark', label: 'Remark' },
                    { key: '_del', label: '', render: x => delRowBtn('dfed', x) }
                ], d.deferredJobs || [], { emptyText: 'No deferred jobs.' }),
                roNo ? `<button type="button" class="np-sec-btn primary" data-ro-open-add="dfed" data-ro-ctx='${roCtx}'${isOpen ? '' : ' disabled'}>+ Add Deferred Job</button>` : '')
            }
        ];

        return {
            title: roNo || 'Repair Order',
            subtitle: [r.rgstnNo, r.vinNo, r.custName].filter(Boolean).join(' · '),
            badge: pill(C.codeLabel(C.RO_STATUSES, r.roStat), C.statusTone(r.roStat)),
            actions,
            bodyHtml:
                core +
                section('Vehicle / Campaigns / TMA / AMC / Free Service', subTabsShell('ro_top', topTabs, 'car')) +
                section('Timing, Mileage & Estimates', roCardTiming) +
                section('Uploaded Images', roCardImages) +
                section('Inspection & Service Options', roCardInspect) +
                amountsCard +
                section('Cust. Demand / Labor / Part / Consumable Part / Deferred Jobs', subTabsShell('ro_job', jobTabs, 'labor'))
        };
    }

    // ─── 3. REPAIR ORDER HISTORY ──────────────────────────────────────────────
    function renderRoHistDetail(d) {
        const r = d.roInfo || {};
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
        ]), { headRight: npInquireHead('npRoHistNoInput', r.roNo || '', 'R/O No', 'repair_order_hist', 'roNo') });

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
            actions: '',
            bodyHtml: head + section('Labor / Part / Demand / Deferred', subTabsShell('roh', tabs, 'labor'))
        };
    }

    // ─── SHARED ORGANIZED DETAIL HELPERS (Inquire Bar / Toolbar / File Preview) ──
    function npDetailCard(title, html, rightHtml = '') {
        return `<div class="np-tab-card">${title ? `<div class="np-tab-card-head" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;"><span>${esc(title)}</span>${rightHtml ? `<span style="display:inline-flex;gap:5px;flex-wrap:wrap;">${rightHtml}</span>` : ''}</div>` : ''}<div class="np-tab-card-body">${html}</div></div>`;
    }
    function npInquireHead(inputId, val, placeholder, screenKey, fieldKey) {
        return `<span class="np-vin-combo"><input type="text" id="${esc(inputId)}" class="np-input np-veh-vin-input" value="${esc(val)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}"><button type="button" class="np-sec-btn primary" data-scr-inquire="${esc(screenKey)}" data-scr-inp="${esc(inputId)}" data-scr-field="${esc(fieldKey)}">Inquire</button></span><button type="button" class="np-sec-btn" data-scr-clear="${esc(inputId)}">Clear</button>`;
    }
    function npToolbar(leftBtns, rightBtns) {
        return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 10px;margin-bottom:10px;border-radius:10px;border:1px solid var(--border,#e2e8f0);background:var(--bg-base,#f8fafc);"><span style="display:inline-flex;gap:6px;flex-wrap:wrap;align-items:center;">${leftBtns.filter(Boolean).join('')}</span><span style="display:inline-flex;gap:6px;flex-wrap:wrap;align-items:center;">${rightBtns.filter(Boolean).join('')}</span></div>`;
    }
    function npFileRow(label, fileName, docId, fileNo, fileSection, canUpload, uploadMeta = {}) {
        const nameTxt = fileName ? esc(fileName) : (docId ? 'Uploaded' : 'No file');
        const btns = [];
        if (docId) {
            const p = esc(JSON.stringify({ fileDocNo: docId, fileSection, fileNo: fileNo || '1', fileName: fileName || (label.replace(/\W+/g, '_') + '.jpg') }));
            btns.push(`<button type="button" class="np-sec-btn" data-ro-preview-img='${p}' style="height:22px;padding:0 6px;font-size:10.5px;">Preview</button>`);
            btns.push(`<button type="button" class="np-sec-btn" data-ro-dl-img='${p}' style="height:22px;padding:0 6px;font-size:10.5px;">Download</button>`);
        }
        if (canUpload && uploadMeta.slot) {
            const up = esc(JSON.stringify(Object.assign({ fileSection }, uploadMeta)));
            if (docId) {
                const delP = esc(JSON.stringify(Object.assign({ fileDocNo: docId, fileSection, fileNo: fileNo || '1', fileName: fileName || (label.replace(/\W+/g, '_') + '.jpg') }, uploadMeta)));
                btns.push(`<button type="button" class="np-sec-btn danger" data-scr-del-img='${delP}' style="height:22px;padding:0 6px;font-size:10.5px;">Delete</button>`);
            }
            btns.push(`<button type="button" class="np-sec-btn" data-scr-upload-img='${up}' style="height:22px;padding:0 7px;font-size:10.5px;">Upload</button>`);
        }
        return `<div class="np-kv"><div class="np-kv-k">${esc(label)}</div><div class="np-kv-v"><span id="npFileRow_${esc(uploadMeta.slot || label.replace(/\W+/g, '_'))}" style="display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap;"><span class="np-file-lbl" style="white-space:normal;overflow-wrap:anywhere;">${nameTxt}</span><span class="np-file-btns" style="display:inline-flex;gap:3px;flex-wrap:wrap;">${btns.join('')}</span></span></div></div>`;
    }
    function npEditInp(id, val, grp, type = 'text') {
        return `<input type="${type}" id="${esc(id)}" data-edit-grp="${esc(grp)}" class="np-input np-ro-inline-inp" data-orig="${esc(val)}" value="${esc(val)}" disabled>`;
    }
    function npEditSel(id, opts, val, grp) {
        return `<select id="${esc(id)}" data-edit-grp="${esc(grp)}" class="np-input np-ro-inline-inp" data-orig="${esc(val)}" disabled>${opts}</select>`;
    }
    function npEditArea(id, val, grp) {
        return `<textarea id="${esc(id)}" data-edit-grp="${esc(grp)}" class="np-input np-ro-inline-inp" data-orig="${esc(val)}" disabled rows="2" style="height:auto;padding:5px 7px;resize:vertical;">${esc(val)}</textarea>`;
    }

    // ─── 4. WARRANTY CLAIM (STATUS + YTP PUNCH MODE) ──────────────────────────
    function renderWarrantyDetail(d) {
        const c = d.clmInfo || {};
        const clmNo = c.clmNo || '';
        const clmStat = c.clmStat || '';
        const isYtp = !clmNo && (!!d.isYtp || !!c.roNo);
        const canModify = isYtp || ['O', 'D', 'R'].includes(clmStat);
        const canCancel = !isYtp && ['O', 'R'].includes(clmStat);
        const canReverse = !isYtp && ['S', 'E', 'A', 'F'].includes(clmStat);
        const canNotElig = !isYtp && clmStat === 'O';
        const dlrNo = c.clmDlrNo || '';
        const clmVer = c.clmVer || '1';
        const ytpDis = isYtp ? '' : ' disabled';
        const ytpInp = (id, val, type = 'text') => `<input type="${type}" id="${esc(id)}" data-edit-grp="wty" class="np-input np-ro-inline-inp" data-orig="${esc(val)}" value="${esc(val)}"${ytpDis}>`;
        const ytpSel = (id, opts, val) => `<select id="${esc(id)}" data-edit-grp="wty" class="np-input np-ro-inline-inp" data-orig="${esc(val)}"${ytpDis}>${opts}</select>`;
        const ytpArea = (id, val) => `<textarea id="${esc(id)}" data-edit-grp="wty" class="np-input np-ro-inline-inp" data-orig="${esc(val)}"${ytpDis} rows="2" style="height:auto;padding:5px 7px;resize:vertical;">${esc(val)}</textarea>`;

        const toolbar = isYtp
            ? npToolbar(
                [
                    `<span class="np-badge info">Claim YTP — Ready to Punch</span>`,
                    `<button type="button" class="np-sec-btn primary" id="npWtyRegisterBtn" data-wty-register="1">Register Claim</button>`
                ],
                []
            )
            : npToolbar(
                [
                    clmNo ? `<button type="button" class="np-sec-btn" id="npWtyModifyBtn" data-scr-edit-on="wty"${canModify ? '' : ' disabled'}>Modify</button>` : '',
                    clmNo ? `<button type="button" class="np-sec-btn primary" id="npWtySaveBtn" data-wty-save='${esc(JSON.stringify({ clmNo, roNo: c.roNo, dlrNo, clmVer }))}' style="display:none;">Save</button>` : '',
                    clmNo ? `<button type="button" class="np-sec-btn" id="npWtyCancelEditBtn" data-scr-edit-off="wty" style="display:none;">Cancel</button>` : ''
                ],
                [
                    clmNo ? `<button type="button" class="np-sec-btn danger" data-remote-act="ui.wtyCancel" data-remote-payload='${esc(JSON.stringify({ clmNo, roNo: c.roNo, invcNo: c.invcNo, hmpDlrYn: c.hmpDlrYn, dlrNo, clmVer }))}'${canCancel ? '' : ' disabled'}>Cancel Claim</button>` : '',
                    clmNo ? `<button type="button" class="np-sec-btn" data-remote-act="ui.wtyReverse" data-remote-payload='${esc(JSON.stringify({ clmNo, dlrNo }))}'${canReverse ? '' : ' disabled'}>Reverse</button>` : '',
                    clmNo ? `<button type="button" class="np-sec-btn danger" data-remote-act="ui.wtyNotEligible" data-remote-payload='${esc(JSON.stringify({ clmNo, dlrNo }))}'${canNotElig ? '' : ' disabled'}>Mark Not Eligible</button>` : ''
                ]
            );

        const cardClaim = npDetailCard('Claim Header & Status', kvGrid([
            ['Claim No', clmNo || '(New — Yet To Punch)', { mono: true }],
            ['Claim Date', C.fmtDate(c.clmDate) || '—'],
            ['Claim Type', C.codeLabel(C.CLAIM_TYPES, c.clmType)],
            ['Claim Status', isYtp ? 'Yet To Punch (YTP)' : C.codeLabel(C.CLAIM_STATUSES, clmStat)],
            ['Invoice No', c.invcNo, { mono: true }],
            ['Invoice Status', c.invcStatus],
            ['Invoice Date', C.fmtDate(c.invcDate)],
            ['Rcv. Date', C.fmtDate(c.rcveDate)],
            ['Sub Claim / Scheme', [c.subClaimName, c.schmNo].filter(Boolean).join(' · ')],
            ['Category', C.codeLabel(C.USED_CAR_CATEGORIES, c.usedFlag)],
            ['Batch Code', ytpInp('npWtyBatch', c.batchNo || ''), { html: true }],
            ['Versions', d.versionHistoryCnt || '0'],
            ['IRN No', c.irnNo, { mono: true, full: !!c.irnNo }]
        ]));

        const isSpares = c.clmType === 'S';
        const prevRoVal = c.prvsRoNo || '';
        const prevRoDtIso = c.prvRoDt ? (/^\d{4}-\d{2}-\d{2}/.test(String(c.prvRoDt)) ? String(c.prvRoDt).slice(0, 10) : (String(c.prvRoDt).match(/^(\d{2})\.(\d{2})\.(\d{4})$/) ? String(c.prvRoDt).replace(/^(\d{2})\.(\d{2})\.(\d{4})$/, '$3-$2-$1') : '')) : '';
        const prevRoHtml = `<span style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;"><input type="text" id="npWtyPrvsRoNo" data-edit-grp="wty" class="np-input np-ro-inline-inp" data-orig="${esc(prevRoVal)}" value="${esc(prevRoVal)}" placeholder="${isSpares ? 'Required for Spares Warranty' : 'Previous R/O No'}" style="width:155px;" readonly><input type="date" id="npWtyPrvRoDt" data-edit-grp="wty" class="np-input np-ro-inline-inp" data-orig="${esc(prevRoDtIso)}" value="${esc(prevRoDtIso)}" title="Previous R/O Date" style="width:130px;" readonly><input type="text" id="npWtyPrvRoMilg" data-edit-grp="wty" class="np-input np-ro-inline-inp" data-orig="${esc(c.prvRoMilg || '')}" value="${esc(c.prvRoMilg || '')}" placeholder="Mileage" style="width:90px;" readonly>${(canModify && (isSpares || isYtp)) ? `<button type="button" class="np-sec-btn primary" data-wty-pick-prev-ro="1" style="height:24px;padding:0 8px;font-size:10.5px;">Search R/O</button>` : ''}${canModify && prevRoVal ? `<button type="button" class="np-sec-btn" data-wty-clear-prev-ro="1" style="height:24px;padding:0 7px;font-size:10.5px;">Clear</button>` : ''}</span>`;

        const cardVeh = npDetailCard('Vehicle & R/O Reference', kvGrid([
            ['VIN', c.vinNo, { mono: true }],
            ['Model / Variant', [c.modelCode, c.vrntCode].filter(Boolean).join(' / ')],
            ['Engine No', c.engneNo, { mono: true }],
            ['R/O No', c.roNo, { mono: true }],
            ['R/O Open → Close', `${C.fmtDate(c.roDate)} → ${C.fmtDate(c.roClseDate)}`],
            ['Sale / Prod Date', `${C.fmtDate(c.saleDate)} / ${C.fmtDate(c.prodDate)}`],
            ['Mileage', c.milg ? C.fmtNum(c.milg) + ' km' : '—'],
            ['PWA Approval No', c.pwaAprvlNo, { mono: true }],
            [isSpares ? 'Previous R/O*' : 'Previous R/O', prevRoHtml, { html: true, full: true }]
        ]));

        const ntrFieldHtml = `<span style="display:flex;gap:4px;align-items:center;"><input type="text" id="npWtyNtrCode" data-edit-grp="wty" class="np-input np-ro-inline-inp" data-orig="${esc(c.ntrCode || '')}" value="${esc(c.ntrCode || '')}" placeholder="Code" style="width:74px;"${ytpDis}><input type="text" id="npWtyNtrCodeName" class="np-input np-ro-inline-inp" value="${esc(c.ntrCodeName || '')}" placeholder="Description" readonly style="flex:1;">${canModify ? `<button type="button" class="np-sec-btn primary" data-wty-pick-nature="1" style="height:24px;padding:0 8px;font-size:10.5px;">Select</button>` : ''}</span>`;
        const causeFieldHtml = `<span style="display:flex;gap:4px;align-items:center;"><input type="text" id="npWtyCauseCode" data-edit-grp="wty" class="np-input np-ro-inline-inp" data-orig="${esc(c.causeCode || '')}" value="${esc(c.causeCode || '')}" placeholder="Code" style="width:74px;"${ytpDis}><input type="text" id="npWtyCauseCodeName" class="np-input np-ro-inline-inp" value="${esc(c.causeCodeName || '')}" placeholder="Description" readonly style="flex:1;">${canModify ? `<button type="button" class="np-sec-btn primary" data-wty-pick-cause="1" style="height:24px;padding:0 8px;font-size:10.5px;">Select</button>` : ''}</span>`;

        const cardCodes = npDetailCard('Causal Part, Labor & Diagnosis Codes', kvGrid([
            ['Causal Part / Qty', `${c.causePartNo || '—'} × ${c.causePartQty || '—'}`],
            ['Main Labor / Qty', `${c.mainLabrOrgCode || c.mainLabrCode || '—'} × ${c.mainLabrQty || '—'}`],
            ['Nature Code*', ntrFieldHtml, { html: true, full: true }],
            ['Cause Code*', causeFieldHtml, { html: true, full: true }],
            ['Sublet Type', ytpSel('npWtySublt', C.optionsHtml(C.SUBLET_TYPES, c.subltCode, 'Select'), c.subltCode || ''), { html: true }],
            ['Vendor Code', ytpSel('npWtyVndr', C.optionsHtml(C.TRANSPORTERS, c.vndrNo, 'Select'), c.vndrNo || ''), { html: true }],
            ['DTC Code 1', ytpInp('npWtyDtc1', c.dtcCode1 || ''), { html: true }],
            ['DTC Code 2', ytpInp('npWtyDtc2', c.dtcCode2 || ''), { html: true }],
            ['DTC Code 3', ytpInp('npWtyDtc3', c.dtcCode3 || ''), { html: true }]
        ]));

        const cardRemarks = npDetailCard('Remarks & Diagnosis', kvGrid([
            ['Problem Desc*', ytpArea('npWtyPrblm', c.prblmRmrks || ''), { html: true, full: true }],
            ['Customer Complaints', ytpArea('npWtyCustCmp', c.custComplaints || ''), { html: true, full: true }],
            ['Tech. Diagnosis', ytpArea('npWtyTechDiag', c.techDiagnosis || ''), { html: true, full: true }],
            ['Repair Description', ytpArea('npWtyRepDesc', c.repairDescription || ''), { html: true, full: true }],
            ['Rejection Remarks', c.rejectRemarks || c.wclmRejecRmark, { full: true }],
            ['Not Eligible Reason', c.claimRejectRemarks, { full: true }]
        ]));

        const cardImages = npDetailCard('Images & Attachments', `<input type="hidden" id="npWtyFileDocNo" value="${esc(c.fileDocNo || c.fileDocId || '')}"><input type="hidden" id="npWtyFileNo" value="${esc(c.fileNo || '1')}"><input type="hidden" id="npWtyFileName" value="${esc(c.fileName || c.fileDocName || '')}"><input type="hidden" id="npWtyVinImgDocId" value="${esc(c.vinImgDocId || c.vinImgdoc || '')}"><input type="hidden" id="npWtyMilgImgDocId" value="${esc(c.milgImgDocId || c.milgImgdoc || '')}"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px;">
            ${npFileRow('Attached File', c.fileName || c.fileDocName, c.fileDocNo || c.fileDocId || '', c.fileNo || '1', 'ndms.file.ser.sere.claim', canModify, { slot: 'claim', screen: 'wty', isYtp: isYtp ? 1 : 0, clmNo, roNo: c.roNo, dlrNo, clmVer })}
            ${npFileRow('VIN Image', c.vinImgName, c.vinImgDocId || c.vinImgdoc || '', c.vinImgNo || '1', 'ndms.file.ser.serc.rovinimg', canModify, { slot: 'vin', screen: 'wty', isYtp: isYtp ? 1 : 0, clmNo, roNo: c.roNo, dlrNo, clmVer })}
            ${npFileRow('Mileage Image', c.milgImgName, c.milgImgDocId || c.milgImgdoc || '', c.milgImgNo || '1', 'ndms.file.ser.serc.romilgimg', canModify, { slot: 'milg', screen: 'wty', isYtp: isYtp ? 1 : 0, clmNo, roNo: c.roNo, dlrNo, clmVer })}
        </div>`);

        const amountsCard = section('Amounts', `<div class="np-kpi-strip" style="margin:0;">
            <div class="np-kpi"><span>Part (+Tax)</span><b>${esc(C.fmtAmt(c.partAmt))}</b><small>${esc(C.fmtAmt(c.partTax))}</small></div>
            <div class="np-kpi"><span>Labor (+Tax)</span><b>${esc(C.fmtAmt(c.labrAmt))}</b><small>${esc(C.fmtAmt(c.labrTax))}</small></div>
            <div class="np-kpi"><span>Sublet (+Tax)</span><b>${esc(C.fmtAmt(c.subltAmt))}</b><small>${esc(C.fmtAmt(c.subltTax))}</small></div>
            <div class="np-kpi"><span>Total Tax</span><b>${esc(C.fmtAmt(c.totalTax))}</b></div>
            <div class="np-kpi accent"><span>Grand Total</span><b>${esc(C.fmtAmt(c.totalAmt))}</b></div>
        </div>`);

        const tabs = [
            {
                key: 'labor', label: 'Labor', count: (d.labor || []).length,
                html: npDetailCard('Labor Lines', adaptiveTable([
                    { key: 'labrOrgCode', label: 'Labor Code', render: x => esc(x.labrOrgCode || x.labrCode) },
                    { key: 'labrName', label: 'Description' },
                    { key: 'mainYn', label: 'Main / Affected', render: (x, idx) => {
                        const cur = (x.mainYn === 'Y' || x.mainYn === 'N') ? x.mainYn : ((idx === 0 && !(d.labor || []).some(l => l.mainYn === 'Y')) ? 'Y' : 'N');
                        return isYtp
                            ? `<select class="np-input np-ro-inline-inp" data-wty-main-labr="${idx}" style="min-width:96px;height:26px;" aria-label="Main or Affected labor"><option value="">—</option><option value="Y"${cur === 'Y' ? ' selected' : ''}>Main</option><option value="N"${cur === 'N' ? ' selected' : ''}>Affected</option></select>`
                            : esc(x.mainYn === 'Y' ? 'Main' : (x.mainYn === 'N' ? 'Affected' : '—'));
                    } },
                    { key: 'labrQty', label: 'Qty', align: 'right' },
                    { key: 'labrAmt', label: 'Amt', align: 'right', render: x => esc(C.fmtAmt(x.labrAmt)) },
                    { key: 'labrTaxAmt', label: 'Tax', align: 'right', render: x => esc(C.fmtAmt(x.labrTaxAmt)) },
                    { key: 'labrTotAmt', label: 'Total', align: 'right', render: x => esc(C.fmtAmt(x.labrTotAmt)) },
                    { key: 'sacCode', label: 'SAC' }
                ], d.labor || [], { emptyText: 'No claim labor.' }))
            },
            {
                key: 'parts', label: 'Parts', count: (d.parts || []).length,
                html: npDetailCard('Part Lines', adaptiveTable([
                    { key: 'partNo', label: 'Part No' }, { key: 'partDesc', label: 'Description' },
                    { key: 'causeYn', label: 'Causal / Affected', render: (x, idx) => {
                        const cur = (x.causeYn === 'Y' || x.causeYn === 'N') ? x.causeYn : ((idx === 0 && !(d.parts || []).some(p => p.causeYn === 'Y')) ? 'Y' : 'N');
                        return isYtp
                            ? `<select class="np-input np-ro-inline-inp" data-wty-causal-part="${idx}" style="min-width:102px;height:26px;" aria-label="Causal or Affected part"><option value="">—</option><option value="Y"${cur === 'Y' ? ' selected' : ''}>Causal</option><option value="N"${cur === 'N' ? ' selected' : ''}>Affected</option></select>`
                            : esc(x.causeYn === 'Y' ? 'Causal' : (x.causeYn === 'N' ? 'Affected' : '—'));
                    } },
                    { key: 'partQty', label: 'Qty', align: 'right' },
                    { key: 'partAmt', label: 'Amt', align: 'right', render: x => esc(C.fmtAmt(x.partAmt)) },
                    { key: 'partTaxAmt', label: 'Tax', align: 'right', render: x => esc(C.fmtAmt(x.partTaxAmt)) },
                    { key: 'partTotAmt', label: 'Total', align: 'right', render: x => esc(C.fmtAmt(x.partTotAmt)) },
                    { key: 'hsnCode', label: 'HSN' },
                    { key: '_img', label: 'Image', render: x => {
                        const docId = x.partImgDocId || x.reppImgDocId || '';
                        const fileNo = x.partImgFileNo || x.reppImgFileNo || '1';
                        const fileName = x.partImgDocName || x.reppImgDocName || (x.partNo + '.jpg');
                        if (!docId) return '—';
                        const payload = esc(JSON.stringify({ fileDocNo: docId, fileSection: 'ndms.file.ser.serc.roclaimpartimg', fileNo, fileName }));
                        return `<span style="display:inline-flex;gap:3px;"><button type="button" class="np-sec-btn" data-ro-preview-img='${payload}' style="height:22px;padding:0 6px;font-size:10.5px;">Preview</button><button type="button" class="np-sec-btn" data-ro-dl-img='${payload}' style="height:22px;padding:0 6px;font-size:10.5px;">DL</button></span>`;
                    } }
                ], d.parts || [], { emptyText: 'No claim parts.' }))
            },
            {
                key: 'irn', label: 'IRN Detail', count: (d.irnDetail || []).length,
                html: npDetailCard('IRN Details', adaptiveTable([
                    { key: 'irnDmsSubTranScreen', label: 'Screen' }, { key: 'irnDmsSubIncidentno', label: 'Incident' },
                    { key: 'irnTrantype', label: 'Type' }, { key: 'irnIrnNo', label: 'IRN No' },
                    { key: 'irnDate', label: 'Date', render: x => esc(C.fmtDateTime(x.irnDate)) }
                ], d.irnDetail || [], { emptyText: 'No IRN details.' }))
            }
        ];

        const topSec = section(isYtp ? 'Warranty Claim Punch (YTP)' : 'Warranty Claim Details', toolbar + cardClaim + cardVeh + cardCodes + cardRemarks + cardImages, {
            headRight: npInquireHead('npWtyNoInput', clmNo || c.roNo || '', isYtp ? 'R/O No' : 'Claim No', 'warranty_claim', isYtp ? 'roNo' : 'clmNo')
        });

        return {
            title: clmNo || c.roNo || 'Warranty Claim',
            subtitle: [c.vinNo, c.roNo, C.codeLabel(C.CLAIM_TYPES, c.clmType)].filter(Boolean).join(' · '),
            badge: isYtp ? pill('Yet To Punch', 'info') : pill(C.codeLabel(C.CLAIM_STATUSES, clmStat), C.statusTone(clmStat)),
            actions: '',
            bodyHtml: topSec + amountsCard + section('Labor / Parts / IRN', subTabsShell('wty', tabs, 'labor'))
        };
    }

    // ─── 5. FREIGHT CLAIM ─────────────────────────────────────────────────────
    function renderFreightDetail(d) {
        const f = d.frghtInfo || {};
        const frNo = f.frghtClmNo || '';
        const frStat = f.frghtClmStat || '';
        const canModify = ['O', 'R', 'M'].includes(frStat);
        const canCancel = frStat === 'O';
        const isoDate = v => v ? String(v).slice(0, 10) : '';

        const toolbar = npToolbar(
            [
                frNo ? `<button type="button" class="np-sec-btn" id="npFrModifyBtn" data-scr-edit-on="fr"${canModify ? '' : ' disabled'}>Modify</button>` : '',
                frNo ? `<button type="button" class="np-sec-btn primary" id="npFrSaveBtn" data-fr-save='${esc(JSON.stringify({ frghtClmNo: frNo }))}' style="display:none;">Save</button>` : '',
                frNo ? `<button type="button" class="np-sec-btn" id="npFrCancelEditBtn" data-scr-edit-off="fr" style="display:none;">Cancel</button>` : ''
            ],
            [
                frNo ? `<button type="button" class="np-sec-btn danger" data-remote-act="ui.freightCancel" data-remote-payload='${esc(JSON.stringify({ frghtClmNo: frNo }))}'${canCancel ? '' : ' disabled'}>Cancel Claim</button>` : ''
            ]
        );

        const cardHeader = npDetailCard('Freight Claim Header', kvGrid([
            ['Freight Claim No', f.frghtClmNo, { mono: true }],
            ['Claim Date', C.fmtDate(f.frghtDate)],
            ['Claim Status', C.codeLabel(C.CLAIM_STATUSES, frStat)],
            ['Freight Month', f.frghtMonth],
            ['Invoice No', f.invNo, { mono: true }],
            ['Invoice Date', C.fmtDate(f.invDate)],
            ['SAC Code', f.sacCode || '996812'],
            ['Send To GSTN', f.sendToGstn],
            ['IRN No', f.irnNo, { mono: true, full: !!f.irnNo }]
        ]));

        const cardTrans = npDetailCard('Transport & Consignment', kvGrid([
            ['Transporter', npEditSel('npFrTrn', C.optionsHtml(C.TRANSPORTERS, f.trntrNo, 'Select'), f.trntrNo || '', 'fr'), { html: true }],
            ['Send To', npEditSel('npFrSend', C.optionsHtml(C.SEND_TO_LIST, f.sendToCode, 'Select'), f.sendToCode || '', 'fr'), { html: true }],
            ['Consignment No', npEditInp('npFrCns', f.cnsmtNo || '', 'fr'), { html: true }],
            ['Consignment Date', npEditInp('npFrCnsDt', isoDate(f.cnsmtDate), 'fr', 'date'), { html: true }],
            ['No. of Packages', npEditInp('npFrPkg', f.pcgkCnt ?? '', 'fr', 'number'), { html: true }],
            ['Claimed Amount', npEditInp('npFrAmt', f.frghtAmt ?? '', 'fr', 'number'), { html: true }],
            ['By Hand', npEditSel('npFrByHand', `<option value="N"${f.byHandYn!=='Y'?' selected':''}>No</option><option value="Y"${f.byHandYn==='Y'?' selected':''}>Yes</option>`, f.byHandYn || 'N', 'fr'), { html: true }],
            ['Remarks', npEditArea('npFrRmk', f.rmrks || '', 'fr'), { html: true, full: true }]
        ]));

        const cardFile = npDetailCard('Attached Document', npFileRow('Freight File', f.fileDocName, f.fileDocId || '', f.fileNo || '1', 'ndms.file.ser.sere.freight', canModify, { slot: 'freight', screen: 'freight', frghtClmNo: frNo }));

        const amountsCard = section('Amounts', `<div class="np-kpi-strip" style="margin:0;">
            <div class="np-kpi"><span>Claimed Amt</span><b>${esc(C.fmtAmt(f.frghtAmt))}</b></div>
            <div class="np-kpi"><span>Tax (${esc(f.taxRate ?? '0')}%)</span><b>${esc(C.fmtAmt(f.taxAmt))}</b></div>
            <div class="np-kpi"><span>SGST / CGST / IGST</span><b>${esc(C.fmtAmt(f.sgstTaxAmt))} / ${esc(C.fmtAmt(f.cgstTaxAmt))} / ${esc(C.fmtAmt(f.igstTaxAmt))}</b></div>
            <div class="np-kpi accent"><span>Approved Amt</span><b>${esc(C.fmtAmt(f.frghtAprvlAmt))}</b></div>
        </div>`);

        const parts = section('Pending / Dispatched Claim Parts', adaptiveTable([
            { key: 'clmNo', label: 'Claim No' },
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
            title: frNo || 'Freight Claim',
            subtitle: [f.invNo, C.codeLabel(C.TRANSPORTERS, f.trntrNo), f.cnsmtNo].filter(Boolean).join(' · '),
            badge: pill(C.codeLabel(C.CLAIM_STATUSES, frStat), C.statusTone(frStat)),
            actions: '',
            bodyHtml: section('Freight Claim Details', toolbar + cardHeader + cardTrans + cardFile, {
                headRight: npInquireHead('npFrNoInput', frNo, 'Freight Claim No', 'freight_claim', 'frghtClmNo')
            }) + amountsCard + parts + irn
        };
    }

    // ─── 6. PWA REQUEST ───────────────────────────────────────────────────────
    function renderPwaDetail(d) {
        const p = d.pwaInfo || {};
        const pwaNo = p.pwaRqstNo || '';
        const pwaStat = p.pwaStat || '';
        const canModify = ['O', 'R'].includes(pwaStat);
        const isoDate = v => v ? String(v).slice(0, 10) : '';
        const pwaTypes = [p.pwaType1, p.pwaType2, p.pwaType3, p.pwaType4, p.pwaType5, p.pwaType6]
            .filter(Boolean).map(t => C.codeLabel(C.PWA_TYPES, t)).join(', ');

        const toolbar = npToolbar(
            [
                pwaNo ? `<button type="button" class="np-sec-btn" id="npPwaModifyBtn" data-scr-edit-on="pwa"${canModify ? '' : ' disabled'}>Modify</button>` : '',
                pwaNo ? `<button type="button" class="np-sec-btn primary" id="npPwaSaveBtn" data-pwa-save='${esc(JSON.stringify({ pwaRqstNo: pwaNo }))}' style="display:none;">Save</button>` : '',
                pwaNo ? `<button type="button" class="np-sec-btn" id="npPwaCancelEditBtn" data-scr-edit-off="pwa" style="display:none;">Cancel</button>` : '',
                pwaNo ? `<button type="button" class="np-sec-btn primary" data-pwa-submit='${esc(JSON.stringify({ pwaRqstNo: pwaNo }))}'${canModify ? '' : ' disabled'}>Submit</button>` : ''
            ],
            [
                pwaNo ? `<button type="button" class="np-sec-btn danger" data-remote-act="ui.pwaCancel" data-remote-payload='${esc(JSON.stringify({ pwaRqstNo: pwaNo }))}'${canModify ? '' : ' disabled'}>Cancel PWA</button>` : ''
            ]
        );

        const cardHeader = npDetailCard('PWA Request Header', kvGrid([
            ['PWA No', p.pwaRqstNo, { mono: true }],
            ['PWA Date', C.fmtDate(p.pwaDate)],
            ['PWA Status', C.codeLabel(C.PWA_STATUSES, pwaStat)],
            ['Approval No', p.pwaAprvlNo, { mono: true }],
            ['Approval Date', C.fmtDate(p.pwaAprvlDate)],
            ['Approver / Send To', p.pwaAprvlName || p.aprvlHmiEmpNo],
            ['Inspected Date', npEditInp('npPwaInspDt', isoDate(p.ispctDate), 'pwa', 'date'), { html: true }],
            ['Submission Date', C.fmtDate(p.submtDate)],
            ['PWA Types', pwaTypes || '—', { full: true }]
        ]));

        const cardVeh = npDetailCard('Vehicle, R/O & Customer Info', kvGrid([
            ['VIN', p.vinNo, { mono: true }],
            ['Reg. No', p.rgstnNo],
            ['Model', p.modelCode],
            ['Sale Date', C.fmtDate(p.saleDate)],
            ['R/O No', p.roNo, { mono: true }],
            ['R/O Date', C.fmtDate(p.roDate)],
            ['Mileage / Last', `${C.fmtNum(p.milg)} / ${C.fmtNum(p.lastMilg)}`],
            ['Causal Part', [p.causePartNo, p.causePartName].filter(Boolean).join(' — ')],
            ['Customer', [p.custNo, p.custName].filter(Boolean).join(' · ')],
            ['Service Advisor', p.saEmpName || p.saEmpNo],
            ['Category / Sub-Cat', [C.codeLabel(C.USED_CAR_CATEGORIES, p.usedCarYn1), C.codeLabel(C.USED_CAR_CATEGORIES, p.usedCarYn)].filter(Boolean).join(' / ')],
            ['Total Op / Tax%', `${p.vinDiff || '—'} / ${p.taxPrcnt || '—'}%`],
            ['Repeat Part Count', p.repeatPartCnt],
            ['Previous R/O', [p.prvRoNo, C.fmtDate(p.prvRoDate), p.prvMilg ? C.fmtNum(p.prvMilg) + ' km' : ''].filter(Boolean).join(' · '), { full: true }]
        ]));

        const costRows = [
            { item: 'Part', dlr: npEditInp('npPwaDlrPart', p.dlrRqstPartAmt ?? '', 'pwa', 'number'), clm: C.fmtAmt(p.rqstPartAmt), ded: (p.ddtnPartPrcnt ?? '—') + '%', ref: C.fmtAmt(p.aprvlPartAmt) },
            { item: 'Labor', dlr: npEditInp('npPwaDlrLabr', p.dlrRqstLabrAmt ?? '', 'pwa', 'number'), clm: C.fmtAmt(p.rqstLabrAmt), ded: (p.ddtnLabrPrcnt ?? '—') + '%', ref: C.fmtAmt(p.aprvlLabrAmt) },
            { item: 'Sublet', dlr: npEditInp('npPwaDlrSublt', p.dlrRqstSubltAmt ?? '', 'pwa', 'number'), clm: C.fmtAmt(p.rqstSubltAmt), ded: (p.ddtnSubltPrcnt ?? '—') + '%', ref: C.fmtAmt(p.aprvlSubltAmt) },
            { item: 'Total', dlr: esc(C.fmtAmt(p.dlrRqstTotAmt)), clm: C.fmtAmt(p.rqstTotAmt), ded: (p.ddtnTotPrcnt ?? '—') + '%', ref: C.fmtAmt(p.aprvlTotAmt) }
        ];
        const cardCost = npDetailCard('PWA Type & Cost Breakdown', adaptiveTable([
            { key: 'item', label: 'Cost Head', render: x => `<b>${esc(x.item)}</b>` },
            { key: 'dlr', label: 'Dealer Req. Amt', align: 'right', render: x => x.dlr },
            { key: 'clm', label: 'Claimed (Inc. Tax)', align: 'right' },
            { key: 'ded', label: 'Deduction %', align: 'right' },
            { key: 'ref', label: 'Ref / Approved', align: 'right' }
        ], costRows, {}));

        const cardFile = npDetailCard('Attached Document', npFileRow('PWA File', p.fileDocName, p.fileDocId || '', p.fileNo || '1', 'ndms.file.ser.sere.pwa', canModify, { slot: 'pwa', screen: 'pwa', pwaRqstNo: pwaNo }));

        const cardRemarks = npDetailCard('Remarks & Approval Chain', kvGrid([
            ['Condition', npEditArea('npPwaCond', p.condDsctn || '', 'pwa'), { html: true, full: true }],
            ['Cause', npEditArea('npPwaCause', p.causeDsctn || '', 'pwa'), { html: true, full: true }],
            ['Pre. Svc History', npEditArea('npPwaPrevSvc', p.prvsSvcHstrDsctn || '', 'pwa'), { html: true, full: true }],
            ['Dealer Remarks', npEditArea('npPwaDlrRmk', p.dlrRmrks || '', 'pwa'), { html: true, full: true }],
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
            title: pwaNo || 'PWA Request',
            subtitle: [p.vinNo, p.roNo, p.pwaAprvlNo].filter(Boolean).join(' · '),
            badge: pill(C.codeLabel(C.PWA_STATUSES, pwaStat), C.statusTone(pwaStat)),
            actions: '',
            bodyHtml: section('PWA Request Details', toolbar + cardHeader + cardVeh + cardFile, {
                headRight: npInquireHead('npPwaNoInput', pwaNo, 'PWA No', 'pwa_request', 'pwaRqstNo')
            }) + section('Cost Breakdown', cardCost) + section('Remarks & Approval Chain', cardRemarks) + npn
        };
    }

    // ─── 7. ACL (APPLICATION OF CLAIM LIST) ───────────────────────────────────
    function renderAclDetail(d) {
        const a = d.aclInfo || {};
        const aclNo = a.aclNo || '';
        const aclStat = a.aclStat || '';
        const canModify = aclStat === 'O';
        const canSubmit = aclStat === 'O';
        const canSubCancel = aclStat === 'S';
        const canDelete = aclStat === 'O';

        const toolbar = npToolbar(
            [
                aclNo ? `<button type="button" class="np-sec-btn" id="npAclModifyBtn" data-scr-edit-on="acl"${canModify ? '' : ' disabled'}>Modify</button>` : '',
                aclNo ? `<button type="button" class="np-sec-btn primary" id="npAclSaveBtn" data-acl-save='${esc(JSON.stringify({ aclNo }))}' style="display:none;">Save</button>` : '',
                aclNo ? `<button type="button" class="np-sec-btn" id="npAclCancelEditBtn" data-scr-edit-off="acl" style="display:none;">Cancel</button>` : '',
                aclNo ? `<button type="button" class="np-sec-btn primary" data-remote-act="ui.aclSubmit" data-remote-payload='${esc(JSON.stringify({ aclNo }))}'${canSubmit ? '' : ' disabled'}>Submit ACL</button>` : ''
            ],
            [
                aclNo ? `<button type="button" class="np-sec-btn danger" data-remote-act="ui.aclSubmitCancel" data-remote-payload='${esc(JSON.stringify({ aclNo }))}'${canSubCancel ? '' : ' disabled'}>Submit Cancel</button>` : '',
                aclNo ? `<button type="button" class="np-sec-btn danger" data-remote-act="ui.aclDelete" data-remote-payload='${esc(JSON.stringify({ aclNo }))}'${canDelete ? '' : ' disabled'}>Delete ACL</button>` : ''
            ]
        );

        const head = section('ACL Details', toolbar + npDetailCard('Header & Submission', kvGrid([
            ['ACL No', aclNo, { mono: true }],
            ['ACL Date', C.fmtDate(a.aclDate)],
            ['Status', C.codeLabel(C.ACL_STATUSES, aclStat)],
            ['Submission Date', C.fmtDate(a.rqstDate)],
            ['No. of Selected Claims', a.rqstClmCnt ?? (d.claims ? d.claims.length : '—')],
            ['Submission Amount', C.fmtAmt(a.rqstClmAmt)],
            ['Used Flag', a.usedFlag],
            ['Remark', npEditArea('npAclRmk', a.rmrks || '', 'acl'), { html: true, full: true }]
        ])), { headRight: npInquireHead('npAclNoInput', aclNo, 'ACL No', 'acl', 'aclNo') });

        const list = section('Linked / Pending Claim Details', adaptiveTable([
            { key: 'clmNo', label: 'Claim No' },
            { key: 'clmType', label: 'Type', render: r => esc(C.codeLabel(C.CLAIM_TYPES, r.clmType)) },
            { key: 'clmDate', label: 'Claim Date', render: r => esc(C.fmtDate(r.clmDate)) },
            { key: 'clmAmt', label: 'Claim Amt', align: 'right', render: r => esc(C.fmtAmt(r.clmAmt)) },
            { key: 'invcNo', label: 'Invoice No' },
            { key: 'invcDate', label: 'Invoice Date', render: r => esc(C.fmtDate(r.invcDate)) }
        ], d.claims || [], { emptyText: 'No linked claims in this ACL.' }), { count: (d.claims || []).length });

        return {
            title: aclNo || 'ACL Detail',
            subtitle: [C.fmtDate(a.aclDate), C.fmtAmt(a.rqstClmAmt)].filter(Boolean).join(' · '),
            badge: pill(C.codeLabel(C.ACL_STATUSES, aclStat), C.statusTone(aclStat)),
            actions: '',
            bodyHtml: head + list
        };
    }

    // ─── 8. REPAIR BILLING ────────────────────────────────────────────────────
    function renderBillingDetail(d) {
        const b = d.detail || {};
        const billNo = b.bilngNo || '';
        const roNo = b.roNo || '';
        const bStat = b.stat || '';
        const canCancelBill = ['P', 'F', 'Y'].includes(bStat);

        const toolbar = npToolbar(
            [
                `<span style="font-size:11px;color:var(--text-muted,#64748b);font-weight:700;">Status: ${esc(b.statNm || C.codeLabel(C.BILL_STATUSES, bStat) || '—')}</span>`
            ],
            [
                (billNo || roNo) ? `<button type="button" class="np-sec-btn danger" data-bill-cancel='${esc(JSON.stringify({ roNo, bilngNo: billNo }))}'${canCancelBill ? '' : ' disabled'}>Cancel Bill</button>` : ''
            ]
        );

        const cardSummary = npDetailCard('Billing Summary (Amt Inc Tax)', kvGrid([
            ['Bill No', b.bilngNo, { mono: true }],
            ['Bill Date', C.fmtDateTime(b.billDate)],
            ['Bill Type', C.codeLabel(C.PMNT_TYPES, b.pmntType)],
            ['Bill Status', b.statNm || C.codeLabel(C.BILL_STATUSES, bStat)],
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

        const cardRo = npDetailCard('Repair Order & Customer Info', kvGrid([
            ['R/O No', b.roNo, { mono: true }],
            ['R/O Date → Close', `${C.fmtDate(b.roDate || b.roOpenDate)} → ${C.fmtDate(b.roClseDate)}`],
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
            ['State / City', [b.stcdNm, b.cityNm].filter(Boolean).join(' / ')]
        ]));

        const cardGate = npDetailCard('Gate Pass, Delivery & IRN Info', kvGrid([
            ['Gate Pass No / Date', [b.gatpsNo, C.fmtDateTime(b.gatpsDtime || b.gatpsDate)].filter(Boolean).join(' · ')],
            ['Rep. / Delivered To', [b.drvrCustName, b.dlvryCustName].filter(Boolean).join(' → ')],
            ['Issued / Auth By', [b.issEmpNo, b.athrtEmpNo].filter(Boolean).join(' / ')],
            ['IRN Cust Part / Labr', [b.irnNoP, b.irnNoL].filter(Boolean).join(' | '), { full: !!(b.irnNoP || b.irnNoL), mono: true }],
            ['IRN Ins Part / Labr', [b.irnNoIp, b.irnNoIl].filter(Boolean).join(' | '), { full: !!(b.irnNoIp || b.irnNoIl), mono: true }],
            ['IRN HMI Part / Labr', [b.irnNoHcp, b.irnNoHcl].filter(Boolean).join(' | '), { full: !!(b.irnNoHcp || b.irnNoHcl), mono: true }],
            ['Remark', b.remark, { full: true }]
        ]));

        const cardFile = npDetailCard('Attached Document', npFileRow('Billing File', b.fileDocName2, b.fileDocId2 || '', '1', 'ndms.file.ser.serd.robilling', false));

        const amountsCard = section('Amounts', `<div class="np-kpi-strip" style="margin:0;">
            <div class="np-kpi"><span>Part Total</span><b>${esc(C.fmtAmt(b.billPartTotAmt))}</b></div>
            <div class="np-kpi"><span>Labor Total</span><b>${esc(C.fmtAmt(b.billLabrTotAmt))}</b></div>
            <div class="np-kpi"><span>Other / Round Off</span><b>${esc(C.fmtAmt(b.billOthrAmt))}</b><small>Rnd ${esc(b.rndOffAmt ?? b.billRndOffAmt ?? '0')}</small></div>
            <div class="np-kpi"><span>Discounts (Cpn/AMC)</span><b>${esc(C.fmtAmt((parseFloat(b.dscntAmt ?? b.billDscntAmt ?? 0)+parseFloat(b.coupnAmt||0)+parseFloat(b.amcAmt||0))))}</b></div>
            <div class="np-kpi accent"><span>Bill Total</span><b>${esc(C.fmtAmt(b.billTotalAmt))}</b><small>Rcvd ${esc(C.fmtAmt(b.rcvdAmt))}</small></div>
        </div>`);

        const tabs = [
            {
                key: 'labor', label: 'Labor', count: (d.labor || []).length,
                html: npDetailCard('Billing Labor', adaptiveTable([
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
                ], d.labor || [], { emptyText: 'No billing labor lines.' }))
            },
            {
                key: 'parts', label: 'Part', count: (d.parts || []).length,
                html: npDetailCard('Billing Parts', adaptiveTable([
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
                ], d.parts || [], { emptyText: 'No billing part lines.' }))
            },
            {
                key: 'coupon', label: 'Coupon', count: (d.coupons || []).length,
                html: npDetailCard('Referral Coupons', adaptiveTable([
                    { key: 'couponNo', label: 'Coupon No', render: x => esc(x.couponNo || x.couponCode) },
                    { key: 'couponAmt', label: 'Amt', align: 'right', render: x => esc(C.fmtAmt(x.couponAmt)) },
                    { key: 'validFromDate', label: 'From', render: x => esc(C.fmtDate(x.validFromDate)) },
                    { key: 'validToDate', label: 'Till', render: x => esc(C.fmtDate(x.validToDate)) },
                    { key: 'refVin', label: 'Ref VIN' }
                ], d.coupons || [], { emptyText: 'No referral coupons.' }))
            },
            {
                key: 'mmp', label: 'MMP Coupon', count: (d.mmpCoupons || []).length,
                html: npDetailCard('MMP Coupons', adaptiveTable([
                    { key: 'subType', label: 'Offer Labor' },
                    { key: 'discountPercentage', label: 'Discount %', align: 'right' },
                    { key: 'couponType', label: 'Coupon Type' }
                ], d.mmpCoupons || [], { emptyText: 'No MMP coupons.' }))
            },
            {
                key: 'irn', label: 'IRN Detail', count: (d.irnDetail || []).length,
                html: npDetailCard('IRN Details', adaptiveTable([
                    { key: 'irnDmsSubTranScreen', label: 'Screen' }, { key: 'irnDmsSubIncidentno', label: 'Incident' },
                    { key: 'irnTrantype', label: 'Type' }, { key: 'irnIrnNo', label: 'IRN No' },
                    { key: 'irnDate', label: 'Date', render: x => esc(C.fmtDateTime(x.irnDate)) }
                ], d.irnDetail || [], { emptyText: 'No IRN details.' }))
            },
            {
                key: 'err', label: 'Errors', count: (d.errors || []).length,
                html: npDetailCard('Billing Errors', adaptiveTable([
                    { key: 'errDmsSubTranScreen', label: 'Screen' }, { key: 'errTrantype', label: 'Type' },
                    { key: 'errLogdate', label: 'Date', render: x => esc(C.fmtDateTime(x.errLogdate)) },
                    { key: 'errErrMsg', label: 'Error Message' }
                ], d.errors || [], { emptyText: 'No billing errors.' }))
            }
        ];

        return {
            title: billNo || roNo || 'Repair Billing',
            subtitle: [roNo, b.regNo, b.custFullName].filter(Boolean).join(' · '),
            badge: pill(b.statNm || C.codeLabel(C.BILL_STATUSES, bStat), C.statusTone(bStat)),
            actions: '',
            bodyHtml: section('Repair Billing Details', toolbar + cardSummary + cardRo + cardGate + cardFile, {
                headRight: npInquireHead('npBillNoInput', billNo || roNo, 'Bill / R/O No', 'repair_billing', billNo ? 'bilngNo' : 'roNo')
            }) + amountsCard + section('Labor / Part / Coupons / IRN / Errors', subTabsShell('bill', tabs, 'labor'))
        };
    }

    // ─── SCREEN DEFINITIONS REGISTRY (ALL 8 SCREENS) ──────────────────────────
    const SCREEN_DEFS = [
        {
            key: 'vehicle_manage',
            label: 'Vehicle Management',
            short: 'Vehicle',
            action: 'vehicle.search',
            detailAction: 'vehicle.detail',
            defaultFilters: () => ({ sMakerType: 'H', sSaleStrtDate: '', sSaleFnshDate: '', sVinNo: '', sRgstnNo: '', sCustName: '', sSaleDlrNo: '' }),
            filters: [
                // Hidden per user request; defaultFilters still sends sMakerType: 'H'
                // { name: 'sMakerType', label: 'Maker Type', type: 'select', options: C.MAKER_TYPES, allLabel: 'All' },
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
            label: 'Repair Order List',
            short: 'RO List',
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
            label: 'Repair Order History',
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
                { key: 'dlrNo', label: 'Dealer No' },
                { key: 'dlrName', label: 'Dealer Name' },
                { key: 'hstType', label: 'History Type' },
                { key: 'workType', label: 'Work Type', render: r => esc(C.codeLabel(C.WORK_TYPES, r.workType)) },
                { key: 'roStat', label: 'R/O Status', render: r => pill(C.codeLabel(C.RO_STATUSES, r.roStat), C.statusTone(r.roStat)) },
                { key: 'vinNo', label: 'VIN' },
                { key: 'rgstnNo', label: 'Reg. No' },
                { key: 'milg', label: 'Mileage', align: 'right', render: r => esc(C.fmtNum(r.milg)) },
                { key: 'custName', label: 'Customer' },
                { key: 'saEmpName', label: 'Service Advisor', render: r => esc(r.saEmpName || r.saEmpNo || '') },
                { key: 'estmtAmt', label: 'Est. Amt', align: 'right', render: r => esc(C.fmtAmt(r.estmtAmt)) },
                { key: 'totAmt', label: 'Billable Total', align: 'right', render: r => esc(C.fmtAmt(r.totAmt)) },
                { key: 'clseDate', label: 'Close Date', render: r => esc(C.fmtDate(r.clseDate)) },
                { key: 'spcMsgDsctn', label: 'Special Message' }
            ],
            cardBadgeIdx: 6,
            detailPayload: r => ({ roNo: r.roNo, dlrNo: r.dlrNo, vinNo: r.vinNo, hstType: r.hstType }),
            renderDetail: renderRoHistDetail
        },
        {
            key: 'warranty_claim',
            label: 'Warranty Claim',
            short: 'Warranty',
            listModes: [
                { key: 'status', label: 'Claim Status', action: 'wty.list' },
                {
                    key: 'ytp', label: 'Claim YTP', action: 'wty.ytpList',
                    cardBadgeIdx: 7,
                    columns: [
                        { key: 'roNo', label: 'R/O No', render: r => `<b>${esc(r.roNo)}</b>` },
                        { key: 'roDate', label: 'R/O Date', render: r => esc(C.fmtDate(r.roDate)) },
                        { key: 'clmTypeCode', label: 'Claim Type', render: r => esc(C.codeLabel(C.CLAIM_TYPES, r.clmTypeCode)) },
                        { key: 'vinNo', label: 'VIN' },
                        { key: 'milg', label: 'Mileage', align: 'right', render: r => esc(C.fmtNum(r.milg)) },
                        { key: 'campnNo', label: 'Campaign', render: r => esc(r.campnNo || '—') },
                        { key: 'usedFlag', label: 'Category', render: r => esc(C.codeLabel(C.USED_CAR_CATEGORIES, r.usedFlag)) },
                        { key: 'roStat', label: 'R/O Status', render: r => pill(C.codeLabel(C.RO_STATUSES, r.roStat), C.statusTone(r.roStat)) }
                    ]
                },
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
                { key: 'total', label: 'Est. Amt', align: 'right', render: r => esc(C.fmtAmt(r.totalAmt ?? ((parseFloat(r.labrAmt||0)+parseFloat(r.partAmt||0)+parseFloat(r.subltAmt||0)) || ''))) },
                { key: 'clmStat', label: 'Status', render: r => pill(C.codeLabel(C.CLAIM_STATUSES, r.clmStat || r.roStat), C.statusTone(r.clmStat || r.roStat)) }
            ],
            cardBadgeIdx: 7,
            detailPayload: r => r.clmNo ? { clmNo: r.clmNo, clmDlrNo: r.clmDlrNo, roNo: r.roNo, clmVer: r.clmVer || '1' } : { roNo: r.roNo, clmTypeCode: r.clmTypeCode || r.clmType || '', clmType: r.clmTypeCode || r.clmType || '' },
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
