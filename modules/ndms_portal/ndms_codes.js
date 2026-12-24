/**
 * Audit-it — NDMS Portal Code Lists & Formatting Helpers (modules/ndms_portal/ndms_codes.js)
 * Extracted directly from live authenticated NDMS (GDMS2.0) screens via CDP analysis.
 */
(function (root, factory) {
    if (typeof define === 'function' && define.amd) define([], factory);
    else if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.NdmsCodes = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const CLAIM_TYPES = {
        G: 'Goodwill', W: 'Regular', P: 'Paint', S: 'Spares',
        C: 'Campaign', U: 'Used Car', M: 'TMA', D: 'Free Service Labor Claim',
        E: 'ERS', F: 'Free Service', T: 'Freight'
    };

    const CLAIM_STATUSES = {
        O: 'Open', B: 'Register to ACL', S: 'Submit', A: 'Accept',
        D: 'Denied', R: 'Return', V: 'Pending', P: 'Suspense(P)',
        C: 'Cancel', L: 'Suspense(L)', E: 'Not Eligible'
    };

    const ACL_STATUSES = {
        O: 'Open', S: 'Submit', C: 'Cancel', E: 'Close'
    };

    const PWA_STATUSES = {
        O: 'Open', S: 'Request', A: 'Accept', R: 'Reject', C: 'Cancel'
    };

    const PWA_TYPES = {
        A: '[A] Assy Replacement', B: '[B] Beyond Warranty', G: '[G] Goodwill Warranty',
        L: '[L] Late Claim', M: '[M] Cost > Rs. 30000', O: '[O] Others',
        P: '[P] Paint Repairs', S: '[S] Spares', F: '[F] Wiring Assy', Z: '[Z] Z Type'
    };

    const WORK_TYPES = {
        RR: 'Running Repair', RB: 'Running Repair BodyCare', RM: 'RF Mechanical',
        RA: 'RF Accidental', PS: 'Paid Service', FS: 'Free Service',
        AR: 'Accidental Repair', PD: 'PDI', AC: 'Accessories',
        UF: 'UC Free Service', OC: 'Outreach Camp', MT: 'Mid Term Check Up',
        RH: 'Running Repair (HSRP/Colour Sticker)', ER: 'Enrichment RO'
    };

    const RO_STATUSES = {
        O: 'Open', E: 'Closed', B: 'Billed & not Delivered', D: 'Delivered', C: 'Cancel'
    };

    const WORK_PROC_STATUSES = {
        OP: 'Open', SJ: 'Start Job', EJ: 'End Job', RD: 'Ready (R/O Close)', DL: 'Delivered (Receipt)'
    };

    const ISSUE_TYPES = {
        B: 'Billable', C: 'Claimable', S: 'Free Service', G: 'Goodwill', F: 'FOC'
    };

    const FUEL_TYPES = {
        C: 'CNG', U: 'Petrol', M: 'LPG', D: 'Diesel', '7': 'Electric Vehicle', P: 'Petrol', E: 'Electric'
    };

    const MAKER_TYPES = { H: 'Hyundai', O: 'Others' };

    const VIN_TYPES = {
        L: 'Normal', O: 'Test Drive Car', A: 'Corporate', P: 'Service Car',
        E: 'Employee Car', C: 'Company Car', G: 'Government', I: 'Taxi',
        T: 'Taxi Fleet', U: 'Corporate Fleet', B: 'Rent-a-car / Self Drive Fleet',
        V: 'Lease Fleet', H: 'Handicapped Sales', W: 'Other Fleet', X: 'Passenger',
        K: 'CSD', D: 'KPKB'
    };

    const SPL_CUST_TYPES = {
        A: 'HMIL Vendors & Associates', C: 'COMPLAINT CUSTOMER', H: 'HMIL EMPLOYEE',
        V: 'VIP', P: 'COMPETITOR', R: 'REFERRED BY PR', S: 'HMIL SENIOR PEOPLE',
        K: 'Korean vendor partners'
    };

    const USED_CAR_CATEGORIES = { N: 'New Car', U: 'Used Car' };

    const PMNT_TYPES = {
        C: 'Cash', R: 'Credit', D: 'Credit Card', A: 'Debit Card', B: 'DD/Cheque',
        E: 'Hyundai Care App', F: 'Net Banking (NEFT/RTGS/IMPS)',
        G: 'Wallet (Paytm/PhonePe/GPay etc)', H: 'GDMS Payment Link',
        I: 'Dealer Payment Link', J: 'On Credit'
    };

    const BILL_STATUSES = {
        N: 'Payment Not Received', P: 'Partial Payment Received',
        F: 'Full Payment Received', C: 'Cancel', Y: 'No Payment'
    };

    const AR_PAYMENT_TYPES = {
        Y: 'Repair Under Insurance Claim (Cashless)', N: 'Direct Payment by Customer'
    };

    const CONSENT_TYPES = { C: 'Customer', I: 'Insurance', B: 'Both' };

    const TRANSPORTERS = { A10AA: 'HMIL / MIL', VEN001: 'Track-ON Couriers', VEN002: 'CPIL' };

    const SEND_TO_LIST = { T: 'Technical Parts Center', R: 'Regional Office', Q: 'QC - Chennai' };

    const ROAD_FLAGS = {
        CD: 'Customer Demand', PR: 'Pre Road Test', PO: 'Post Road Test',
        FI: 'Final Inspection', DF: 'Deferred Jobs'
    };

    const CONSUM_UNITS = {
        G: 'gram', F: 'feet', K: 'KG', L: 'liter', M: 'meter',
        N: 'Nos', T: 'mm', P: 'pieces', S: 'sets'
    };

    const MOBILE_SER_LIST = { Y: 'DSA', V: 'MSV', C: 'MSC', T: 'RST', N: 'None' };

    const SUBLET_TYPES = {
        A1: 'ALIGNMENT', B1: 'BALANCE TIRES', B2: 'BODY REPAIR',
        C1: 'CUSTOMER SATISFACTION (HMA ONLY)', CE: 'CAMPAIGN ETC COST',
        E1: 'ELECTRICAL REPAIR', E2: 'EMISSION REPLACEMENT', E3: 'EMISSION PERFORMANCE',
        E4: 'EMERGENCY REPAIR CUSTOMER REIM', ET: 'CAMPAIGN ETC COST',
        F1: 'FLUID REPLENISHMENT', F2: 'FREIGHT', F3: 'FOREIGN REPAIR',
        G1: 'GLASS', M1: 'MACHINING', N1: 'OTHER NPN PART', P1: 'PAINT',
        P2: 'PHOTOGRAPHING', R1: 'RADIATOR/COOLING SYSTEM', R2: 'RENTAL COST',
        R3: 'RADIO', S1: 'SALES TAX', T1: 'TIRE REPLACEMENT', T2: 'TOWING',
        Z2: 'SRC/SLC- Critical Diagnosis Support'
    };

    const NON_ACCS = {
        NA: 'No Accessory Fitment', HB: 'High Wattage H/L Bulb',
        HA: 'High Wattage Amplifier/Woofer', NR: 'Non Recommended CNG/LPG',
        LF: 'Local Fuel Rail Nut', WT: 'Wiring Tampering/Loose Wiring Routing',
        HH: 'High Wattage Horn', NL: 'Non Genuine Fog Lamps', OF: 'Other/Non-Genuine Fitments'
    };

    const STATES = {
        AN: 'Andaman & Nicobar', AP: 'Andhra Pradesh', AR: 'Arunachal Pradesh', AS: 'Assam',
        BR: 'Bihar', CH: 'Chandigarh', CG: 'Chhattisgarh', DN: 'Dadra & Nagar Haveli',
        DD: 'Daman & Diu', DL: 'Delhi', GA: 'Goa', GJ: 'Gujarat', HR: 'Haryana',
        HP: 'Himachal Pradesh', JK: 'Jammu & Kashmir', JH: 'Jharkhand', KA: 'Karnataka',
        KL: 'Kerala', LD: 'Lakshadweep', MP: 'Madhya Pradesh', MH: 'Maharashtra',
        MN: 'Manipur', ML: 'Meghalaya', MZ: 'Mizoram', NL: 'Nagaland',
        OD: 'Odisha', PY: 'Puducherry', PB: 'Punjab', RJ: 'Rajasthan', SK: 'Sikkim',
        TN: 'Tamil Nadu', TS: 'Telangana', TG: 'Telangana', TR: 'Tripura',
        UP: 'Uttar Pradesh', UK: 'Uttarakhand', WB: 'West Bengal'
    };

    const INSU_COMPANIES = {
        '001': 'Bajaj Allianz', '003': 'Cholamandalam MS', '004': 'HDFC General',
        '005': 'ICICI Lombard', '006': 'IFFCO Tokio', '007': 'National Insurance',
        '008': 'New India Assurance', '009': 'United India', '010': 'Oriental Insurance',
        '011': 'Reliance General', '012': 'Royal Sundaram', '013': 'Tata AIG',
        '014': 'Kotak Mahindra General', '016': 'Future Generali', '018': 'Bharti AXA',
        '019': 'HDFC ERGO', '020': 'Universal Sompo', '025': 'SBI General',
        '026': 'Kotak Mahindra', '027': 'DHFL General', RI: 'Raheja QBE',
        NIC: 'No Insurance Claim', GDG: 'Go Digit', EGI: 'Edelweiss General', AGI: 'Acko General'
    };

    const WARRANTY_TYPES = {
        '3Y': '3rd year or upto 100,000 kms', '3YU': '3 Years / Unlimited Kms',
        '4Y': '4th year or upto 50,000 Kms', '4Y60': '4th year or upto 60,000 Kms',
        '5Y50': '5 Yrs or upto 50,000 Kms', '5Y': '5th Year or upto 40,000 Kms'
    };

    const MODELS = {
        'AH**A': 'NEW SANTRO (1.0 P)', 'AH**C': 'NEW SANTRO (1.1 P)',
        'BI3*A': 'New i20 (1.0 P)', 'BI3*B': 'New i20 (1.2 P)', 'BI3*C': 'New i20 (1.4 P)', 'BI3*D': 'New i20 (1.5 D)',
        'BN7*A': 'All New Verna (MPi-P)', 'BN7*B': 'All New Verna (TGDi-P)',
        'HC**A': 'Next Gen VERNA (1.4P)', 'HC**F': 'Next Gen Verna (1.5D)', 'HC**H': 'Next Gen Verna (1.0P)',
        'IB**A': 'Elite i20 (1.4P)', 'PB**A': 'i20',
        'QU2*A': 'New Venue (1.0 P)', 'QU2*B': 'New Venue (1.2 P)', 'QU2*C': 'New Venue (1.5 D)',
        'SU**B': 'New Creta (1.5 P)', 'SU**C': 'New Creta (1.4 P)', 'SU**D': 'New Creta (1.5 D)',
        'SU**E': 'New Creta', 'SU**J': 'Creta (EV)',
        'TL**B': 'Tucson (TLi) D', 'TL**D': 'Tucson (TLi) P', 'NX**D': 'New Tucson (NX-P)',
        'BC4*B': 'Bayon (1.5 MPi)'
    };

    function esc(v) {
        if (v === null || v === undefined) return '';
        return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function codeLabel(map, code) {
        if (code === null || code === undefined || code === '') return '';
        const k = String(code).trim();
        return map && map[k] ? map[k] : k;
    }

    function fmtDate(val) {
        if (!val) return '';
        const s = String(val).trim();
        if (/^\d{8}$/.test(s)) return `${s.slice(6,8)}/${s.slice(4,6)}/${s.slice(0,4)}`;
        const dmy = s.match(/^(\d{2})[.\/-](\d{2})[.\/-](\d{4})/);
        if (dmy) return `${dmy[1]}/${dmy[2]}/${dmy[3]}`;
        const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (ymd) return `${ymd[3]}/${ymd[2]}/${ymd[1]}`;
        const d = (typeof val === 'number') ? new Date(val) : new Date(s);
        if (isNaN(d.getTime())) return s;
        return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
    }

    function fmtDateTime(val) {
        if (!val) return '';
        const s = String(val).trim();
        if (/^\d{14}$/.test(s)) {
            return `${s.slice(6,8)}/${s.slice(4,6)}/${s.slice(0,4)} ${s.slice(8,10)}:${s.slice(10,12)}`;
        }
        const dmyt = s.match(/^(\d{2})[.\/-](\d{2})[.\/-](\d{4})[ T](\d{2}):(\d{2})/);
        if (dmyt) return `${dmyt[1]}/${dmyt[2]}/${dmyt[3]} ${dmyt[4]}:${dmyt[5]}`;
        const ymdt = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
        if (ymdt) return `${ymdt[3]}/${ymdt[2]}/${ymdt[1]} ${ymdt[4]}:${ymdt[5]}`;
        const d = (typeof val === 'number') ? new Date(val) : new Date(s);
        if (isNaN(d.getTime())) return fmtDate(val);
        return fmtDate(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }

    function fmtAmt(val) {
        if (val === null || val === undefined || val === '') return '—';
        const n = parseFloat(String(val).replace(/,/g, ''));
        if (isNaN(n)) return String(val);
        return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function fmtNum(val) {
        if (val === null || val === undefined || val === '') return '—';
        const n = parseFloat(String(val).replace(/,/g, ''));
        if (isNaN(n)) return String(val);
        return n.toLocaleString('en-IN');
    }

    function todayIso(offsetDays = 0) {
        const d = new Date(Date.now() + offsetDays * 86400000);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }

    function statusTone(code) {
        const c = String(code || '').trim().toUpperCase();
        if (['A', 'F', 'D'].includes(c)) return 'ok';
        if (['S', 'B', 'O', 'OP', 'SJ'].includes(c)) return 'info';
        if (['P', 'L', 'V', 'H', 'RD'].includes(c)) return 'warn';
        if (['C', 'R', 'E', 'X', 'N'].includes(c)) return 'err';
        return 'idle';
    }

    function optionsHtml(map, selected, allLabel) {
        let html = allLabel !== null ? `<option value="">${esc(allLabel || 'All')}</option>` : '';
        for (const [k, v] of Object.entries(map || {})) {
            html += `<option value="${esc(k)}"${String(selected || '') === k ? ' selected' : ''}>${esc(v)}</option>`;
        }
        return html;
    }

    return {
        CLAIM_TYPES, CLAIM_STATUSES, ACL_STATUSES, PWA_STATUSES, PWA_TYPES,
        WORK_TYPES, RO_STATUSES, WORK_PROC_STATUSES, ISSUE_TYPES, FUEL_TYPES,
        MAKER_TYPES, VIN_TYPES, SPL_CUST_TYPES, USED_CAR_CATEGORIES,
        PMNT_TYPES, BILL_STATUSES, AR_PAYMENT_TYPES, CONSENT_TYPES,
        TRANSPORTERS, SEND_TO_LIST, ROAD_FLAGS, CONSUM_UNITS, MOBILE_SER_LIST,
        SUBLET_TYPES, NON_ACCS, STATES, INSU_COMPANIES, WARRANTY_TYPES, MODELS,
        esc, codeLabel, fmtDate, fmtDateTime, fmtAmt, fmtNum, todayIso, statusTone, optionsHtml
    };
}));
