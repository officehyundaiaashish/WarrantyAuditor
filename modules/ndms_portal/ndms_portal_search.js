/** NDMS Portal search contracts, validation and verified pagination. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.NdmsPortalSearch = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const PAGE_SIZE = 40;
    const MAX_FALLBACK_ROWS = 400;
    const code = value => String(value ?? '').trim().toUpperCase();
    const dateFormatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
    });

    function normalizeDate(value) {
        const text = String(value ?? '').trim();
        if (!text) return '';
        const match = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(text);
        if (!match) return null;
        const iso = `${match[1]}-${match[2]}-${match[3]}`;
        const date = new Date(iso + 'T00:00:00Z');
        return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
    }

    function dateOfRecord(value) {
        if (value === null || value === undefined || value === '') return null;
        const text = String(value).trim();
        if (/^\d{14}$/.test(text)) return normalizeDate(text.slice(0, 8));
        const dmy = /^(\d{2})[.\/](\d{2})[.\/](\d{4})/.exec(text);
        if (dmy) return normalizeDate(`${dmy[3]}-${dmy[2]}-${dmy[1]}`);
        const iso = normalizeDate(text);
        if (iso) return iso;
        if (/^\d{4}-\d{2}-\d{2}(?: |T)/.test(text) && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
            return normalizeDate(text.slice(0, 10));
        }
        const date = new Date(typeof value === 'number' || /^\d{13}$/.test(text) ? Number(value) : text);
        if (Number.isNaN(date.getTime())) return null;
        const parts = Object.fromEntries(dateFormatter.formatToParts(date).map(p => [p.type, p.value]));
        return `${parts.year}-${parts.month}-${parts.day}`;
    }

    function activeFilters(def, mode) {
        if (def.key !== 'warranty_claim') return def.filters;
        return def.filters.filter(field => {
            if (mode === 'ytp') return !['sClmStat', 'sClmNo'].includes(field.name);
            if (mode === 'not_eligible') return field.name !== 'sClmStat';
            return true;
        }).map(field => {
            if (mode === 'ytp' && field.name === 'sClaimFromDate') return { ...field, label: 'R/O From Date*' };
            if (mode === 'ytp' && field.name === 'sClaimToDate') return { ...field, label: 'R/O To Date*' };
            return field;
        });
    }

    // Presentation order only; native request fields and validation stay unchanged.
    function orderedFilters(def, mode) {
        const fields = activeFilters(def, mode);
        const rank = field => {
            if (field.type === 'date') return 0;
            if (field.type === 'text') {
                if (/vin(?:no)?$/i.test(field.name)) return 2;
                if (/r(?:e)?g(?:stn)?no$/i.test(field.name)) return 3;
                if (/cust/i.test(field.name)) return 4;
                if (/dlr/i.test(field.name)) return 5;
                return 1;
            }
            return field.type === 'select' ? 6 : 7;
        };
        return [...fields].sort((a, b) => rank(a) - rank(b));
    }

    function filterPlaceholder(field) {
        if (field.type === 'date') return 'YYYY-MM-DD';
        if (/vin(?:no)?$/i.test(field.name)) return 'VIN';
        if (/r(?:e)?g(?:stn)?no$/i.test(field.name)) return 'Reg. no.';
        return field.label.replace(/\*/g, '').replace(/R\/O/g, 'RO').trim();
    }

    function prepare(def, mode, filters, page) {
        const fields = activeFilters(def, mode);
        const values = {};
        const dates = [];
        for (const field of fields) {
            let value = String(filters[field.name] ?? '').trim();
            if (field.type === 'date') {
                value = normalizeDate(value);
                if (value === null) throw new Error(`Enter a valid ${field.label.replace('*', '')} (YYYY-MM-DD).`);
                if (!value && field.label.endsWith('*')) throw new Error(`${field.label.replace('*', '')} is required.`);
                dates.push(value);
            } else if (field.type === 'check') {
                value = value === 'true' || value === 'Y' ? 'Y' : 'N';
            } else if (field.type === 'select' && value && !Object.hasOwn(field.options || {}, value)) {
                throw new Error(`Select a valid ${field.label}.`);
            } else if (field.upper) {
                value = code(value);
            }
            if (/vin(?:no)?$/i.test(field.name) && value.length > 17) throw new Error('VIN must contain at most 17 characters.');
            values[field.name] = value;
        }
        if (dates[0] && dates[1] && dates[0] > dates[1]) throw new Error('The From Date must be on or before the To Date.');
        let action = def.action;
        let payload = { ...values, pageIndex: page, pageSize: PAGE_SIZE };
        if (def.listModes) {
            action = (def.listModes.find(item => item.key === mode) || def.listModes[0]).action;
            if (mode === 'ytp') {
                payload = {
                    pageIndex: page, pageSize: PAGE_SIZE,
                    sRoFromDate: values.sClaimFromDate, sRoToDate: values.sClaimToDate,
                    sRoNo: values.sClmRoNo, sRoVinNo: values.sClmVinNo,
                    sRoClmType: values.sClmType, sRoUsedFlag: values.sClmUsedFlag
                };
            } else if (mode === 'not_eligible') {
                payload.sClmStat = 'E';
            }
        }
        return { action, payload, values };
    }

    // Each visible result field is checked against its corresponding native filter.
    // Some native filters (such as billing payment type) are not projected by the
    // list endpoint. Those still travel to NDMS, and are checked when projected.
    const RULES = {
        'vehicle.search': {
            sVinNo: ['vinNo', 'vin'], sRgstnNo: ['rgstnNo', 'reg'], sCustName: ['custName', 'contains'],
            sMakerType: ['makerType'], sSaleDlrNo: ['saleDlrNo', 'optional'],
            sSaleStrtDate: ['saleDate', 'from'], sSaleFnshDate: ['saleDate', 'to']
        },
        'ro.list': {
            sVinNo: ['vinNo', 'vin'], sRgstnNo: ['rgstnNo', 'reg'], sRoNo: ['roNo'],
            sRoStrtDate: ['roDate', 'from'], sRoFnshDate: ['roDate', 'to'],
            sRoStat: ['roStat'], sWorkType: ['workType'], sModelCode: ['modelCode', 'model'],
            sUsedCarYn: ['usedCarYn'], mobileSer: ['mobileSer', 'mobile'], vhclUseType: ['vhclUseType']
        },
        'roHist.list': {
            sVinNo: ['vinNo', 'vin'], sRgstnNo: ['rgstnNo', 'reg'], sCustNo: ['custNo']
        },
        'wty.list': {
            sClmVinNo: ['vinNo', 'vin'], sClmRoNo: ['roNo'], sClmNo: ['clmNo'],
            sClaimFromDate: ['clmDate', 'from'], sClaimToDate: ['clmDate', 'to'],
            sClmStat: ['clmStat'], sClmType: ['clmType'], sClmUsedFlag: ['usedFlag']
        },
        'wty.ytpList': {
            sRoVinNo: ['vinNo', 'vin'], sRoNo: ['roNo'], sRoFromDate: ['roDate', 'from'],
            sRoToDate: ['roDate', 'to'], sRoClmType: ['clmTypeCode'], sRoUsedFlag: ['usedFlag']
        },
        'freight.list': {
            sFrghtClmNo: ['frghtClmNo'], sFrghtClmStat: ['frghtClmStat'],
            sFromDate: ['frghtDate', 'from'], sToDate: ['frghtDate', 'to']
        },
        'pwa.list': {
            sVinNo: ['vinNo', 'vin'], sPwaStat: ['pwaStat'], sUsedCarYn: ['usedCarYn', 'optional'],
            sPwaStrtDate: ['pwaDate', 'from'], sPwaFnshDate: ['pwaDate', 'to']
        },
        'acl.list': {
            sAclNo: ['aclNo'], sAclStat: ['aclStat'], sFromDate: ['aclDate', 'from'], sToDate: ['aclDate', 'to']
        },
        'billing.list': {
            sVin: ['vin', 'vin'], sRegNo: ['regNo', 'reg'], sRoNo: ['roNo'], sBilngNo: ['bilngNo'],
            sFromBillDate: ['billDate', 'from'], sToBillDate: ['billDate', 'to'],
            sWorkType: ['workType'], sStat: ['stat'], sPmntType: ['pmntType', 'optional'],
            sCategory: ['category', 'optional'], sModelCode: ['modelCode', 'optionalModel'], sCustNo: ['custNo', 'optional']
        }
    };
    RULES['wty.notEligibleList'] = RULES['wty.list'];

    function matchesValue(row, field, kind, expected) {
        const value = row[field] ?? (field === 'vin' ? row.vinNo : field === 'regNo' ? row.rgstnNo : undefined);
        if ((kind === 'optional' || kind === 'optionalModel') && !Object.hasOwn(row, field)) return true;
        if (kind === 'from' || kind === 'to') {
            const date = dateOfRecord(value);
            return date !== null && (kind === 'from' ? date >= expected : date <= expected);
        }
        const actual = code(value);
        const wanted = code(expected);
        if (kind === 'vin') {
            if (wanted.length === 17) return actual === wanted;
            return wanted.length <= 6 ? actual.slice(-6).includes(wanted) : actual.includes(wanted);
        }
        if (kind === 'reg') return actual.replace(/[\s-]/g, '') === wanted.replace(/[\s-]/g, '');
        if (kind === 'contains') return actual.includes(wanted);
        if (kind === 'mobile' && wanted === 'N') return actual === '' || actual === 'N';
        if (kind === 'model' || kind === 'optionalModel') {
            return actual.length === wanted.length && [...wanted].every((char, index) => char === '*' || char === actual[index]);
        }
        return actual === wanted;
    }

    function matches(row, action, payload, dealerCode) {
        const rules = RULES[action] || {};
        if (action === 'roHist.list' && payload.sOurDlrYn === 'Y' && dealerCode && code(row.dlrNo) !== code(dealerCode)) return false;
        return Object.entries(rules).every(([filter, [field, kind]]) =>
            !payload[filter] || matchesValue(row, field, kind, payload[filter]));
    }

    function readList(result) {
        if (!Array.isArray(result?.data)) throw new Error('NDMS did not return a valid record list.');
        const total = Number(result.total);
        return { rows: result.data, total: Number.isFinite(total) && total >= 0 ? Math.max(total, result.data.length) : result.data.length };
    }

    async function verifiedPage(exec, action, payload, dealerCode) {
        const check = row => matches(row, action, payload, dealerCode);
        const first = readList(await exec(action, payload));
        if (action === 'vehicle.search' && payload.sVinNo?.length === 17) {
            const exact = first.rows.find(check);
            if (exact) return { rows: [exact], total: 1 };
        }
        if (first.rows.every(check)) return first;
        // NDMS may ignore a parameter in older hosts. Never display incorrect
        // rows or a broad server total. Rebuild small result sets exactly.
        if (first.total > MAX_FALLBACK_ROWS) {
            throw new Error('NDMS returned records outside the applied filters. Reload the updated NDMS Desk extension and retry this search.');
        }
        let all = first.rows;
        if (first.total > first.rows.length || payload.pageIndex > 1) {
            all = [];
            for (let page = 1; page <= Math.max(1, Math.ceil(first.total / PAGE_SIZE)); page++) {
                const batch = readList(await exec(action, { ...payload, pageIndex: page, pageSize: PAGE_SIZE }));
                if (batch.total !== first.total) throw new Error('NDMS results changed during the search. Please retry.');
                all.push(...batch.rows);
            }
            if (all.length !== first.total) throw new Error('NDMS did not return the complete filtered result set. Please retry.');
        }
        const filtered = all.filter(check);
        const offset = (payload.pageIndex - 1) * PAGE_SIZE;
        return { rows: filtered.slice(offset, offset + PAGE_SIZE), total: filtered.length };
    }

    return { name: 'NdmsPortalSearch', version: '1.0.0', PAGE_SIZE, normalizeDate, activeFilters, orderedFilters, filterPlaceholder, prepare, matches, verifiedPage };
}));
