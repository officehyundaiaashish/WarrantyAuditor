/** Integrates Audit-it's shared three-mode input controls and portal transitions. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./ndms_portal_search.js'));
    else root.NdmsPortalUI = factory(root.NdmsPortalSearch);
}(typeof self !== 'undefined' ? self : this, function (Search) {
    'use strict';

    const PORTAL = '#screen-ndms-portal, #npDrawerBg, #npModalBg';
    const modes = { text: 'Keyboard', numeric: 'Keypad', floating: 'Custom Keypad' };
    const nextMode = { text: 'floating', floating: 'numeric', numeric: 'text' };
    const transitions = new WeakMap();
    let initialized = false;
    let positionQueued = false;
    let popup = null;
    let popupSeq = 0;
    let inputSeq = 0;

    const CSS = `
    .np-kb-wrap { display:flex; align-items:stretch; gap:4px; width:100%; min-width:0; flex:1 1 auto; }
    .np-kb-wrap > :is(input,textarea) { min-width:0; flex:1 1 0; width:0 !important; margin-bottom:0 !important; }
    .np-kb-btn, .np-date-button, .np-clear-input { flex:0 0 32px; width:32px; min-width:0; border-radius:8px; display:inline-flex;
        align-items:center; justify-content:center; border:1px solid var(--border); background:var(--surface);
        color:var(--text-muted); padding:0; cursor:pointer; transition:background .18s, border-color .18s, color .18s; }
    .np-kb-btn:hover, .np-date-button:hover { color:var(--accent,var(--primary,#2ab5a5)); border-color:var(--accent,var(--primary,#2ab5a5)); }
    .np-kb-btn svg, .np-date-button svg { flex-shrink:0; width:14px; height:14px; }
    .np-date-button[aria-expanded="true"], .np-kb-btn:focus-visible { border-color:var(--accent,var(--primary,#2ab5a5)); color:var(--accent,var(--primary,#2ab5a5)); }
    .np-clear-input { flex-basis:26px; width:26px; font-size:17px; }
    .np-clear-input[hidden], .np-native-select[hidden] { display:none !important; }
    .np-kb-wrap > input[type="search"]::-webkit-search-cancel-button { display:none; }
    .np-select-trigger {
        width:100%; min-width:0; display:flex; align-items:center; justify-content:space-between; gap:8px;
        border:1px solid var(--border,#cbd5e1); border-radius:10px; background:var(--bg-base,#f8fafc);
        color:var(--text-main,#0f172a); padding:9px 11px; font:inherit; font-size:.78rem; text-align:left; cursor:pointer;
        transition:border-color .18s, background .18s, box-shadow .18s;
    }
    .np-select-trigger > span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .np-select-trigger::after { content:''; width:7px; height:7px; flex:0 0 7px; border-right:2px solid currentColor;
        border-bottom:2px solid currentColor; transform:rotate(45deg); transition:transform .2s; margin-right:3px; }
    .np-select-trigger[aria-expanded="true"] { border-color:var(--accent,var(--primary,#2ab5a5)); box-shadow:0 0 0 2px color-mix(in srgb,var(--accent,#2ab5a5) 18%,transparent); }
    .np-select-trigger[aria-expanded="true"]::after { transform:rotate(225deg); }
    .np-select-trigger:disabled { opacity:.55; cursor:default; }
    .np-control-popup {
        position:fixed; z-index:10070; max-width:calc(100vw - 16px); box-sizing:border-box;
        overflow:auto; overscroll-behavior:contain; padding:6px; border:1px solid var(--border,#cbd5e1);
        border-radius:14px; background:var(--surface,#fff); color:var(--text-main,#0f172a);
        box-shadow:0 12px 32px rgba(0,0,0,.22); animation:npControlIn .16s ease-out;
    }
    @keyframes npControlIn { from {opacity:0; transform:translateY(-4px) scale(.98)} to {opacity:1; transform:none} }
    .np-picker-option { width:100%; min-width:0; display:flex; align-items:center; gap:8px; text-align:left;
        border:0; border-radius:8px; background:transparent; padding:10px; color:inherit; font:inherit; font-size:.79rem; cursor:pointer; }
    .np-picker-option[aria-selected="true"] { color:var(--accent,#0f766e); background:color-mix(in srgb,var(--accent,#2ab5a5) 14%,transparent); font-weight:800; }
    .np-picker-option[aria-selected="true"]::after { content:'✓'; margin-left:auto; }
    .np-picker-option:hover,.np-picker-option:focus-visible,.np-calendar-btn:hover,.np-calendar-btn:focus-visible { background:var(--bg-base,#f1f5f9); outline:2px solid var(--accent,#2ab5a5); outline-offset:-2px; }
    .np-calendar-toolbar { display:grid; grid-template-columns:32px 1fr 32px; align-items:center; gap:4px; margin-bottom:5px; }
    .np-calendar-btn { min-width:0; border:0; border-radius:8px; padding:7px 3px; background:transparent; color:inherit; font:inherit; font-size:.77rem; font-weight:650; cursor:pointer; }
    .np-calendar-btn:disabled { opacity:.3; cursor:default; }
    .np-calendar-grid { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:2px; }
    .np-calendar-grid.np-calendar-wide { grid-template-columns:repeat(3,minmax(0,1fr)); }
    .np-calendar-weekday { text-align:center; font-size:.65rem; color:var(--text-muted,#64748b); padding:4px 0; }
    .np-calendar-day { aspect-ratio:1; padding:0; font-variant-numeric:tabular-nums; }
    .np-calendar-day[aria-current="date"] { box-shadow:inset 0 0 0 1px var(--accent,#2ab5a5); }
    .np-calendar-btn[aria-pressed="true"] { background:var(--accent,#2ab5a5); color:#fff; }
    .np-calendar-footer { display:flex; justify-content:space-between; gap:6px; border-top:1px solid var(--border,#e2e8f0); margin-top:7px; padding-top:5px; }
    .np-calendar-footer button { flex:1; }
    :is(#screen-ndms-portal,#npDrawerBg,#npModalBg) input[type="checkbox"] { appearance:none; -webkit-appearance:none;
        width:18px !important; height:18px !important; margin:0; border:1.5px solid var(--border,#94a3b8); border-radius:5px;
        display:inline-grid; place-content:center; background:var(--surface,#fff); flex-shrink:0; transition:background .16s,border-color .16s; cursor:pointer; }
    :is(#screen-ndms-portal,#npDrawerBg,#npModalBg) input[type="checkbox"]::before { content:''; width:8px; height:4px;
        border-left:2px solid #fff; border-bottom:2px solid #fff; transform:rotate(-45deg) scale(0); transition:transform .16s; }
    :is(#screen-ndms-portal,#npDrawerBg,#npModalBg) input[type="checkbox"]:checked { background:var(--accent,#2ab5a5); border-color:var(--accent,#2ab5a5); }
    :is(#screen-ndms-portal,#npDrawerBg,#npModalBg) input[type="checkbox"]:checked::before { transform:rotate(-45deg) scale(1); }
    @media (pointer:coarse) { .np-picker-option,.np-select-trigger,.np-calendar-btn { min-height:40px; } .np-calendar-day { min-height:0; } }
    html[data-compact="3"] .np-select-trigger, html[data-compact="4"] .np-select-trigger { padding:6px 8px; font-size:.73rem; }
    @media (max-height:350px) { body:has(#screen-ndms-portal.active) #floating-numpad { max-height:calc(100dvh - 16px); overflow-y:auto; } }
    .np-filter-toggle::after, .np-sec-head::after { content:''; display:block; width:7px; height:7px; flex:0 0 7px;
        border-right:2px solid currentColor; border-bottom:2px solid currentColor; color:var(--text-muted);
        transform:rotate(-45deg); transition:transform .24s cubic-bezier(.22,.8,.22,1), color .2s; margin-inline:5px; }
    details[open]:not(.np-collapsing) > :is(.np-filter-toggle,.np-sec-head)::after {
        transform:rotate(45deg); color:var(--accent,var(--primary,#2ab5a5)); }
    .np-filter-toggle > span:first-child, .np-sec-head > span:first-child { flex:1; min-width:0; overflow-wrap:anywhere; }
    .np-filter-toggle, .np-sec-head { transition:background .2s, color .2s; }
    .np-filter-toggle:hover, .np-sec-head:hover { color:var(--accent,var(--primary,#2ab5a5)); }
    body:has(#screen-ndms-portal.active) #floating-numpad .np-opacity summary::after { transition:transform .22s ease; }
    .np-wrap { animation:npPortalEnter .25s cubic-bezier(.22,.8,.22,1) both; }
    #npResultsMount > *, .np-subpanel.active, .np-d-body > *, .np-modal-body > * { animation:npPortalEnter .22s ease-out both; }
    @keyframes npPortalEnter { from { opacity:0; transform:translateY(5px); } to { opacity:1; transform:translateY(0); } }
    :is(#screen-ndms-portal,#npDrawerBg,#npModalBg) :is(.np-nav-btn,.np-mode-btn,.np-icon-btn,.np-act-btn,.np-subtab,.np-link-chip,.np-d-close,.np-mcard[data-row-idx]) {
        transition:background .18s ease,color .18s ease,border-color .18s ease,box-shadow .18s ease,opacity .18s ease; }
    :is(.np-card,.np-topbar,.np-nav,.np-sec,.np-kv,.np-mcard) { transition:background-color .2s,border-color .2s,box-shadow .2s; }
    .np-drawer-bg { transition:opacity .2s ease,visibility 0s linear .24s; }
    .np-drawer-bg.open { transition-delay:0s; }
    .np-modal-bg { display:flex; visibility:hidden; opacity:0; pointer-events:none;
        transition:opacity .2s ease,visibility 0s linear .22s; }
    .np-modal-bg.open { visibility:visible; opacity:1; pointer-events:auto; transition-delay:0s; }
    .np-modal { transform:translateY(8px) scale(.99); transition:transform .22s cubic-bezier(.22,.8,.22,1); }
    .np-modal-bg.open .np-modal { transform:none; }
    @media (pointer:coarse) { .np-kb-btn,.np-date-button { flex-basis:36px; width:36px; min-height:40px; } }
    @media (max-width:540px) { .np-field:has([data-portal-date]) { grid-column:1/-1; } }
    @media (prefers-reduced-motion:reduce) {
        :is(#screen-ndms-portal,#npDrawerBg,#npModalBg) * { animation:none !important; transition:none !important; }
        .np-drawer-bg,.np-modal-bg { transition:none; }
    }
    `;

    function activeInput() {
        if (typeof _npTargetId === 'undefined' || !_npTargetId) return null;
        const input = document.getElementById(_npTargetId);
        return input?.closest(PORTAL) ? input : null;
    }

    function closeKeypad(container) {
        const input = activeInput();
        if (!input || (container && !container.contains(input))) return false;
        window.closeFloatingNumpad?.(true);
        return true;
    }

    function describeMode(input, button) {
        const mode = input.dataset.kbMode || 'text';
        const label = `${modes[mode]} — switch to ${modes[nextMode[mode]]}`;
        button.title = label;
        button.setAttribute('aria-label', label);
    }

    // Apply the same anti-payment/password-manager shield as Audit-it before focus.
    // Keep IDs and data-f attributes intact so keypad, filters and save actions still work.
    function protectInput(input) {
        const original = input.dataset.portalOriginalType || input.type;
        if (!['text','search','number','tel','email','url','password','date','textarea'].includes(original)) return;
        input.dataset.portalOriginalType = original;
        if (original === 'password') {
            input.style.webkitTextSecurity = 'disc';
            input.style.textSecurity = 'disc';
        }
        if (input.tagName === 'INPUT' && input.type !== 'search') {
            const value = input.value;
            input.type = 'search';
            input.value = value;
        }
        for (const [key, value] of Object.entries({
            autocomplete:'off', autocorrect:'off', autocapitalize:'off', spellcheck:'false',
            'aria-autocomplete':'none', 'data-lpignore':'true', 'data-1p-ignore':'true',
            'data-bwignore':'true', 'data-form-type':'other'
        })) input.setAttribute(key, value);
        if (!input.dataset.nfBound) {
            input.dataset.nfBound = '1';
            input.name = 'wa_np_q_' + (++inputSeq);
        }
    }

    function makeButton(cls, text, label) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = cls;
        button.textContent = text;
        if (label) button.setAttribute('aria-label', label);
        return button;
    }

    function closePopup(container, restoreFocus = false) {
        if (!popup || (container && !container.contains(popup.anchor))) return false;
        const { anchor, panel } = popup;
        popup = null;
        anchor.setAttribute('aria-expanded', 'false');
        anchor.removeAttribute('aria-controls');
        panel.remove();
        if (restoreFocus && anchor.isConnected) anchor.focus({ preventScroll:true });
        return true;
    }

    function positionPopup() {
        if (!popup) return;
        const { anchor, panel, kind } = popup;
        const r = anchor.getBoundingClientRect();
        if (!anchor.isConnected || !anchor.getClientRects().length || anchor.closest('[inert]') || r.bottom < 0 || r.top > innerHeight) {
            closePopup();
            return;
        }
        const viewport = window.visualViewport;
        const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
        const width = viewport?.width || innerWidth, height = viewport?.height || innerHeight;
        const panelWidth = Math.min(width - 16, kind === 'calendar' ? 320 : Math.max(r.width, 192));
        const below = top + height - r.bottom - 10, above = r.top - top - 10;
        const desired = Math.min(kind === 'calendar' ? 390 : 290, Math.max(0, Math.max(above, below)), height - 16);
        panel.style.width = panelWidth + 'px';
        panel.style.maxHeight = Math.max(32, desired) + 'px';
        panel.style.left = Math.max(left + 8, Math.min(r.left, left + width - panelWidth - 8)) + 'px';
        const measured = panel.getBoundingClientRect().height;
        const y = below >= measured || below >= above ? r.bottom + 5 : r.top - measured - 5;
        panel.style.top = Math.max(top + 5, Math.min(y, top + height - measured - 5)) + 'px';
    }

    function openPopup(anchor, kind, label) {
        if (popup?.anchor === anchor) { closePopup(null, true); return null; }
        closePopup();
        closeKeypad();
        const panel = document.createElement('div');
        panel.className = 'np-control-popup';
        panel.id = 'np-control-popup-' + (++popupSeq);
        panel.setAttribute('role', kind === 'select' ? 'listbox' : 'dialog');
        panel.setAttribute('aria-label', label);
        const root = anchor.closest(PORTAL);
        if (!root) return null;
        root.appendChild(panel);
        popup = { anchor, panel, kind };
        anchor.setAttribute('aria-expanded', 'true');
        anchor.setAttribute('aria-controls', panel.id);
        panel.addEventListener('keydown', e => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePopup(null, true); }
            else if (e.key === 'Tab' && kind === 'select') { closePopup(null, true); }
        });
        return panel;
    }

    function mountSelect(select) {
        if (select.dataset.portalSelect || select.multiple) return;
        select.dataset.portalSelect = 'true';
        const label = select.labels?.[0];
        const name = label?.textContent?.trim() || 'Choose option';
        const trigger = makeButton('np-select-trigger', '', name);
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        const value = document.createElement('span');
        trigger.appendChild(value);
        const sync = () => {
            value.textContent = select.selectedOptions[0]?.textContent || 'Select';
            trigger.disabled = select.disabled;
            trigger.setAttribute('aria-label', name + ': ' + value.textContent);
        };
        select.classList.add('np-native-select');
        select.hidden = true;
        select.after(trigger);
        sync();
        select.addEventListener('change', sync);
        if (label) label.addEventListener('click', e => { e.preventDefault(); trigger.click(); });
        function show() {
            const panel = openPopup(trigger, 'select', name);
            if (!panel) return;
            const buttons = Array.from(select.options).map((option, index) => {
                const button = makeButton('np-picker-option', option.textContent);
                button.setAttribute('role', 'option');
                button.setAttribute('aria-selected', String(index === select.selectedIndex));
                button.disabled = option.disabled || option.parentElement?.disabled || false;
                button.addEventListener('click', () => {
                    select.selectedIndex = index;
                    sync();
                    select.dispatchEvent(new Event('input', { bubbles:true }));
                    select.dispatchEvent(new Event('change', { bubbles:true }));
                    closePopup(null, true);
                });
                panel.appendChild(button);
                return button;
            });
            panel.addEventListener('keydown', e => {
                if (!['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return;
                e.preventDefault();
                const enabled = buttons.filter(b => !b.disabled);
                const current = enabled.indexOf(document.activeElement);
                const index = e.key === 'Home' ? 0 : e.key === 'End' ? enabled.length - 1 :
                    Math.max(0, Math.min(enabled.length - 1, current + (e.key === 'ArrowDown' ? 1 : -1)));
                enabled[index]?.focus();
            });
            positionPopup();
            (buttons[select.selectedIndex] || buttons.find(b => !b.disabled))?.focus({ preventScroll:true });
            const selected = buttons[select.selectedIndex];
            if (selected) panel.scrollTop = Math.max(0, selected.offsetTop - panel.clientHeight / 2);
        }
        trigger.addEventListener('click', show);
        trigger.addEventListener('keydown', e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show(); }
        });
    }

    const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    function dateString(year, month, day) {
        return String(year).padStart(4,'0') + '-' + String(month + 1).padStart(2,'0') + '-' + String(day).padStart(2,'0');
    }
    function monthInfo(year, month) {
        const d = new Date(0);
        d.setUTCFullYear(year, month, 1);
        const first = d.getUTCDay();
        d.setUTCFullYear(year, month + 1, 0);
        return { first, days:d.getUTCDate() };
    }
    function addDatePicker(input, wrap) {
        input.dataset.portalDate = 'true';
        input.placeholder = 'YYYY-MM-DD';
        input.maxLength = 10;
        const button = makeButton('np-date-button', '', 'Choose date');
        button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/></svg>';
        button.setAttribute('aria-haspopup','dialog');
        button.setAttribute('aria-expanded','false');
        const choose = value => {
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles:true }));
            input.dispatchEvent(new Event('change', { bubbles:true }));
            closePopup(null,true);
        };
        button.addEventListener('click', () => {
            const panel = openPopup(button, 'calendar', input.labels?.[0]?.textContent || 'Choose date');
            if (!panel) return;
            const now = new Date();
            const today = dateString(now.getFullYear(), now.getMonth(), now.getDate());
            const selected = Search.normalizeDate(input.value) || today;
            let year = Math.max(1, Number(selected.slice(0,4))), month = Number(selected.slice(5,7)) - 1;
            let view = 'days';
            function draw() {
                panel.replaceChildren();
                const toolbar = document.createElement('div');
                toolbar.className = 'np-calendar-toolbar';
                const prev = makeButton('np-calendar-btn', '‹', 'Previous ' + (view === 'years' ? '12 years' : view === 'months' ? 'year' : 'month'));
                const title = makeButton('np-calendar-btn', view === 'years' ? year + ' – ' + Math.min(9999,year + 11) : view === 'months' ? String(year) : MONTHS[month] + ' ' + year, 'Choose month or year');
                const next = makeButton('np-calendar-btn', '›', 'Next ' + (view === 'years' ? '12 years' : view === 'months' ? 'year' : 'month'));
                const shift = amount => {
                    if (view === 'years') year = Math.max(1,Math.min(9988,year + 12 * amount));
                    else if (view === 'months') year = Math.max(1,Math.min(9999,year + amount));
                    else {
                        const total = year * 12 + month + amount;
                        if (total >= 12 && total < 120000) { year = Math.floor(total / 12); month = total % 12; }
                    }
                    draw();
                };
                prev.addEventListener('click', () => shift(-1));
                next.addEventListener('click', () => shift(1));
                title.addEventListener('click', () => { view = view === 'days' ? 'months' : view === 'months' ? 'years' : 'days'; draw(); });
                toolbar.append(prev,title,next);
                panel.appendChild(toolbar);
                const grid = document.createElement('div');
                grid.className = 'np-calendar-grid' + (view === 'days' ? '' : ' np-calendar-wide');
                if (view === 'days') {
                    ['Su','Mo','Tu','We','Th','Fr','Sa'].forEach(day => {
                        const label = document.createElement('span'); label.className = 'np-calendar-weekday'; label.textContent = day; grid.appendChild(label);
                    });
                    const { first, days } = monthInfo(year,month);
                    for (let i = 0; i < first; i++) grid.appendChild(document.createElement('span'));
                    for (let d = 1; d <= days; d++) {
                        const iso = dateString(year,month,d);
                        const day = makeButton('np-calendar-btn np-calendar-day',String(d),iso);
                        day.setAttribute('aria-pressed',String(iso === Search.normalizeDate(input.value)));
                        if (iso === today) day.setAttribute('aria-current','date');
                        day.addEventListener('click',() => choose(iso));
                        grid.appendChild(day);
                    }
                } else if (view === 'months') {
                    MONTHS.forEach((label,i) => {
                        const item = makeButton('np-calendar-btn',label.slice(0,3),label);
                        item.setAttribute('aria-pressed',String(i === month));
                        item.addEventListener('click',() => { month = i; view = 'days'; draw(); });
                        grid.appendChild(item);
                    });
                } else {
                    const first = Math.max(1,Math.min(9988,year));
                    for (let y = first; y < first + 12; y++) {
                        const item = makeButton('np-calendar-btn',String(y));
                        item.addEventListener('click',() => { year = y; view = 'months'; draw(); });
                        grid.appendChild(item);
                    }
                }
                panel.appendChild(grid);
                const footer = document.createElement('div');
                footer.className = 'np-calendar-footer';
                const clear = makeButton('np-calendar-btn','Clear');
                const goToday = makeButton('np-calendar-btn','Today');
                clear.addEventListener('click',() => choose(''));
                goToday.addEventListener('click',() => choose(today));
                footer.append(clear,goToday);
                panel.appendChild(footer);
                positionPopup();
                title.focus({ preventScroll:true });
            }
            draw();
        });
        input.addEventListener('blur', () => {
            const value = Search.normalizeDate(input.value);
            if (value !== null && value !== input.value) {
                input.value = value;
                input.dispatchEvent(new Event('input', { bubbles:true }));
            }
        });
        wrap.appendChild(button);
    }

    function mountInputs(container) {
        if (!container) return;
        container.querySelectorAll('form').forEach(form => form.setAttribute('autocomplete','off'));
        container.querySelectorAll('select').forEach(mountSelect);
        container.querySelectorAll('input, textarea').forEach(protectInput);
        container.querySelectorAll('input[id], textarea[id]').forEach(input => {
            const original = input.dataset.portalOriginalType;
            if (input.dataset.portalKeyboard || !original) return;
            input.dataset.portalKeyboard = 'true';
            const date = original === 'date';
            const initialMode = date || original === 'number' || original === 'tel' ? 'numeric' : 'text';
            if (/^supa_[a-z0-9]+_(url|ch|key)$/.test(input.id)) input.dataset.kbStorageKey = 'np-supabase-' + input.id.split('_').pop();
            const wrap = document.createElement('div');
            wrap.className = 'np-kb-wrap';
            input.before(wrap);
            wrap.appendChild(input);
            if (date) addDatePicker(input, wrap);
            if (!input.style.webkitTextSecurity || input.style.webkitTextSecurity === 'none') {
                const clear = makeButton('np-clear-input','×','Clear input');
                const syncClear = () => { clear.hidden = !input.value; };
                clear.addEventListener('click',() => {
                    input.value = '';
                    input.dispatchEvent(new Event('input',{ bubbles:true }));
                    input.dispatchEvent(new Event('change',{ bubbles:true }));
                    input.focus();
                });
                input.addEventListener('input',syncClear);
                input.addEventListener('change',syncClear);
                input.addEventListener('focus',syncClear);
                syncClear();
                wrap.appendChild(clear);
            }
            if (typeof window.applyKeyboardMode !== 'function') return;
            const button = makeButton('np-kb-btn','');
            button.dataset.portalKeyboardToggle = input.id;
            wrap.appendChild(button);
            window.applyKeyboardMode(input.id, button, window.getSavedKeyboardMode(input.id) || initialMode, false);
            describeMode(input, button);
            button.addEventListener('click', () => {
                if (input.dataset.kbMode === 'floating') closeKeypad();
                window.toggleKeyboardMode(input.id, button);
                describeMode(input, button);
            });
        });
    }

    function normalizeDates(container) {
        for (const input of container.querySelectorAll('[data-portal-date]')) {
            input.setCustomValidity('');
            const date = Search.normalizeDate(input.value);
            if (date === null) {
                input.setCustomValidity('Enter a valid date (YYYY-MM-DD).');
                input.reportValidity();
                input.addEventListener('input', () => input.setCustomValidity(''), { once: true });
                return false;
            }
            input.value = date;
        }
        for (const input of container.querySelectorAll('[data-portal-original-type="number"]')) {
            input.setCustomValidity('');
            if (input.value.trim() && !Number.isFinite(Number(input.value))) {
                input.setCustomValidity('Enter a valid number.');
                input.reportValidity();
                input.addEventListener('input', () => input.setCustomValidity(''), { once: true });
                return false;
            }
        }
        return true;
    }

    function animateDetails(event) {
        const summary = event.target.closest('.np-filter-toggle, .np-sec-head');
        if (!summary?.closest(PORTAL)) return;
        const details = summary.parentElement;
        const content = summary.nextElementSibling;
        if (details.open) { closePopup(content); closeKeypad(content); }
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        if (!content?.animate) return;
        event.preventDefault();
        const previous = transitions.get(details);
        const opening = previous ? !previous.opening : !details.open;
        const from = details.open ? content.getBoundingClientRect().height : 0;
        previous?.animation.cancel();
        details.open = true;
        details.classList.toggle('np-collapsing', !opening);
        const to = opening ? content.scrollHeight : 0;
        const animation = content.animate([{ height: `${from}px`, overflow: 'hidden' }, { height: `${to}px`, overflow: 'hidden' }], {
            duration: 220, easing: 'cubic-bezier(.22,.8,.22,1)', fill: 'both'
        });
        transitions.set(details, { opening, animation });
        animation.onfinish = () => {
            if (transitions.get(details)?.animation !== animation) return;
            details.open = opening;
            details.classList.remove('np-collapsing');
            transitions.delete(details);
            animation.cancel();
        };
    }

    function queueKeypadPosition() {
        if (positionQueued || !activeInput()) return;
        positionQueued = true;
        requestAnimationFrame(() => {
            positionQueued = false;
            const input = activeInput();
            if (!input) return;
            const rect = input.getBoundingClientRect();
            if (!input.getClientRects().length || input.closest('[inert]') || rect.bottom <= 0 || rect.top >= innerHeight) {
                closeKeypad();
                return;
            }
            window.positionFloatingNumpad?.(input);
        });
    }

    function init() {
        if (initialized) return;
        initialized = true;
        const style = document.createElement('style');
        style.id = 'ndms-portal-ui-styles';
        style.textContent = CSS;
        document.head.appendChild(style);
        document.addEventListener('click', animateDetails);
        document.addEventListener('pointerdown', e => {
            if (popup && !popup.panel.contains(e.target) && !popup.anchor.contains(e.target)) closePopup();
        }, true);
        document.addEventListener('scroll', e => { if (!popup?.panel.contains(e.target)) positionPopup(); }, true);
        window.addEventListener('resize', positionPopup);
        window.visualViewport?.addEventListener('resize', positionPopup);
        document.addEventListener('scroll', queueKeypadPosition, true);
        window.addEventListener('resize', queueKeypadPosition);
        window.visualViewport?.addEventListener('resize', queueKeypadPosition);
    }

    return { name: 'NdmsPortalUI', version: '1.1.0', init, mountInputs, normalizeDates, closeKeypad, closePopup, activeInput, protectInput, monthInfo, dateString };
}));
