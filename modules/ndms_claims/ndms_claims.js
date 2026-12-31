/**
 * Warranty Auditor — NDMS Claims, Vehicles & Repair Orders Module
 * (modules/ndms_claims/ndms_claims.js)
 *
 * Imports complete Warranty Claim, Vehicle Management, Repair Order,
 * Parts/Labor, and RO History records via the NDMS Desk Chrome extension
 * bridge, stores them persistently in IndexedDB (localforage) + optional
 * Firebase Firestore cloud sync (for mobile access without NDMS login),
 * and provides a clean, responsive Desktop + Mobile interface.
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.NdmsClaimsModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const STORE_KEY = 'ndms_wc_store_v1';
    const PAGE_SIZE = 50;
    const CHUNK_CHAR_LIMIT = 280000;

    // Complete Hyundai India (HMIL) Model-Wise Standard Warranty DB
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
        { match: ['XCENT PRIME'], label: 'Xcent Prime (Disc.)', years: 3, km_limit: 100000 },
        { match: ['XCENT'], label: 'Xcent (Disc.)', years: 3, km_limit: 100000 },
        { match: ['SANTRO XING', 'NEW SANTRO', 'SANTRO'], label: 'Santro (Disc.)', years: 3, km_limit: 100000 },
        { match: ['I10'], label: 'i10 (Disc.)', years: 2, km_limit: 100000 },
        { match: ['EON'], label: 'Eon (Disc.)', years: 2, km_limit: 100000 },
        { match: ['GETZ PRIME', 'GETZ'], label: 'Getz (Disc.)', years: 2, km_limit: 50000 },
        { match: ['ACCENT VIVA', 'ACCENT'], label: 'Accent (Disc.)', years: 2, km_limit: 50000 }
    ];
    const DEFAULT_RULE = { label: 'Hyundai', years: 3, km_limit: 100000 };

    const CLM_TYPE_MAP = {
        W: 'Regular', D: 'Free Service', C: 'Campaign', M: 'TMA',
        G: 'Goodwill', S: 'Spares', P: 'Paint', U: 'Used Car', R: 'Regular'
    };
    const CLM_STAT_MAP = {
        A: 'Accept', S: 'Submit', V: 'Pending', P: 'Suspense',
        L: 'Suspense', D: 'Denied', O: 'Open', B: 'Reg. ACL',
        C: 'Cancel', R: 'Rejected', H: 'Hold', I: 'Invoiced'
    };
    const RO_STAT_MAP = {
        O: 'Open', OP: 'Open', W: 'Under Repair', UR: 'Under Repair',
        D: 'Delivered', DL: 'Delivered', C: 'Closed', CL: 'Closed',
        X: 'Cancelled', CN: 'Cancelled', I: 'Invoiced', IN: 'Invoiced',
        H: 'Hold', R: 'Ready', P: 'Pending', B: 'Billed', E: 'Estimate', S: 'Submitted'
    };
    const DMND_TYPE_MAP = {
        CD: 'Customer Demand', PR: 'Pre Road Test', PO: 'Post Road Test',
        FI: 'Final Inspection', DF: 'Deferred Jobs'
    };
    const WORK_TYPE_MAP = {
        PM: 'Periodic Maintenance', GR: 'General Repair', AR: 'Accidental Repair',
        BR: 'Body Repair', WR: 'Warranty Repair', FS: 'Free Service',
        PS: 'Paid Service', RR: 'Running Repair', CP: 'Campaign',
        RC: 'Recall', PD: 'PDI', AC: 'Accessories', CS: 'Checkup', EV: 'EV Service'
    };
    const INVC_STAT_MAP = {
        I: 'Invoiced', IN: 'Invoiced', P: 'Paid', C: 'Cancelled',
        O: 'Open', D: 'Draft', S: 'Submitted'
    };
    const FUEL_TYPE_MAP = {
        P: 'Petrol', G: 'Petrol', D: 'Diesel', E: 'Electric',
        C: 'CNG', H: 'Hybrid', L: 'LPG'
    };

    // State
    let store = {
        claims: {},    // clmNo -> full bundle
        vehicles: {},  // vinNo -> { vinNo, regNo, engNo, modelName, vehicle, roHistory, updatedAt }
        ros: {},       // roNo -> { roNo, vinNo, regNo, engNo, roInfo, roParts, roLabor, updatedAt }
        meta: { lastSyncAt: '', lastFromDate: '', lastToDate: '', cloudUpdatedAt: '' }
    };
    let activeTab = 'claims';
    let statusFilter = 'ALL';
    let typeFilter = 'ALL';
    let searchQuery = '';
    let filterDateFrom = '';
    let filterDateTo = '';
    let ncHasSearched = false;
    const SEARCH_TYPES = [
        { key: 'claim', label: 'Claim No.', placeholder: 'Claim number' },
        { key: 'ro', label: 'RO No.', placeholder: 'RO number' },
        { key: 'reg', label: 'Reg. No.', placeholder: 'Registration' },
        { key: 'vin', label: 'VIN', placeholder: 'VIN' },
        { key: 'engine', label: 'Engine No.', placeholder: 'Engine number' },
        { key: 'model', label: 'Model', placeholder: 'Model' },
        { key: 'customer', label: 'Customer', placeholder: 'Customer name' },
        { key: 'part', label: 'Part No.', placeholder: 'Part number' },
        { key: 'part_desc', label: 'Part Description', placeholder: 'Part description' },
        { key: 'labor', label: 'Labor Code', placeholder: 'Labor code' },
        { key: 'dtc', label: 'DTC', placeholder: 'DTC code' },
        { key: 'all', label: 'All Fields', placeholder: 'Search all' }
    ];
    let searchType = 'claim';
    let currentPage = 1;
    let bridgeState = { connected: false, bridgeEnabled: false, disconnected: false, siteOpen: false, loggedIn: false, user: '' };
    let isSyncing = false;
    let syncCancelled = false;
    let initialized = false;
    let detailState = null; // { kind: 'claim'|'vehicle'|'ro', id, tab: 'overview' }
    let reqCounter = 0;

    // ─── HELPERS ──────────────────────────────────────────────────────────
    function esc(v) {
        return String(v === null || v === undefined ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function parseDate(raw) {
        if (!raw) return null;
        const s = String(raw).trim().split(/[ T]/)[0];
        let m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
        if (m) {
            const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
            return isNaN(d) ? null : d;
        }
        m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
        if (m) {
            const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
            return isNaN(d) ? null : d;
        }
        const d = new Date(s);
        return isNaN(d) ? null : d;
    }

    function fmtDate(raw) {
        const d = raw instanceof Date ? raw : parseDate(raw);
        if (!d) return raw ? String(raw).split(' ')[0] : '-';
        return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    }

    function fmtIsoDate(d) {
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function fmtAmt(v) {
        const n = Number(v);
        if (!isFinite(n)) return '₹0';
        return '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
    }

    function fmtKm(v) {
        const n = Number(String(v === null || v === undefined ? '' : v).replace(/[^0-9.]/g, ''));
        if (!isFinite(n) || n <= 0) return '-';
        return Math.round(n).toLocaleString('en-IN') + ' km';
    }

    function typeLabel(code) {
        if (!code) return '-';
        return CLM_TYPE_MAP[String(code).toUpperCase()] || String(code);
    }

    function statLabel(code) {
        if (!code) return '-';
        const u = String(code).trim().toUpperCase();
        return CLM_STAT_MAP[u] || String(code);
    }

    function statTone(code) {
        const u = String(statLabel(code)).toUpperCase();
        if (u.includes('ACCEPT') || u.includes('INVOIC')) return 'ok';
        if (u.includes('DENIED') || u.includes('REJECT') || u.includes('CANCEL')) return 'err';
        if (u.includes('SUBMIT') || u.includes('PENDING') || u.includes('SUSPENSE') || u.includes('OPEN') || u.includes('HOLD') || u.includes('REG. ACL')) return 'warn';
        return 'info';
    }

    function roStatLabel(code, fallbackName) {
        if (fallbackName && String(fallbackName).trim().length > 2) return String(fallbackName).trim();
        if (!code) return '-';
        const u = String(code).trim().toUpperCase();
        return RO_STAT_MAP[u] || String(code);
    }

    function dmndTypeLabel(code) {
        if (!code) return '-';
        const u = String(code).trim().toUpperCase();
        return DMND_TYPE_MAP[u] || String(code);
    }

    function workTypeLabel(code) {
        if (!code) return '-';
        const raw = String(code).trim();
        const u = raw.toUpperCase();
        return WORK_TYPE_MAP[u] || raw;
    }

    function invcStatLabel(code) {
        if (!code) return '';
        const u = String(code).trim().toUpperCase();
        return INVC_STAT_MAP[u] || String(code);
    }

    function fuelTypeLabel(code) {
        if (!code) return '';
        const u = String(code).trim().toUpperCase();
        return FUEL_TYPE_MAP[u] || String(code);
    }

    function formatDealer(h) {
        if (!h || typeof h !== 'object') return '-';
        const code = pick(h, ['dlrCd', 'dlrNo', 'roDlrCd', 'roDlrNo', 'svcDlrCd', 'dealerCd', 'dealerCode'], '');
        const name = pick(h, ['dlrName', 'dlrNm', 'roDlrName', 'svcDlrName', 'dealerName', 'dealerNm'], '');
        if (code && name && name !== code) return `${code} - ${name}`;
        return name || code || '-';
    }

    function extractKmFromScheme(desc) {
        if (!desc) return null;
        const u = String(desc).toUpperCase();
        if (u.includes('UNLIMITED')) return -1;
        let m = u.match(/(\d[\d,]{4,7})\s*(?:KM|KMS)?/);
        if (m) {
            const n = Number(m[1].replace(/,/g, ''));
            if (n >= 20000 && n <= 300000) return n;
        }
        m = u.match(/(\d{2,3})\s*K\b/);
        if (m) return Number(m[1]) * 1000;
        m = u.match(/(\d(?:\.\d+)?)\s*L(?:AKH|AC)?\b/);
        if (m) return Math.round(Number(m[1]) * 100000);
        return null;
    }

    function classifySot(desc, schmNo) {
        const d = String(desc || '').toUpperCase();
        const n = String(schmNo || '').toUpperCase();
        if (d.includes('BODY CARE') || d.includes('BODYCARE') || d.includes('BODY-CARE')) return 'SOT Body Care';
        if (d.includes('SUPER') || /\bSOS\b/.test(n)) return 'SOT Super';
        return 'SOT';
    }

    function computeWarrantySummary(vehBundle, kmOverride) {
        const vInfo = (vehBundle && vehBundle.vehicleInfo) || {};
        const modelName = vInfo.modelName || vInfo.modelCode || '';
        const saleDate = parseDate(vInfo.saleDate || vInfo.dlvryDate);
        const km = kmOverride !== null && kmOverride !== undefined && kmOverride !== ''
            ? Number(String(kmOverride).replace(/[^0-9]/g, ''))
            : Number(String(vInfo.lastMilg || '').replace(/[^0-9]/g, '')) || null;

        if (!saleDate) return { label: 'Sale Date Missing', tone: 'warn', stdEnd: null, pkgs: [], ewActive: false, rule: DEFAULT_RULE };

        const upper = modelName.toUpperCase();
        const rule = HYUNDAI_WARRANTY_TABLE.find(r => r.match.some(t => upper.includes(t))) || DEFAULT_RULE;
        const stdEnd = new Date(saleDate.getFullYear() + rule.years, saleDate.getMonth(), saleDate.getDate() - 1);
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const stdOk = today <= stdEnd && (rule.km_limit === null || km === null || km <= rule.km_limit);
        const ext = (vehBundle && vehBundle.extInfo) || {};
        const ewEnd = parseDate(ext.extFnshDate);
        const ewCapRaw = extractKmFromScheme(ext.extSchmDesc);
        const ewCap = ewCapRaw === -1 ? null : ewCapRaw;
        const ewActive = Boolean(ewEnd && today <= ewEnd && (ewCap === null || km === null || km <= ewCap));

        const isUsed = String(vInfo.usedCarYn || '').toUpperCase() === 'Y' || Boolean(vehBundle && vehBundle.usedCarWty);
        const ucRow = (vehBundle && vehBundle.usedCarWty) || {};
        const ucDate = parseDate(vInfo.ucSaleDate || vInfo.ucDlvryDate || ucRow.ucSaleDate || ucRow.saleDate);
        let usedActive = false;
        let usedEnd = null;
        if (isUsed && ucDate && ucDate > stdEnd) {
            usedEnd = new Date(ucDate.getFullYear() + 1, ucDate.getMonth(), ucDate.getDate() - 1);
            usedActive = today <= usedEnd;
        }

        const pkgs = [];
        const addPkg = (label, noVal, fromRaw, toRaw, desc, cancelRaw, statusRaw) => {
            if (!noVal && !fromRaw && !toRaw && !desc) return;
            const tDt = parseDate(toRaw);
            const cDt = parseDate(cancelRaw);
            const kRaw = extractKmFromScheme(desc);
            const kCap = kRaw === -1 ? null : kRaw;
            const cancelled = Boolean(cDt) || String(statusRaw || '').toUpperCase().includes('CANCEL');
            const active = !cancelled && Boolean(tDt && today <= tDt && (kCap === null || km === null || km <= kCap));
            if (pkgs.some(p => p.label === label)) return;
            pkgs.push({ label, active, toRaw: tDt ? fmtDate(tDt) : '-', desc: desc || '', cancelled });
        };

        const tma = (vehBundle && vehBundle.tmaInfo) || {};
        const sot = (vehBundle && vehBundle.sotInfo) || {};
        const bs = (vehBundle && vehBundle.bodyCare) || null;
        const has = (vehBundle && vehBundle.hasInfo) || {};
        addPkg(classifySot(tma.tmaSchmDsctn, tma.tmaSchmNo), tma.tmaWrntyNo, tma.tmaFromDate, tma.tmaToDate, tma.tmaSchmDsctn);
        addPkg(classifySot(sot.sotSchmDsctn, sot.sotSchmNo), sot.sotWrntyNo, sot.sotFromDate, sot.sotToDate, sot.sotSchmDsctn);
        if (bs) addPkg('SOT Body Care', bs.bsWrntyNo || bs.bsNo || 'BS', bs.bsFromDate, bs.bsToDate, bs.bsSchmDsctn || 'SOT Body Care');
        addPkg('Hyundai Assurance', has.hasPolicyNo, has.hasPolicyStartDate, has.hasPolicyEndDate, has.hasAddOn, has.hasCancelDate, has.hasCurrStatus);

        const activePkgNames = pkgs.filter(p => p.active).map(p => p.label);
        let label = 'Out of Warranty';
        let tone = 'err';
        if (stdOk) {
            const extras = [...(ewActive ? ['EW'] : []), ...activePkgNames];
            label = extras.length ? `In Standard (+ ${extras.join(', ')})` : 'In Standard';
            tone = 'ok';
        } else if (ewActive) {
            label = activePkgNames.length ? `In Extended (+ ${activePkgNames.join(', ')})` : 'In Extended';
            tone = 'ok';
        } else if (usedActive) {
            label = activePkgNames.length ? `In Used Warranty (+ ${activePkgNames.join(', ')})` : 'In Used Warranty';
            tone = 'info';
        } else if (activePkgNames.length) {
            label = `Out of Warranty (+ ${activePkgNames.join(', ')})`;
        }

        return { label, tone, stdEnd, ewEnd, ewActive, usedEnd, usedActive, isUsed, pkgs, rule, km };
    }

    function getDealerId() {
        try {
            if (window._fbUser && window._fbUser.email) {
                return window._fbUser.email.split('@')[0].toUpperCase();
            }
        } catch (_) {}
        return '';
    }

    // ─── EXTENSION BRIDGE RPC ─────────────────────────────────────────────
    function bridgeCall(reqType, respType, payload, timeoutMs) {
        return new Promise((resolve, reject) => {
            const reqId = `wa_nc_${++reqCounter}_${Date.now()}`;
            let settled = false;
            const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                window.removeEventListener('message', onMsg);
                reject(new Error('Extension did not respond (is NDMS Desk installed & enabled?).'));
            }, timeoutMs || 60000);

            function onMsg(ev) {
                if (ev.source !== window || !ev.data || ev.data.type !== respType || ev.data.requestId !== reqId) return;
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                window.removeEventListener('message', onMsg);
                resolve(ev.data);
            }
            window.addEventListener('message', onMsg);
            window.postMessage(Object.assign({ type: reqType, requestId: reqId }, payload || {}), '*');
        });
    }

    async function pingBridge(isRetry) {
        try {
            const res = await bridgeCall('NDMS_BRIDGE_PING', 'NDMS_BRIDGE_PONG', {}, 4000);
            if (res.error && !res.disconnected && !isRetry) {
                await new Promise(r => setTimeout(r, 400));
                return pingBridge(true);
            }
            bridgeState = {
                connected: res.connected !== false && !res.disconnected,
                bridgeEnabled: res.bridgeEnabled !== false,
                disconnected: !!res.disconnected,
                siteOpen: !!res.siteOpen,
                loggedIn: !!res.loggedIn,
                user: res.user || '',
                error: res.error || ''
            };
        } catch (err) {
            if (!isRetry) {
                await new Promise(r => setTimeout(r, 350));
                return pingBridge(true);
            }
            bridgeState = {
                connected: false,
                bridgeEnabled: true,
                disconnected: false,
                siteOpen: false,
                loggedIn: false,
                user: '',
                error: (err && err.message) || 'Extension bridge not responding'
            };
        }
        updateBridgeBadge();
        return bridgeState;
    }

    // ─── STORAGE (LOCALFORAGE + OPTIONAL FIRESTORE CLOUD SYNC) ────────────
    function compactStore() {
        let changed = false;
        for (const [k, c] of Object.entries(store.claims || {})) {
            if (!c || typeof c !== 'object') continue;
            const vinNo = normKey(c.vinNo);
            const roNo = normKey(c.roNo);
            // Migrate any legacy embedded vehicle / roHistory / roInfo into normalized tables before removing duplicates
            if (c.vehicle) {
                if (vinNo && vinNo.length >= 10) {
                    const exV = store.vehicles[vinNo] || { vinNo };
                    if (!exV.vehicle) exV.vehicle = c.vehicle;
                    if (!exV.regNo && c.regNo) exV.regNo = c.regNo;
                    if (!exV.engNo && c.engNo) exV.engNo = c.engNo;
                    if (!exV.modelName) exV.modelName = (c.vehicle.vehicleInfo && c.vehicle.vehicleInfo.modelName) || c.modelName || '';
                    store.vehicles[vinNo] = exV;
                }
                delete c.vehicle;
                changed = true;
            }
            if (Array.isArray(c.roHistory)) {
                if (vinNo && vinNo.length >= 10 && c.roHistory.length) {
                    const exV = store.vehicles[vinNo] || { vinNo };
                    if (!Array.isArray(exV.roHistory) || !exV.roHistory.length) exV.roHistory = c.roHistory;
                    store.vehicles[vinNo] = exV;
                }
                delete c.roHistory;
                changed = true;
            }
            if (c.roInfo && typeof c.roInfo === 'object') {
                if (roNo && Object.keys(c.roInfo).length) {
                    const exR = store.ros[roNo] || { roNo, vinNo };
                    if (!exR.roInfo || !Object.keys(exR.roInfo).length) exR.roInfo = c.roInfo;
                    store.ros[roNo] = exR;
                }
                delete c.roInfo;
                changed = true;
            }
        }
        return changed;
    }

    async function loadStore() {
        try {
            if (window.localforage) {
                const saved = await window.localforage.getItem(STORE_KEY);
                if (saved && typeof saved === 'object') {
                    store.claims = saved.claims || {};
                    store.vehicles = saved.vehicles || {};
                    store.ros = saved.ros || {};
                    store.meta = Object.assign(store.meta, saved.meta || {});
                }
            } else {
                const raw = localStorage.getItem(STORE_KEY);
                if (raw) store = Object.assign(store, JSON.parse(raw));
            }
            if (compactStore()) {
                await saveStore();
            }
        } catch (_) {}
    }

    async function saveStore() {
        try {
            if (window.localforage) {
                await window.localforage.setItem(STORE_KEY, store);
            } else {
                localStorage.setItem(STORE_KEY, JSON.stringify(store));
            }
        } catch (err) {
            setStatusText('Local save warning: ' + (err.message || err), true);
        }
    }

    let lastCloudError = '';

    async function gzipStringToBase64(text) {
        if (typeof CompressionStream === 'undefined' || typeof Response === 'undefined') return null;
        try {
            const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
            const buf = await new Response(stream).arrayBuffer();
            const bytes = new Uint8Array(buf);
            let bin = '';
            const STEP = 0x8000;
            for (let i = 0; i < bytes.length; i += STEP) {
                bin += String.fromCharCode.apply(null, bytes.subarray(i, i + STEP));
            }
            return btoa(bin);
        } catch (_) {
            return null;
        }
    }

    async function gunzipBase64ToString(b64) {
        if (typeof DecompressionStream === 'undefined' || typeof Response === 'undefined') {
            throw new Error('This browser cannot decompress compressed backup.');
        }
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        return await new Response(stream).text();
    }

    async function pushToCloud() {
        const dealerId = getDealerId();
        if (!dealerId || !window._fbDb || !window._fbSetDoc || !window._fbDoc) {
            lastCloudError = 'Sign in to your account to sync data for mobile.';
            setStatusText(lastCloudError, true);
            return false;
        }
        try {
            lastCloudError = '';
            setStatusText('Syncing for mobile access...');
            const jsonStr = JSON.stringify(store);
            let encoding = 'json';
            let payloadStr = jsonStr;
            if (jsonStr.length > CHUNK_CHAR_LIMIT) {
                const gz = await gzipStringToBase64(jsonStr);
                if (gz && gz.length < jsonStr.length) {
                    encoding = 'gzip-b64';
                    payloadStr = gz;
                }
            }
            const chunks = [];
            for (let i = 0; i < payloadStr.length; i += CHUNK_CHAR_LIMIT) {
                chunks.push(payloadStr.slice(i, i + CHUNK_CHAR_LIMIT));
            }
            const batchId = Date.now();
            const verId = 'ndms_claims_latest';
            const mRef = window._fbDoc(window._fbDb, 'users', dealerId, 'backups', verId);
            let prevChunkCount = 0;
            try {
                if (window._fbGetDoc) {
                    const prevMeta = await window._fbGetDoc(mRef);
                    if (prevMeta && prevMeta.exists()) {
                        const pm = prevMeta.data() || {};
                        prevChunkCount = Number(pm.chunkCount || pm._totalChunks || 0);
                    }
                }
            } catch (_) {}
            const UPLOAD_BATCH = 6;
            for (let start = 0; start < chunks.length; start += UPLOAD_BATCH) {
                const end = Math.min(chunks.length, start + UPLOAD_BATCH);
                const jobs = [];
                for (let i = start; i < end; i++) {
                    const cRef = window._fbDoc(window._fbDb, 'users', dealerId, 'backups', verId, 'chunks', `chunk_${i}`);
                    jobs.push(window._fbSetDoc(cRef, { idx: i, data: chunks[i], batch: batchId }));
                }
                await Promise.all(jobs);
            }
            store.meta.cloudUpdatedAt = new Date().toISOString();
            await window._fbSetDoc(mRef, {
                isNdmsClaimsSync: true,
                _createdAtMs: batchId,
                _batchId: batchId,
                _totalChunks: chunks.length,
                chunkCount: chunks.length,
                encoding,
                claimsCount: Object.keys(store.claims).length,
                vehiclesCount: Object.keys(store.vehicles).length,
                rosCount: Object.keys(store.ros).length,
                updatedAt: store.meta.cloudUpdatedAt
            });
            // Only scan & delete stale tail chunks when the new upload has FEWER chunks than before
            // (avoids reading all N chunks back on every single push!)
            if (prevChunkCount > chunks.length && window._fbGetDocs && window._fbCollection && window._fbDeleteDoc) {
                try {
                    const colRef = window._fbCollection(window._fbDb, 'users', dealerId, 'backups', verId, 'chunks');
                    const snap = await window._fbGetDocs(colRef);
                    const staleDeletes = [];
                    snap.forEach(d => {
                        const row = d.data() || {};
                        const idx = Number.isFinite(Number(row.idx)) ? Number(row.idx) : Number(String(d.id).replace(/\D+/g, '') || 0);
                        if (idx >= chunks.length) {
                            staleDeletes.push(window._fbDeleteDoc(d.ref).catch(() => {}));
                        }
                    });
                    if (staleDeletes.length) await Promise.all(staleDeletes);
                } catch (_) {}
            }
            await saveStore();
            setStatusText(`Synced (${Object.keys(store.claims).length} claims ready on mobile).`);
            renderHeaderStats();
            return true;
        } catch (err) {
            const msg = String((err && err.message) || err || '');
            lastCloudError = msg;
            if (/permission/i.test(msg) || (err && err.code === 'permission-denied')) {
                setStatusText('Saved locally — online sync permission denied.', true);
            } else {
                setStatusText('Sync failed: ' + msg, true);
            }
            return false;
        }
    }

    async function pullFromCloud(silent, skipRender) {
        const dealerId = getDealerId();
        if (!dealerId || !window._fbDb || !window._fbGetDoc || !window._fbDoc) {
            lastCloudError = 'Sign in to your account to load mobile data.';
            if (!silent) setStatusText(lastCloudError, true);
            return false;
        }
        try {
            lastCloudError = '';
            if (!silent) setStatusText('Checking backup...');
            const verId = 'ndms_claims_latest';
            const mRef = window._fbDoc(window._fbDb, 'users', dealerId, 'backups', verId);
            const mSnap = await window._fbGetDoc(mRef);
            if (!mSnap.exists()) {
                lastCloudError = 'No synced data yet — import from NDMS on PC first.';
                if (!silent) setStatusText(lastCloudError);
                return false;
            }
            const meta = mSnap.data() || {};
            const count = Number(meta.chunkCount || 0);
            const expectedBatch = Number(meta._batchId || 0);
            if (!count) return false;
            // Skip re-downloading all chunks if this device already holds the exact same cloud snapshot
            const localCloudTs = store.meta && store.meta.cloudUpdatedAt;
            const localHasClaims = Object.keys(store.claims || {}).length > 0;
            if (localHasClaims && meta.updatedAt && localCloudTs === meta.updatedAt) {
                if (!silent) setStatusText(`Already up to date (${Object.keys(store.claims).length} claims).`);
                return true;
            }
            let raw = '';
            // Fetch all chunks in ONE fast read, strictly ignoring stale chunks from older uploads!
            if (window._fbGetDocs && window._fbCollection) {
                const colRef = window._fbCollection(window._fbDb, 'users', dealerId, 'backups', verId, 'chunks');
                const snap = await window._fbGetDocs(colRef);
                const byIdx = new Map();
                snap.forEach(d => {
                    const data = d.data() || {};
                    const idx = Number.isFinite(Number(data.idx)) ? Number(data.idx) : Number(String(d.id).replace(/\D+/g, '') || 0);
                    if (idx < 0 || idx >= count) return; // Ignore stale tail chunks (e.g. chunk_163 from older larger upload)
                    if (expectedBatch && Number(data.batch || 0) !== expectedBatch) return;
                    byIdx.set(idx, data.data || '');
                });
                if (byIdx.size !== count) {
                    throw new Error(`Incomplete snapshot (${byIdx.size}/${count} chunks).`);
                }
                const parts = new Array(count);
                for (let i = 0; i < count; i++) parts[i] = byIdx.get(i) || '';
                raw = parts.join('');
            } else {
                const BATCH = 16;
                const parts = new Array(count);
                for (let start = 0; start < count; start += BATCH) {
                    const end = Math.min(count, start + BATCH);
                    const jobs = [];
                    for (let i = start; i < end; i++) {
                        const cRef = window._fbDoc(window._fbDb, 'users', dealerId, 'backups', verId, 'chunks', `chunk_${i}`);
                        jobs.push(window._fbGetDoc(cRef).then(cSnap => {
                            if (!cSnap.exists()) throw new Error(`Missing cloud chunk ${i}`);
                            const cData = cSnap.data() || {};
                            if (expectedBatch && Number(cData.batch || 0) !== expectedBatch) {
                                throw new Error(`Stale data chunk ${i}`);
                            }
                            parts[i] = cData.data || '';
                        }));
                    }
                    await Promise.all(jobs);
                }
                raw = parts.join('');
            }
            if (!raw) return false;
            const decodedRaw = meta.encoding === 'gzip-b64' ? await gunzipBase64ToString(raw) : raw;
            const remote = JSON.parse(decodedRaw);
            mergeStoreObjects(remote);
            await saveStore();
            if (!silent) setStatusText(`Loaded ${Object.keys(store.claims).length} claims from cloud.`);
            if (!skipRender) renderAll();
            return true;
        } catch (err) {
            lastCloudError = String((err && err.message) || err || 'Sync failed.');
            if (!silent) setStatusText('Cloud pull failed: ' + lastCloudError, true);
            return false;
        }
    }

    function requestMasterPin(onOk) {
        if (typeof window.verifyPasswordFlow === 'function') {
            window.verifyPasswordFlow(onOk);
        } else if (typeof verifyPasswordFlow === 'function') {
            verifyPasswordFlow(onOk);
        } else {
            setStatusText('Master PIN verification requires an active Warranty Auditor session.', true);
        }
    }

    function deleteSingleRecord(kind, id) {
        const label = kind === 'claim' ? `Claim ${id}` : (kind === 'vehicle' ? `Vehicle ${id}` : `RO ${id}`);
        requestMasterPin(async () => {
            if (kind === 'claim') delete store.claims[id];
            else if (kind === 'vehicle') delete store.vehicles[id];
            else if (kind === 'ro') delete store.ros[id];
            await saveStore();
            closeDrawer();
            renderAll();
            setStatusText(`Deleted ${label}.`);
        });
    }

    function deleteAllRecordsFlow() {
        const count = Object.keys(store.claims).length + Object.keys(store.vehicles).length + Object.keys(store.ros).length;
        if (!count) return setStatusText('Nothing to delete — storage is already empty.');
        requestMasterPin(async () => {
            store = {
                claims: {},
                vehicles: {},
                ros: {},
                meta: { lastSyncAt: '', lastFromDate: '', lastToDate: '', cloudUpdatedAt: '' }
            };
            await saveStore();
            // Also clear cloud snapshot if connected
            try {
                const dealerId = getDealerId();
                if (dealerId && window._fbDb && window._fbDoc && window._fbDeleteDoc) {
                    await window._fbDeleteDoc(window._fbDoc(window._fbDb, 'users', dealerId, 'backups', 'ndms_claims_latest'));
                }
            } catch (_) {}
            closeDrawer();
            statusFilter = 'ALL';
            typeFilter = 'ALL';
            currentPage = 1;
            renderAll();
            setStatusText('All NDMS Claims, Vehicles, and RO records deleted.');
        });
    }

    // ─── SMART DIFF, DEDUP & MERGE HELPERS ────────────────────────────────
    function normKey(v) {
        return String(v === null || v === undefined ? '' : v).trim().toUpperCase();
    }

    function normNum(v) {
        const n = Number(v);
        return isFinite(n) ? Math.round(n * 100) / 100 : 0;
    }

    function normDateKey(v) {
        if (!v) return '';
        const d = parseDate(v);
        return d ? fmtIsoDate(d) : String(v).trim().split(/[ T]/)[0];
    }

    function dedupeClaimRows(rows) {
        const map = new Map();
        for (const r of (Array.isArray(rows) ? rows : [])) {
            if (!r || typeof r !== 'object') continue;
            const key = normKey(r.clmNo);
            if (!key) continue;
            if (!map.has(key)) {
                map.set(key, r);
            } else {
                // Keep the row with the higher version or fresher status/date
                const prev = map.get(key);
                const prevVer = Number(prev.clmVer || 0);
                const curVer = Number(r.clmVer || 0);
                if (curVer > prevVer) map.set(key, r);
            }
        }
        return Array.from(map.values());
    }

    function getClaimFingerprint(obj) {
        if (!obj || typeof obj !== 'object') return '';
        const amt = normNum(obj.totalAmt || ((Number(obj.partAmt) || 0) + (Number(obj.labrAmt) || 0) + (Number(obj.subltAmt) || 0)));
        return [
            normKey(obj.clmStat),
            normKey(obj.clmType),
            String(obj.clmVer || '').trim(),
            normKey(obj.roNo),
            normKey(obj.vinNo),
            normDateKey(obj.clmDate),
            amt
        ].join('|');
    }

    function needsCoreEnrich(ex) {
        // Only enrich once unless summary fields actually change (prevents re-fetch loop when NDMS has blank regNo/model)
        if (!ex) return true;
        if (ex.enriched) return false;
        return true;
    }

    function normVer(v) {
        const n = parseInt(String(v === null || v === undefined ? '' : v).trim(), 10);
        return isFinite(n) && n > 0 ? n : 0;
    }

    function isAcceptedClaim(c) {
        if (!c || typeof c !== 'object') return false;
        const raw = (c.clmInfo && c.clmInfo.clmStat) || (c.summary && c.summary.clmStat) || c.clmStat || '';
        return normKey(raw) === 'A';
    }

    function inspectIncomingRow(row) {
        const clmNo = normKey(row && row.clmNo);
        if (!clmNo) return { skip: true, reason: 'invalid' };
        const ex = store.claims[clmNo];
        if (!ex) return { clmNo, isNew: true, statusChanged: false, changed: true, needsEnrich: true, changes: ['new'] };

        // Business rule: Accepted ('A') claims are permanently frozen on NDMS (never change, never cancel)
        if (isAcceptedClaim(ex) && ex.enriched) {
            return { clmNo, isNew: false, frozenAccepted: true, statusChanged: false, changed: false, needsEnrich: false, changes: [] };
        }

        // Compare like-for-like: summary vs previous summary whenever available (avoids schema mismatch false positives)
        const prevSum = ex.summary || null;
        const prevStat = normKey((prevSum && prevSum.clmStat) || (ex.clmInfo && ex.clmInfo.clmStat));
        const newStat = normKey(row.clmStat);
        const statusChanged = Boolean(newStat && prevStat && newStat !== prevStat);
        const changes = [];

        if (statusChanged) changes.push(`status ${prevStat}→${newStat}`);
        const prevType = normKey((prevSum && prevSum.clmType) || (ex.clmInfo && ex.clmInfo.clmType));
        const newType = normKey(row.clmType);
        if (newType && prevType && newType !== prevType) changes.push('type');

        const prevVer = normVer((prevSum && prevSum.clmVer) || (ex.clmInfo && ex.clmInfo.clmVer));
        const newVer = normVer(row.clmVer);
        if (newVer > 0 && prevVer > 0 && newVer !== prevVer) changes.push('version');

        const prevRo = normKey(ex.roNo || (prevSum && prevSum.roNo));
        const newRo = normKey(row.roNo);
        if (newRo && prevRo && newRo !== prevRo) changes.push('roNo');

        // Only check amount against previous SUMMARY (not clmInfo, which may differ on tax/rounding)
        if (prevSum) {
            const prevAmt = normNum(prevSum.totalAmt);
            const newAmt = normNum(row.totalAmt);
            if (prevAmt > 0 && newAmt > 0 && Math.abs(newAmt - prevAmt) > 1) changes.push('amount');
        }

        // Only hit full detail APIs if claim is brand new or never enriched yet,
        // OR if structural claim data (type/version/roNo) actually changed.
        // Status-only changes are patched immediately from the summary list (0 extra API calls)!
        const structuralChange = changes.some(c => c === 'type' || c === 'version' || c === 'roNo');
        const needsEnrich = !ex.enriched || structuralChange;

        return {
            clmNo,
            isNew: false,
            statusChanged,
            changed: changes.length > 0,
            needsEnrich,
            changes
        };
    }

    function mergeBundleIntoStore(bundle) {
        if (!bundle) return;
        const now = new Date().toISOString();
        const clmNo = normKey(bundle.clmNo);
        const vinNo = normKey(bundle.vinNo);
        const roNo = normKey(bundle.roNo);

        if (clmNo) {
            const ex = store.claims[clmNo] || {};
            const mergedClmInfo = (bundle.clmInfo && Object.keys(bundle.clmInfo).length)
                ? Object.assign({}, ex.clmInfo || {}, bundle.clmInfo)
                : (ex.clmInfo || null);
            const mergedSummary = bundle.summary || ex.summary || null;
            // Ensure status from fresher summary is never overwritten with stale blank
            if (mergedClmInfo && !mergedClmInfo.clmStat && mergedSummary && mergedSummary.clmStat) {
                mergedClmInfo.clmStat = mergedSummary.clmStat;
            }
            store.claims[clmNo] = Object.assign({}, ex, {
                clmNo,
                dlrNo: bundle.dlrNo || ex.dlrNo || '',
                vinNo: vinNo || ex.vinNo || '',
                roNo: roNo || ex.roNo || '',
                regNo: bundle.regNo || ex.regNo || '',
                engNo: bundle.engNo || ex.engNo || '',
                modelName: bundle.modelName || (bundle.vehicle && bundle.vehicle.vehicleInfo && bundle.vehicle.vehicleInfo.modelName) || ex.modelName || '',
                custName: bundle.custName || ex.custName || '',
                clmInfo: mergedClmInfo,
                summary: mergedSummary,
                claimParts: (Array.isArray(bundle.claimParts) && bundle.claimParts.length) ? bundle.claimParts : (ex.claimParts || []),
                claimLabor: (Array.isArray(bundle.claimLabor) && bundle.claimLabor.length) ? bundle.claimLabor : (ex.claimLabor || []),
                claimVersions: (Array.isArray(bundle.claimVersions) && bundle.claimVersions.length) ? bundle.claimVersions : (ex.claimVersions || []),
                enriched: true,
                syncedAt: bundle.syncedAt || now
            });
            // Strip any legacy duplicated heavy objects if present
            delete store.claims[clmNo].vehicle;
            delete store.claims[clmNo].roHistory;
            delete store.claims[clmNo].roInfo;
        }
        if (vinNo && vinNo.length >= 10) {
            const existing = store.vehicles[vinNo] || {};
            store.vehicles[vinNo] = {
                vinNo,
                regNo: bundle.regNo || existing.regNo || '',
                engNo: bundle.engNo || existing.engNo || '',
                modelName: (bundle.vehicle && bundle.vehicle.vehicleInfo && bundle.vehicle.vehicleInfo.modelName) || bundle.modelName || existing.modelName || '',
                vehicle: bundle.vehicle || existing.vehicle || null,
                roHistory: (Array.isArray(bundle.roHistory) && bundle.roHistory.length) ? bundle.roHistory : (existing.roHistory || []),
                updatedAt: now
            };
        }
        if (roNo) {
            const existing = store.ros[roNo] || {};
            store.ros[roNo] = {
                roNo,
                vinNo: vinNo || existing.vinNo || '',
                regNo: bundle.regNo || existing.regNo || '',
                engNo: bundle.engNo || existing.engNo || '',
                roInfo: (bundle.roInfo && Object.keys(bundle.roInfo).length) ? bundle.roInfo : (existing.roInfo || {}),
                roParts: (Array.isArray(bundle.roParts) && bundle.roParts.length) ? bundle.roParts : (existing.roParts || []),
                roLabor: (Array.isArray(bundle.roLabor) && bundle.roLabor.length) ? bundle.roLabor : (existing.roLabor || []),
                demands: (Array.isArray(bundle.demands) && bundle.demands.length) ? bundle.demands : (existing.demands || []),
                histDetailLoaded: !!(bundle.histDetailLoaded || existing.histDetailLoaded),
                updatedAt: now
            };
        }
    }

    function mergeStoreObjects(remote) {
        if (!remote || typeof remote !== 'object') return;
        for (const [k, v] of Object.entries(remote.claims || {})) {
            const nk = normKey(k);
            if (!nk || !v) continue;
            if (!store.claims[nk] || (v.syncedAt || '') >= (store.claims[nk].syncedAt || '')) {
                store.claims[nk] = Object.assign({}, v, { clmNo: nk });
            }
        }
        for (const [k, v] of Object.entries(remote.vehicles || {})) {
            const nk = normKey(k);
            if (!nk || !v) continue;
            if (!store.vehicles[nk] || (v.updatedAt || '') >= (store.vehicles[nk].updatedAt || '')) {
                store.vehicles[nk] = Object.assign({}, v, { vinNo: nk });
            }
        }
        for (const [k, v] of Object.entries(remote.ros || {})) {
            const nk = normKey(k);
            if (!nk || !v) continue;
            if (!store.ros[nk] || (v.updatedAt || '') >= (store.ros[nk].updatedAt || '')) {
                store.ros[nk] = Object.assign({}, v, { roNo: nk });
            }
        }
        if (remote.meta && remote.meta.lastSyncAt && remote.meta.lastSyncAt > (store.meta.lastSyncAt || '')) {
            store.meta = Object.assign(store.meta, remote.meta);
        }
    }

    function mergeSummaryRow(row) {
        if (!row || !row.clmNo) return { updated: false, isNew: false };
        const clmNo = normKey(row.clmNo);
        if (!clmNo) return { updated: false, isNew: false };
        const vinNo = normKey(row.vinNo);
        const roNo = normKey(row.roNo);
        const existing = store.claims[clmNo];
        const isNew = !existing;
        const ex = existing || {};

        // Patch clmInfo immediately when status/type/version/amounts changed in NDMS summary
        let updatedClmInfo = ex.clmInfo || null;
        let statusOrFieldChanged = false;
        if (updatedClmInfo) {
            const nextStat = normKey(row.clmStat);
            if (nextStat && nextStat !== normKey(updatedClmInfo.clmStat)) {
                updatedClmInfo = Object.assign({}, updatedClmInfo, { clmStat: row.clmStat });
                statusOrFieldChanged = true;
            }
            if (row.clmVer && String(row.clmVer) !== String(updatedClmInfo.clmVer || '')) {
                updatedClmInfo = Object.assign({}, updatedClmInfo, { clmVer: row.clmVer });
                statusOrFieldChanged = true;
            }
            if (row.clmType && normKey(row.clmType) !== normKey(updatedClmInfo.clmType)) {
                updatedClmInfo = Object.assign({}, updatedClmInfo, { clmType: row.clmType });
                statusOrFieldChanged = true;
            }
            const nextTot = normNum(row.totalAmt);
            if (nextTot > 0 && nextTot !== normNum(updatedClmInfo.totalAmt)) {
                updatedClmInfo = Object.assign({}, updatedClmInfo, { totalAmt: row.totalAmt });
                statusOrFieldChanged = true;
            }
        }

        const prevFp = getClaimFingerprint(ex.summary);
        const nextFp = getClaimFingerprint(row);
        const updated = isNew || statusOrFieldChanged || prevFp !== nextFp;

        store.claims[clmNo] = Object.assign({}, ex, {
            clmNo,
            dlrNo: String(row.clmDlrNo || ex.dlrNo || '').trim(),
            roNo: roNo || ex.roNo || '',
            vinNo: vinNo || ex.vinNo || '',
            regNo: ex.regNo || '',
            engNo: ex.engNo || '',
            modelName: ex.modelName || '',
            custName: ex.custName || '',
            summary: row,
            clmInfo: updatedClmInfo,
            enriched: !!ex.enriched,
            syncedAt: updated ? new Date().toISOString() : (ex.syncedAt || new Date().toISOString())
        });
        return { updated, isNew };
    }

    // ─── IMPORT & RESYNC WORKFLOWS ────────────────────────────────────────
    async function runBatchEnrich(items, label, stats) {
        const deduped = dedupeClaimRows(items);
        if (!deduped.length) {
            if (stats) {
                setStatusText(`${label} complete in ${stats.secs}s — ${stats.checked} checked, ${stats.newCount} new, ${stats.changedCount} updated, ${stats.skippedCount} skipped (already up to date).`);
            } else {
                setStatusText(`${label}: everything is already up to date (0 changes).`);
            }
            return { enriched: 0, failed: 0 };
        }
        const batchSize = 60;
        let done = 0;
        let enrichedCount = 0;
        let failedCount = 0;
        let lastSavedAt = Date.now();
        updateProgress(0, deduped.length, `${label}: 0 / ${deduped.length}`);

        for (let i = 0; i < deduped.length; i += batchSize) {
            if (syncCancelled) break;
            const slice = deduped.slice(i, i + batchSize);
            let resp = null;
            let lastErr = null;
            // Retry once on transient network/extension glitch
            for (let attempt = 0; attempt < 2; attempt++) {
                try {
                    resp = await bridgeCall('NDMS_BATCH_ENRICH', 'NDMS_BATCH_ENRICH_DATA', { claims: slice, includeVersions: false }, 90000);
                    if (resp && !resp.error) { lastErr = null; break; }
                    lastErr = new Error((resp && resp.error) || 'Empty response');
                    if (resp && resp.disconnected) break;
                } catch (e) {
                    lastErr = e;
                }
                if (attempt === 0 && !syncCancelled) await new Promise(r => setTimeout(r, 500));
            }
            if (lastErr) {
                failedCount += slice.length;
                done += slice.length;
                updateProgress(done, deduped.length, `${label}: ${done} / ${deduped.length} (${failedCount} failed)`);
                if (resp && resp.disconnected) throw lastErr;
                continue;
            }
            const bundles = Array.isArray(resp.bundles) ? resp.bundles : [];
            const returnedSet = new Set();
            for (const b of bundles) {
                if (!b || !b.clmNo) continue;
                returnedSet.add(normKey(b.clmNo));
                if (b._error) {
                    failedCount++;
                    continue;
                }
                b.enriched = true;
                mergeBundleIntoStore(b);
                enrichedCount++;
            }
            // Count any requested items missing from batch response
            for (const reqItem of slice) {
                if (!returnedSet.has(normKey(reqItem.clmNo))) failedCount++;
            }
            done += slice.length;
            updateProgress(done, deduped.length, `${label}: ${done} / ${deduped.length}${failedCount ? ` (${failedCount} failed)` : ''}`);
            // Checkpoint IndexedDB only every 240 claims or 15s (avoids rewriting ~46 MB every batch!)
            if (done === deduped.length || (done % 240 === 0) || (Date.now() - lastSavedAt > 15000)) {
                await saveStore();
                lastSavedAt = Date.now();
                renderHeaderStats();
            }
        }
        store.meta.lastSyncAt = new Date().toISOString();
        await saveStore();
        hideProgress();
        renderAll();
        if (syncCancelled) {
            setStatusText(`Sync paused at ${done}/${deduped.length} claim(s) — saved safely (${enrichedCount} updated${failedCount ? `, ${failedCount} failed` : ''}).`);
        } else if (stats) {
            setStatusText(`${label} complete — ${stats.checked} checked, ${stats.newCount} new, ${stats.changedCount} updated, ${stats.skippedCount} skipped${failedCount ? `, ${failedCount} failed` : ''}.`, failedCount > 0);
        } else {
            setStatusText(`${label} complete — ${enrichedCount} claim(s) updated${failedCount ? `, ${failedCount} failed (try again)` : ' without duplicates'}.`, failedCount > 0);
        }
        // Automatically upload new/updated NDMS data to Firestore so mobile stays in sync
        if (!syncCancelled && (enrichedCount > 0 || (stats && (stats.newCount > 0 || stats.changedCount > 0))) && getDealerId() && window._fbDb) {
            await pushToCloud();
        }
        return { enriched: enrichedCount, failed: failedCount };
    }

    function buildDateChunks(fromIso, toIso, maxDays) {
        const chunks = [];
        let cur = parseDate(fromIso);
        const end = parseDate(toIso);
        if (!cur || !end || cur > end) return [{ fromDate: fromIso, toDate: toIso }];
        while (cur <= end) {
            const cEnd = new Date(cur.getTime() + (maxDays - 1) * 86400000);
            const actualEnd = cEnd > end ? end : cEnd;
            chunks.push({ fromDate: fmtIsoDate(cur), toDate: fmtIsoDate(actualEnd) });
            cur = new Date(actualEnd.getTime() + 86400000);
        }
        return chunks;
    }

    async function fetchDedupedClaimList(fromDate, toDate) {
        const chunks = buildDateChunks(fromDate, toDate, 90);
        let allRows = [];
        for (const ch of chunks) {
            if (syncCancelled) break;
            const listRes = await bridgeCall('NDMS_FETCH_CLAIM_REQUEST_LIST', 'NDMS_CLAIM_REQUEST_LIST_DATA', ch, 60000);
            if (!listRes || listRes.error) {
                throw new Error((listRes && listRes.error) || `Failed to fetch list for ${ch.fromDate} → ${ch.toDate}`);
            }
            if (Array.isArray(listRes.rows)) allRows = allRows.concat(listRes.rows);
        }
        return dedupeClaimRows(allRows);
    }

    async function enrichSingleClaim(clmNo, silent) {
        const c = store.claims[clmNo];
        if (!c) return;
        const st = await pingBridge();
        if (!st.connected || !st.siteOpen || !st.loggedIn) return;
        try {
            if (!silent) setStatusText(`Fetching full details for ${clmNo}...`);
            const resp = await bridgeCall('NDMS_FETCH_FULL_BUNDLE', 'NDMS_FULL_BUNDLE_DATA', {
                claim: { clmNo: c.clmNo, clmDlrNo: c.dlrNo || (c.summary && c.summary.clmDlrNo) || '', roNo: c.roNo, vinNo: c.vinNo, usedFlag: (c.summary && c.summary.usedFlag) || '' }
            }, 30000);
            if (resp && resp.bundle) {
                resp.bundle.enriched = true;
                mergeBundleIntoStore(resp.bundle);
                await saveStore();
                renderHeaderStats();
                if (detailState && detailState.kind === 'claim' && detailState.id === clmNo) {
                    renderDetail();
                }
                if (!silent) setStatusText(`Full details saved for ${clmNo}.`);
            }
        } catch (err) {
            if (!silent) setStatusText(err.message || 'Could not enrich claim.', true);
        }
    }

    async function ensureReadyToSync() {
        const st = await pingBridge();
        if (!st.connected) {
            if (st.disconnected) {
                throw new Error('NDMS Desk integration is switched OFF. Enable "Warranty Auditor Bridge" in NDMS Desk Tools.');
            }
            throw new Error('NDMS Desk extension not detected. Install/enable NDMS Desk on this PC browser to import.');
        }
        if (!st.siteOpen || !st.loggedIn) {
            throw new Error('Active NDMS login session required. Open NDMS and log in first.');
        }
    }

    async function importDateRange(mode) {
        if (isSyncing) return;
        const fromEl = document.getElementById('ncFromDate');
        const toEl = document.getElementById('ncToDate');
        const fromDate = fromEl ? fromEl.value : '';
        const toDate = toEl ? toEl.value : '';
        if (!fromDate || !toDate) return setStatusText('Please select both From Date and To Date.', true);
        if (fromDate > toDate) return setStatusText('From Date cannot be after To Date.', true);

        isSyncing = true;
        syncCancelled = false;
        setSyncButtonsDisabled(true);
        const label = mode === 'import' ? 'Import Range' : 'Resync Range';
        try {
            await ensureReadyToSync();
            const t0 = Date.now();
            setStatusText(`Checking NDMS claims (${fromDate} → ${toDate})...`);
            const rows = await fetchDedupedClaimList(fromDate, toDate);
            store.meta.lastFromDate = fromDate;
            store.meta.lastToDate = toDate;

            // Auto-sync full details (claim/vehicle/RO/parts/labor) for all new, unenriched,
            // or structurally changed non-frozen claims in the selected range, then push to cloud.
            const toEnrich = [];
            let newCount = 0;
            let changedCount = 0;
            let skippedCount = 0;
            let anySummaryUpdated = false;

            for (const row of rows) {
                const diff = inspectIncomingRow(row);
                if (diff.skip) continue;
                const ex = store.claims[diff.clmNo];
                if (diff.frozenAccepted && ex && ex.enriched) {
                    skippedCount++;
                    continue;
                }
                const mRes = mergeSummaryRow(row);
                if (mRes.updated || diff.changed) anySummaryUpdated = true;
                if (diff.isNew) {
                    newCount++;
                    toEnrich.push(row);
                } else if (!ex || !ex.enriched || diff.needsEnrich) {
                    toEnrich.push(row);
                    if (diff.statusChanged || diff.changed) changedCount++;
                } else if (diff.statusChanged || diff.changed) {
                    // Status/amount patched directly from summary — 0 extra server calls!
                    changedCount++;
                } else {
                    skippedCount++;
                }
            }

            const secs = ((Date.now() - t0) / 1000).toFixed(1);
            if (anySummaryUpdated || newCount > 0) {
                store.meta.lastSyncAt = new Date().toISOString();
                await saveStore();
                renderAll();
            }

            const stats = { checked: rows.length, newCount, changedCount, skippedCount, secs };
            if (!toEnrich.length) {
                hideProgress();
                setStatusText(`${label} complete in ${secs}s — ${rows.length} checked, ${newCount} new, ${changedCount} updated, ${skippedCount} unchanged.`);
                if ((anySummaryUpdated || newCount > 0) && getDealerId() && window._fbDb) {
                    await pushToCloud();
                }
            } else {
                setStatusText(`${label}: ${rows.length} checked in ${secs}s — auto-syncing full details for ${toEnrich.length} claim(s) (${skippedCount} already synced)...`);
                await runBatchEnrich(toEnrich, label, stats);
            }
        } catch (err) {
            hideProgress();
            setStatusText(err.message || `${label} failed.`, true);
        } finally {
            isSyncing = false;
            setSyncButtonsDisabled(false);
        }
    }

    async function resyncAllImported() {
        if (isSyncing) return;
        const storedList = Object.values(store.claims);
        if (!storedList.length) return setStatusText('No previously imported claims to resync.', true);

        // Skip permanently frozen Accepted ('A') claims that already have full details cached.
        // Open, Submit, Pending, Suspense, Hold, Denied, Rejected, etc. are still checked & updated!
        let skippedAccepted = 0;
        const toSync = [];
        for (const c of storedList) {
            if (isAcceptedClaim(c) && c.enriched) {
                skippedAccepted++;
                continue;
            }
            toSync.push({
                clmNo: c.clmNo,
                clmDlrNo: c.dlrNo || (c.summary && c.summary.clmDlrNo) || '',
                roNo: c.roNo,
                vinNo: c.vinNo,
                usedFlag: (c.summary && c.summary.usedFlag) || ''
            });
        }
        if (!toSync.length) {
            return setStatusText(`All ${skippedAccepted} Accepted claim(s) are frozen & already synced — 0 server calls needed.`);
        }

        isSyncing = true;
        syncCancelled = false;
        setSyncButtonsDisabled(true);
        try {
            await ensureReadyToSync();
            setStatusText(`Resync All: checking ${toSync.length} non-accepted claim(s) (${skippedAccepted} frozen Accepted skipped)...`);
            await runBatchEnrich(toSync, 'Resync All');
        } catch (err) {
            hideProgress();
            setStatusText(err.message || 'Resync All failed.', true);
        } finally {
            isSyncing = false;
            setSyncButtonsDisabled(false);
        }
    }

    async function enrichCurrentPage() {
        if (isSyncing) return;
        const pageClaims = getFilteredClaims().slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
        const pending = pageClaims.filter(c => !c.enriched).map(c => ({
            clmNo: c.clmNo,
            clmDlrNo: c.dlrNo || (c.summary && c.summary.clmDlrNo) || '',
            roNo: c.roNo,
            vinNo: c.vinNo,
            usedFlag: (c.summary && c.summary.usedFlag) || ''
        }));
        if (!pending.length) {
            return setStatusText('All claims on this page already have full details.');
        }
        isSyncing = true;
        syncCancelled = false;
        setSyncButtonsDisabled(true);
        try {
            await ensureReadyToSync();
            await runBatchEnrich(pending, 'Enrich Page');
        } catch (err) {
            hideProgress();
            setStatusText(err.message || 'Enrich Page failed.', true);
        } finally {
            isSyncing = false;
            setSyncButtonsDisabled(false);
        }
    }

    async function enrichMissingForMobile() {
        if (isSyncing) return;
        const missing = Object.values(store.claims)
            .filter(c => c && !c.enriched)
            .sort((a, b) => {
                const da = String((a.clmInfo && a.clmInfo.clmDate) || (a.summary && a.summary.clmDate) || '');
                const db = String((b.clmInfo && b.clmInfo.clmDate) || (b.summary && b.summary.clmDate) || '');
                return db.localeCompare(da); // Newest claims first for mobile priority
            })
            .map(c => ({
                clmNo: c.clmNo,
                clmDlrNo: c.dlrNo || (c.summary && c.summary.clmDlrNo) || '',
                roNo: c.roNo,
                vinNo: c.vinNo,
                usedFlag: (c.summary && c.summary.usedFlag) || ''
            }));
        if (!missing.length) {
            return setStatusText('All claims are already cached and ready for mobile.');
        }
        isSyncing = true;
        syncCancelled = false;
        setSyncButtonsDisabled(true);
        try {
            await ensureReadyToSync();
            setStatusText(`Caching ${missing.length} uncached claim(s) newest-first for mobile (safe to Stop & resume anytime)...`);
            await runBatchEnrich(missing, 'Prepare Mobile');
        } catch (err) {
            hideProgress();
            setStatusText(err.message || 'Prepare Mobile failed.', true);
        } finally {
            isSyncing = false;
            setSyncButtonsDisabled(false);
            renderHeaderStats();
        }
    }

    // ─── STYLES ───────────────────────────────────────────────────────────
    const CSS = `
    /* Global box-sizing safeguard (includes body-portaled #ncDrawerBg) */
    #screen-ndms-claims,
    #screen-ndms-claims *,
    #screen-ndms-claims *::before,
    #screen-ndms-claims *::after,
    #ncDrawerBg,
    #ncDrawerBg *,
    #ncDrawerBg *::before,
    #ncDrawerBg *::after {
        box-sizing: border-box;
    }
    .nc-import-toggle {
        display: inline-flex; align-items: center; gap: 5px;
        background: var(--bg-base, #f8fafc); border: 1px solid var(--border, #cbd5e1);
        color: var(--text-main, #0f172a); border-radius: 8px; padding: 4px 10px;
        font-size: 0.72rem; font-weight: 700; cursor: pointer; font-family: inherit;
        transition: .15s; white-space: nowrap;
    }
    .nc-import-toggle:hover { border-color: var(--primary, #2ab5a5); color: var(--primary, #2ab5a5); }
    .nc-import-body.collapsed { display: none; }
    .nc-filter-box {
        display: flex; flex-direction: column; gap: 6px;
        background: var(--bg-base, #f8fafc); border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px; padding: 8px 10px;
    }
    .nc-filter-divider { height: 1px; background: var(--border, #e2e8f0); opacity: .7; }

    #screen-ndms-claims.screen.active {
        padding-bottom: calc(56px + env(safe-area-inset-bottom, 0px)) !important;
    }
    #screen-ndms-claims .nc-wrap {
        width: 100%; max-width: 1520px; margin: 0 auto; padding: 14px 14px calc(48px + env(safe-area-inset-bottom, 0px));
        display: flex; flex-direction: column; gap: 12px; box-sizing: border-box;
    }
    .nc-card {
        background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0);
        border-radius: 16px; padding: 14px 16px; box-shadow: var(--shadow, 0 4px 16px rgba(0,0,0,.04));
    }
    .nc-top-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
    .nc-title { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .nc-title h3 { margin: 0; font-size: 1.05rem; font-weight: 800; color: var(--text-main, #0f172a); }
    .nc-pill {
        display: inline-flex; align-items: center; gap: 5px; font-size: 0.72rem; font-weight: 700;
        padding: 3px 10px; border-radius: 999px; border: 1px solid var(--border, #cbd5e1); white-space: nowrap;
    }
    .nc-pill.ok { background: rgba(16,185,129,.12); color: #047857; border-color: rgba(16,185,129,.35); }
    .nc-pill.err { background: rgba(239,68,68,.12); color: #b91c1c; border-color: rgba(239,68,68,.35); }
    .nc-pill.warn { background: rgba(245,158,11,.14); color: #b45309; border-color: rgba(245,158,11,.4); }
    .nc-pill.info { background: rgba(14,165,233,.12); color: #0369a1; border-color: rgba(14,165,233,.35); }
    .nc-toolbar { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; margin-top: 10px; }
    .nc-field { display: flex; flex-direction: column; gap: 3px; }
    .nc-field label { font-size: 0.68rem; font-weight: 700; color: var(--text-muted, #64748b); text-transform: uppercase; letter-spacing: .3px; }
    .nc-input {
        height: 36px; padding: 0 10px; border-radius: 10px; border: 1.5px solid var(--border, #cbd5e1);
        background: var(--bg-base, #f8fafc); color: var(--text-main, #0f172a); font-size: 0.8rem; font-family: inherit;
    }
    .nc-input:focus { outline: none; border-color: var(--primary, #2ab5a5); background: var(--surface, #fff); }
    .nc-btn {
        height: 36px; padding: 0 14px; border-radius: 10px; border: 1px solid var(--border, #cbd5e1);
        background: var(--surface, #fff); color: var(--text-main, #0f172a); font-size: 0.78rem; font-weight: 700;
        cursor: pointer; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; transition: .15s;
    }
    .nc-btn:hover:not(:disabled) { border-color: var(--primary, #2ab5a5); color: var(--primary, #2ab5a5); }
    .nc-btn:disabled { opacity: .45; cursor: not-allowed; }
    .nc-btn.primary {
        background: linear-gradient(135deg, var(--primary, #2ab5a5), var(--accent, #0ea5e9));
        color: #fff; border-color: transparent;
    }
    .nc-btn.primary:hover:not(:disabled) { filter: brightness(1.06); color: #fff; }
    .nc-btn-back {
        height: 34px; padding: 0 12px; border-radius: 10px;
        border: 1px solid var(--border, #cbd5e1); background: var(--bg-base, #f8fafc);
        color: var(--text-main, #0f172a); font-size: 0.78rem; font-weight: 700;
        cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
        white-space: nowrap; flex-shrink: 0; transition: .15s; font-family: inherit;
    }
    .nc-btn-back:hover {
        border-color: var(--primary, #2ab5a5); color: var(--primary, #2ab5a5);
        background: var(--surface, #fff);
    }
    .nc-btn-back svg { width: 14px; height: 14px; flex-shrink: 0; }
    .nc-btn.sm { height: 28px; padding: 0 9px; font-size: 0.72rem; border-radius: 8px; }
    .nc-presets { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
    .nc-status-line { font-size: 0.76rem; color: var(--text-muted, #64748b); margin-top: 8px; min-height: 18px; }
    .nc-status-line.err { color: var(--danger, #ef4444); font-weight: 600; }
    .nc-progress {
        margin-top: 10px; display: none; align-items: center; gap: 14px;
        padding: 10px 14px; border-radius: 12px;
        background: var(--bg-base, #f8fafc); border: 1px solid var(--border, #e2e8f0);
    }
    .nc-ring-wrap { position: relative; width: 48px; height: 48px; flex-shrink: 0; }
    .nc-ring-wrap svg { width: 48px; height: 48px; transform: rotate(-90deg); }
    .nc-ring-bg { fill: none; stroke: var(--border, #cbd5e1); stroke-width: 4.5; }
    .nc-ring-fg {
        fill: none; stroke: var(--primary, #2ab5a5); stroke-width: 4.5;
        stroke-linecap: round; stroke-dasharray: 119.38; stroke-dashoffset: 119.38;
        transition: stroke-dashoffset .2s ease;
    }
    .nc-ring-pct {
        position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
        font-size: 0.72rem; font-weight: 800; color: var(--text-main, #0f172a);
    }
    .nc-tabs { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; }
    .nc-tab {
        padding: 8px 14px; border-radius: 10px; border: 1px solid var(--border, #e2e8f0);
        background: var(--bg-base, #f8fafc); color: var(--text-muted, #64748b);
        font-size: 0.78rem; font-weight: 700; cursor: pointer; white-space: nowrap;
    }
    .nc-tab.active { background: var(--primary, #2ab5a5); color: #fff; border-color: transparent; }
    .nc-search-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
    .nc-search-row .nc-input { flex: 1; min-width: 220px; }
    .nc-filter-chips { display: flex; flex-wrap: wrap; gap: 5px; }
    .nc-chip {
        padding: 4px 11px; border-radius: 999px; border: 1.5px solid var(--border, #cbd5e1);
        background: var(--bg-base, #f1f5f9); color: var(--text-main, #0f172a);
        font-size: 0.72rem; font-weight: 700; cursor: pointer; transition: .15s;
    }
    .nc-chip:hover { border-color: var(--primary, #2ab5a5); color: var(--primary, #2ab5a5); }
    .nc-chip.active {
        background: var(--primary, #2ab5a5); color: #ffffff;
        border-color: var(--primary, #2ab5a5);
    }
    .nc-btn.danger {
        color: var(--danger, #ef4444); border-color: rgba(239,68,68,.35);
        background: rgba(239,68,68,.06);
    }
    .nc-btn.danger:hover:not(:disabled) {
        background: var(--danger, #ef4444); color: #ffffff; border-color: var(--danger, #ef4444);
    }
    #ncDrawerClose.nc-close-btn {
        background: var(--bg-base, #f1f5f9); color: var(--text-main, #0f172a);
        border: 1px solid var(--border, #cbd5e1); border-radius: 999px;
        height: 30px; padding: 0 12px; width: auto;
        justify-content: center; gap: 5px; transition: background .16s ease, border-color .16s ease, transform .14s ease;
    }
    #ncDrawerClose.nc-close-btn:hover { background: rgba(100,116,139,.14); border-color: rgba(100,116,139,.28); }
    #ncDrawerClose.nc-close-btn:active { transform: scale(.95); }

    /* True tabular claim line items on every screen; only this wrapper may scroll horizontally. */
    .nc-claim-items-wrap {
        max-width: 100%; min-width: 0; overflow: hidden; border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px; background: var(--surface, #fff);
    }
    .nc-claim-items-table {
        width: 100%; min-width: 460px; border-collapse: separate; border-spacing: 0;
        color: var(--text-main, #0f172a); font-size: .77rem; font-variant-numeric: tabular-nums;
    }
    .nc-claim-items-table th {
        padding: 10px 9px; text-align: left; font-size: .69rem; font-weight: 800;
        color: var(--text-main, #0f172a); background: var(--bg-base, #f8fafc);
        border-bottom: 2px solid var(--primary, #2ab5a5); white-space: nowrap;
    }
    .nc-claim-items-table td {
        padding: 10px 9px; vertical-align: middle; border-bottom: 1px solid var(--border, #e2e8f0);
        line-height: 1.4;
    }
    .nc-claim-items-table tr:last-child td { border-bottom: 0; }
    .nc-claim-items-table tbody tr:nth-child(even) td { background: var(--bg-base, #f8fafc); }
    .nc-claim-items-table .nc-item-no { width: 2.5rem; text-align: center; color: var(--text-muted, #64748b); }
    .nc-claim-items-table .nc-item-code { white-space: nowrap; font-weight: 700; }
    .nc-claim-items-table .nc-item-desc { min-width: 105px; width: 100%; overflow-wrap: anywhere; }
    .nc-claim-items-table .nc-item-num { text-align: right; white-space: nowrap; }
    @media (max-width: 760px) {
        .nc-claim-items-table { min-width: 400px; font-size: .72rem; }
        .nc-claim-items-table th, .nc-claim-items-table td { padding: 7px 6px; }
        .nc-claim-items-table .nc-item-desc { min-width: 95px; }
    }
    .nc-loading-card {
        width: 100%;
        min-height: 180px;
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px;
        background: var(--surface, #fff);
        display: flex !important;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
    }
    .nc-table-wrap { max-width: 100%; min-width: 0; overflow: hidden; border: 1px solid var(--border, #e2e8f0); border-radius: 12px; }
    .nc-table-scroll {
        max-width: 100%; min-width: 0; overflow-x: auto; overflow-y: hidden;
        border-radius: inherit; -webkit-overflow-scrolling: touch;
        touch-action: pan-x pan-y; overscroll-behavior-x: contain;
        scrollbar-width: thin; scrollbar-color: var(--text-muted, #64748b) transparent;
    }
    .nc-table-scroll::-webkit-scrollbar { height: 7px; }
    .nc-table-scroll::-webkit-scrollbar-track { background: transparent; margin-inline: 8px; }
    .nc-table-scroll::-webkit-scrollbar-thumb { border: 2px solid var(--surface, #fff); border-radius: 999px; background: var(--text-muted, #64748b); }
    .nc-table { width: 100%; border-collapse: collapse; font-size: 0.76rem; min-width: 820px; }
    .nc-table th {
        text-align: left; padding: 9px 10px; background: var(--bg-base, #f8fafc);
        color: var(--text-muted, #64748b); font-size: 0.68rem; font-weight: 800;
        text-transform: uppercase; border-bottom: 1.5px solid var(--border, #e2e8f0); white-space: nowrap;
    }
    .nc-table td { padding: 8px 10px; border-bottom: 1px solid var(--border, #e2e8f0); color: var(--text-main, #0f172a); vertical-align: middle; }
    .nc-table tr:hover td { background: rgba(42,181,165,.05); cursor: pointer; }
    .nc-link { color: var(--primary, #2ab5a5); font-weight: 700; cursor: pointer; text-decoration: none; }
    .nc-link:hover { text-decoration: underline; }
    .nc-mobile-cards { display: none; flex-direction: column; gap: 10px; }
    .nc-mcard {
        border: 1px solid var(--border, #e2e8f0); border-radius: 14px; padding: 12px;
        background: var(--surface, #fff); display: flex; flex-direction: column; gap: 6px; cursor: pointer;
    }
    .nc-mcard-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .nc-mcard-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; font-size: 0.74rem; color: var(--text-muted, #64748b); }
    .nc-mcard-grid b { color: var(--text-main, #0f172a); font-weight: 600; }
    .nc-pager { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 0.78rem; color: var(--text-muted, #64748b); }
    .nc-empty { text-align: center; padding: 36px 16px; color: var(--text-muted, #64748b); font-size: 0.85rem; }

    /* Detail Drawer — Smooth Slide-In/Out Animation (PC & Mobile) */
    #screen-ndms-claims.nc-scroll-locked,
    html.nc-scroll-locked,
    body.nc-scroll-locked {
        overflow: hidden !important;
        overscroll-behavior: none !important;
    }
    .nc-drawer-bg {
        position: fixed; inset: 0; background: rgba(11,17,32,.62); backdrop-filter: blur(2px);
        z-index: 10000; display: flex; justify-content: flex-end; overscroll-behavior: none;
        opacity: 0; visibility: hidden; pointer-events: none;
        transition: opacity .26s ease, visibility .26s ease;
    }
    .nc-drawer-bg.active {
        opacity: 1; visibility: visible; pointer-events: auto;
    }
    .nc-drawer {
        width: 100%; max-width: 860px; height: 100%; max-height: 100%; min-height: 0;
        background: var(--bg-base, #f4f7f6);
        display: flex; flex-direction: column; box-shadow: -16px 0 42px rgba(0,0,0,.32); overflow: hidden;
        overscroll-behavior: contain; min-width: 0;
        transform: translateX(100%);
        transition: transform .32s cubic-bezier(0.22, 1, 0.36, 1);
        will-change: transform;
    }
    .nc-drawer-bg.active .nc-drawer {
        transform: translateX(0);
    }
    .nc-mini-cards { display: none; flex-direction: column; gap: 6px; width: 100%; min-width: 0; }
    .nc-mini-card {
        background: var(--bg-base, #f8fafc); border: 1px solid var(--border, #e2e8f0);
        border-radius: 9px; padding: 7px 9px; display: flex; flex-direction: column; gap: 3px;
        min-width: 0; overflow-wrap: anywhere; word-break: break-word;
    }
    .nc-mini-row {
        display: flex; justify-content: space-between; align-items: baseline; gap: 8px;
        font-size: 0.72rem; line-height: 1.3; min-width: 0;
    }
    .nc-mini-k { color: var(--text-muted, #64748b); font-size: 0.63rem; font-weight: 700; text-transform: uppercase; flex-shrink: 0; }
    .nc-mini-v { color: var(--text-main, #0f172a); font-weight: 600; text-align: right; min-width: 0; overflow-wrap: anywhere; }
    .nc-mini-card.clickable { cursor: pointer; }
    .nc-mini-card.clickable:active { background: rgba(42,181,165,.12); }
    .nc-d-head {
        padding: 16px 20px; background: var(--surface, #fff); border-bottom: 1px solid var(--border, #e2e8f0);
        display: flex; justify-content: space-between; align-items: center; gap: 12px; flex: 0 0 auto;
    }
    .nc-d-head h4 { margin: 0; font-size: 1.08rem; font-weight: 800; color: var(--text-main, #0f172a); }
    .nc-d-tabs {
        display: flex; gap: 6px; padding: 10px 20px; background: var(--surface, #fff);
        border-bottom: 1px solid var(--border, #e2e8f0); overflow-x: auto; flex: 0 0 auto;
    }
    .nc-d-body {
        flex: 1 1 0%; min-height: 0; overflow-y: auto; overflow-x: hidden;
        -webkit-overflow-scrolling: touch; overscroll-behavior-y: contain; touch-action: pan-x pan-y;
        padding: 18px 20px; display: flex; flex-direction: column; gap: 14px;
    }
    .nc-amt-strip {
        display: grid; grid-template-columns: repeat(auto-fit, minmax(115px, 1fr)); gap: 10px;
    }
    .nc-amt-box {
        background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px; padding: 10px 12px;
    }
    .nc-amt-box.grand {
        background: linear-gradient(135deg, rgba(42,181,165,.14), rgba(14,165,233,.12));
        border-color: rgba(42,181,165,.4);
    }
    .nc-amt-box .ak { font-size: 0.65rem; font-weight: 700; color: var(--text-muted, #64748b); text-transform: uppercase; }
    .nc-amt-box .av { font-size: 0.98rem; font-weight: 800; color: var(--text-main, #0f172a); margin-top: 2px; }
    .nc-kv-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
    .nc-kv {
        background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px; padding: 10px 12px;
    }
    .nc-kv .k { font-size: 0.65rem; font-weight: 700; color: var(--text-muted, #64748b); text-transform: uppercase; letter-spacing: .25px; }
    .nc-kv .v { font-size: 0.82rem; font-weight: 600; color: var(--text-main, #0f172a); margin-top: 3px; word-break: break-word; }
    .nc-sec-card {
        background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0);
        border-radius: 14px; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px;
    }
    .nc-sec-h { font-size: 0.8rem; font-weight: 800; color: var(--text-main, #0f172a); margin: 0; display: flex; justify-content: space-between; align-items: center; }
    details.nc-sec-card { display: block; }
    details.nc-sec-card > summary.nc-sec-h {
        list-style: none; cursor: pointer; user-select: none;
        display: flex; justify-content: space-between; align-items: center; gap: 8px;
    }
    details.nc-sec-card > summary.nc-sec-h::-webkit-details-marker { display: none; }
    .nc-import-chevron,
    details.nc-sec-card > summary.nc-sec-h::after {
        content: ''; display: inline-block; width: 14px; height: 14px; flex: 0 0 14px;
        background: currentColor; color: var(--text-muted, #64748b);
        -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6' fill='none' stroke='black' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center / contain no-repeat;
        mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6' fill='none' stroke='black' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center / contain no-repeat;
        transform: rotate(0deg);
        transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1), color 0.3s ease;
    }
    details.nc-sec-card > summary.nc-sec-h::after { margin-left: auto; }
    .nc-import-toggle[aria-expanded="true"] .nc-import-chevron,
    .nc-filter-toggle[aria-expanded="true"] .nc-import-chevron,
    details.nc-sec-card[open] > summary.nc-sec-h::after,
    details.nc-sec-card > summary.nc-sec-h[aria-expanded="true"]::after {
        transform: rotate(180deg);
        color: var(--primary, #2ab5a5);
    }
    .nc-import-toggle[aria-expanded="false"] .nc-import-chevron,
    .nc-filter-toggle[aria-expanded="false"] .nc-import-chevron,
    details.nc-sec-card:not([open]) > summary.nc-sec-h::after,
    details.nc-sec-card > summary.nc-sec-h[aria-expanded="false"]::after {
        transform: rotate(0deg);
        color: var(--text-muted, #64748b);
    }
    .nc-import-toggle:hover .nc-import-chevron,
    details.nc-sec-card > summary.nc-sec-h:hover::after { color: var(--primary, #2ab5a5); }
    @media (prefers-reduced-motion: reduce) {
        .nc-import-chevron, details.nc-sec-card > summary.nc-sec-h::after { transition: none; }
    }
    details.nc-sec-card[open] > .nc-sec-body { margin-top: 10px; display: flex; flex-direction: column; gap: 10px; animation: waExpandIn 0.25s cubic-bezier(0.16, 1, 0.3, 1); }
    .nc-note-box {
        background: var(--bg-base, #f8fafc); border: 1px solid var(--border, #e2e8f0);
        border-radius: 10px; padding: 10px 12px; font-size: 0.8rem; color: var(--text-main, #0f172a);
        white-space: pre-wrap; line-height: 1.5;
    }

    /* Global box-sizing safeguard (includes body-portaled #ncDrawerBg) */
    #screen-ndms-claims,
    #screen-ndms-claims *,
    #screen-ndms-claims *::before,
    #screen-ndms-claims *::after,
    #ncDrawerBg,
    #ncDrawerBg *,
    #ncDrawerBg *::before,
    #ncDrawerBg *::after {
        box-sizing: border-box;
    }
    .nc-import-toggle {
        display: inline-flex; align-items: center; gap: 5px;
        background: var(--bg-base, #f8fafc); border: 1px solid var(--border, #cbd5e1);
        color: var(--text-main, #0f172a); border-radius: 8px; padding: 4px 10px;
        font-size: 0.72rem; font-weight: 700; cursor: pointer; font-family: inherit;
        transition: .15s; white-space: nowrap;
    }
    .nc-import-toggle:hover { border-color: var(--primary, #2ab5a5); color: var(--primary, #2ab5a5); }
    .nc-import-body.collapsed { display: none; }
    .nc-filter-box {
        display: flex; flex-direction: column; gap: 6px;
        background: var(--bg-base, #f8fafc); border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px; padding: 8px 10px;
    }
    .nc-filter-divider { height: 1px; background: var(--border, #e2e8f0); opacity: .7; }

    @media (max-width: 760px) {
    #screen-ndms-claims .nc-wrap {
            padding: 8px;
            gap: 8px;
            max-width: 100%;
            overflow: visible;
        }
        .nc-card {
            padding: 10px 11px;
            border-radius: 12px;
        }
        /* Compact Top Header */
        .nc-top-row {
            flex-direction: column;
            align-items: stretch;
            gap: 6px;
        }
        .nc-title {
            gap: 6px;
            align-items: center;
        }
        .nc-title h3 {
            font-size: 0.94rem;
            line-height: 1.2;
            flex: 1;
            min-width: 0;
        }
        .nc-btn-back {
            height: 30px;
            padding: 0 9px;
            font-size: 0.72rem;
            border-radius: 8px;
        }
        .nc-pill {
            font-size: 0.65rem;
            padding: 2px 7px;
            max-width: 100%;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .nc-top-row > .nc-presets {
            justify-content: flex-end;
        }

        /* Compact Date Range & Actions Grid */
        .nc-toolbar {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 6px;
            margin-top: 8px;
            align-items: end;
        }
        .nc-field {
            min-width: 0;
        }
        .nc-field label {
            font-size: 0.62rem;
        }
        .nc-input {
            height: 34px;
            font-size: 0.75rem;
            padding: 0 8px;
            width: 100%;
            box-sizing: border-box;
            min-width: 0;
        }
        .nc-toolbar .nc-presets {
            grid-column: 1 / -1;
            display: flex;
            flex-wrap: nowrap;
            overflow-x: auto;
            -webkit-overflow-scrolling: touch;
            gap: 4px;
            padding-bottom: 2px;
            scrollbar-width: none;
        }
        .nc-toolbar .nc-presets::-webkit-scrollbar { display: none; }
        .nc-toolbar .nc-btn {
            height: 32px;
            padding: 0 8px;
            font-size: 0.71rem;
            border-radius: 8px;
            justify-content: center;
            min-width: 0;
        }
        #ncBtnImport { grid-column: 1 / -1; }
        .nc-status-line {
            font-size: 0.7rem;
            line-height: 1.35;
            margin-top: 6px;
        }
        .nc-progress {
            padding: 8px 10px;
            gap: 10px;
        }
        .nc-ring-wrap, .nc-ring-wrap svg {
            width: 40px;
            height: 40px;
        }
        .nc-ring-pct {
            font-size: 0.64rem;
        }

        /* Compact Search & Single-Line Scrollable Filter Chips */
        .nc-search-row {
            gap: 6px;
        }
        .nc-search-row .nc-input {
            min-width: 0;
            width: 100%;
            font-size: 0.76rem;
        }
        .nc-filter-chips {
            flex-wrap: wrap;
            overflow-x: visible;
            gap: 4px;
            padding-bottom: 0;
            align-items: center;
        }
        .nc-filter-chips > span {
            white-space: nowrap;
            flex-shrink: 0;
            min-width: auto !important;
            font-size: 0.62rem !important;
            width: 100%;
            margin-top: 2px;
        }
        .nc-chip {
            flex-shrink: 0;
            white-space: nowrap;
            padding: 2px 7px;
            font-size: 0.64rem;
            border-width: 1px;
        }

        /* Compact Mobile Claim Cards */
        .nc-table-wrap { display: none; }
        .nc-mobile-cards {
            display: flex;
            gap: 7px;
        }
        .nc-mcard {
            padding: 9px 10px;
            border-radius: 10px;
            gap: 5px;
        }
        .nc-mcard-top {
            gap: 6px;
        }
        .nc-mcard-top .nc-link {
            font-size: 0.82rem;
            word-break: break-all;
        }
        .nc-mcard-grid {
            grid-template-columns: 1fr 1fr;
            gap: 3px 8px;
            font-size: 0.69rem;
            line-height: 1.3;
        }
        .nc-mcard-grid > div {
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .nc-pager {
            font-size: 0.72rem;
            gap: 6px;
        }
        .nc-pager .nc-btn.sm {
            height: 28px;
            padding: 0 10px;
            font-size: 0.7rem;
        }

        /* Compact Full-Screen Mobile Detail Drawer */
        .nc-drawer {
            max-width: 100%;
            width: 100%;
            height: 100dvh;
        }
        .nc-d-head {
            padding: 10px 12px;
            flex-wrap: wrap;
            gap: 6px;
        }
        .nc-d-head h4 {
            font-size: 0.94rem;
        }
        .nc-d-head > div:first-child {
            flex: 1 1 100%;
        }
        .nc-d-head > div:last-child {
            width: 100%;
            justify-content: flex-end;
        }
        .nc-d-tabs {
            padding: 7px 10px;
            gap: 5px;
        }
        .nc-tab {
            padding: 6px 11px;
            font-size: 0.72rem;
            border-radius: 8px;
        }
        .nc-d-body {
            padding: 10px 11px 22px;
            gap: 9px;
        }
        .nc-amt-strip {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 6px;
        }
        .nc-amt-box {
            padding: 7px 9px;
            border-radius: 9px;
        }
        .nc-amt-box.grand {
            grid-column: 1 / -1;
        }
        .nc-amt-box .ak { font-size: 0.6rem; }
        .nc-amt-box .av { font-size: 0.88rem; }
        .nc-kv-grid {
            grid-template-columns: 1fr 1fr;
            gap: 6px;
        }
        .nc-kv {
            padding: 7px 9px;
            border-radius: 9px;
            min-width: 0;
        }
        .nc-kv .k { font-size: 0.6rem; }
        .nc-kv .v { font-size: 0.74rem; line-height: 1.3; }
        .nc-sec-card {
            padding: 9px 10px;
            border-radius: 10px;
            gap: 7px;
        }
        .nc-sec-h {
            font-size: 0.74rem;
            gap: 6px;
            flex-wrap: wrap;
        }
        .nc-note-box {
            padding: 8px 9px;
            font-size: 0.74rem;
        }
        /* Inside drawer: hide wide tables and show crisp zero-clipping mobile cards */
        .nc-drawer .nc-table-wrap {
            display: none !important;
        }
        .nc-drawer .nc-mini-cards {
            display: flex !important;
        }
        .nc-sec-card {
            width: 100%;
            max-width: 100%;
            min-width: 0;
            flex: 0 0 auto;
        }
    }
    @media (max-width: 400px) {
        .nc-kv-grid { grid-template-columns: 1fr; }
        .nc-mcard-grid { font-size: 0.66rem; }
    }
    /* Two-column claim and warranty grids, even on the narrowest mobile density. */
    @media (max-width: 760px) {
        #ncDrawerBg .nc-claim-kv-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        #ncDrawerBg .nc-claim-kv-grid .nc-kv { min-width: 0; }
        #ncDrawerBg .nc-claim-kv-grid .k,
        #ncDrawerBg .nc-claim-kv-grid .v { overflow-wrap: anywhere; }
    }

    /* ─── Global Website Compactness Sync (PC & Mobile) ────────────────── */
    /* Matches audit-it.html html[data-compact="1..4"] scale */
    #screen-ndms-claims .nc-pill {
        white-space: normal;
        line-height: 1.25;
        text-align: left;
    }
    @media (max-width: 760px) {
        #screen-ndms-claims .nc-sec-card,
        #screen-ndms-claims .nc-d-body > *,
        #screen-ndms-claims .nc-kv-grid,
        #screen-ndms-claims .nc-amt-strip {
            max-width: 100%;
            min-width: 0;
        }
        #screen-ndms-claims .nc-note-box {
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        #screen-ndms-claims .nc-d-head h4,
        #screen-ndms-claims #ncDrawerSub {
            overflow-wrap: anywhere;
        }
        #screen-ndms-claims .nc-d-body .nc-pill {
            font-size: 0.68rem;
            padding: 3px 8px;
        }
        #screen-ndms-claims .nc-drawer .nc-sec-card .nc-btn.sm {
            height: 26px;
            padding: 0 8px;
            font-size: 0.68rem;
        }
    }

    html[data-compact="2"] #screen-ndms-claims .nc-wrap { padding: 10px; gap: 9px; }
    html[data-compact="2"] #screen-ndms-claims .nc-card { padding: 11px 12px; border-radius: 13px; }
    html[data-compact="2"] #screen-ndms-claims .nc-input { height: 33px; }
    html[data-compact="2"] #screen-ndms-claims .nc-btn { height: 33px; padding: 0 11px; }
    html[data-compact="2"] #screen-ndms-claims .nc-btn-back { height: 31px; padding: 0 10px; }
    html[data-compact="2"] #screen-ndms-claims .nc-table th,
    html[data-compact="2"] #screen-ndms-claims .nc-table td { padding: 6px 8px; }
    html[data-compact="2"] #screen-ndms-claims .nc-d-head { padding: 12px 14px; }
    html[data-compact="2"] #screen-ndms-claims .nc-d-tabs { padding: 8px 14px; }
    html[data-compact="2"] #screen-ndms-claims .nc-d-body { padding: 12px 14px; gap: 10px; }
    html[data-compact="2"] #screen-ndms-claims .nc-kv,
    html[data-compact="2"] #screen-ndms-claims .nc-amt-box { padding: 8px 10px; }
    html[data-compact="2"] #screen-ndms-claims .nc-sec-card { padding: 10px 11px; gap: 8px; }

    html[data-compact="3"] #screen-ndms-claims .nc-wrap { padding: 8px; gap: 7px; }
    html[data-compact="3"] #screen-ndms-claims .nc-card { padding: 9px 10px; border-radius: 11px; }
    html[data-compact="3"] #screen-ndms-claims .nc-input { height: 30px; padding: 0 8px; }
    html[data-compact="3"] #screen-ndms-claims .nc-btn { height: 30px; padding: 0 9px; border-radius: 8px; }
    html[data-compact="3"] #screen-ndms-claims .nc-btn.sm { height: 25px; padding: 0 7px; }
    html[data-compact="3"] #screen-ndms-claims .nc-btn-back { height: 28px; padding: 0 8px; }
    html[data-compact="3"] #screen-ndms-claims .nc-table th,
    html[data-compact="3"] #screen-ndms-claims .nc-table td { padding: 4px 6px; }
    html[data-compact="3"] #screen-ndms-claims .nc-mcard { padding: 8px 9px; gap: 4px; }
    html[data-compact="3"] #screen-ndms-claims .nc-d-head { padding: 9px 11px; }
    html[data-compact="3"] #screen-ndms-claims .nc-d-tabs { padding: 6px 11px; }
    html[data-compact="3"] #screen-ndms-claims .nc-d-body { padding: 9px 11px; gap: 8px; }
    html[data-compact="3"] #screen-ndms-claims .nc-kv,
    html[data-compact="3"] #screen-ndms-claims .nc-amt-box { padding: 6px 8px; border-radius: 8px; }
    html[data-compact="3"] #screen-ndms-claims .nc-sec-card { padding: 8px 9px; gap: 6px; border-radius: 9px; }
    html[data-compact="3"] #screen-ndms-claims .nc-note-box { padding: 6px 8px; }

    html[data-compact="4"] #screen-ndms-claims .nc-wrap { padding: 6px; gap: 5px; }
    html[data-compact="4"] #screen-ndms-claims .nc-card { padding: 7px 8px; border-radius: 9px; }
    html[data-compact="4"] #screen-ndms-claims .nc-input { height: 27px; padding: 0 7px; }
    html[data-compact="4"] #screen-ndms-claims .nc-btn { height: 27px; padding: 0 7px; border-radius: 7px; }
    html[data-compact="4"] #screen-ndms-claims .nc-btn.sm { height: 22px; padding: 0 6px; }
    html[data-compact="4"] #screen-ndms-claims .nc-btn-back { height: 25px; padding: 0 7px; }
    html[data-compact="4"] #screen-ndms-claims .nc-table th,
    html[data-compact="4"] #screen-ndms-claims .nc-table td { padding: 3px 5px; }
    html[data-compact="4"] #screen-ndms-claims .nc-mcard { padding: 6px 7px; gap: 3px; border-radius: 8px; }
    html[data-compact="4"] #screen-ndms-claims .nc-d-head { padding: 7px 9px; }
    html[data-compact="4"] #screen-ndms-claims .nc-d-tabs { padding: 5px 9px; }
    html[data-compact="4"] #screen-ndms-claims .nc-d-body { padding: 7px 9px; gap: 6px; }
    html[data-compact="4"] #screen-ndms-claims .nc-kv,
    html[data-compact="4"] #screen-ndms-claims .nc-amt-box { padding: 5px 7px; border-radius: 7px; }
    html[data-compact="4"] #screen-ndms-claims .nc-sec-card { padding: 6px 7px; gap: 5px; border-radius: 8px; }
    html[data-compact="4"] #screen-ndms-claims .nc-note-box { padding: 5px 7px; }

    /* Compact import/sync accordion, shared across mobile and desktop. */
    #screen-ndms-claims .nc-import-card { padding: 0 !important; overflow: hidden; }
    #screen-ndms-claims .nc-import-toggle {
        width: 100%; min-height: 48px; padding: 10px 14px; gap: 10px;
        border: 0; border-radius: 0; background: var(--surface, #fff);
        color: var(--text-main, #0f172a); font-size: .92rem; font-weight: 800;
        text-align: left; white-space: normal;
    }
    #screen-ndms-claims .nc-import-toggle:hover { background: var(--bg-base, #f8fafc); }
    .nc-import-symbol {
        display: inline-flex; align-items: center; justify-content: center;
        width: 32px; height: 32px; flex: 0 0 32px; border-radius: 10px;
        color: var(--primary, #2ab5a5); background: rgba(42,181,165,.12);
    }
    .nc-import-toggle .nc-import-chevron { margin-left: auto; }
    #screen-ndms-claims .nc-import-body:not(.collapsed) {
        border-top: 1px solid var(--border, #e2e8f0); padding: 12px 14px;
    }
    .nc-import-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
    .nc-import-footer {
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
        border-top: 1px solid var(--border, #e2e8f0); margin-top: 10px; padding-top: 8px;
    }
    .nc-import-footer .nc-status-line { flex: 1 1 180px; margin: 0; min-width: 0; }
    .nc-import-footer #ncBtnDeleteAll { margin-left: auto; }

    /* Existing website keypad control and conditional clear button fit inside the search field. */
    #screen-ndms-claims .nc-search-field {
        display: flex; align-items: stretch; width: 100%; min-width: 0;
        border: 1.5px solid var(--border, #cbd5e1); border-radius: 999px !important;
        background: var(--bg-base, #f8fafc); overflow: visible;
        transition: border-color .15s ease, box-shadow .15s ease;
    }
    #screen-ndms-claims .nc-search-field:focus-within {
        border-color: var(--primary, #2ab5a5); box-shadow: 0 0 0 2px rgba(42,181,165,.12);
    }
    #screen-ndms-claims .nc-search-type-wrap {
        position: relative; display: flex; align-items: stretch;
        flex: 0 0 clamp(86px, 30%, 125px); min-width: 0;
        width: auto; margin: 0;
        border-right: 1px solid var(--border, #e2e8f0);
    }
    #screen-ndms-claims .nc-search-type-wrap .custom-select-trigger {
        width: 100%; min-width: 0; margin: 0 !important; padding: 0 9px !important; gap: 5px;
        border: 0; border-radius: 8px 0 0 8px !important; box-shadow: none;
        background: var(--surface, #fff); font-family: inherit;
        font-size: .74rem; font-weight: 700;
    }
    #screen-ndms-claims .nc-search-type-wrap .trigger-text {
        min-width: 0; color: var(--text-main, #0f172a); text-align: left;
    }
    #screen-ndms-claims .nc-search-type-wrap .arrow {
        flex: 0 0 12px; color: var(--text-muted, #64748b);
        transition: transform .2s ease;
    }
    #screen-ndms-claims .nc-search-type-wrap.open .arrow { transform: rotate(180deg); }
    #screen-ndms-claims .nc-search-type-wrap .custom-select-trigger:focus-visible {
        outline: 2px solid var(--primary, #2ab5a5); outline-offset: -2px;
    }
    #screen-ndms-claims .nc-search-type-wrap .custom-options {
        right: auto; left: 0 !important; top: calc(100% + 6px) !important;
        width: 190px; max-width: calc(100vw - 44px);
        white-space: normal; overscroll-behavior: contain;
        border-radius: 14px !important;
        z-index: 99999 !important;
    }
    #screen-ndms-claims .nc-search-row:has(.nc-search-type-wrap.open),
    #screen-ndms-claims .nc-search-field:has(.nc-search-type-wrap.open),
    #screen-ndms-claims .nc-search-type-wrap.open {
        position: relative !important;
        z-index: 600 !important;
    }
    #screen-ndms-claims .nc-card:not(.nc-import-card) {
        position: relative;
        z-index: 5;
        overflow: visible !important;
    }
    #screen-ndms-claims .nc-card:not(.nc-import-card):has(.nc-search-type-wrap.open) {
        position: relative !important;
        z-index: 500 !important;
    }
    @media (prefers-reduced-motion: reduce) {
        #screen-ndms-claims .nc-search-type-wrap .arrow,
        #screen-ndms-claims .nc-search-type-wrap .custom-options { transition: none; }
    }
    .nc-search-entry { position: relative; display: flex; align-items: center; flex: 1 1 0; min-width: 0; }
    .nc-list-cause { min-width: 150px; max-width: 260px; overflow-wrap: anywhere; }
    .nc-list-cause-label { color: var(--text-muted, #64748b); font-weight: 600; font-size: .68rem; }
    .nc-list-cause-desc { display: block; color: var(--text-muted, #64748b); font-size: .72rem; line-height: 1.3; }
    .nc-mcard-grid > .nc-list-cause {
        grid-column: 1 / -1; min-width: 0; max-width: none; white-space: normal; overflow-wrap: anywhere;
        border-top: 1px solid var(--border, #e2e8f0); padding-top: 5px;
    }
    .nc-filter-toggle {
        display: flex; align-items: center; justify-content: space-between; width: 100%;
        gap: 6px; background: transparent; border: 0; padding: 3px 0; cursor: pointer;
        color: var(--text-main, #0f172a); font-family: inherit; font-size: .78rem; font-weight: 800; text-align: left;
    }
    .nc-filter-toggle[aria-expanded="false"] .nc-import-chevron { transform: rotate(-90deg); }
    .nc-filter-body { display: flex; flex-direction: column; gap: 6px; }
    .nc-filter-body[hidden] { display: none !important; }
    #screen-ndms-claims #ncSearch {
        width: 100%; min-width: 0; margin: 0; border: 0; background: transparent; box-shadow: none;
        padding-left: 9px !important; padding-right: 42px !important;
    }
    #screen-ndms-claims .nc-search-field.has-text #ncSearch { padding-right: 74px !important; }
    @media (max-width: 760px) {
        #screen-ndms-claims .nc-search-type-wrap { flex-basis: clamp(84px, 30%, 110px); }
        #screen-ndms-claims .nc-search-type-wrap .custom-select-trigger { padding-inline: 7px !important; font-size: .72rem; }
    }
    #ncSearchKeypad, #ncSearchClear {
        position: absolute; top: 50%; transform: translateY(-50%);
        width: 28px; height: 26px; max-height: calc(100% - 4px);
        border-radius: 7px; cursor: pointer; display: flex; align-items: center; justify-content: center;
        background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0);
        color: var(--text-muted, #64748b); padding: 0; transition: color .15s, background .15s;
    }
    #ncSearchKeypad { right: 6px; }
    #ncSearchClear { right: 39px; border: 0; background: transparent; }
    #ncSearchClear[hidden] { display: none !important; }
    #ncSearchClear:hover { color: var(--danger, #ef4444); }

    .nc-d-head .nc-d-actions { display: flex; gap: 6px; flex-shrink: 0; align-items: center; }
    .nc-d-head .nc-d-actions .nc-btn { justify-content: center; }
    .nc-d-head .nc-d-actions svg { flex: 0 0 auto; }
    #ncDrawerSub { font-size: .74rem; color: var(--text-muted, #64748b); margin-top: 3px; overflow-wrap: anywhere; line-height: 1.35; }
    @media (max-width: 760px) {
        #screen-ndms-claims .nc-import-toggle { min-height: 42px; padding: 7px 10px; }
        #screen-ndms-claims .nc-import-body:not(.collapsed) { padding: 9px 10px; }
        .nc-import-symbol { width: 28px; height: 28px; flex-basis: 28px; border-radius: 8px; }
        #ncDrawerBg .nc-d-head {
            display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 5px 8px;
            align-items: center; padding: 8px 10px 9px;
            background: var(--surface, #fff); box-shadow: 0 3px 10px rgba(0,0,0,.06);
            border-bottom: 1px solid var(--border, #e2e8f0); z-index: 1;
        }
        #ncDrawerBg .nc-d-head .nc-d-identity { display: contents; }
        #ncDrawerTitle { grid-column: 1; grid-row: 1; min-width: 0; overflow-wrap: anywhere; line-height: 1.2; }
        #ncDrawerSub { grid-column: 1 / -1; grid-row: 2; margin: 0; font-size: .7rem; }
        #ncDrawerSub:empty { display: none; }
        #ncDrawerBg .nc-d-head .nc-d-actions { grid-column: 2; grid-row: 1; width: auto; gap: 4px; justify-content: flex-end; }
        #ncDrawerBg .nc-d-actions .nc-btn { min-width: 29px; height: 30px; padding: 0 6px; border-radius: 8px; }
        #ncDrawerBg .nc-d-actions .nc-action-label { display: none; }
        #ncDrawerBg .nc-d-tabs { display: none; }
    }

    /* Compact filters and claim identity. */
    #screen-ndms-claims .nc-filter-box { padding: 8px 10px; background: var(--surface, #fff); border-radius: 12px; }
    #screen-ndms-claims .nc-filter-body { gap: 9px; }
    #screen-ndms-claims .nc-filter-chips { gap: 5px; align-items: center; min-width: 0; }
    #screen-ndms-claims .nc-filter-chips > .nc-filter-group-label {
        flex: 0 0 100%; font-size: .68rem !important; font-weight: 750; color: var(--text-muted, #64748b); margin: 0;
    }
    #screen-ndms-claims .nc-chip {
        display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; min-width: 0;
        border: 1px solid var(--border, #e2e8f0); border-radius: 9px; font-size: .71rem;
        background: var(--bg-base, #f8fafc); color: var(--text-main, #0f172a);
        transition: background .18s ease, border-color .18s ease, transform .18s ease;
    }
    #screen-ndms-claims .nc-chip-count {
        font-size: .65rem; font-weight: 800; padding: 2px 5px; border-radius: 6px;
        background: var(--surface, #fff); color: var(--text-muted, #64748b); font-variant-numeric: tabular-nums;
    }
    #screen-ndms-claims .nc-chip.active {
        background: rgba(42,181,165,.13); color: var(--text-main, #0f172a); border-color: var(--primary, #2ab5a5);
        box-shadow: inset 0 0 0 1px var(--primary, #2ab5a5);
    }
    #screen-ndms-claims .nc-chip.active .nc-chip-count { color: var(--primary, #2ab5a5); }
    #screen-ndms-claims .nc-chip:hover { border-color: var(--primary, #2ab5a5); }
    #screen-ndms-claims .nc-chip:active { transform: scale(.97); }
    .nc-claim-type {
        display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 7px;
        color: var(--text-main, #0f172a); background: rgba(42,181,165,.14);
        border: 1px solid rgba(42,181,165,.38); font-weight: 850; font-size: .74rem; white-space: nowrap;
    }
    .nc-claim-type::before { content: ''; width: 6px; height: 6px; flex: 0 0 6px; border-radius: 50%; background: var(--primary, #2ab5a5); }
    .nc-claim-badges { display: flex; align-items: center; justify-content: flex-end; gap: 4px; flex-wrap: wrap; }
    .nc-claim-customer { font-weight: 650; overflow-wrap: anywhere; }
    .nc-mcard-grid > .nc-claim-customer { grid-column: 1 / -1; white-space: normal; overflow: visible; }
    .nc-mcard-grid > .nc-claim-total {
        grid-column: 1 / -1; display: flex; justify-content: space-between; align-items: center; gap: 7px;
        background: var(--bg-base, #f8fafc); padding: 5px 8px; border-radius: 7px;
        white-space: normal; overflow: visible;
    }
    .nc-claim-total b, .nc-table .nc-claim-total { font-size: .84rem; font-weight: 850; color: var(--text-main, #0f172a); white-space: nowrap; font-variant-numeric: tabular-nums; }
    .nc-table .nc-claim-customer { min-width: 120px; max-width: 200px; }
    .nc-import-symbol svg { display: block; width: 19px; height: 19px; flex: 0 0 19px; overflow: visible; }
    #screen-ndms-claims .nc-search-type-wrap .custom-options { border-radius: 14px !important; overflow-y: auto !important; }
    #ncDrawerBg .nc-overview-summary {
        display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px;
        background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px; padding: 7px; flex: 0 0 auto;
    }
    #ncDrawerBg .nc-overview-summary-item {
        min-width: 0; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 5px;
        padding: 7px 8px; border-radius: 8px; background: var(--bg-base, #f8fafc);
    }
    #ncDrawerBg .nc-overview-summary-label { font-size: .66rem; font-weight: 700; color: var(--text-muted, #64748b); }
    #ncDrawerBg .nc-overview-summary-item .nc-pill, #ncDrawerBg .nc-overview-summary-item .nc-claim-type { max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
    @media (max-width: 760px) {
        #screen-ndms-claims .nc-chip { font-size: .68rem; padding: 3px 7px; }
        .nc-claim-type { font-size: .69rem; padding: 3px 6px; }
        #ncDrawerBg .nc-overview-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 5px; }
        #ncDrawerBg .nc-overview-summary-item { padding: 6px 7px; }
        #ncDrawerBg .nc-overview-summary-item:last-child { grid-column: 1 / -1; flex-direction: row; align-items: center; justify-content: space-between; }
    }
    @media (prefers-reduced-motion: reduce) { #screen-ndms-claims .nc-chip { transition: none; } }

    /* NDMS has no fixed footer. Keep its mobile list in one scroll container. */
    @media (max-width: 760px) {
        #screen-ndms-claims.screen.active {
            min-height: 0; min-width: 0;
            padding: 0 !important;
            overflow-x: hidden;
            animation-name: ncScreenFadeIn;
        }
        #screen-ndms-claims .nc-wrap {
            flex: 0 0 auto;
            overflow-x: clip;
            padding-bottom: calc(8px + env(safe-area-inset-bottom, 0px));
        }
        html[data-compact="2"] #screen-ndms-claims .nc-wrap { padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px)); }
        html[data-compact="3"] #screen-ndms-claims .nc-wrap { padding-bottom: calc(8px + env(safe-area-inset-bottom, 0px)); }
        html[data-compact="4"] #screen-ndms-claims .nc-wrap { padding-bottom: calc(6px + env(safe-area-inset-bottom, 0px)); }
        .nc-d-body { padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px)); }
        @keyframes ncScreenFadeIn {
            from { opacity: 0; }
            to { opacity: 1; }
        }
    }
    /* Top panel header card matching Audit-it screen headers (PC & mobile) */
    #screen-ndms-claims .nc-wrap > .flex-between {
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        flex-wrap: nowrap !important;
        min-height: 48px;
        padding: 8px 16px !important;
        margin-bottom: 2px !important;
        border-radius: 16px !important;
        border: 1px solid color-mix(in srgb, var(--primary, #1a73e8) 20%, var(--border, #dadce0)) !important;
        background: linear-gradient(135deg, var(--surface, #fff) 0%, color-mix(in srgb, var(--primary, #1a73e8) 5%, var(--surface, #fff)) 100%) !important;
        box-shadow: var(--shadow, 0 1px 2px rgba(60, 64, 67, 0.08), 0 2px 8px rgba(60, 64, 67, 0.04)) !important;
        gap: 10px !important;
    }
    #screen-ndms-claims .nc-wrap > .flex-between h3 {
        margin: 0 !important;
        font-size: 0.98rem !important;
        font-weight: 700 !important;
        letter-spacing: -0.02em !important;
        color: var(--text-main, #1f1f1f) !important;
    }
    #screen-ndms-claims .nc-wrap > .flex-between #ncBtnBack {
        height: 32px !important;
        padding: 0 13px !important;
        border-radius: 999px !important;
        font-size: 0.74rem !important;
        font-weight: 600 !important;
        flex-shrink: 0 !important;
        display: inline-flex !important;
        align-items: center !important;
        gap: 4px !important;
    }
    @media (max-width: 640px) {
        #screen-ndms-claims .nc-wrap > .flex-between {
            min-height: 42px;
            padding: 6px 12px !important;
            border-radius: 14px !important;
        }
        #screen-ndms-claims .nc-wrap > .flex-between h3 { font-size: 0.9rem !important; }
        #screen-ndms-claims .nc-wrap > .flex-between #ncBtnBack { height: 29px !important; padding: 0 10px !important; font-size: 0.7rem !important; }
    }
    /* Google-aesthetic rounded inputs, buttons & status pills */
    :is(#screen-ndms-claims, #ncDrawerBg) :is(.nc-input, .nc-select, .nc-btn, .nc-btn.sm, .nc-chip, .nc-pill, .nc-claim-type, .nc-status-pill, .nc-search-box, .nc-search-bar, .nc-search-type-wrap .custom-select-trigger, .nc-back-btn) {
        border-radius: 999px !important;
    }
    :is(#screen-ndms-claims, #ncDrawerBg) .nc-search-type-wrap .custom-select-trigger {
        border-radius: 999px 0 0 999px !important;
    }
    :is(#screen-ndms-claims, #ncDrawerBg) :is(.nc-input, .nc-select) {
        padding-left: 14px;
        padding-right: 14px;
    }
    /* PC Compact Fit — match Insights (#screen-dashboard) density & viewport fit */
    @media (min-width: 761px) {
        #screen-ndms-claims.screen.active {
            padding-bottom: 16px !important;
        }
        #screen-ndms-claims .nc-wrap {
            max-width: 100% !important;
            padding: 0 !important;
            gap: 8px !important;
        }
        #screen-ndms-claims .nc-wrap > .flex-between {
            min-height: 40px !important;
            padding: 6px 14px !important;
            margin-bottom: 0 !important;
            border-radius: 12px !important;
        }
        #screen-ndms-claims .nc-wrap > .flex-between h3 {
            font-size: 0.96rem !important;
        }
        #screen-ndms-claims .nc-wrap > .flex-between #ncBtnBack {
            height: 29px !important;
            padding: 0 12px !important;
            font-size: 0.73rem !important;
        }
        #screen-ndms-claims .nc-import-card {
            border-radius: 14px !important;
            overflow: hidden !important;
        }
        #screen-ndms-claims .nc-import-card .nc-import-toggle {
            padding: 6px 12px !important;
            min-height: 34px !important;
            font-size: 0.75rem !important;
            border-radius: 14px !important;
            box-shadow: none !important;
        }
        #screen-ndms-claims .nc-import-card .nc-import-toggle[aria-expanded="true"] {
            border-radius: 14px 14px 0 0 !important;
        }
        #screen-ndms-claims .nc-import-card .nc-import-body {
            padding: 8px 12px !important;
        }
        #screen-ndms-claims .nc-import-card .nc-toolbar {
            margin-top: 6px !important;
            gap: 6px !important;
        }
        #screen-ndms-claims .nc-import-card .nc-input,
        #screen-ndms-claims .nc-import-card .nc-btn {
            height: 30px !important;
            font-size: 0.74rem !important;
        }
        #screen-ndms-claims .nc-import-card .nc-btn.sm {
            height: 26px !important;
            padding: 0 8px !important;
            font-size: 0.7rem !important;
        }
        #screen-ndms-claims .nc-card:not(.nc-import-card) {
            display: grid !important;
            grid-template-columns: auto minmax(260px, 1fr) auto !important;
            align-items: end !important;
            gap: 8px !important;
            padding: 10px 12px !important;
            border-radius: 12px !important;
        }
        #screen-ndms-claims .nc-card:not(.nc-import-card) > .nc-date-filter-row {
            width: auto !important;
            grid-template-columns: 148px 148px !important;
            gap: 6px !important;
        }
        #screen-ndms-claims .nc-card:not(.nc-import-card) > .nc-date-filter-row label {
            font-size: 0.62rem !important;
            margin-bottom: 2px !important;
        }
        #screen-ndms-claims .nc-card:not(.nc-import-card) > .nc-date-filter-row .nc-input {
            height: 34px !important;
            padding: 0 8px !important;
            font-size: 0.74rem !important;
        }
        #screen-ndms-claims .nc-card:not(.nc-import-card) > .nc-search-row {
            width: 100% !important;
            min-width: 0 !important;
        }
        #screen-ndms-claims .nc-card:not(.nc-import-card) > .nc-search-row .nc-search-field {
            height: 34px !important;
            align-items: stretch !important;
            box-sizing: border-box !important;
        }
        #screen-ndms-claims .nc-card:not(.nc-import-card) > .nc-search-row .nc-search-type-wrap {
            height: 100% !important;
            align-self: stretch !important;
            display: flex !important;
            align-items: stretch !important;
            margin: 0 !important;
        }
        #screen-ndms-claims .nc-card:not(.nc-import-card) > .nc-search-row .nc-search-type-wrap .custom-select-trigger {
            height: 100% !important;
            min-height: 0 !important;
            display: flex !important;
            align-items: center !important;
            justify-content: space-between !important;
            padding: 0 10px !important;
            line-height: 1 !important;
            font-size: 0.74rem !important;
            box-sizing: border-box !important;
        }
        #screen-ndms-claims .nc-card:not(.nc-import-card) > .nc-search-row .nc-search-entry {
            height: 100% !important;
            display: flex !important;
            align-items: center !important;
        }
        #screen-ndms-claims .nc-card:not(.nc-import-card) > .nc-search-row #ncSearch {
            height: 100% !important;
            min-height: 0 !important;
            font-size: 0.76rem !important;
            line-height: normal !important;
        }
        #screen-ndms-claims .nc-card:not(.nc-import-card) > div[style*="justify-content:flex-end"] {
            height: 34px !important;
            align-items: center !important;
            gap: 6px !important;
        }
        #screen-ndms-claims #ncClearFiltersBtn,
        #screen-ndms-claims #ncApplySearchBtn {
            height: 34px !important;
            padding: 0 13px !important;
            font-size: 0.74rem !important;
        }
        #screen-ndms-claims .nc-card:not(.nc-import-card) > #ncFilterBox,
        #screen-ndms-claims .nc-card:not(.nc-import-card) > #ncListHost,
        #screen-ndms-claims .nc-card:not(.nc-import-card) > #ncPager {
            grid-column: 1 / -1 !important;
            min-width: 0 !important;
        }
        #screen-ndms-claims #ncFilterBox {
            padding: 5px 10px !important;
            border-radius: 10px !important;
        }
        #screen-ndms-claims .nc-filter-toggle {
            font-size: 0.74rem !important;
            padding: 2px 0 !important;
        }
        #screen-ndms-claims .nc-table-wrap {
            min-height: 220px !important;
        }
        #screen-ndms-claims .nc-table th {
            padding: 6px 8px !important;
            font-size: 0.66rem !important;
        }
        #screen-ndms-claims .nc-table td {
            padding: 6px 8px !important;
            font-size: 0.73rem !important;
        }
        #screen-ndms-claims .nc-pager {
            font-size: 0.73rem !important;
            padding-top: 2px !important;
        }
    }
    `;

    // ─── RENDERING ────────────────────────────────────────────────────────
    function injectStyles() {
        if (document.getElementById('nc-module-style')) return;
        const st = document.createElement('style');
        st.id = 'nc-module-style';
        st.textContent = CSS;
        document.head.appendChild(st);
    }

    function buildShell() {
        const host = document.getElementById('screen-ndms-claims');
        if (!host) return;
        const today = new Date();
        const thirtyAgo = new Date(today.getTime() - 30 * 86400000);
        const defFrom = store.meta.lastFromDate || fmtIsoDate(thirtyAgo);
        const defTo = store.meta.lastToDate || fmtIsoDate(today);

        host.innerHTML = `
        <div class="nc-wrap">
            <div class="flex-between" style="margin-bottom: 2px; flex-wrap: wrap; gap: 8px;">
                <h3 style="margin:0;">NDMS Claims</h3>
                <button type="button" class="btn" id="ncBtnBack" style="width:auto; margin:0; padding: 8px 16px;">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg> Back
                </button>
            </div>
            <div class="nc-card nc-import-card">
                <button type="button" class="nc-import-toggle" id="ncImportToggle" aria-expanded="true" aria-controls="ncImportBody">
                    <span class="nc-import-symbol" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 3v5h-5M3 21v-5h5"/><path d="M3.7 10a8.5 8.5 0 0 1 14.1-5.8L21 8M20.3 14a8.5 8.5 0 0 1-14.1 5.8L3 16"/></svg></span>
                    <span>Import &amp; Sync</span><span class="nc-import-chevron" aria-hidden="true"></span>
                </button>
                <div class="nc-import-body" id="ncImportBody">
                <div class="nc-import-meta">
                    <span class="nc-pill info" id="ncBridgeBadge">Checking…</span>
                    <span class="nc-pill ok" id="ncStatsBadge">0 Claims</span>
                </div>
                <div class="nc-toolbar">
                    <div class="nc-field">
                        <label for="ncFromDate">From Date</label>
                        <input type="date" id="ncFromDate" class="nc-input" value="${esc(defFrom)}">
                    </div>
                    <div class="nc-field">
                        <label for="ncToDate">To Date</label>
                        <input type="date" id="ncToDate" class="nc-input" value="${esc(defTo)}">
                    </div>
                    <div class="nc-presets">
                        <button type="button" class="nc-btn sm" data-nc-preset="today">Today</button>
                        <button type="button" class="nc-btn sm" data-nc-preset="7d">7D</button>
                        <button type="button" class="nc-btn sm" data-nc-preset="30d">30D</button>
                        <button type="button" class="nc-btn sm" data-nc-preset="month">Month</button>
                        <button type="button" class="nc-btn sm" data-nc-preset="year">Year</button>
                    </div>
                    <button type="button" class="nc-btn primary" id="ncBtnImport">Import Range</button>
                    <button type="button" class="nc-btn" id="ncBtnResyncAll">Resync All</button>
                </div>
                <div class="nc-progress" id="ncProgress">
                    <div class="nc-ring-wrap">
                        <svg viewBox="0 0 46 46">
                            <circle class="nc-ring-bg" cx="23" cy="23" r="19"></circle>
                            <circle class="nc-ring-fg" id="ncRingFg" cx="23" cy="23" r="19"></circle>
                        </svg>
                        <span class="nc-ring-pct" id="ncRingPct">0%</span>
                    </div>
                    <div style="flex:1;min-width:0;display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:0.78rem;color:var(--text-main,#0f172a);">
                        <span id="ncProgressText" style="font-weight:600;"></span>
                        <a class="nc-link" id="ncBtnCancelSync">Stop</a>
                    </div>
                </div>
                <div class="nc-import-footer">
                    <div class="nc-status-line" id="ncStatusLine">Saved data stays available even when NDMS is logged out or offline.</div>
                    <button type="button" class="nc-btn sm danger" id="ncBtnDeleteAll" title="Requires Master PIN" disabled>Delete All</button>
                </div>
                </div>
            </div>

            <div class="nc-card" style="display:flex;flex-direction:column;gap:10px;">
                <div class="nc-date-filter-row" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;width:100%;align-items:end;">
                    <div style="min-width:0;">
                        <label for="ncFilterDateFrom" style="display:block;font-size:0.66rem;font-weight:700;color:var(--text-muted,#64748b);margin-bottom:3px;">From</label>
                        <input type="date" id="ncFilterDateFrom" class="nc-input" value="${esc(filterDateFrom)}" style="width:100%;min-width:0;height:34px;padding:0 8px;font-size:0.78rem;box-sizing:border-box;">
                    </div>
                    <div style="min-width:0;">
                        <label for="ncFilterDateTo" style="display:block;font-size:0.66rem;font-weight:700;color:var(--text-muted,#64748b);margin-bottom:3px;">To</label>
                        <input type="date" id="ncFilterDateTo" class="nc-input" value="${esc(filterDateTo)}" style="width:100%;min-width:0;height:34px;padding:0 8px;font-size:0.78rem;box-sizing:border-box;">
                    </div>
                </div>
                <div class="nc-search-row">
                    <div class="nc-search-field" id="ncSearchField">
                        <div class="custom-select-wrapper nc-search-type-wrap has-value" id="ncSearchTypeWrap">
                            <input type="hidden" id="ncSearchType" value="${esc(searchType)}">
                            <button type="button" class="custom-select-trigger" id="ncSearchTypeTrigger" title="Search by">
                                <span class="trigger-text">${esc((SEARCH_TYPES.find(type => type.key === searchType) || SEARCH_TYPES[0]).label)}</span>
                                <svg class="arrow" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
                            </button>
                            <div class="custom-options" id="ncSearchTypeOptions">
                                ${SEARCH_TYPES.map(type => `<div class="custom-option${type.key === searchType ? ' selected' : ''}" data-value="${esc(type.key)}"><span class="opt-text">${esc(type.label)}</span></div>`).join('')}
                            </div>
                        </div>
                        <div class="nc-search-entry">
                        <input type="text" id="ncSearch" class="nc-input" inputmode="text" autocomplete="off" placeholder="Claim number" aria-label="Search by claim number">
                        <button type="button" id="ncSearchClear" aria-label="Clear search" title="Clear search" hidden><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
                        <button type="button" id="ncSearchKeypad" onclick="toggleKeyboardMode('ncSearch', this)" aria-label="Toggle keyboard mode" title="Textpad (tap for Floating Numpad)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/></svg></button>
                        </div>
                    </div>
                </div>
                <div style="display:flex;gap:6px;justify-content:flex-end;align-items:center;">
                    <button type="button" class="nc-btn sm" id="ncClearFiltersBtn">Clear</button>
                    <button type="button" class="nc-btn sm primary" id="ncApplySearchBtn">Search</button>
                </div>
                <div class="nc-filter-box" id="ncFilterBox">
                    <button type="button" class="nc-filter-toggle" id="ncFilterToggle" aria-expanded="false" aria-controls="ncFilterBody"><span id="ncFilterLabel">Filters</span><span class="nc-import-chevron" aria-hidden="true"></span></button>
                    <div class="nc-filter-body" id="ncFilterBody" hidden>
                        <div class="nc-filter-chips" id="ncTypeChips"></div>
                        <div class="nc-filter-divider" id="ncFilterDivider"></div>
                        <div class="nc-filter-chips" id="ncStatusChips"></div>
                    </div>
                </div>
                <div id="ncListHost"></div>
                <div class="nc-pager" id="ncPager"></div>
            </div>
        </div>
        `;

        // Portal drawer directly to document.body so it escapes .screen.active's transform containing block
        // and never clashes with .app-header (theme toggle / menu button) on PC or Mobile
        let drawerBg = document.getElementById('ncDrawerBg');
        if (!drawerBg) {
            drawerBg = document.createElement('div');
            drawerBg.className = 'nc-drawer-bg';
            drawerBg.id = 'ncDrawerBg';
            drawerBg.innerHTML = `
            <div class="nc-drawer">
                <div class="nc-d-head">
                    <div class="nc-d-identity" style="min-width:0;">
                        <h4 id="ncDrawerTitle">Details</h4>
                        <div id="ncDrawerSub"></div>
                    </div>
                    <div class="nc-d-actions">
                        <button type="button" class="nc-btn sm primary" id="ncDrawerOpenPortalClaim" aria-label="Open claim in NDMS Portal" title="Open this Warranty Claim in NDMS Portal" style="display:none;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg><span class="nc-action-label">Open Claim</span></button>
                        <button type="button" class="nc-btn sm primary" id="ncDrawerOpenPortalRo" aria-label="Open repair order in NDMS Portal" title="Open this Repair Order in NDMS Portal" style="display:none;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg><span class="nc-action-label">Open R/O</span></button>
                        <button type="button" class="nc-btn sm" id="ncDrawerRefresh" aria-label="Refresh claim" title="Refresh claim"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5 8a8 8 0 0 1 13-3l2 3M4 16l2 3a8 8 0 0 0 13-3"/></svg><span class="nc-action-label">Refresh</span></button>
                        <button type="button" class="nc-btn sm danger" id="ncDrawerDelete" aria-label="Delete record" title="Delete record"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg><span class="nc-action-label">Delete</span></button>
                        <button type="button" class="nc-btn sm danger nc-close-btn" id="ncDrawerClose" aria-label="Close claim overview" title="Close claim overview"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg> Close</button>
                    </div>
                </div>
                <div class="nc-d-tabs" id="ncDrawerTabs"></div>
                <div class="nc-d-body" id="ncDrawerBody"></div>
            </div>`;
            document.body.appendChild(drawerBg);
        }

        // Import & Sync card is COLLAPSED by default (only expanded if user explicitly saved '0')
        try {
            const saved = localStorage.getItem('nc_import_collapsed');
            if (saved !== '0') {
                const body = document.getElementById('ncImportBody');
                const tgl = document.getElementById('ncImportToggle');
                if (body && tgl) {
                    body.classList.add('collapsed');
                    tgl.setAttribute('aria-expanded', 'false');
                }
            }
        } catch (_) {}

        bindEvents();
    }

    // Animate the actual panel, not just its chevron. Reversals start from the current frame.
    const disclosureAnimations = new WeakMap();
    function animateDisclosure(body, expanded, reveal, conceal) {
        const running = disclosureAnimations.get(body);
        const canAnimate = typeof body.animate === 'function' && typeof body.getBoundingClientRect === 'function' &&
            typeof window.getComputedStyle === 'function' &&
            !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        const frame = () => {
            const css = window.getComputedStyle(body);
            return {
                height: body.getBoundingClientRect().height + 'px', opacity: css.opacity,
                paddingTop: css.paddingTop, paddingBottom: css.paddingBottom,
                marginTop: css.marginTop, marginBottom: css.marginBottom,
                borderTopWidth: css.borderTopWidth, borderBottomWidth: css.borderBottomWidth,
                overflow: 'hidden', minHeight: '0px', boxSizing: 'border-box'
            };
        };
        const current = running && canAnimate ? frame() : null;
        if (running) {
            running.onfinish = null;
            running.cancel();
            disclosureAnimations.delete(body);
        }
        if (!canAnimate) { expanded ? reveal() : conceal(); return; }
        if (expanded) reveal();
        const full = frame();
        const empty = {
            height: '0px', opacity: 0, paddingTop: '0px', paddingBottom: '0px',
            marginTop: '0px', marginBottom: '0px', borderTopWidth: '0px', borderBottomWidth: '0px',
            overflow: 'hidden', minHeight: '0px', boxSizing: 'border-box'
        };
        const animation = body.animate([current || (expanded ? empty : full), expanded ? full : empty], {
            duration: 240, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'both'
        });
        disclosureAnimations.set(body, animation);
        animation.onfinish = () => {
            if (disclosureAnimations.get(body) !== animation) return;
            if (!expanded) conceal();
            disclosureAnimations.delete(body);
            animation.cancel();
        };
    }

    function bindEvents() {
        document.getElementById('ncBtnBack').onclick = () => {
            if (handleBack()) return;
            // In-app navigation must not traverse browser history (which may include login.html).
            if (typeof showScreen === 'function') showScreen('screen-menu');
        };
        // Compatibility for a cached app shell that has not yet loaded the shared handler.
        window.addEventListener('popstate', (event) => {
            if (!window._waNdmsHistoryIntegrated && handleHistoryPop(event)) {
                event.stopImmediatePropagation();
            }
        }, true);
        const impToggle = document.getElementById('ncImportToggle');
        if (impToggle) {
            impToggle.onclick = () => {
                const body = document.getElementById('ncImportBody');
                if (!body) return;
                const expanded = impToggle.getAttribute('aria-expanded') !== 'true';
                impToggle.setAttribute('aria-expanded', String(expanded));
                animateDisclosure(body, expanded, () => body.classList.remove('collapsed'), () => body.classList.add('collapsed'));
                try { localStorage.setItem('nc_import_collapsed', expanded ? '0' : '1'); } catch (_) {}
            };
        }
        document.getElementById('ncBtnImport').onclick = () => importDateRange('import');
        document.getElementById('ncBtnResyncAll').onclick = () => resyncAllImported();
        document.getElementById('ncBtnDeleteAll').onclick = () => deleteAllRecordsFlow();
        document.getElementById('ncBtnCancelSync').onclick = () => { syncCancelled = true; };

        document.querySelectorAll('[data-nc-preset]').forEach(btn => {
            btn.onclick = () => {
                const now = new Date();
                let f = new Date(now);
                const k = btn.dataset.ncPreset;
                if (k === '7d') f = new Date(now.getTime() - 6 * 86400000);
                else if (k === '30d') f = new Date(now.getTime() - 29 * 86400000);
                else if (k === 'month') f = new Date(now.getFullYear(), now.getMonth(), 1);
                else if (k === 'year') f = new Date(now.getFullYear(), 0, 1);
                document.getElementById('ncFromDate').value = fmtIsoDate(f);
                document.getElementById('ncToDate').value = fmtIsoDate(now);
            };
        });

        const filterToggle = document.getElementById('ncFilterToggle');
        const filterBody = document.getElementById('ncFilterBody');
        filterBody.hidden = true;
        filterToggle.onclick = () => {
            const expanded = filterToggle.getAttribute('aria-expanded') !== 'true';
            filterToggle.setAttribute('aria-expanded', String(expanded));
            if (expanded) {
                renderStatusChips();
                filterBody.hidden = false;
                animateDisclosure(filterBody, true, () => { filterBody.hidden = false; }, () => { filterBody.hidden = true; });
            } else {
                animateDisclosure(filterBody, false, () => { filterBody.hidden = false; }, () => { filterBody.hidden = true; });
            }
        };

        const searchInput = document.getElementById('ncSearch');
        const filterFromEl = document.getElementById('ncFilterDateFrom');
        const filterToEl = document.getElementById('ncFilterDateTo');
        const ncClearFiltersBtn = document.getElementById('ncClearFiltersBtn');
        const ncApplySearchBtn = document.getElementById('ncApplySearchBtn');
        if (ncClearFiltersBtn) {
            ncClearFiltersBtn.onclick = () => {
                searchQuery = '';
                ncHasSearched = false;
                typeFilter = 'ALL';
                statusFilter = 'ALL';
                currentPage = 1;
                if (searchInput) searchInput.value = '';
                filterDateFrom = '';
                filterDateTo = '';
                applyDefaultFilterDates();
                if (searchClear) searchClear.hidden = true;
                if (searchField) searchField.classList.remove('has-text');
                renderAll();
            };
        }
        if (ncApplySearchBtn) {
            ncApplySearchBtn.onclick = async () => {
                if (ncApplySearchBtn.disabled) return;
                searchQuery = ((searchInput && searchInput.value) || '').trim().toLowerCase();
                filterDateFrom = (filterFromEl && filterFromEl.value) || '';
                filterDateTo = (filterToEl && filterToEl.value) || '';
                ncHasSearched = true;
                currentPage = 1;
                const reqSeq = (window._ncSearchSeq = (window._ncSearchSeq || 0) + 1);
                const host = document.getElementById('ncListHost');
                const isOnline = typeof navigator !== 'undefined' && navigator.onLine && !!getDealerId() && !!window._fbDb;
                if (host) {
                    const msg = isOnline ? 'Fetching latest NDMS claims from cloud...' : 'Searching saved NDMS claims...';
                    host.innerHTML = `<div class="wa-table-loading nc-loading-card"><span class="wa-table-spinner"></span><span>${msg}</span></div>`;
                }
                let pullOk = true;
                try {
                    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 60)));
                    if (isOnline) {
                        pullOk = await pullFromCloud(true, true);
                    }
                    if (reqSeq !== window._ncSearchSeq) return;
                    renderAll();
                    if (!pullOk && typeof window.showToast === 'function') {
                        window.showToast(`Sync failed: ${lastCloudError || 'Check connection and retry.'}`, 'warning', 4000);
                    } else if (typeof window.showToast === 'function') {
                        const matchedCount = activeTab === 'claims'
                            ? getFilteredClaims().length
                            : (document.querySelectorAll('#ncListHost tbody tr').length || 0);
                        if (matchedCount === 0) {
                            window.showToast(
                                searchQuery ? `No NDMS claims found matching "${searchQuery}".` : 'No NDMS claims found in this date range.',
                                'warning',
                                3000
                            );
                        }
                    }
                } finally {
                    ncApplySearchBtn.disabled = false;
                }
            };
        }
        if (filterFromEl) {
            filterFromEl.value = filterDateFrom;
            filterFromEl.addEventListener('change', () => {
                filterDateFrom = filterFromEl.value || '';
                currentPage = 1;
                renderList();
            });
        }
        if (filterToEl) {
            filterToEl.value = filterDateTo;
            filterToEl.addEventListener('change', () => {
                filterDateTo = filterToEl.value || '';
                currentPage = 1;
                renderList();
            });
        }
        const searchSelector = document.getElementById('ncSearchType');
        const searchTypeWrap = document.getElementById('ncSearchTypeWrap');
        const searchTypeTrigger = document.getElementById('ncSearchTypeTrigger');
        const searchField = document.getElementById('ncSearchField');
        const searchClear = document.getElementById('ncSearchClear');
        const searchKeypad = document.getElementById('ncSearchKeypad');
        const updateSearch = () => {
            const value = searchInput.value || '';
            searchQuery = value.trim().toLowerCase();
            currentPage = 1;
            searchClear.hidden = value.length === 0;
            searchField.classList.toggle('has-text', value.length > 0);
            renderList();
        };
        const setSearchType = () => {
            const selected = SEARCH_TYPES.find(type => type.key === searchSelector.value) || SEARCH_TYPES[0];
            searchType = selected.key;
            searchSelector.value = selected.key;
            searchInput.placeholder = selected.placeholder;
            searchTypeTrigger.setAttribute('aria-label', 'Search by: ' + selected.label);
            searchInput.setAttribute('aria-label', selected.key === 'all' ? 'Search all fields' : 'Search by ' + selected.placeholder);
        };
        searchSelector.value = searchType;
        setSearchType();
        // Use the shared dropdown engine for opening, selection styling and closing.
        // Like the Freight selector, bind option clicks locally to refresh the module list.
        searchTypeWrap.querySelectorAll('.custom-option').forEach(option => {
            option.addEventListener('click', () => {
                searchSelector.value = option.getAttribute('data-value');
                setSearchType();
                updateSearch();
            });
        });
        searchClear.hidden = !searchInput.value;
        searchInput.addEventListener('input', updateSearch);
        searchClear.onclick = () => { searchInput.value = ''; updateSearch(); };
        // Reuse the app's native numeric/text/floating keypad cycle and saved per-field mode.
        if (typeof applyKeyboardMode === 'function') {
            const savedMode = typeof getSavedKeyboardMode === 'function' ? getSavedKeyboardMode('ncSearch') : null;
            applyKeyboardMode('ncSearch', searchKeypad, savedMode || 'text', false);
        }

        document.getElementById('ncDrawerClose').onclick = () => closeDrawer();
        const openClaimBtn = document.getElementById('ncDrawerOpenPortalClaim');
        if (openClaimBtn) {
            openClaimBtn.onclick = () => {
                const claim = detailState && detailState.kind === 'claim' ? store.claims[detailState.id] : null;
                if (!claim) return;
                const ci = claim.clmInfo || claim.summary || {};
                const clmNo = String(claim.clmNo || ci.clmNo || '').trim();
                if (!clmNo) return;
                const clmDlrNo = String(claim.dlrNo || ci.clmDlrNo || (claim.summary && claim.summary.clmDlrNo) || '').trim();
                const roNo = String(claim.roNo || ci.roNo || '').trim();
                const clmVer = String(claim.clmVer || ci.clmVer || (claim.summary && claim.summary.clmVer) || '1').trim();
                closeDrawer();
                if (window.NdmsPortalModule && typeof window.NdmsPortalModule.open === 'function') {
                    window.NdmsPortalModule.open('warranty_claim', { clmNo, clmDlrNo, roNo, clmVer, openDetail: true });
                } else if (typeof window.showScreen === 'function') {
                    window.showScreen('screen-ndms-portal');
                }
            };
        }
        const openRoBtn = document.getElementById('ncDrawerOpenPortalRo');
        if (openRoBtn) {
            openRoBtn.onclick = () => {
                const claim = detailState && detailState.kind === 'claim' ? store.claims[detailState.id] : null;
                if (!claim) return;
                const ci = claim.clmInfo || claim.summary || {};
                const roNo = String(claim.roNo || ci.roNo || '').trim();
                if (!roNo) return;
                const dlrNo = String(claim.dlrNo || ci.clmDlrNo || (claim.summary && claim.summary.clmDlrNo) || '').trim();
                const vinNo = String(claim.vinNo || ci.vinNo || '').trim();
                closeDrawer();
                if (window.NdmsPortalModule && typeof window.NdmsPortalModule.open === 'function') {
                    window.NdmsPortalModule.open('repair_order', { roNo, dlrNo, vinNo, openDetail: true });
                } else if (typeof window.showScreen === 'function') {
                    window.showScreen('screen-ndms-portal');
                }
            };
        }
        document.getElementById('ncDrawerRefresh').onclick = () => {
            if (detailState && detailState.kind === 'claim') enrichSingleClaim(detailState.id, false);
        };
        document.getElementById('ncDrawerDelete').onclick = () => {
            if (detailState) deleteSingleRecord(detailState.kind, detailState.id);
        };
        const drawerBg = document.getElementById('ncDrawerBg');
        drawerBg.addEventListener('click', (e) => {
            if (e.target.id === 'ncDrawerBg') closeDrawer();
        });
        // Only block scroll events on the dimmed backdrop itself so drawer scrolling is 100% native & smooth
        const guardBgScroll = (e) => {
            if (e.target === drawerBg) e.preventDefault();
        };
        drawerBg.addEventListener('wheel', guardBgScroll, { passive: false });
        drawerBg.addEventListener('touchmove', guardBgScroll, { passive: false });

        window.addEventListener('message', (ev) => {
            if (ev.source === window && ev.data && ev.data.type === 'NDMS_BRIDGE_STATUS_CHANGED') {
                bridgeState.bridgeEnabled = !!ev.data.bridgeEnabled;
                bridgeState.disconnected = !!ev.data.disconnected;
                if (bridgeState.disconnected) bridgeState.connected = false;
                updateBridgeBadge();
                if (ev.data.bridgeEnabled) pingBridge();
            }
        });
    }

    function updateBridgeBadge() {
        const el = document.getElementById('ncBridgeBadge');
        if (!el) return;
        if (bridgeState.disconnected === true) {
            el.className = 'nc-pill err';
            el.textContent = '● Bridge Off in Tools';
            el.title = 'Turn ON "Warranty Auditor Bridge" in NDMS Desk Tools.';
        } else if (!bridgeState.connected) {
            el.className = 'nc-pill warn';
            el.textContent = '● Offline / Saved Mode';
            el.title = bridgeState.error || 'Reload extension & refresh this tab on PC to connect.';
        } else if (!bridgeState.siteOpen || !bridgeState.loggedIn) {
            el.className = 'nc-pill warn';
            el.textContent = '● NDMS Logged Out';
            el.title = 'Open ndms.hmil.net and sign in to import/resync.';
        } else {
            el.className = 'nc-pill ok';
            el.textContent = `● NDMS Live${bridgeState.user ? ' (' + bridgeState.user + ')' : ''}`;
            el.title = 'Connected to NDMS via NDMS Desk extension.';
        }
    }

    function setStatusText(msg, isErr) {
        const el = document.getElementById('ncStatusLine');
        if (!el) return;
        el.textContent = msg;
        el.classList.toggle('err', !!isErr);
    }

    function setSyncButtonsDisabled(disabled) {
        ['ncBtnImport', 'ncBtnResyncAll'].forEach(id => {
            const b = document.getElementById(id);
            if (b) b.disabled = disabled;
        });
    }

    function updateProgress(done, total, text) {
        const wrap = document.getElementById('ncProgress');
        const fg = document.getElementById('ncRingFg');
        const pctEl = document.getElementById('ncRingPct');
        const lbl = document.getElementById('ncProgressText');
        if (!wrap) return;
        const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
        const circum = 2 * Math.PI * 19; // ~119.38
        wrap.style.display = 'flex';
        if (fg) fg.style.strokeDashoffset = String(circum * (1 - pct / 100));
        if (pctEl) pctEl.textContent = pct + '%';
        if (lbl) lbl.textContent = text || '';
    }

    function hideProgress() {
        const wrap = document.getElementById('ncProgress');
        if (wrap) wrap.style.display = 'none';
    }

    function renderHeaderStats() {
        const el = document.getElementById('ncStatsBadge');
        const allClaims = Object.values(store.claims);
        const c = allClaims.length;
        const enrichedCount = allClaims.filter(x => x && x.enriched).length;
        const missingCount = c - enrichedCount;
        const v = Object.keys(store.vehicles).length;
        const r = Object.keys(store.ros).length;
        if (el) el.textContent = `${c} Claims (${enrichedCount} Mobile Ready) • ${v} Vehicles • ${r} ROs`;
        // Freeze Delete All button whenever there are no stored records
        const delBtn = document.getElementById('ncBtnDeleteAll');
        if (delBtn) delBtn.disabled = (c + v + r) === 0;
    }

    function renderAll() {
        renderHeaderStats();
        renderStatusChips();
        renderList();
    }

    function filterChip(attribute, value, label, count, selected) {
        return `<button type="button" class="nc-chip${selected ? ' active' : ''}" ${attribute}="${esc(value)}" aria-pressed="${selected}"><span>${esc(label)}</span><span class="nc-chip-count">${count}</span></button>`;
    }

    function renderStatusChips() {
        const filterLabel = document.getElementById('ncFilterLabel');
        const activeFilters = Number(typeFilter !== 'ALL') + Number(statusFilter !== 'ALL');
        if (filterLabel) filterLabel.textContent = activeFilters ? `Filters (${activeFilters} active)` : 'Filters';
        const typeHost = document.getElementById('ncTypeChips');
        const host = document.getElementById('ncStatusChips');
        const allClaims = Object.values(store.claims);
        const totalClaims = allClaims.length;
        if (totalClaims === 0) {
            if (typeHost) { typeHost.innerHTML = ''; typeHost.style.display = 'none'; }
            if (host) { host.innerHTML = ''; host.style.display = 'none'; }
            return;
        }

        // Claim Type Filter Chips (Regular, Free Service, Campaign, TMA, Goodwill, Spares, Paint, Used Car)
        if (typeHost) {
            const tCounts = {};
            allClaims.forEach(c => {
                const t = typeLabel((c.clmInfo && c.clmInfo.clmType) || (c.summary && c.summary.clmType));
                if (t && t !== '-') tCounts[t] = (tCounts[t] || 0) + 1;
            });
            const tKeys = Object.keys(tCounts).sort();
            if (tKeys.length > 0) {
                typeHost.style.display = 'flex';
                const tLabel = '<span class="nc-filter-group-label">Claim Type</span>';
                const tAll = filterChip('data-nc-type', 'ALL', 'All', totalClaims, typeFilter === 'ALL');
                const tRest = tKeys.map(t => filterChip('data-nc-type', t, t, tCounts[t], typeFilter === t)).join('');
                typeHost.innerHTML = tLabel + tAll + tRest;
                typeHost.querySelectorAll('[data-nc-type]').forEach(btn => {
                    btn.onclick = () => {
                        typeFilter = btn.dataset.ncType;
                        currentPage = 1;
                        renderStatusChips();
                        renderList();
                    };
                });
            } else {
                typeHost.innerHTML = '';
                typeHost.style.display = 'none';
            }
        }

        // Claim Status Filter Chips
        if (host) {
            const counts = {};
            allClaims.forEach(c => {
                const s = statLabel((c.clmInfo && c.clmInfo.clmStat) || (c.summary && c.summary.clmStat));
                if (s && s !== '-') counts[s] = (counts[s] || 0) + 1;
            });
            const keys = Object.keys(counts).sort();
            if (keys.length > 0) {
                host.style.display = 'flex';
                const labelHtml = '<span class="nc-filter-group-label">Claim Status</span>';
                const allChip = filterChip('data-nc-stat', 'ALL', 'All', totalClaims, statusFilter === 'ALL');
                const rest = keys.map(s => filterChip('data-nc-stat', s, s, counts[s], statusFilter === s)).join('');
                host.innerHTML = labelHtml + allChip + rest;
                host.querySelectorAll('[data-nc-stat]').forEach(btn => {
                    btn.onclick = () => {
                        statusFilter = btn.dataset.ncStat;
                        currentPage = 1;
                        renderStatusChips();
                        renderList();
                    };
                });
            } else {
                host.innerHTML = '';
                host.style.display = 'none';
            }
        }
    }

    function claimListCause(c) {
        const ci = c.clmInfo || {};
        const summary = c.summary || {};
        const parts = Array.isArray(c.claimParts) ? c.claimParts : [];
        const labor = Array.isArray(c.claimLabor) ? c.claimLabor : [];
        const validCode = value => value !== undefined && value !== null && !['', '-', 'n/a', 'null', 'none', 'zero'].includes(String(value).trim().toLowerCase()) && !/^0+(?:\.0+)?$/.test(String(value).trim());
        const code = (...values) => values.find(validCode);
        const sameCode = (a, b) => String(a || '').trim().toUpperCase() === String(b || '').trim().toUpperCase();
        const partKeys = ['partNo', 'itemCd', 'causalPartNo'];
        const labrKeys = ['labrCd', 'labrCode', 'opCode', 'opCd', 'lbrCd', 'lbrCode'];
        const laborDescKeys = ['labrDesc', 'labrNm', 'labrName', 'labrDsctn', 'opDesc', 'opNm', 'lbrDesc', 'lbrNm', 'lbrName', 'desc'];
        const number = (...values) => {
            for (const value of values) {
                if (value === null || value === undefined || String(value).trim() === '') continue;
                const n = Number(String(value).replace(/[,\s]/g, ''));
                if (Number.isFinite(n)) return n;
            }
            return null;
        };
        const partAmt = number(ci.partAmt, summary.partAmt);
        const causeQty = number(ci.causePartQty, summary.causePartQty);
        const quantities = parts.map(part => number(pick(part, ['partQty', 'qty', 'itemQty', 'useQty'], '')));
        const noParts = partAmt === 0 ||
            (quantities.length > 0 && quantities.every(qty => qty === 0)) ||
            (causeQty === 0 && !(partAmt > 0) && !quantities.some(qty => qty > 0)) ||
            (c.enriched && Array.isArray(c.claimParts) && parts.length === 0 && !(partAmt > 0) && !(causeQty > 0));
        const causalNo = code(ci.causePartNo, summary.causePartNo);
        if (!noParts && causalNo !== undefined) {
            const row = parts.find(part => sameCode(pick(part, partKeys, ''), causalNo));
            return {
                label: 'Causal Part', code: causalNo,
                description: code(pick(row, ['partDesc', 'partNm', 'partName', 'partDsctn', 'itemNm', 'itemDesc', 'desc'], ''), ci.causePartName, summary.causePartName) || ''
            };
        }
        const mainLabor = code(ci.mainLabrCode, summary.mainLabrCode);
        const row = mainLabor !== undefined
            ? labor.find(item => sameCode(pick(item, labrKeys, ''), mainLabor))
            : labor.find(item => validCode(pick(item, laborDescKeys, ''))) || labor.find(item => validCode(pick(item, labrKeys, '')));
        const laborCode = code(mainLabor, pick(row, labrKeys, ''));
        const description = code(pick(row, laborDescKeys, ''), ci.mainLabrName, ci.mainLabrDesc, summary.mainLabrName, summary.mainLabrDesc) || '';
        return laborCode === undefined && !description ? { label: '', code: '-', description: '' } : {
            label: 'Labor', code: laborCode || '', description
        };
    }

    function renderListCause(c) {
        const item = claimListCause(c);
        return `${item.label ? `<span class="nc-list-cause-label">${esc(item.label)}: </span>` : ''}<b>${esc(item.code)}</b>${item.description ? `<span class="nc-list-cause-desc">${esc(item.description)}</span>` : ''}`;
    }

    function matchesClaimSearch(c, query, type, status, claimType) {
        if (!query) return true;
        const ci = c.clmInfo || {};
        const summary = c.summary || {};
        const veh = (c.vinNo && store.vehicles[c.vinNo]) || {};
        const ro = (c.roNo && store.ros[c.roNo]) || {};
        const vehicleInfo = (veh.vehicle && veh.vehicle.vehicleInfo) || {};
        const vehicleCustomer = (veh.vehicle && veh.vehicle.custInfo) || {};
        const roInfo = ro.roInfo || {};
        const contains = values => values.some(value => value !== undefined && value !== null && String(value).toLowerCase().includes(query));
        const fields = {
            claim: () => [c.clmNo, ci.clmNo, summary.clmNo],
            ro: () => [c.roNo, ci.roNo, summary.roNo],
            reg: () => [c.regNo, veh.regNo, ro.regNo, ci.regNo, summary.regNo],
            vin: () => [c.vinNo, veh.vinNo, ro.vinNo, ci.vinNo, summary.vinNo],
            engine: () => [c.engNo, veh.engNo, ro.engNo, ci.engneNo, summary.engneNo],
            model: () => [c.modelName, veh.modelName, vehicleInfo.modelName, vehicleInfo.modelCode, ci.modelCode, summary.modelCode],
            customer: () => [c.custName, vehicleCustomer.custNm, roInfo.carOwnerNm, roInfo.custNm, roInfo.custName, ci.custName, summary.custName],
            part: () => [ci.causePartNo, summary.causePartNo, ...(Array.isArray(c.claimParts) ? c.claimParts : []).map(part => pick(part, ['partNo', 'itemCd', 'causalPartNo'], ''))],
            part_desc: () => [ci.causePartName, ci.causePartDesc, summary.causePartName, summary.causePartDesc, ...(Array.isArray(c.claimParts) ? c.claimParts : []).map(part => pick(part, ['partDesc', 'partNm', 'partName', 'partDsctn', 'itemNm', 'itemDesc', 'desc'], ''))],
            labor: () => [ci.mainLabrCode, summary.mainLabrCode, ...(Array.isArray(c.claimLabor) ? c.claimLabor : []).map(row => pick(row, ['labrCd', 'labrCode', 'opCode', 'opCd', 'lbrCd', 'lbrCode'], ''))],
            dtc: () => [ci.dtcCode1, ci.dtcCode2, ci.dtcCode3, summary.dtcCode1, summary.dtcCode2, summary.dtcCode3]
        };
        if (type === 'all') return contains([status, claimType]) || Object.values(fields).some(values => contains(values()));
        return contains((fields[type] || fields.claim)());
    }

    function getFilteredClaims() {
        const q = searchQuery;
        return Object.values(store.claims)
            .filter(c => {
                const st = statLabel((c.clmInfo && c.clmInfo.clmStat) || (c.summary && c.summary.clmStat));
                const tp = typeLabel((c.clmInfo && c.clmInfo.clmType) || (c.summary && c.summary.clmType));
                if (typeFilter !== 'ALL' && tp !== typeFilter) return false;
                if (statusFilter !== 'ALL' && st !== statusFilter) return false;
                if (!q && (filterDateFrom || filterDateTo)) {
                    const rawDt = String((c.clmInfo && c.clmInfo.clmDate) || (c.summary && c.summary.clmDate) || '').trim();
                    const isoDt = rawDt.length >= 10 ? rawDt.slice(0, 10) : '';
                    if (isoDt && /^\d{4}-\d{2}-\d{2}$/.test(isoDt)) {
                        if (filterDateFrom && isoDt < filterDateFrom) return false;
                        if (filterDateTo && isoDt > filterDateTo) return false;
                    }
                }
                if (!q) return true;
                return matchesClaimSearch(c, q, searchType, st, tp);
            })
            .sort((a, b) => {
                const da = String((a.clmInfo && a.clmInfo.clmDate) || (a.summary && a.summary.clmDate) || '');
                const db = String((b.clmInfo && b.clmInfo.clmDate) || (b.summary && b.summary.clmDate) || '');
                return db.localeCompare(da);
            });
    }

    function renderList() {
        const host = document.getElementById('ncListHost');
        const pager = document.getElementById('ncPager');
        if (!host) return;
        renderStatusChips();

        if (!ncHasSearched) {
            host.innerHTML = `<div class="nc-table-wrap"><table class="nc-table"><thead><tr><th>Claim No</th><th>Claim Date</th><th>Type</th><th>Status</th><th>R/O No</th><th>VIN</th><th>Amount</th></tr></thead><tbody><tr><td colspan="7" class="wa-table-empty-cell"><div class="wa-table-empty-inner">Choose a date range above and tap <b>Search</b> to view NDMS claims.</div></td></tr></tbody></table></div>`;
            if (pager) pager.innerHTML = '';
            return;
        }

        let items = [];
        if (activeTab === 'claims') items = getFilteredClaims();
        else if (activeTab === 'vehicles') {
            items = Object.values(store.vehicles).filter(v => {
                if (!searchQuery) return true;
                return [v.vinNo, v.regNo, v.engNo, v.modelName].join(' ').toLowerCase().includes(searchQuery);
            }).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
        } else if (activeTab === 'ros') {
            items = Object.values(store.ros).filter(r => {
                if (!searchQuery) return true;
                return [r.roNo, r.vinNo, r.regNo, r.engNo, r.roInfo && (r.roInfo.carOwnerNm || r.roInfo.custNm || r.roInfo.saEmpName)].join(' ').toLowerCase().includes(searchQuery);
            }).sort((a, b) => String((b.roInfo && b.roInfo.roDate) || b.updatedAt || '').localeCompare(String((a.roInfo && a.roInfo.roDate) || a.updatedAt || '')));
        } else if (activeTab === 'history') {
            Object.values(store.vehicles).forEach(v => {
                (v.roHistory || []).forEach(h => {
                    const hay = [v.vinNo, v.regNo, h.roNo, h.dlrName, h.workType, h.saEmpName].join(' ').toLowerCase();
                    if (!searchQuery || hay.includes(searchQuery)) {
                        items.push({ vinNo: v.vinNo, regNo: v.regNo, modelName: v.modelName, h });
                    }
                });
            });
            items.sort((a, b) => String(b.h.roDate || '').localeCompare(String(a.h.roDate || '')));
        }

        const total = items.length;
        const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
        if (currentPage > totalPages) currentPage = totalPages;
        const slice = items.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

        if (!slice.length) {
            host.innerHTML = `<div class="nc-empty">No ${esc(activeTab)} found. ${Object.keys(store.claims).length ? 'Try another search or filter.' : 'Select a date range above and click <b>Import Range</b> (PC with NDMS Desk) or <b>Pull</b> from cloud.'}</div>`;
            pager.innerHTML = '';
            return;
        }

        if (activeTab === 'claims') {
            const rowsHtml = slice.map(c => {
                const ci = c.clmInfo || c.summary || {};
                const st = statLabel(ci.clmStat);
                const tn = statTone(ci.clmStat);
                const dm = getClaimDisplayMeta(c);
                const totalAmt = ci.totalAmt || ((Number(ci.partAmt) || 0) + (Number(ci.labrAmt) || 0) + (Number(ci.subltAmt) || 0));
                return `<tr data-open-claim="${esc(c.clmNo)}">
                    <td><span class="nc-link">${esc(c.clmNo)}</span></td>
                    <td>${fmtDate(ci.clmDate)}</td>
                    <td><span class="nc-pill ${tn}">${esc(st)}</span></td>
                    <td><span class="nc-claim-type">${esc(typeLabel(ci.clmType))}</span></td>
                    <td class="nc-claim-customer">${esc(dm.custName)}</td>
                    <td>${esc(dm.regNo)}</td>
                    <td>${esc(c.vinNo || '-')}</td>
                    <td>${esc(fmtDate(dm.saleDate))}</td>
                    <td>${esc(fmtDate(dm.prodDate))}</td>
                    <td>${esc(dm.model)}</td>
                    <td>${esc(c.roNo || '-')}</td>
                    <td class="nc-list-cause">${renderListCause(c)}</td>
                    <td class="nc-claim-total" style="text-align:right;">${fmtAmt(totalAmt)}</td>
                </tr>`;
            }).join('');
            const cardsHtml = slice.map(c => {
                const ci = c.clmInfo || c.summary || {};
                const st = statLabel(ci.clmStat);
                const tn = statTone(ci.clmStat);
                const dm = getClaimDisplayMeta(c);
                const totalAmt = ci.totalAmt || ((Number(ci.partAmt) || 0) + (Number(ci.labrAmt) || 0) + (Number(ci.subltAmt) || 0));
                return `<div class="nc-mcard" data-open-claim="${esc(c.clmNo)}">
                    <div class="nc-mcard-top">
                        <span class="nc-link">${esc(c.clmNo)}</span>
                        <div class="nc-claim-badges"><span class="nc-claim-type">${esc(typeLabel(ci.clmType))}</span><span class="nc-pill ${tn}">${esc(st)}</span></div>
                    </div>
                    <div class="nc-mcard-grid">
                        <div class="nc-claim-customer">Customer: <b>${esc(dm.custName)}</b></div>
                        <div>Date: <b>${fmtDate(ci.clmDate)}</b></div>
                        <div>Reg: <b>${esc(dm.regNo)}</b></div>
                        <div style="grid-column:span 2;">Model: <b>${esc(dm.model)}</b></div>
                        <div style="grid-column:span 2;">VIN: <b>${esc(c.vinNo || '-')}</b></div>
                        <div>Sale Date: <b>${esc(fmtDate(dm.saleDate))}</b></div>
                        <div>Prod. Date: <b>${esc(fmtDate(dm.prodDate))}</b></div>
                        <div class="nc-claim-total"><span>Total Claim Amount</span><b>${fmtAmt(totalAmt)}</b></div>
                        <div class="nc-list-cause">${renderListCause(c)}</div>
                    </div>
                </div>`;
            }).join('');
            host.innerHTML = `<div class="nc-table-wrap"><div class="nc-table-scroll" tabindex="0"><table class="nc-table"><thead><tr>
                <th>Claim No</th><th>Date</th><th>Status</th><th>Claim Type</th><th>Customer Name</th><th>Reg No</th><th>VIN</th><th>Sale Date</th><th>Production Date</th><th>Model</th><th>RO No</th><th>Causal Part / Labor</th><th style="text-align:right;">Total Claim Amount</th>
            </tr></thead><tbody>${rowsHtml}</tbody></table></div></div><div class="nc-mobile-cards">${cardsHtml}</div>`;
            host.querySelectorAll('[data-open-claim]').forEach(el => {
                el.onclick = () => openDetail('claim', el.dataset.openClaim, 'overview');
            });
        } else if (activeTab === 'vehicles') {
            const rowsHtml = slice.map(v => {
                const ws = computeWarrantySummary(v.vehicle);
                const vi = (v.vehicle && v.vehicle.vehicleInfo) || {};
                return `<tr data-open-veh="${esc(v.vinNo)}">
                    <td><span class="nc-link">${esc(v.vinNo)}</span></td>
                    <td>${esc(v.regNo || '-')}</td>
                    <td>${esc(v.engNo || '-')}</td>
                    <td>${esc(v.modelName || vi.modelCode || '-')}</td>
                    <td>${fmtDate(vi.saleDate)}</td>
                    <td>${fmtKm(vi.lastMilg)}</td>
                    <td><span class="nc-pill ${ws.tone}">${esc(ws.label)}</span></td>
                    <td>${(v.roHistory || []).length}</td>
                </tr>`;
            }).join('');
            const cardsHtml = slice.map(v => {
                const ws = computeWarrantySummary(v.vehicle);
                const vi = (v.vehicle && v.vehicle.vehicleInfo) || {};
                return `<div class="nc-mcard" data-open-veh="${esc(v.vinNo)}">
                    <div class="nc-mcard-top">
                        <span class="nc-link">${esc(v.regNo || v.vinNo)}</span>
                        <span class="nc-pill ${ws.tone}">${esc(ws.label)}</span>
                    </div>
                    <div class="nc-mcard-grid">
                        <div style="grid-column:span 2;">VIN: <b>${esc(v.vinNo)}</b></div>
                        <div>Model: <b>${esc(v.modelName || '-')}</b></div>
                        <div>Engine: <b>${esc(v.engNo || '-')}</b></div>
                        <div>Sale: <b>${fmtDate(vi.saleDate)}</b></div>
                        <div>KM: <b>${fmtKm(vi.lastMilg)}</b></div>
                    </div>
                </div>`;
            }).join('');
            host.innerHTML = `<div class="nc-table-wrap"><div class="nc-table-scroll" tabindex="0"><table class="nc-table"><thead><tr>
                <th>VIN</th><th>Reg No</th><th>Engine No</th><th>Model</th><th>Sale Date</th><th>Last KM</th><th>Warranty Status</th><th>History</th>
            </tr></thead><tbody>${rowsHtml}</tbody></table></div></div><div class="nc-mobile-cards">${cardsHtml}</div>`;
            host.querySelectorAll('[data-open-veh]').forEach(el => {
                el.onclick = () => openDetail('vehicle', el.dataset.openVeh, 'vehicle');
            });
        } else if (activeTab === 'ros') {
            const rowsHtml = slice.map(r => {
                const ri = r.roInfo || {};
                return `<tr data-open-ro="${esc(r.roNo)}">
                    <td><span class="nc-link">${esc(r.roNo)}</span></td>
                    <td>${fmtDate(ri.roDate || ri.procDate)}</td>
                    <td>${esc(r.regNo || '-')}</td>
                    <td>${esc(r.vinNo || '-')}</td>
                    <td>${esc(ri.carOwnerNm || ri.custNm || '-')}</td>
                    <td>${esc(ri.saEmpName || '-')}</td>
                    <td>${fmtKm(ri.milg || ri.exitMilg)}</td>
                    <td>${(r.roParts || []).length} / ${(r.roLabor || []).length}</td>
                </tr>`;
            }).join('');
            const cardsHtml = slice.map(r => {
                const ri = r.roInfo || {};
                return `<div class="nc-mcard" data-open-ro="${esc(r.roNo)}">
                    <div class="nc-mcard-top">
                        <span class="nc-link">${esc(r.roNo)}</span>
                        <span>${fmtDate(ri.roDate || ri.procDate)}</span>
                    </div>
                    <div class="nc-mcard-grid">
                        <div>Reg: <b>${esc(r.regNo || '-')}</b></div>
                        <div>KM: <b>${fmtKm(ri.milg || ri.exitMilg)}</b></div>
                        <div>Advisor: <b>${esc(ri.saEmpName || '-')}</b></div>
                        <div>P / L: <b>${(r.roParts || []).length} / ${(r.roLabor || []).length}</b></div>
                    </div>
                </div>`;
            }).join('');
            host.innerHTML = `<div class="nc-table-wrap"><div class="nc-table-scroll" tabindex="0"><table class="nc-table"><thead><tr>
                <th>RO No</th><th>RO Date</th><th>Reg No</th><th>VIN</th><th>Customer</th><th>Advisor</th><th>Mileage</th><th>Parts / Labor</th>
            </tr></thead><tbody>${rowsHtml}</tbody></table></div></div><div class="nc-mobile-cards">${cardsHtml}</div>`;
            host.querySelectorAll('[data-open-ro]').forEach(el => {
                el.onclick = () => openDetail('ro', el.dataset.openRo, 'ro');
            });
        } else if (activeTab === 'history') {
            host.innerHTML = `<div class="nc-table-wrap"><div class="nc-table-scroll" tabindex="0"><table class="nc-table"><thead><tr>
                <th>RO No</th><th>Date</th><th>Reg No</th><th>VIN</th><th>Model</th><th>Mileage</th><th>Work Type</th><th>Dealer Code / Name</th>
            </tr></thead><tbody>${slice.map(x => `
                <tr data-open-veh="${esc(x.vinNo)}">
                    <td><span class="nc-link">${esc(x.h.roNo || '-')}</span></td>
                    <td>${fmtDate(x.h.roDate)}</td>
                    <td>${esc(x.regNo || '-')}</td>
                    <td>${esc(x.vinNo || '-')}</td>
                    <td>${esc(x.modelName || '-')}</td>
                    <td>${fmtKm(x.h.milg || x.h.roMilg)}</td>
                    <td>${esc(workTypeLabel(x.h.workType || x.h.roType))}</td>
                    <td>${esc(formatDealer(x.h))}</td>
                </tr>`).join('')}</tbody></table></div></div><div class="nc-mobile-cards">${slice.map(x => `
                <div class="nc-mcard" data-open-veh="${esc(x.vinNo)}">
                    <div class="nc-mcard-top">
                        <span class="nc-link">${esc(x.h.roNo || '-')}</span>
                        <span>${fmtDate(x.h.roDate)}</span>
                    </div>
                    <div class="nc-mcard-grid">
                        <div>Reg: <b>${esc(x.regNo || '-')}</b></div>
                        <div>KM: <b>${fmtKm(x.h.milg || x.h.roMilg)}</b></div>
                        <div style="grid-column:span 2;">Dealer: <b>${esc(formatDealer(x.h))}</b></div>
                    </div>
                </div>`).join('')}</div>`;
            host.querySelectorAll('[data-open-veh]').forEach(el => {
                el.onclick = () => openDetail('vehicle', el.dataset.openVeh, 'ro');
            });
        }

        pager.innerHTML = `
            <button type="button" class="nc-btn sm" id="ncPrev" ${currentPage <= 1 ? 'disabled' : ''}>← Prev</button>
            <span>Page <b>${currentPage}</b> of <b>${totalPages}</b> (${total} records)</span>
            <button type="button" class="nc-btn sm" id="ncNext" ${currentPage >= totalPages ? 'disabled' : ''}>Next →</button>
        `;
        const prev = document.getElementById('ncPrev');
        const next = document.getElementById('ncNext');
        if (prev) prev.onclick = () => { if (currentPage > 1) { currentPage--; renderList(); } };
        if (next) next.onclick = () => { if (currentPage < totalPages) { currentPage++; renderList(); } };
    }

    // ─── DETAIL DRAWER ────────────────────────────────────────────────────
    function getClaimDisplayMeta(c) {
        const veh = c && c.vinNo ? store.vehicles[c.vinNo] : null;
        const ro = c && c.roNo ? store.ros[c.roNo] : null;
        const ci = (c && c.clmInfo) || {};
        const summary = (c && c.summary) || {};
        const vi = (veh && veh.vehicle && veh.vehicle.vehicleInfo) || {};
        const customer = (veh && veh.vehicle && veh.vehicle.custInfo) || {};
        const ri = (ro && ro.roInfo) || {};
        return {
            custName: (c && c.custName) || ri.carOwnerNm || ri.custNm || ri.custName || ci.custName || ci.custNm || summary.custName || summary.custNm || customer.custNm || '-',
            regNo: (c && c.regNo) || (veh && veh.regNo) || (ro && ro.regNo) || '-',
            saleDate: ci.saleDate || summary.saleDate || (c && c.saleDate) || vi.saleDate || (veh && veh.saleDate),
            prodDate: ci.prodDate || summary.prodDate || (c && c.prodDate) || vi.prodDate || vi.productionDate || (veh && veh.prodDate),
            model: (c && c.modelName) || (veh && veh.modelName) || (veh && veh.vehicle && veh.vehicle.vehicleInfo && veh.vehicle.vehicleInfo.modelName) || ci.modelCode || summary.modelCode || '-'
        };
    }

    function openDetail(kind, id, initialTab) {
        if (typeof _npTargetId !== 'undefined' && _npTargetId === 'ncSearch' && typeof closeFloatingNumpad === 'function') closeFloatingNumpad(true);
        // The drawer is local UI, not a separate browser-history page.
        // Opening another claim is always allowed, even immediately after Close.
        detailState = { kind, id, tab: initialTab || 'overview', selectedHistRo: null, expandedSections: {} };
        document.getElementById('ncDrawerBg').classList.add('active');
        // Lock background scroll on body, html, AND the actual .screen.active scroll container
        const host = document.getElementById('screen-ndms-claims');
        if (host) host.classList.add('nc-scroll-locked');
        document.body.classList.add('nc-scroll-locked');
        document.documentElement.classList.add('nc-scroll-locked');
        renderDetail();
        // Reset drawer scroll position to top whenever opening a claim
        const bodyEl = document.getElementById('ncDrawerBody');
        if (bodyEl) {
            bodyEl.scrollTop = 0;
            requestAnimationFrame(() => { bodyEl.scrollTop = 0; });
        }
        if (kind === 'claim' && store.claims[id] && !store.claims[id].enriched) {
            enrichSingleClaim(id, false);
        }
    }

    function isDrawerOpen() {
        const drawer = document.getElementById('ncDrawerBg');
        return !!(detailState || (drawer && drawer.classList.contains('active')));
    }

    // Called by the app's Home/Escape/back entry points before any screen transition.
    function handleBack() {
        if (!isDrawerOpen()) {
            const host = document.getElementById('screen-ndms-claims');
            if (!host || !host.classList.contains('active')) return false;
            if (typeof _npTargetId !== 'undefined' && _npTargetId === 'ncSearch' && typeof closeFloatingNumpad === 'function') {
                closeFloatingNumpad(true);
                return true;
            }
            const dropdown = document.getElementById('ncSearchTypeWrap');
            if (dropdown && dropdown.classList.contains('open')) {
                dropdown.classList.remove('open');
                return true;
            }
            return false;
        }
        closeDrawer();
        const host = document.getElementById('screen-ndms-claims');
        if (host && !host.classList.contains('active') && typeof window.showScreen === 'function') {
            window.showScreen('screen-ndms-claims');
        }
        return true;
    }

    // Called by the app's single popstate handler, before its screen history changes.
    function handleHistoryPop() {
        // Dismiss the local overlay first and restore the list's history entry.
        if (!handleBack()) return false;
        if (!window.history.state || window.history.state.screen !== 'screen-ndms-claims') {
            try { window.history.pushState({ screen: 'screen-ndms-claims' }, '', window.location.href); } catch (_) {}
        }
        return true;
    }

    function closeDrawer() {
        const drawer = document.getElementById('ncDrawerBg');
        if (drawer) drawer.classList.remove('active');
        const host = document.getElementById('screen-ndms-claims');
        if (host) host.classList.remove('nc-scroll-locked');
        document.body.classList.remove('nc-scroll-locked');
        document.documentElement.classList.remove('nc-scroll-locked');
        detailState = null;
        // Never call history.back() from a drawer dismissal: it can navigate the app
        // away asynchronously on Android and interfere with the next claim click.
        // Normalize legacy drawer entries left by an older cached module without navigating.
        if (window.history.state && window.history.state.ncDrawer) {
            try { window.history.replaceState({ screen: 'screen-ndms-claims' }, '', window.location.href); } catch (_) {}
        }
    }

    function kv(k, v, isHtml) {
        return `<div class="nc-kv"><div class="k">${esc(k)}</div><div class="v">${isHtml ? (v || '-') : esc(v || '-')}</div></div>`;
    }

    function pick(obj, keys, fallback) {
        if (!obj || typeof obj !== 'object') return fallback !== undefined ? fallback : '-';
        for (const k of keys) {
            const v = obj[k];
            if (v !== null && v !== undefined && String(v).trim() !== '') return v;
        }
        return fallback !== undefined ? fallback : '-';
    }

    function renderMiniTable(rows, cols) {
        if (!Array.isArray(rows) || !rows.length) return '<div style="font-size:0.76rem;color:var(--text-muted,#64748b);padding:6px 0;">No records found.</div>';
        const th = cols.map(c => `<th>${esc(c.label)}</th>`).join('');
        const tr = rows.map(r => `<tr>${cols.map(c => {
            const raw = c.keys ? pick(r, c.keys, '') : r[c.key];
            const val = c.fmt ? c.fmt(raw, r) : (raw !== '' && raw !== null && raw !== undefined ? raw : '-');
            return `<td>${esc(val)}</td>`;
        }).join('')}</tr>`).join('');
        const cards = rows.map(r => `<div class="nc-mini-card">${cols.map(c => {
            const raw = c.keys ? pick(r, c.keys, '') : r[c.key];
            const val = c.fmt ? c.fmt(raw, r) : (raw !== '' && raw !== null && raw !== undefined ? raw : '-');
            return `<div class="nc-mini-row"><span class="nc-mini-k">${esc(c.label)}</span><span class="nc-mini-v">${esc(val)}</span></div>`;
        }).join('')}</div>`).join('');
        return `<div class="nc-table-wrap"><div class="nc-table-scroll" tabindex="0"><table class="nc-table" style="min-width:520px;"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div></div><div class="nc-mini-cards">${cards}</div>`;
    }

    function renderClaimItemsTable(rows, cols, label) {
        if (!Array.isArray(rows) || !rows.length) return '<div class="nc-empty">No records found.</div>';
        const classes = ['nc-item-code', 'nc-item-desc', 'nc-item-num', 'nc-item-num'];
        const headers = cols.map((c, i) => `<th scope="col" class="${classes[i]}">${esc(c.label)}</th>`).join('');
        const body = rows.map((row, index) => `<tr><td class="nc-item-no">${index + 1}</td>${cols.map((c, i) => {
            const raw = c.keys ? pick(row, c.keys, '') : row[c.key];
            const val = raw === '' || raw === null || raw === undefined ? '-' : (c.fmt ? c.fmt(raw, row) : raw);
            return `<td class="${classes[i]}">${esc(val)}</td>`;
        }).join('')}</tr>`).join('');
        return `<div class="nc-claim-items-wrap"><div class="nc-table-scroll" tabindex="0" role="region" aria-label="${esc(label)} table; scroll horizontally if needed"><table class="nc-claim-items-table" aria-label="${esc(label)}"><thead><tr><th scope="col" class="nc-item-no">Sr.</th>${headers}</tr></thead><tbody>${body}</tbody></table></div></div>`;
    }

    async function fetchAndShowRoHistoryDetail(roNo, dlrNo, vinNo) {
        if (!detailState) return;
        detailState.selectedHistRo = roNo;
        renderDetail();
        const cached = store.ros[roNo];
        if (cached && cached.histDetailLoaded && cached.dmndWithVin) return;
        const st = await pingBridge();
        if (!st.connected || !st.siteOpen || !st.loggedIn) return;
        try {
            const resp = await bridgeCall('NDMS_FETCH_RO_DETAIL', 'NDMS_RO_DETAIL_DATA', { roNo, dlrNo: dlrNo || '', vinNo: vinNo || '' }, 25000);
            if (resp && resp.detail) {
                const d = resp.detail;
                store.ros[roNo] = Object.assign({}, store.ros[roNo] || {}, {
                    roNo,
                    dlrNo: d.dlrNo || dlrNo || '',
                    vinNo: d.vinNo || vinNo || (store.ros[roNo] && store.ros[roNo].vinNo) || '',
                    roInfo: (d.roInfo && Object.keys(d.roInfo).length) ? d.roInfo : ((store.ros[roNo] && store.ros[roNo].roInfo) || {}),
                    roParts: Array.isArray(d.roParts) ? d.roParts : [],
                    roLabor: Array.isArray(d.roLabor) ? d.roLabor : [],
                    demands: Array.isArray(d.demands) ? d.demands : [],
                    histDetailLoaded: true,
                    dmndWithVin: true,
                    updatedAt: new Date().toISOString()
                });
                await saveStore();
                if (detailState && detailState.selectedHistRo === roNo) renderDetail();
            }
        } catch (err) {
            setStatusText(err.message || `Could not fetch details for RO ${roNo}`, true);
        }
    }

    function renderDetail() {
        if (!detailState) return;
        const { kind, id, tab } = detailState;
        const claim = kind === 'claim' ? store.claims[id] : null;
        const veh = kind === 'vehicle' ? store.vehicles[id] : (claim && claim.vinNo ? store.vehicles[claim.vinNo] : null);
        const ro = kind === 'ro' ? store.ros[id] : (claim && claim.roNo ? store.ros[claim.roNo] : null);

        const titleEl = document.getElementById('ncDrawerTitle');
        const subEl = document.getElementById('ncDrawerSub');
        const tabsEl = document.getElementById('ncDrawerTabs');
        const bodyEl = document.getElementById('ncDrawerBody');
        const refBtn = document.getElementById('ncDrawerRefresh');
        if (refBtn) refBtn.style.display = kind === 'claim' ? 'inline-flex' : 'none';
        const openClaimHeaderBtn = document.getElementById('ncDrawerOpenPortalClaim');
        if (openClaimHeaderBtn) {
            const hasClm = !!(claim && (claim.clmNo || (claim.clmInfo && claim.clmInfo.clmNo) || (claim.summary && claim.summary.clmNo)));
            openClaimHeaderBtn.style.display = (kind === 'claim' && hasClm) ? 'inline-flex' : 'none';
        }
        const openRoHeaderBtn = document.getElementById('ncDrawerOpenPortalRo');
        if (openRoHeaderBtn) {
            const hasRo = !!(claim && (claim.roNo || (claim.clmInfo && claim.clmInfo.roNo) || (claim.summary && claim.summary.roNo)));
            openRoHeaderBtn.style.display = (kind === 'claim' && hasRo) ? 'inline-flex' : 'none';
        }

        const regNo = (claim && claim.regNo) || (veh && veh.regNo) || (ro && ro.regNo) || '';
        const engNo = (claim && claim.engNo) || (veh && veh.engNo) || (ro && ro.engNo) || '';
        const vinNo = (claim && claim.vinNo) || (veh && veh.vinNo) || (ro && ro.vinNo) || '';
        const custNm = (claim && claim.custName) || (ro && ro.roInfo && (ro.roInfo.carOwnerNm || ro.roInfo.custNm || ro.roInfo.custName)) || (veh && veh.vehicle && veh.vehicle.custInfo && veh.vehicle.custInfo.custNm) || '';

        titleEl.textContent = kind === 'claim' ? `Claim ${id}` : (kind === 'vehicle' ? `Vehicle ${regNo || id}` : `Repair Order ${id}`);
        subEl.textContent = [custNm, regNo && `Reg: ${regNo}`, vinNo && `VIN: ${vinNo}`, engNo && `Eng: ${engNo}`].filter(Boolean).join('  •  ');

        const tabs = [
            claim && { id: 'overview', label: 'Claim Overview' }
        ].filter(Boolean);

        detailState.tab = 'overview';
        tabsEl.innerHTML = tabs.map(t => `<button type="button" class="nc-tab active" data-dtab="${t.id}">${esc(t.label)}</button>`).join('');

        const partCols = [
            { label: 'Part No', keys: ['partNo', 'itemCd', 'causalPartNo'] },
            { label: 'Description', keys: ['partDesc', 'partNm', 'partName', 'partDsctn', 'itemNm', 'itemDesc', 'desc'] },
            { label: 'Qty', keys: ['partQty', 'qty', 'itemQty', 'useQty'] },
            { label: 'Amount', keys: ['partAmt', 'itemAmt', 'totAmt', 'amt', 'partPrice'], fmt: fmtAmt }
        ];
        const laborCols = [
            { label: 'Labor Code', keys: ['labrCd', 'labrCode', 'opCode', 'opCd', 'lbrCd', 'lbrCode'] },
            { label: 'Description', keys: ['labrDesc', 'labrNm', 'labrName', 'labrDsctn', 'opDesc', 'opNm', 'lbrDesc', 'lbrNm', 'lbrName', 'desc'] },
            { label: 'Qty / Hrs', keys: ['labrQty', 'qty', 'opQty', 'labrHr', 'frt'] },
            { label: 'Amount', keys: ['labrAmt', 'opAmt', 'lbrAmt', 'totAmt', 'amt'], fmt: fmtAmt }
        ];

        const active = detailState.tab;
        if (active === 'overview' && claim) {
            const ci = claim.clmInfo || claim.summary || {};
            const vb = veh && veh.vehicle;
            const vi = (vb && vb.vehicleInfo) || {};
            const ext = (vb && vb.extInfo) || {};
            const tma = (vb && vb.tmaInfo) || {};
            const sot = (vb && vb.sotInfo) || {};
            const has = (vb && vb.hasInfo) || {};
            const amc = (vb && vb.amcInfo) || {};
            const rsa = (vb && vb.rsaInfo) || {};
            const ws = computeWarrantySummary(vb, ci.milg);
            const totalAmt = ci.totalAmt || ((Number(ci.partAmt) || 0) + (Number(ci.labrAmt) || 0) + (Number(ci.subltAmt) || 0));

            // Find Causal Part description from claimParts list if available
            const causalPartRow = (claim.claimParts || []).find(p => String(pick(p, ['partNo', 'itemCd'], '')).trim().toUpperCase() === String(ci.causePartNo || '').trim().toUpperCase());
            const causalDesc = causalPartRow ? pick(causalPartRow, ['partDesc', 'partNm', 'partName', 'partDsctn', 'itemNm', 'desc'], '') : '';
            const causalDisp = ci.causePartNo
                ? `${ci.causePartNo}${causalDesc ? ' — ' + causalDesc : ''} (Qty: ${ci.causePartQty || 1})`
                : '-';

            bodyEl.innerHTML = `
                <div class="nc-overview-summary">
                    <div class="nc-overview-summary-item">
                        <span class="nc-overview-summary-label">Claim Status</span>
                        <span class="nc-pill ${statTone(ci.clmStat)}">${esc(statLabel(ci.clmStat))}</span>
                    </div>
                    <div class="nc-overview-summary-item">
                        <span class="nc-overview-summary-label">Claim Type</span>
                        <span class="nc-claim-type">${esc(typeLabel(ci.clmType))}</span>
                    </div>
                    <div class="nc-overview-summary-item">
                        <span class="nc-overview-summary-label">Warranty Status</span>
                        <span class="nc-pill ${ws.tone}">${esc(ws.label)}</span>
                    </div>
                </div>
                <details class="nc-sec-card" open>
                    <summary class="nc-sec-h"><span>Claim &amp; Vehicle Form Details</span></summary>
                    <div class="nc-sec-body">
                        <div class="nc-kv-grid nc-claim-kv-grid">
                            ${kv('Claim No', claim.clmNo ? `<button type="button" id="ncInlineOpenPortalClaim" style="background:none;border:0;padding:0;color:var(--primary,#1a73e8);font:inherit;font-weight:800;text-decoration:underline;cursor:pointer;">${esc(claim.clmNo)}</button>` : '-', true)}
                            ${kv('Claim Date', fmtDate(ci.clmDate))}
                            ${kv('Customer Name', custNm)}
                            ${kv('Reg No', regNo)}
                            ${kv('VIN', claim.vinNo)}
                            ${kv('Engine No', engNo)}
                            ${kv('Model / Variant / Fuel', [vi.modelName || ci.modelCode, ci.vrntCode, fuelTypeLabel(ci.fuelType)].filter(Boolean).join(' / '))}
                            ${kv('Sale / Prod Date', `${fmtDate(ci.saleDate || vi.saleDate)} / ${fmtDate(ci.prodDate)}`)}
                            ${kv('Mileage', fmtKm(ci.milg))}
                            ${kv('RO No', claim.roNo ? `<button type="button" id="ncInlineOpenPortalRo" style="background:none;border:0;padding:0;color:var(--primary,#1a73e8);font:inherit;font-weight:800;text-decoration:underline;cursor:pointer;">${esc(claim.roNo)}</button>` : '-', true)}
                            ${kv('RO Open / Close', `${fmtDate(ci.roDate)} / ${fmtDate(ci.roClseDate)}`)}
                            ${kv('Previous RO / Date / KM', ci.prvsRoNo ? `${ci.prvsRoNo} | ${fmtDate(ci.prvRoDt)} | ${fmtKm(ci.prvRoMilg)}` : '-')}
                            ${kv('Sub Claim Type', ci.subClaimName)}
                            ${kv('Causal Part', causalDisp)}
                            ${kv('Main Labor Code', ci.mainLabrCode ? `${ci.mainLabrCode} (Qty: ${ci.mainLabrQty || 1})` : '-')}
                            ${kv('Nature', [ci.ntrCode, ci.ntrCodeName].filter(Boolean).join(' - '))}
                            ${kv('Cause', [ci.causeCode, ci.causeCodeName].filter(Boolean).join(' - '))}
                            ${kv('DTC Codes', [ci.dtcCode1, ci.dtcCode2, ci.dtcCode3].filter(Boolean).join(', '))}
                            ${kv('Invoice No / Date / Status', [ci.invcNo, ci.invcDate ? fmtDate(ci.invcDate) : '', invcStatLabel(ci.invcStatus)].filter(Boolean).join(' / '))}
                            ${kv('PWA / Batch', [ci.pwaAprvlNo, ci.batchNo].filter(Boolean).join(' / '))}
                            ${kv('IRN No', ci.irnNo)}
                            ${kv('Vendor / Sublet / DCRR', [ci.vndrNo, ci.subltCode, ci.dcrrNo].filter(Boolean).join(' / '))}
                            ${kv('Used Car', ci.usedFlag === 'Y' ? 'Yes' : 'No')}
                            ${ci.fileName ? kv('Attachment', ci.fileName) : ''}
                        </div>
                    </div>
                </details>
                ${(ci.prblmRmrks || ci.custComplaints || ci.techDiagnosis || ci.repairDescription || ci.rejectRemarks) ? `
                <details class="nc-sec-card" data-nc-section="remarks"${detailState.expandedSections.remarks ? ' open' : ''}>
                    <summary class="nc-sec-h"><span>Remarks &amp; Diagnosis</span></summary>
                    <div class="nc-sec-body">
                        ${ci.prblmRmrks ? `<div style="font-size:0.7rem;font-weight:700;color:var(--text-muted,#64748b);">Problem Description</div><div class="nc-note-box">${esc(ci.prblmRmrks)}</div>` : ''}
                        ${ci.custComplaints ? `<div style="font-size:0.7rem;font-weight:700;color:var(--text-muted,#64748b);">Customer Complaints</div><div class="nc-note-box">${esc(ci.custComplaints)}</div>` : ''}
                        ${ci.techDiagnosis ? `<div style="font-size:0.7rem;font-weight:700;color:var(--text-muted,#64748b);">Technical Diagnosis</div><div class="nc-note-box">${esc(ci.techDiagnosis)}</div>` : ''}
                        ${ci.repairDescription ? `<div style="font-size:0.7rem;font-weight:700;color:var(--text-muted,#64748b);">Repair Description</div><div class="nc-note-box">${esc(ci.repairDescription)}</div>` : ''}
                        ${ci.rejectRemarks ? `<div style="font-size:0.7rem;font-weight:700;color:#b91c1c;">Rejection Remarks</div><div class="nc-note-box" style="border-color:rgba(239,68,68,.35);">${esc(ci.rejectRemarks)}</div>` : ''}
                    </div>
                </details>` : ''}
                <details class="nc-sec-card" open>
                    <summary class="nc-sec-h"><span>Amounts</span></summary>
                    <div class="nc-sec-body">
                        <div class="nc-amt-strip">
                            <div class="nc-amt-box"><div class="ak">Parts</div><div class="av">${fmtAmt(ci.partAmt)}</div></div>
                            <div class="nc-amt-box"><div class="ak">Labor</div><div class="av">${fmtAmt(ci.labrAmt)}</div></div>
                            <div class="nc-amt-box"><div class="ak">Sublet</div><div class="av">${fmtAmt(ci.subltAmt)}</div></div>
                            <div class="nc-amt-box"><div class="ak">Total Tax</div><div class="av">${fmtAmt(ci.totalTax)}</div></div>
                            <div class="nc-amt-box grand"><div class="ak">Grand Total</div><div class="av">${fmtAmt(totalAmt)}</div></div>
                        </div>
                    </div>
                </details>
                <details class="nc-sec-card" data-nc-section="coverage"${detailState.expandedSections.coverage ? ' open' : ''}>
                    <summary class="nc-sec-h"><span>Warranty &amp; Coverage Summary</span></summary>
                    <div class="nc-sec-body">
                        <div class="nc-kv-grid nc-claim-kv-grid">
                            ${kv('Standard Warranty', ws.stdEnd ? `${fmtDate(vi.saleDate || ci.saleDate)} → ${fmtDate(ws.stdEnd)} (${ws.rule.years}Y)` : '-')}
                            ${kv('Extended Warranty (EW)', ext.extFnshDate ? `${fmtDate(ext.extStartDate)} → ${fmtDate(ext.extFnshDate)}${ext.extSchmDesc ? ' | ' + ext.extSchmDesc : ''}` : 'None')}
                            ${kv('TMA / SOT / Super', tma.tmaToDate ? `${fmtDate(tma.tmaFromDate)} → ${fmtDate(tma.tmaToDate)}${tma.tmaSchmDsctn ? ' | ' + tma.tmaSchmDsctn : ''}` : 'None')}
                            ${kv('SOT Body Care', sot.sotToDate ? `${fmtDate(sot.sotFromDate)} → ${fmtDate(sot.sotToDate)}${sot.sotSchmDsctn ? ' | ' + sot.sotSchmDsctn : ''}` : 'None')}
                            ${has.hasPolicyEndDate ? kv('Hyundai Assurance', `${fmtDate(has.hasPolicyStartDate)} → ${fmtDate(has.hasPolicyEndDate)}`) : ''}
                            ${amc.amcToDate ? kv('AMC', `${fmtDate(amc.amcFromDate)} → ${fmtDate(amc.amcToDate)}`) : ''}
                            ${rsa.rsaPolicyEndDate ? kv('RSA', `${fmtDate(rsa.rsaPolicyStartDate)} → ${fmtDate(rsa.rsaPolicyEndDate)}`) : ''}
                        </div>
                    </div>
                </details>
                <details class="nc-sec-card" open>
                    <summary class="nc-sec-h"><span>Claim Labor</span><span class="nc-pill info">${(claim.claimLabor || []).length}</span></summary>
                    <div class="nc-sec-body">${renderClaimItemsTable(claim.claimLabor, laborCols, 'Claim Labor')}</div>
                </details>
                <details class="nc-sec-card" open>
                    <summary class="nc-sec-h"><span>Claim Parts</span><span class="nc-pill info">${(claim.claimParts || []).length}</span></summary>
                    <div class="nc-sec-body">${renderClaimItemsTable(claim.claimParts, partCols, 'Claim Parts')}</div>
                </details>
                ${(claim.claimVersions || []).length ? `
                <details class="nc-sec-card" open>
                    <summary class="nc-sec-h"><span>Claim Version History</span></summary>
                    <div class="nc-sec-body">${renderMiniTable(claim.claimVersions, [
                        { label: 'Ver', keys: ['clmVer', 'ver'] },
                        { label: 'Status', keys: ['clmStat'], fmt: statLabel },
                        { label: 'Updated', keys: ['updatedDt', 'updtDtime'], fmt: fmtDate },
                        { label: 'By', keys: ['updatedBy', 'updtUsrId'] }
                    ])}</div>
                </details>` : ''}
            `;
            const renderedDetail = detailState;
            const inlineClaimBtn = bodyEl.querySelector('#ncInlineOpenPortalClaim');
            if (inlineClaimBtn) {
                inlineClaimBtn.addEventListener('click', () => {
                    const headerBtn = document.getElementById('ncDrawerOpenPortalClaim');
                    if (headerBtn) headerBtn.click();
                });
            }
            const inlineRoBtn = bodyEl.querySelector('#ncInlineOpenPortalRo');
            if (inlineRoBtn) {
                inlineRoBtn.addEventListener('click', () => {
                    const headerBtn = document.getElementById('ncDrawerOpenPortalRo');
                    if (headerBtn) headerBtn.click();
                });
            }
            bodyEl.querySelectorAll('details.nc-sec-card').forEach(section => {
                const summary = section.querySelector('summary');
                const content = section.querySelector('.nc-sec-body');
                if (!summary || !content) return;
                summary.setAttribute('aria-expanded', String(section.open));
                summary.addEventListener('click', event => {
                    event.preventDefault();
                    const expanded = summary.getAttribute('aria-expanded') !== 'true';
                    summary.setAttribute('aria-expanded', String(expanded));
                    if (detailState === renderedDetail && section.dataset.ncSection) {
                        renderedDetail.expandedSections[section.dataset.ncSection] = expanded;
                    }
                    animateDisclosure(content, expanded, () => { section.open = true; }, () => { section.open = false; });
                });
            });
        } else if (active === 'vehicle') {
            const vb = veh && veh.vehicle;
            const vi = (vb && vb.vehicleInfo) || {};
            const ext = (vb && vb.extInfo) || {};
            const tma = (vb && vb.tmaInfo) || {};
            const sot = (vb && vb.sotInfo) || {};
            const has = (vb && vb.hasInfo) || {};
            const amc = (vb && vb.amcInfo) || {};
            const rsa = (vb && vb.rsaInfo) || {};
            const ws = computeWarrantySummary(vb, claim && claim.clmInfo ? claim.clmInfo.milg : undefined);
            const relatedClaims = vinNo ? Object.values(store.claims).filter(c => c.vinNo === vinNo) : [];

            bodyEl.innerHTML = `
                <div class="nc-pill ${ws.tone}" style="align-self:flex-start;">${esc(ws.label)}</div>
                <div class="nc-sec-card">
                    <div class="nc-sec-h">Vehicle Management Details</div>
                    <div class="nc-kv-grid">
                        ${kv('Customer Name', custNm)}
                        ${kv('VIN', vinNo)}
                        ${kv('Registration No', regNo)}
                        ${kv('Engine No', engNo)}
                        ${kv('Model', vi.modelName || vi.modelCode)}
                        ${kv('Model Year', vi.modelYear)}
                        ${kv('Sale / Delivery Date', `${fmtDate(vi.saleDate)} / ${fmtDate(vi.dlvryDate)}`)}
                        ${kv('Last Mileage', fmtKm(vi.lastMilg))}
                        ${kv('Std Warranty Till', ws.stdEnd ? `${fmtDate(ws.stdEnd)} (${ws.rule.years}Y)` : '-')}
                        ${kv('Pre-Owned / Used Car', vi.usedCarYn === 'Y' ? 'Yes' : 'No')}
                        ${kv('Extended Warranty', ext.extFnshDate ? `${fmtDate(ext.extStartDate)} → ${fmtDate(ext.extFnshDate)}` : 'None')}
                        ${kv('EW Scheme', ext.extSchmDesc)}
                        ${kv('TMA / SOT', tma.tmaToDate ? `${fmtDate(tma.tmaFromDate)} → ${fmtDate(tma.tmaToDate)}` : 'None')}
                        ${kv('SOT Scheme', tma.tmaSchmDsctn)}
                        ${kv('SOT (Extra)', sot.sotToDate ? `${fmtDate(sot.sotFromDate)} → ${fmtDate(sot.sotToDate)} ${sot.sotSchmDsctn || ''}` : 'None')}
                        ${kv('Hyundai Assurance', has.hasPolicyEndDate ? `${fmtDate(has.hasPolicyStartDate)} → ${fmtDate(has.hasPolicyEndDate)}` : 'None')}
                        ${kv('AMC', amc.amcToDate ? `${fmtDate(amc.amcFromDate)} → ${fmtDate(amc.amcToDate)}` : 'None')}
                        ${kv('RSA', rsa.rsaPolicyEndDate ? `${fmtDate(rsa.rsaPolicyStartDate)} → ${fmtDate(rsa.rsaPolicyEndDate)}` : 'None')}
                    </div>
                </div>
                ${ws.pkgs.length ? `<div class="nc-sec-card"><div class="nc-sec-h">Packages Status</div><div style="display:flex;flex-wrap:wrap;gap:6px;">${ws.pkgs.map(p => `<span class="nc-pill ${p.active ? 'ok' : 'err'}">${esc(p.label)}: ${p.active ? 'Valid Till ' + p.toRaw : 'Expired ' + p.toRaw}</span>`).join('')}</div></div>` : ''}
                ${relatedClaims.length ? `<div class="nc-sec-card"><div class="nc-sec-h">Imported Claims for this VIN (${relatedClaims.length})</div><div style="display:flex;flex-wrap:wrap;gap:6px;">${relatedClaims.map(rc => `<button type="button" class="nc-btn sm" data-jump-claim="${esc(rc.clmNo)}">${esc(rc.clmNo)}</button>`).join('')}</div></div>` : ''}
            `;
            bodyEl.querySelectorAll('[data-jump-claim]').forEach(b => {
                b.onclick = () => openDetail('claim', b.dataset.jumpClaim, 'overview');
            });
        } else if (active === 'ro') {
            const ri = (ro && ro.roInfo) || {};
            const hist = (veh && veh.roHistory) || [];
            const selRoNo = detailState.selectedHistRo;
            const selRo = selRoNo ? store.ros[selRoNo] : null;
            const selInfo = (selRo && selRo.roInfo) || {};

            const histRows = hist.length
                ? `<div class="nc-table-wrap"><div class="nc-table-scroll" tabindex="0"><table class="nc-table" style="min-width:560px;"><thead><tr>
                    <th>RO No</th><th>Date</th><th>KM</th><th>Work Type</th><th>Dealer Code / Name</th><th>Advisor</th>
                </tr></thead><tbody>${hist.map(h => {
                    const hrNo = pick(h, ['roNo'], '');
                    const hrDlr = pick(h, ['dlrCd', 'dlrNo', 'roDlrCd', 'roDlrNo', 'svcDlrCd', 'dealerCd'], '');
                    return `<tr data-hist-ro="${esc(hrNo)}" data-hist-dlr="${esc(hrDlr)}" style="${selRoNo === hrNo ? 'background:rgba(42,181,165,.12);' : ''}">
                        <td><span class="nc-link">${esc(hrNo || '-')}</span></td>
                        <td>${esc(fmtDate(pick(h, ['roDate', 'procDate'], '')))}</td>
                        <td>${esc(fmtKm(pick(h, ['milg', 'roMilg', 'exitMilg'], '')))}</td>
                        <td>${esc(workTypeLabel(pick(h, ['workType', 'roType', 'svcType'], '')))}</td>
                        <td>${esc(formatDealer(h))}</td>
                        <td>${esc(pick(h, ['saEmpName', 'saNm'], '-'))}</td>
                    </tr>`;
                }).join('')}</tbody></table></div></div>
                <div class="nc-mini-cards">${hist.map(h => {
                    const hrNo = pick(h, ['roNo'], '');
                    const hrDlr = pick(h, ['dlrCd', 'dlrNo', 'roDlrCd', 'roDlrNo', 'svcDlrCd', 'dealerCd'], '');
                    return `<div class="nc-mini-card clickable" data-hist-ro="${esc(hrNo)}" data-hist-dlr="${esc(hrDlr)}" style="${selRoNo === hrNo ? 'border-color:var(--primary,#2ab5a5);background:rgba(42,181,165,.08);' : ''}">
                        <div class="nc-mini-row"><span class="nc-link">${esc(hrNo || '-')}</span><span class="nc-mini-v">${esc(fmtDate(pick(h, ['roDate', 'procDate'], '')))}</span></div>
                        <div class="nc-mini-row"><span class="nc-mini-k">KM</span><span class="nc-mini-v">${esc(fmtKm(pick(h, ['milg', 'roMilg', 'exitMilg'], '')))}</span></div>
                        <div class="nc-mini-row"><span class="nc-mini-k">Work Type</span><span class="nc-mini-v">${esc(workTypeLabel(pick(h, ['workType', 'roType', 'svcType'], '')))}</span></div>
                        <div class="nc-mini-row"><span class="nc-mini-k">Dealer</span><span class="nc-mini-v">${esc(formatDealer(h))}</span></div>
                        <div class="nc-mini-row"><span class="nc-mini-k">Advisor</span><span class="nc-mini-v">${esc(pick(h, ['saEmpName', 'saNm'], '-'))}</span></div>
                    </div>`;
                }).join('')}</div>`
                : '<div style="font-size:0.76rem;color:var(--text-muted,#64748b);">No RO history found.</div>';

            const selDetailHtml = selRoNo ? `
                <div class="nc-sec-card" style="border-color:rgba(42,181,165,.45);">
                    <div class="nc-sec-h"><span>Selected History RO: ${esc(selRoNo)}</span><button type="button" class="nc-btn sm" id="ncCloseHistRo">Close</button></div>
                    ${!selRo || !selRo.histDetailLoaded || !selRo.dmndWithVin ? '<div style="font-size:0.76rem;color:var(--text-muted,#64748b);">Fetching RO details, customer demands, parts &amp; labor from NDMS…</div>' : `
                        <div class="nc-kv-grid">
                            ${kv('RO No', selRoNo)}
                            ${kv('RO Date', fmtDate(selInfo.roDate || selInfo.procDate))}
                            ${kv('Customer', selInfo.carOwnerNm || selInfo.custNm || custNm)}
                            ${kv('Dealer', selRo.dlrNo || selInfo.dlrCd || selInfo.dlrNo || '-')}
                            ${kv('Advisor', selInfo.saEmpName)}
                            ${kv('Mileage', fmtKm(selInfo.milg || selInfo.exitMilg))}
                            ${kv('RO Status', roStatLabel(selInfo.roStat, selInfo.roStatNm))}
                        </div>
                        <div class="nc-sec-h" style="margin-top:6px;">Customer Demands (${(selRo.demands || []).length})</div>
                        ${renderMiniTable(selRo.demands, [
                            { label: 'Category', keys: ['dmndGrpCode', 'grpCd'] },
                            { label: 'Demand Code', keys: ['dmndCode', 'dmndCd', 'custReqCd', 'reqCd'] },
                            { label: 'Description', keys: ['dmndName', 'dmndNm', 'custReqCont', 'reqCont', 'dmndCont', 'desc'] },
                            { label: 'Remark', keys: ['remark', 'rmrks'] },
                            { label: 'Type', keys: ['dmndType'], fmt: dmndTypeLabel }
                        ])}
                        <div class="nc-sec-h" style="margin-top:6px;">Parts Issued on RO (${(selRo.roParts || []).length})</div>
                        ${renderMiniTable(selRo.roParts, partCols)}
                        <div class="nc-sec-h" style="margin-top:6px;">Labor on RO (${(selRo.roLabor || []).length})</div>
                        ${renderMiniTable(selRo.roLabor, laborCols)}
                    `}
                </div>` : '';

            bodyEl.innerHTML = `
                <div class="nc-sec-card">
                    <div class="nc-sec-h">Current Claim RO Info</div>
                    <div class="nc-kv-grid">
                        ${kv('RO No', (ro && ro.roNo) || ri.roNo)}
                        ${kv('RO Date', fmtDate(ri.roDate || ri.procDate))}
                        ${kv('Customer Name', custNm)}
                        ${kv('Reg No', regNo)}
                        ${kv('Advisor', ri.saEmpName)}
                        ${kv('FI / Tech', [ri.fiName, ri.fnlInsName].filter(Boolean).join(' / '))}
                        ${kv('Mileage / Prev', `${fmtKm(ri.milg || ri.exitMilg)} / ${fmtKm(ri.prvsMilg)}`)}
                        ${kv('RO Status', roStatLabel(ri.roStat, ri.roStatNm))}
                    </div>
                </div>
                <div class="nc-sec-card">
                    <div class="nc-sec-h"><span>Vehicle Service / RO History (click any RO for demands &amp; parts)</span><span class="nc-pill info">${hist.length}</span></div>
                    ${histRows}
                </div>
                ${selDetailHtml}
            `;

            bodyEl.querySelectorAll('[data-hist-ro]').forEach(tr => {
                tr.onclick = () => {
                    const hrNo = tr.dataset.histRo;
                    const hrDlr = tr.dataset.histDlr;
                    if (hrNo) fetchAndShowRoHistoryDetail(hrNo, hrDlr, vinNo);
                };
            });
            const cls = document.getElementById('ncCloseHistRo');
            if (cls) cls.onclick = () => { detailState.selectedHistRo = null; renderDetail(); };
        }
    }

    // ─── PUBLIC LIFECYCLE ─────────────────────────────────────────────────
    function init() {
        if (initialized) return;
        const host = document.getElementById('screen-ndms-claims');
        if (!host) return;
        initialized = true;
        injectStyles();
        buildShell();
        renderAll();
    }

    function applyDefaultFilterDates() {
        if (filterDateFrom || filterDateTo) return;
        const fmt = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const now = new Date();
        const fromDate = new Date(now);
        fromDate.setMonth(fromDate.getMonth() - 1);
        filterDateFrom = fmt(fromDate);
        filterDateTo = fmt(now);
        const fEl = document.getElementById('ncFilterDateFrom');
        const tEl = document.getElementById('ncFilterDateTo');
        if (fEl) fEl.value = filterDateFrom;
        if (tEl) tEl.value = filterDateTo;
    }

    async function open() {
        init();
        if (typeof window.showScreen === 'function') window.showScreen('screen-ndms-claims');
        else if (typeof showScreen === 'function') showScreen('screen-ndms-claims');
        try {
            await loadStore();
        } catch (err) {
            setStatusText('Local storage warning: ' + (err.message || err), true);
        }
        ncHasSearched = false;
        applyDefaultFilterDates();
        renderAll();
        pingBridge();
    }

    let _ensureLoadedPromise = null;
    async function ensureLoaded() {
        if (store && ((store.claims && Object.keys(store.claims).length) || (store.vehicles && Object.keys(store.vehicles).length))) {
            return true;
        }
        if (!_ensureLoadedPromise) {
            _ensureLoadedPromise = loadStore().then(() => true).catch(() => false);
        }
        return _ensureLoadedPromise;
    }

    function lookupRegNo({ claimNo, vinNo, roNo } = {}) {
        const clean = v => String(v || '').trim().toUpperCase();
        const cKey = clean(claimNo);
        const vKey = clean(vinNo);
        const rKey = clean(roNo);
        if (store && store.claims && cKey) {
            const c = store.claims[cKey];
            if (c) {
                const veh = (c.vinNo && store.vehicles && store.vehicles[clean(c.vinNo)]) || {};
                const ro = (c.roNo && store.ros && store.ros[clean(c.roNo)]) || {};
                const reg = c.regNo || veh.regNo || ro.regNo
                    || (c.detail && c.detail.claimInfo && c.detail.claimInfo.regNo)
                    || (c.summary && c.summary.regNo) || '';
                if (reg) return String(reg).trim().toUpperCase();
            }
        }
        if (store && store.vehicles && vKey && store.vehicles[vKey] && store.vehicles[vKey].regNo) {
            return String(store.vehicles[vKey].regNo).trim().toUpperCase();
        }
        if (store && store.ros && rKey && store.ros[rKey] && store.ros[rKey].regNo) {
            return String(store.ros[rKey].regNo).trim().toUpperCase();
        }
        return '';
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        name: 'NdmsClaimsModule',
        version: '6.13.12',
        handleBack,
        handleHistoryPop,
        init,
        open,
        pingBridge,
        pullFromCloud,
        pushToCloud,
        ensureLoaded,
        lookupRegNo
    };
}));
