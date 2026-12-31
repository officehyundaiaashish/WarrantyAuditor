/**
 * Warranty Auditor — Standalone Batch Decoder Screen Module
 * Reuses the exact decoding logic from modules/prdcal.html (with an inline fallback)
 * and the app's native card, button, animation, and custom-select-wrapper components.
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.BatchDecoderScreen = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const HISTORY_KEY = 'bd_recent_decodes_v1';
    const MAX_HISTORY = 8;
    const MONTH_NAMES = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
    ];
    const MONTH_ALPHA = {
        A: 0, B: 1, C: 2, D: 3, E: 4, F: 5,
        G: 6, H: 7, I: 8, J: 9, K: 10, L: 11
    };
    const DAY_ALPHA = {};
    for (let i = 0; i < 26; i++) DAY_ALPHA[String.fromCharCode(65 + i)] = i + 1;
    for (let i = 1; i <= 5; i++) DAY_ALPHA[String(i)] = 26 + i;

    const CATEGORIES = [
        { value: '2005', label: 'Main (A = 2005)' },
        { value: '2019', label: 'Cooling Coil (A = 2019)' }
    ];

    let initialized = false;
    let showRef = false;

    const styles = `
    #screen-batch-decoder.active {
        padding-top: 4px;
    }
    #screen-batch-decoder > .flex-between,
    #screen-batch-decoder > .bd-card {
        width: 100%;
        box-sizing: border-box;
    }
    #screen-batch-decoder .bd-card {
        width: 100%;
        flex: 1;
        min-height: 0;
        background: var(--surface, #ffffff);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 16px;
        padding: 20px 22px;
        box-shadow: var(--shadow, 0 4px 12px rgba(0, 0, 0, 0.06));
        display: flex;
        flex-direction: column;
        gap: 16px;
        overflow: visible;
        animation: slideFadeUp 0.22s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .bd-main-grid {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 18px;
        align-items: stretch;
        width: 100%;
    }
    .bd-col {
        display: flex;
        flex-direction: column;
        gap: 14px;
        min-width: 0;
    }
    .bd-header-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding-bottom: 12px;
        border-bottom: 1px solid var(--border, #e2e8f0);
    }
    .bd-title-group {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        min-width: 0;
    }
    .bd-title-group h4 {
        margin: 0;
        font-size: 0.98rem;
        font-weight: 800;
        color: var(--text-main, #0f172a);
    }
    .bd-badge {
        background: color-mix(in srgb, var(--primary, #2ab5a5) 14%, transparent);
        color: var(--primary, #2ab5a5);
        border: 1px solid color-mix(in srgb, var(--primary, #2ab5a5) 36%, transparent);
        font-size: 0.7rem;
        font-weight: 800;
        padding: 2px 9px;
        border-radius: 999px;
        white-space: nowrap;
    }
    .bd-btn-sm {
        padding: 6px 12px;
        font-size: 0.75rem;
        font-weight: 700;
        border-radius: 999px;
        border: 1px solid var(--border, #e2e8f0);
        background: var(--bg-base, #f8fafc);
        color: var(--text-main, #0f172a);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        white-space: nowrap;
        transition: all 0.16s ease;
    }
    .bd-btn-sm:hover:not(:disabled) {
        border-color: var(--primary, #2ab5a5);
        color: var(--primary, #2ab5a5);
    }
    .bd-btn-sm.active {
        background: color-mix(in srgb, var(--primary, #2ab5a5) 12%, transparent);
        border-color: var(--primary, #2ab5a5);
        color: var(--primary, #2ab5a5);
    }
    .bd-ref-box {
        display: none;
        background: var(--bg-base, #f8fafc);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px;
        padding: 11px 13px;
        font-size: 0.76rem;
        color: var(--text-main, #0f172a);
        line-height: 1.48;
        animation: uiPopIn 0.18s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .bd-ref-box.open {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 10px;
    }
    .bd-ref-item b {
        display: block;
        font-size: 0.68rem;
        text-transform: uppercase;
        letter-spacing: 0.4px;
        color: var(--primary, #2ab5a5);
        margin-bottom: 2px;
    }
    .bd-inputs-grid {
        display: grid;
        grid-template-columns: minmax(0, 1.2fr) minmax(0, 0.8fr);
        gap: 12px;
        align-items: end;
        width: 100%;
    }
    .bd-field {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;
    }
    .bd-field label {
        font-size: 0.75rem;
        font-weight: 700;
        color: var(--text-muted, #64748b);
        text-transform: uppercase;
        letter-spacing: 0.35px;
        margin: 0;
    }
    #screen-batch-decoder .bd-cat-dropdown {
        width: 100% !important;
        margin-bottom: 0 !important;
        position: relative;
        z-index: 30;
    }
    #screen-batch-decoder .bd-cat-dropdown .custom-select-trigger {
        width: 100%;
        height: 46px !important;
        min-height: 46px !important;
        margin: 0 !important;
        padding: 0 14px !important;
        border-radius: 12px !important;
        border: 1px solid var(--border, #cbd5e1) !important;
        background: var(--bg-base, #f8fafc) !important;
        color: var(--text-main, #0f172a) !important;
        font-size: 0.88rem !important;
        font-weight: 700;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        box-sizing: border-box;
        transition: border-color 0.16s ease, box-shadow 0.16s ease;
    }
    #screen-batch-decoder .bd-cat-dropdown.open .custom-select-trigger,
    #screen-batch-decoder .bd-cat-dropdown .custom-select-trigger:focus {
        border-color: var(--primary, #2ab5a5) !important;
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary, #2ab5a5) 16%, transparent);
    }
    #screen-batch-decoder .bd-cat-dropdown .custom-options {
        top: calc(100% + 5px) !important;
        left: 0 !important;
        right: 0 !important;
        width: 100% !important;
        z-index: 9999 !important;
    }
    #screen-batch-decoder .bd-code-input {
        width: 100%;
        height: 46px;
        padding: 0 14px;
        border-radius: 12px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--bg-base, #f8fafc);
        color: var(--text-main, #0f172a);
        font-size: 1.25rem;
        font-family: inherit;
        font-weight: 800;
        letter-spacing: 0.28em;
        text-transform: uppercase;
        text-align: center;
        box-sizing: border-box;
        outline: none;
        margin: 0;
        transition: border-color 0.16s ease, box-shadow 0.16s ease;
    }
    #screen-batch-decoder .bd-code-input:focus {
        border-color: var(--primary, #2ab5a5);
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary, #2ab5a5) 16%, transparent);
    }
    .bd-result-box {
        background: var(--bg-base, #f8fafc);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 14px;
        padding: 18px 16px;
        text-align: center;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        min-height: 92px;
        transition: background 0.2s ease, border-color 0.2s ease, transform 0.18s ease;
    }
    .bd-result-box.pop {
        animation: uiPopIn 0.18s cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .bd-result-box.valid {
        background: rgba(16, 185, 129, 0.08);
        border-color: rgba(16, 185, 129, 0.45);
    }
    .bd-result-box.invalid {
        background: rgba(239, 68, 68, 0.08);
        border-color: rgba(239, 68, 68, 0.45);
    }
    .bd-result-date {
        font-size: 1.85rem;
        font-weight: 800;
        color: var(--text-main, #0f172a);
        letter-spacing: 0.02em;
        line-height: 1.15;
    }
    .bd-result-box.valid .bd-result-date {
        color: #059669;
    }
    .bd-result-box.invalid .bd-result-date {
        color: var(--danger, #ef4444);
    }
    .bd-result-sub {
        font-size: 0.82rem;
        font-weight: 600;
        color: var(--text-muted, #64748b);
    }
    .bd-breakdown {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 10px;
    }
    .bd-chip {
        background: var(--bg-base, #f8fafc);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 12px;
        padding: 10px 8px;
        text-align: center;
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        transition: border-color 0.16s ease;
    }
    .bd-chip-role {
        font-size: 0.65rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.4px;
        color: var(--text-muted, #64748b);
    }
    .bd-chip-char {
        font-size: 1.12rem;
        font-weight: 800;
        color: var(--primary, #2ab5a5);
    }
    .bd-chip-val {
        font-size: 0.76rem;
        font-weight: 700;
        color: var(--text-main, #0f172a);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .bd-actions {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
    }
    #screen-batch-decoder .bd-actions .btn {
        width: 100% !important;
        margin: 0 !important;
        min-height: 40px;
        padding: 0 12px;
        font-size: 0.83rem;
        border-radius: 10px;
        justify-content: center;
    }
    .bd-history-section {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding-top: 10px;
        border-top: 1px solid var(--border, #e2e8f0);
    }
    .bd-history-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .bd-section-label {
        font-size: 0.7rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.45px;
        color: var(--text-muted, #64748b);
    }
    .bd-history-list {
        display: flex;
        flex-wrap: wrap;
        gap: 7px;
    }
    .bd-history-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 5px 11px;
        border-radius: 999px;
        border: 1px solid var(--border, #e2e8f0);
        background: var(--bg-base, #f8fafc);
        color: var(--text-main, #0f172a);
        font-size: 0.75rem;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.15s ease;
    }
    .bd-history-pill:hover {
        border-color: var(--primary, #2ab5a5);
        color: var(--primary, #2ab5a5);
        transform: translateY(-1px);
    }
    .bd-history-pill .bd-hp-date {
        color: var(--text-muted, #64748b);
        font-weight: 600;
    }
    .bd-empty-history {
        font-size: 0.76rem;
        color: var(--text-muted, #64748b);
    }
    @media (max-width: 760px) {
        #screen-batch-decoder .bd-card {
            padding: 14px;
            border-radius: 14px;
            gap: 12px;
        }
        .bd-main-grid {
            grid-template-columns: 1fr;
            gap: 12px;
        }
        .bd-inputs-grid {
            grid-template-columns: 1fr;
            gap: 10px;
        }
        .bd-ref-box.open {
            grid-template-columns: 1fr;
            gap: 8px;
        }
        .bd-result-date {
            font-size: 1.55rem;
        }
        .bd-breakdown {
            gap: 8px;
        }
        .bd-actions {
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 6px;
        }
        #screen-batch-decoder .bd-actions .btn {
            font-size: 0.78rem;
            padding: 0 8px;
        }
    }
    `;

    function injectStyles() {
        if (document.getElementById('bd-module-styles')) return;
        const el = document.createElement('style');
        el.id = 'bd-module-styles';
        el.textContent = styles;
        document.head.appendChild(el);
    }

    function escapeHtml(str) {
        return String(str === null || str === undefined ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function fallbackDecode(code, baseYear) {
        code = String(code || '').trim().toUpperCase();
        if (code.length < 3) return { error: 'Code too short' };
        const yCh = code[0], mCh = code[1], dCh = code[2];
        const yCode = yCh.charCodeAt(0);
        if (yCode < 65 || yCode > 90) return { error: `Invalid year '${yCh}'` };
        const year = baseYear + (yCode - 65);
        if (!(mCh in MONTH_ALPHA)) return { error: `Invalid month '${mCh}'` };
        const month = MONTH_ALPHA[mCh];
        if (!(dCh in DAY_ALPHA)) return { error: `Invalid day '${dCh}'` };
        const day = DAY_ALPHA[dCh];
        const dt = new Date(year, month, day);
        if (isNaN(dt.getTime()) || dt.getDate() !== day) return { error: 'Invalid date' };
        return { date: dt };
    }

    function fallbackValidate(prodDate, claimDate) {
        if (!prodDate || !claimDate) return null;
        const pTime = prodDate.getTime();
        const cTime = claimDate.getTime();
        if (pTime > cTime) {
            return { status: 'invalid', message: 'Part does not belong to vehicle (Post-dated).' };
        }
        const sixMonthsAgo = new Date(claimDate);
        sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
        if (pTime < sixMonthsAgo.getTime()) {
            return { status: 'invalid', message: 'Part too old than allowed range. Still part not related to vehicle.' };
        }
        return { status: 'valid', message: 'Part production date valid for vehicle.' };
    }

    function getDecoder() {
        try {
            const frame = document.getElementById('prdcal-iframe');
            const d = frame && frame.contentWindow && frame.contentWindow.BatchDecoder;
            if (d && typeof d.decode === 'function') return d;
        } catch (_) {}
        return { decode: fallbackDecode, validate: fallbackValidate };
    }

    function setCategoryValue(val) {
        const strVal = String(val || '2005');
        const item = CATEGORIES.find(c => c.value === strVal) || CATEGORIES[0];
        const input = document.getElementById('bd-category');
        const wrap = document.getElementById('bd-category-wrap');
        if (input) input.value = item.value;
        if (wrap) {
            const triggerText = wrap.querySelector('.trigger-text');
            if (triggerText) triggerText.textContent = item.label;
            wrap.querySelectorAll('.custom-option').forEach(opt => {
                opt.classList.toggle('selected', opt.getAttribute('data-value') === item.value);
            });
            wrap.classList.add('has-value');
        }
    }

    function loadHistory() {
        try {
            const raw = localStorage.getItem(HISTORY_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    function saveHistory(list) {
        try {
            localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY)));
        } catch (_) {}
    }

    function pushHistory(code, baseYear, dateStr) {
        const list = loadHistory().filter(item => !(item.code === code && Number(item.baseYear) === Number(baseYear)));
        list.unshift({ code, baseYear: Number(baseYear), dateStr, ts: Date.now() });
        saveHistory(list);
        renderHistory();
    }

    function renderHistory() {
        const listEl = document.getElementById('bd-history-list');
        const clearHistBtn = document.getElementById('bd-clear-history-btn');
        if (!listEl) return;
        const list = loadHistory();
        if (clearHistBtn) clearHistBtn.style.display = list.length > 0 ? 'inline-flex' : 'none';
        if (list.length === 0) {
            listEl.innerHTML = '<span class="bd-empty-history">Decoded codes appear here for quick lookup.</span>';
            return;
        }
        listEl.innerHTML = list.map(item => {
            const catShort = Number(item.baseYear) === 2019 ? 'CC' : 'Main';
            return `<button type="button" class="bd-history-pill" data-code="${escapeHtml(item.code)}" data-year="${escapeHtml(item.baseYear)}">
                <span>${escapeHtml(item.code)}</span>
                <span class="bd-hp-date">${escapeHtml(catShort)} · ${escapeHtml(item.dateStr)}</span>
            </button>`;
        }).join('');
        listEl.querySelectorAll('.bd-history-pill').forEach(btn => {
            btn.addEventListener('click', () => {
                setCategoryValue(btn.getAttribute('data-year') || '2005');
                const codeEl = document.getElementById('bd-code-input');
                if (codeEl) codeEl.value = btn.getAttribute('data-code') || '';
                updateDecode(false);
            });
        });
    }

    function updateBreakdown(code, baseYear, decoded) {
        const yCharEl = document.getElementById('bd-chip-y-char');
        const yValEl = document.getElementById('bd-chip-y-val');
        const mCharEl = document.getElementById('bd-chip-m-char');
        const mValEl = document.getElementById('bd-chip-m-val');
        const dCharEl = document.getElementById('bd-chip-d-char');
        const dValEl = document.getElementById('bd-chip-d-val');
        if (!yCharEl) return;

        const yCh = code[0] || '—';
        const mCh = code[1] || '—';
        const dCh = code[2] || '—';
        yCharEl.textContent = yCh;
        mCharEl.textContent = mCh;
        dCharEl.textContent = dCh;

        if (code.length >= 1 && yCh.charCodeAt(0) >= 65 && yCh.charCodeAt(0) <= 90) {
            yValEl.textContent = String(baseYear + (yCh.charCodeAt(0) - 65));
        } else {
            yValEl.textContent = code.length >= 1 ? 'Invalid' : 'A=' + baseYear;
        }
        if (code.length >= 2 && mCh in MONTH_ALPHA) {
            mValEl.textContent = MONTH_NAMES[MONTH_ALPHA[mCh]].slice(0, 3);
        } else {
            mValEl.textContent = code.length >= 2 ? 'Invalid' : 'A–L';
        }
        if (code.length >= 3 && dCh in DAY_ALPHA) {
            dValEl.textContent = String(DAY_ALPHA[dCh]).padStart(2, '0');
        } else {
            dValEl.textContent = code.length >= 3 ? 'Invalid' : 'A–Z, 1–5';
        }
        if (decoded && !decoded.error && decoded.date) {
            yValEl.textContent = String(decoded.date.getFullYear());
            mValEl.textContent = MONTH_NAMES[decoded.date.getMonth()];
            dValEl.textContent = String(decoded.date.getDate()).padStart(2, '0');
        }
    }

    function animateResultBox(resBox) {
        if (!resBox) return;
        resBox.classList.remove('pop');
        void resBox.offsetWidth;
        resBox.classList.add('pop');
    }

    function updateDecode(recordHistory) {
        const codeEl = document.getElementById('bd-code-input');
        const catEl = document.getElementById('bd-category');
        const resBox = document.getElementById('bd-result-box');
        const resDate = document.getElementById('bd-result-date');
        const resSub = document.getElementById('bd-result-sub');
        const copyBtn = document.getElementById('bd-copy-btn');
        if (!codeEl || !catEl || !resBox || !resDate || !resSub) return;

        const code = codeEl.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
        if (codeEl.value !== code) codeEl.value = code;
        const baseYear = parseInt(catEl.value, 10) || 2005;

        if (code.length < 3) {
            resBox.className = 'bd-result-box';
            resDate.textContent = '— — —';
            resSub.textContent = code.length === 0 ? 'Enter a 3-character batch code' : `Enter ${3 - code.length} more character(s)`;
            if (copyBtn) copyBtn.disabled = true;
            updateBreakdown(code, baseYear, null);
            return;
        }

        const decoder = getDecoder();
        const decoded = decoder.decode(code, baseYear);
        updateBreakdown(code, baseYear, decoded);

        if (decoded.error) {
            resBox.className = 'bd-result-box invalid';
            animateResultBox(resBox);
            resDate.textContent = 'Invalid Code';
            resSub.textContent = decoded.error;
            if (copyBtn) copyBtn.disabled = true;
            return;
        }

        const dt = decoded.date;
        const ds = dt.toLocaleDateString('en-GB').replace(/\//g, '-');
        const longStr = `${String(dt.getDate()).padStart(2, '0')} ${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}`;
        resBox.className = 'bd-result-box valid';
        animateResultBox(resBox);
        resDate.textContent = ds;
        resSub.textContent = longStr;
        if (copyBtn) copyBtn.disabled = false;

        if (recordHistory) {
            pushHistory(code, baseYear, ds);
        }
    }

    function renderScreenShell() {
        const container = document.getElementById('screen-batch-decoder');
        if (!container) return;

        container.innerHTML = `
            <div class="flex-between">
                <h3>Batch Decoder</h3>
                <button class="btn" style="width:auto;" onclick="showScreen('screen-menu')">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6" /></svg> Back
                </button>
            </div>

            <div class="bd-card">
                <div class="bd-header-row">
                    <div class="bd-title-group">
                        <h4>Part Batch Code Decoder</h4>
                        <span class="bd-badge">3-Char Format</span>
                    </div>
                    <button type="button" class="bd-btn-sm" id="bd-ref-toggle-btn" aria-expanded="false">Code Guide</button>
                </div>

                <div class="bd-ref-box" id="bd-ref-box">
                    <div class="bd-ref-item">
                        <b>1st Char · Year</b>
                        Main: A=2005, B=2006…<br>Cooling Coil: A=2019, B=2020…
                    </div>
                    <div class="bd-ref-item">
                        <b>2nd Char · Month</b>
                        A=Jan … L=Dec
                    </div>
                    <div class="bd-ref-item">
                        <b>3rd Char · Day</b>
                        A=01 … Z=26, 1=27 … 5=31
                    </div>
                </div>

                <div class="bd-main-grid">
                    <div class="bd-col">
                        <div class="bd-inputs-grid">
                            <div class="bd-field">
                                <label>Category</label>
                                <div class="custom-select-wrapper bd-cat-dropdown has-value" id="bd-category-wrap">
                                    <input type="hidden" id="bd-category" value="2005">
                                    <div class="custom-select-trigger" tabindex="0" title="Select category">
                                        <span class="trigger-text">Main (A = 2005)</span>
                                        <svg class="arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
                                    </div>
                                    <div class="custom-options">
                                        ${CATEGORIES.map((c, idx) => `<div class="custom-option${idx === 0 ? ' selected' : ''}" data-value="${escapeHtml(c.value)}"><span class="opt-text">${escapeHtml(c.label)}</span></div>`).join('')}
                                    </div>
                                </div>
                            </div>

                            <div class="bd-field">
                                <label for="bd-code-input">Batch Code</label>
                                <input type="text" id="bd-code-input" class="bd-code-input" placeholder="AFE" maxlength="3" autocomplete="off" autocapitalize="characters" spellcheck="false">
                            </div>
                        </div>

                        <div class="bd-actions">
                            <button type="button" class="btn primary" id="bd-decode-btn">Decode</button>
                            <button type="button" class="btn" id="bd-copy-btn" disabled>Copy Date</button>
                            <button type="button" class="btn" id="bd-clear-btn">Clear</button>
                        </div>
                    </div>

                    <div class="bd-col">
                        <div class="bd-result-box" id="bd-result-box">
                            <div class="bd-result-date" id="bd-result-date">— — —</div>
                            <div class="bd-result-sub" id="bd-result-sub">Enter a 3-character batch code</div>
                        </div>

                        <div class="bd-breakdown">
                            <div class="bd-chip">
                                <span class="bd-chip-role">Year</span>
                                <span class="bd-chip-char" id="bd-chip-y-char">—</span>
                                <span class="bd-chip-val" id="bd-chip-y-val">A=2005</span>
                            </div>
                            <div class="bd-chip">
                                <span class="bd-chip-role">Month</span>
                                <span class="bd-chip-char" id="bd-chip-m-char">—</span>
                                <span class="bd-chip-val" id="bd-chip-m-val">A–L</span>
                            </div>
                            <div class="bd-chip">
                                <span class="bd-chip-role">Day</span>
                                <span class="bd-chip-char" id="bd-chip-d-char">—</span>
                                <span class="bd-chip-val" id="bd-chip-d-val">A–Z, 1–5</span>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="bd-history-section">
                    <div class="bd-history-head">
                        <span class="bd-section-label">Recent Decodes</span>
                        <button type="button" class="bd-btn-sm" id="bd-clear-history-btn" style="display:none;padding:3px 10px;font-size:0.7rem;">Clear</button>
                    </div>
                    <div class="bd-history-list" id="bd-history-list"></div>
                </div>
            </div>
        `;

        bindEvents();
        renderHistory();
        updateDecode(false);
    }

    function bindEvents() {
        const codeEl = document.getElementById('bd-code-input');
        const catWrap = document.getElementById('bd-category-wrap');
        const decodeBtn = document.getElementById('bd-decode-btn');
        const copyBtn = document.getElementById('bd-copy-btn');
        const clearBtn = document.getElementById('bd-clear-btn');
        const refToggle = document.getElementById('bd-ref-toggle-btn');
        const refBox = document.getElementById('bd-ref-box');
        const clearHistBtn = document.getElementById('bd-clear-history-btn');

        if (catWrap) {
            catWrap.querySelectorAll('.custom-option').forEach(opt => {
                opt.addEventListener('click', () => {
                    const val = opt.getAttribute('data-value') || '2005';
                    setCategoryValue(val);
                    updateDecode(false);
                });
            });
        }
        if (codeEl) {
            codeEl.addEventListener('input', () => updateDecode(codeEl.value.trim().length === 3));
            codeEl.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    updateDecode(true);
                }
            });
        }
        if (decodeBtn) decodeBtn.addEventListener('click', () => updateDecode(true));
        if (copyBtn) {
            copyBtn.addEventListener('click', async () => {
                const resDate = document.getElementById('bd-result-date');
                const val = resDate ? resDate.textContent.trim() : '';
                if (!val || val === '— — —' || val === 'Invalid Code') return;
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        await navigator.clipboard.writeText(val);
                    }
                    if (typeof window.showToast === 'function') {
                        window.showToast(`Copied ${val}`, 'success', 2000);
                    }
                } catch (_) {}
            });
        }
        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                if (codeEl) codeEl.value = '';
                updateDecode(false);
                const isMobile = window.matchMedia && window.matchMedia('(max-width: 760px)').matches;
                if (codeEl && !isMobile) codeEl.focus();
            });
        }
        if (refToggle && refBox) {
            refToggle.addEventListener('click', () => {
                showRef = !showRef;
                refBox.classList.toggle('open', showRef);
                refToggle.classList.toggle('active', showRef);
                refToggle.setAttribute('aria-expanded', showRef ? 'true' : 'false');
            });
        }
        if (clearHistBtn) {
            clearHistBtn.addEventListener('click', () => {
                const count = loadHistory().length;
                if (count === 0) return;
                const doClear = () => {
                    saveHistory([]);
                    renderHistory();
                    if (typeof window.showToast === 'function') {
                        window.showToast('Recent decode history cleared.', 'success', 2000);
                    }
                };
                if (typeof window.showAppConfirm === 'function') {
                    window.showAppConfirm(`Clear ${count} recent decode${count === 1 ? '' : 's'} from history?`, doClear);
                } else if (confirm(`Clear ${count} recent decode${count === 1 ? '' : 's'} from history?`)) {
                    doClear();
                }
            });
        }
    }

    function init() {
        if (initialized) return;
        initialized = true;
        injectStyles();
        renderScreenShell();
    }

    function open() {
        init();
        if (typeof window.showScreen === 'function') {
            window.showScreen('screen-batch-decoder');
        }
        const codeEl = document.getElementById('bd-code-input');
        const isMobile = window.matchMedia && window.matchMedia('(max-width: 760px)').matches;
        if (codeEl && !isMobile) setTimeout(() => { try { codeEl.focus(); } catch (_) {} }, 120);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        name: 'BatchDecoderScreen',
        version: '1.0.1',
        init,
        open,
        decode: fallbackDecode,
        validate: fallbackValidate
    };
}));
