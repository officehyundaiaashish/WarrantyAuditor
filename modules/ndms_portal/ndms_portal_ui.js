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
    const detailsChoices = new Map();
    let initialized = false;
    let positionQueued = false;

    const CSS = `
    .np-kb-wrap { position:relative; display:flex; align-items:stretch; width:100%; min-width:0; flex:1 1 auto; --np-key-size:22px; --np-key-inset:4px; }
    .np-kb-wrap > :is(input,textarea):not(.np-date-picker) { min-width:0; flex:1 1 0; width:100% !important; box-sizing:border-box; margin-bottom:0 !important; padding-inline-end:calc(var(--np-key-size) + 2 * var(--np-key-inset)) !important; }
    .np-kb-wrap:has(> .np-date-button) > input:not(.np-date-picker) { padding-inline-end:calc(var(--np-key-size) + 2 * var(--np-key-inset)) !important; cursor:pointer; }
    .np-kb-btn, .np-date-button { position:absolute; inset-inline-end:var(--np-key-inset); top:50%; transform:translateY(-50%); width:var(--np-key-size); height:var(--np-key-size); min-width:0; min-height:0 !important; box-sizing:border-box; border-radius:6px; display:inline-flex;
        align-items:center; justify-content:center; border:1px solid var(--border); background:var(--surface);
        color:var(--text-muted); padding:0; cursor:pointer; transition:background .18s, border-color .18s, color .18s; }
    .np-kb-btn:hover, .np-date-button:hover { color:var(--accent); border-color:var(--accent); }
    .np-kb-btn svg, .np-date-button svg { flex-shrink:0; width:12px; height:12px; }
    .np-kb-wrap:has(> :disabled) > .np-kb-btn,
    .np-kb-wrap:has(> :disabled) > .np-date-button { display:none !important; }
    .np-kb-wrap:has(> :disabled) > :is(input,textarea):not(.np-date-picker) { padding-inline-end:6px !important; cursor:default; }
    .np-date-button { inset-inline-end:var(--np-key-inset); border-radius:9999px; }
    .np-date-picker { position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; min-width:0; padding:0; }
    .np-date-picker::-webkit-calendar-picker-indicator { position:absolute; inset:0; width:100%; height:100%; cursor:pointer; }
    .np-date-button:focus-within { outline:2px solid var(--accent); outline-offset:-2px; }
    @media (max-height:350px) { body:has(#screen-ndms-portal.active) #floating-numpad { max-height:calc(100dvh - 16px); overflow-y:auto; } }
    .np-filter-toggle::before, .np-sec-head::after { content:''; display:block; width:7px; height:7px; flex:0 0 7px;
        border-right:2px solid currentColor; border-bottom:2px solid currentColor; color:var(--text-muted);
        transform:rotate(45deg); transition:transform .24s cubic-bezier(.22,.8,.22,1), color .2s; margin-inline:2px 4px; }
    .np-sec-head::after { order:-1; }
    .np-sec-head-left { order:0; }
    .np-sec-head-actions { order:1; margin-left:auto; }
    details[open]:not(.np-collapsing) > .np-filter-toggle::before,
    details[open]:not(.np-collapsing) > .np-sec-head::after {
        transform:rotate(-135deg); color:var(--accent); }
    .np-filter-toggle::after { content:none; }
    .np-filter-toggle > span:first-child { flex:0 1 auto; min-width:0; overflow-wrap:break-word; }
    .np-sec-head > span:first-child { flex:0 1 auto; white-space:nowrap; word-break:normal; overflow-wrap:normal; }
    .np-filter-toggle, .np-sec-head { transition:background .2s, color .2s; }
    .np-filter-toggle:hover, .np-sec-head:hover { color:var(--accent); }
    body:has(#screen-ndms-portal.active) #floating-numpad .np-opacity summary::after { transition:transform .22s ease; }
    .np-wrap { animation:npPortalEnter .25s cubic-bezier(.22,.8,.22,1); }
    #npResultsMount > *, .np-subpanel.active, .np-d-body > *, .np-modal-body > * { animation:npPortalEnter .22s ease-out; }
    @keyframes npPortalEnter { from { opacity:0; transform:translateY(5px); } to { opacity:1; transform:translateY(0); } }
    /* Promote any ancestor holding an open custom dropdown above sibling stacking contexts & prevent clipping */
    :is(.np-card, #npFilterForm, .np-filter-body, .np-field, .np-filter-grid, .np-kv, .np-kv-grid, .np-tab-card, .np-tab-card-body, .np-sec, .np-sec-body, .np-subpanel, .np-modal-body, .np-d-body, details):has(.np-custom-select.open) {
        position:relative !important; z-index:10050 !important; overflow:visible !important;
    }
    .np-modal:has(.np-custom-select.open) { overflow:visible !important; }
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
    /* Reuse the global custom-select engine and its option styling. Native select stays hidden as the form value. */
    :is(#screen-ndms-portal,#npDrawerBg,#npModalBg) .np-custom-select { position:relative; margin:0; min-width:0; width:100%; }
    :is(#screen-ndms-portal,#npDrawerBg,#npModalBg) .np-custom-select.open { z-index:10055 !important; }
    :is(#screen-ndms-portal,#npDrawerBg,#npModalBg) .np-custom-select .custom-select-trigger {
        width:100%; min-width:0; box-sizing:border-box; margin:0 !important; padding:6px 12px !important;
        font:inherit; font-size:.78rem; min-height:32px; gap:4px; border-radius:999px !important; text-align:left;
        background:var(--surface, #fff) !important; color:var(--text-main, #0f172a) !important;
    }
    .np-custom-select .custom-select-trigger:disabled { opacity:.92; cursor:default; background:transparent !important; border-color:transparent !important; padding-left:0 !important; box-shadow:none !important; }
    .np-custom-select .custom-select-trigger:disabled > svg { display:none !important; }
    .np-custom-select .custom-select-trigger > svg { width:13px; height:13px; flex-shrink:0; transition:transform .2s; }
    .np-custom-select.open .custom-select-trigger > svg { transform:rotate(180deg); }
    .np-custom-select .custom-options {
        position:absolute !important; min-width:100%; max-width:min(380px, 88vw); width:100%;
        background:#ffffff !important; background-color:#ffffff !important; backdrop-filter:none !important; -webkit-backdrop-filter:none !important;
        border:1px solid var(--border, #cbd5e1) !important; box-shadow:0 14px 34px rgba(15,23,42,0.28) !important;
        z-index:99999 !important; opacity:1 !important; overscroll-behavior:contain;
    }
    .np-custom-select:not(.open):not(.is-closing) .custom-options { display:none !important; }
    .np-custom-select.is-closing .custom-options { display:block !important; visibility:visible !important; pointer-events:none !important; animation:uiPopOut .16s cubic-bezier(.4,0,1,1) forwards !important; }
    [data-theme="dark"] .np-custom-select .custom-options { background:#151e32 !important; background-color:#151e32 !important; }
    .np-custom-select .custom-option { overflow-wrap:anywhere; white-space:normal; background:#ffffff !important; color:#0f172a !important; padding:8px 10px; font-size:.76rem; }
    [data-theme="dark"] .np-custom-select .custom-option { background:#151e32 !important; color:#f1f5f9 !important; }
    .np-custom-select .custom-option:hover, .np-custom-select .custom-option.selected { background:color-mix(in srgb, var(--primary, #2ab5a5) 18%, #ffffff) !important; color:#0f172a !important; }
    [data-theme="dark"] .np-custom-select .custom-option:hover, [data-theme="dark"] .np-custom-select .custom-option.selected { background:color-mix(in srgb, var(--primary, #2ab5a5) 28%, #151e32) !important; color:#ffffff !important; }
    .np-custom-select .custom-option[aria-disabled="true"] { opacity:.5; cursor:default; }
    .np-modal .np-modal-body { min-height:240px; }
    @media (pointer:coarse) { .np-kb-wrap { --np-key-size:28px; } }
    html[data-compact="4"] .np-kb-wrap { --np-key-size:20px; }
    @media (pointer:coarse) { html[data-compact="4"] .np-kb-wrap { --np-key-size:26px; } }
    @media (max-width:768px) {
        #npFilterForm .np-kb-wrap { --np-key-size:24px; --np-key-inset:3px; }
        #npFilterForm .np-kb-wrap:has(> .np-date-button) { --np-key-inset:2px; }
        #npFilterForm [data-portal-date] { font-variant-numeric:tabular-nums; }
        #screen-ndms-portal #npFilterForm .np-custom-select .custom-select-trigger { height:30px; min-height:30px; padding:4px 10px !important; border-radius:999px !important; font-size:.73rem; }
        .np-modal .np-field:has([data-portal-date]) { grid-column:1/-1; }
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

    function activeDropdown(container) {
        return Array.from(document.querySelectorAll('.np-custom-select.open')).find(wrapper =>
            wrapper.closest(PORTAL) && (!container || container.contains(wrapper))) || null;
    }

    function closeDropdown(container, restoreFocus = true) {
        const wrapper = activeDropdown(container);
        if (!wrapper) return false;
        wrapper.classList.remove('open');
        const trigger = wrapper.querySelector('.custom-select-trigger');
        if (trigger) {
            trigger.setAttribute('aria-expanded', 'false');
            if (restoreFocus) trigger.focus({ preventScroll: true });
        }
        return true;
    }

    function mountDropdowns(container) {
        if (!container) return;
        container.querySelectorAll('select[id]').forEach(select => {
            if (select.tagName !== 'SELECT' || select.multiple || select.dataset.portalDropdown) return;
            select.dataset.portalDropdown = 'true';
            const label = select.labels?.[0];
            const labelText = label?.textContent?.trim() || select.getAttribute('aria-label') || 'Select';
            const wrapper = document.createElement('div');
            wrapper.className = 'custom-select-wrapper np-custom-select';
            const bridge = document.createElement('input');
            bridge.type = 'hidden';
            const trigger = document.createElement('button');
            trigger.type = 'button';
            trigger.id = select.id + '-trigger';
            trigger.className = 'custom-select-trigger';
            trigger.disabled = select.disabled;
            trigger.setAttribute('aria-haspopup', 'listbox');
            trigger.setAttribute('aria-expanded', 'false');
            const display = document.createElement('span');
            display.className = 'trigger-text';
            trigger.appendChild(display);
            trigger.insertAdjacentHTML('beforeend', '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>');
            const options = document.createElement('div');
            options.id = select.id + '-options';
            options.className = 'custom-options';
            options.setAttribute('role', 'listbox');
            options.setAttribute('aria-label', labelText);
            trigger.setAttribute('aria-controls', options.id);
            if (label) label.htmlFor = trigger.id;

            // Keep the original select and its ID/data-f so search and modal handlers
            // continue reading and validating exactly the same values.
            select.before(wrapper);
            select.hidden = true;
            select.style.display = 'none';
            wrapper.appendChild(select);
            wrapper.appendChild(bridge);
            wrapper.appendChild(trigger);
            wrapper.appendChild(options);
            let entries = [];
            function rebuildOptions() {
                trigger.setAttribute('aria-expanded', 'false');
                options.innerHTML = '';
                entries = Array.from(select.options).map(option => {
                    const item = document.createElement('div');
                    item.className = 'custom-option';
                    item.setAttribute('data-value', option.value);
                    item.setAttribute('role', 'option');
                    if (option.disabled) item.setAttribute('aria-disabled', 'true');
                    const text = document.createElement('span');
                    text.className = 'opt-text';
                    text.textContent = option.textContent;
                    item.appendChild(text);
                    item.addEventListener('click', event => {
                        if (option.disabled || select.disabled) { event.stopPropagation(); return; }
                        const changed = select.value !== option.value;
                        select.value = option.value;
                        syncSelection();
                        if (changed) {
                            select.dispatchEvent(new Event('input', { bubbles: true }));
                            select.dispatchEvent(new Event('change', { bubbles: true }));
                        }
                        if (event.detail === 0) setTimeout(() => trigger.focus({ preventScroll: true }), 0);
                    });
                    options.appendChild(item);
                    return { option, item };
                });
                syncSelection();
            }
            function syncSelection() {
                trigger.disabled = select.disabled;
                bridge.value = select.value;
                const selected = select.options[select.selectedIndex];
                const name = selected?.textContent?.trim() || labelText;
                display.textContent = name;
                trigger.setAttribute('aria-label', labelText + ': ' + name);
                wrapper.classList.toggle('has-value', select.value !== '');
                for (const { option, item } of entries) {
                    item.classList.toggle('selected', option.selected);
                    item.setAttribute('aria-selected', String(option.selected));
                }
            }
            select._npRebuildDropdown = rebuildOptions;
            select._npSyncDropdown = syncSelection;
            rebuildOptions();
            select.addEventListener('change', syncSelection);
            const selObserver = new MutationObserver((muts) => {
                if (Array.isArray(muts) && muts.some(m => m.type === 'childList')) rebuildOptions();
                else syncSelection();
            });
            selObserver.observe(select, { attributes: true, attributeFilter: ['disabled'], childList: true });
            trigger.addEventListener('keydown', event => {
                if (!wrapper.classList.contains('open') && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
                    event.preventDefault();
                    event.stopPropagation();
                    trigger.click();
                }
            });
            const observer = new MutationObserver(() => {
                const open = wrapper.classList.contains('open');
                trigger.setAttribute('aria-expanded', String(open));
                if (!open) { syncSelection(); return; }
                // Match the shared engine's upward/downward popup behavior to the
                // portal's scroll container instead of counting space behind its footer.
                const rect = trigger.getBoundingClientRect();
                const bounds = wrapper.closest('.np-modal-body, .np-d-body, #screen-ndms-portal')?.getBoundingClientRect();
                const above = rect.top - Math.max(0, bounds?.top || 0);
                const below = Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight) - rect.bottom;
                const up = below < 160 && above > below;
                wrapper.classList.toggle('open-up', up);
                options.style.maxHeight = Math.max(150, Math.min(260, (up ? above : below) - 8)) + 'px';
            });
            observer.observe(wrapper, { attributes: true, attributeFilter: ['class'] });
            syncSelection();
        });
    }

    function describeMode(input, button) {
        const mode = input.dataset.kbMode || 'text';
        const label = `${modes[mode]} — switch to ${modes[nextMode[mode]]}`;
        button.title = label;
        button.setAttribute('aria-label', label);
    }

    function addDatePicker(input, wrap) {
        const initial = input.value;
        input.type = 'text';
        input.dataset.portalDate = 'true';
        input.placeholder = 'YYYY-MM-DD';
        input.value = initial;
        input.maxLength = 10;
        input.readOnly = true;
        input.setAttribute('inputmode', 'none');
        const labelText = input.labels?.[0]?.textContent || 'field';
        const openCal = (e) => {
            if (input.disabled) return;
            if (e && e.preventDefault) e.preventDefault();
            if (e && e.stopPropagation) e.stopPropagation();
            if (typeof window.waOpenCalFor === 'function') {
                window.waOpenCalFor(input);
            }
        };
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'np-date-button';
        button.title = `Choose date for ${labelText}`;
        button.setAttribute('aria-label', `Choose date for ${labelText}`);
        button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/></svg>';
        button.addEventListener('click', openCal);
        input.addEventListener('click', openCal);
        input.addEventListener('blur', () => {
            const value = Search.normalizeDate(input.value);
            if (value !== null && value !== input.value) {
                input.value = value;
                input.dispatchEvent(new Event('input', { bubbles: true }));
            }
        });
        wrap.appendChild(button);
    }

    function mountInputs(container) {
        if (!container) return;
        mountDropdowns(container);
        if (typeof window.applyKeyboardMode !== 'function') return;
        container.querySelectorAll('input[id], textarea[id]').forEach(input => {
            if (input.dataset.portalKeyboard || !['text', 'search', 'number', 'tel', 'email', 'url', 'password', 'date', 'textarea'].includes(input.type)) return;
            input.dataset.portalKeyboard = 'true';
            const date = input.type === 'date';
            const initialMode = date ? 'numeric' : input.type === 'number' || input.type === 'tel' ? 'numeric' : 'text';
            if (/^supa_[a-z0-9]+_(url|ch|key)$/.test(input.id)) {
                const key = input.id.split('_').pop();
                input.dataset.kbStorageKey = 'np-supabase-' + key;
                input.placeholder = { url: 'Project URL', ch: 'Channel ID', key: 'Publishable key' }[key];
            }

            const wrap = document.createElement('div');
            wrap.className = 'np-kb-wrap';
            input.before(wrap);
            wrap.appendChild(input);
            if (date) {
                addDatePicker(input, wrap);
                return;
            }
            const styleStr = (input.getAttribute && input.getAttribute('style')) || '';
            const isUpper = (input.style && input.style.textTransform === 'uppercase') || /text-transform\s*:\s*uppercase/i.test(styleStr);
            if (isUpper && !(input.getAttribute && input.getAttribute('autocapitalize'))) {
                input.setAttribute('autocapitalize', 'characters');
                input.setAttribute('autocorrect', 'off');
                input.setAttribute('spellcheck', 'false');
            }

            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'np-kb-btn';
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
            const date = Search.normalizeDate(input.value);
            if (date === null) {
                const details = input.closest('details');
                if (details?.tagName === 'DETAILS' && !details.open) details.open = true;
                input.setCustomValidity('Enter a valid date (YYYY-MM-DD).');
                input.reportValidity();
                input.addEventListener('input', () => input.setCustomValidity(''), { once: true });
                return false;
            }
            input.value = date;
        }
        return true;
    }

    function restoreDetails(container, scope) {
        if (!container) return;
        const counts = new Map();
        for (const details of container.querySelectorAll('details')) {
            const summary = details.querySelector('summary');
            if (!summary) continue;
            const title = details.dataset.npCollapseKey || summary.querySelector('span')?.textContent?.trim() || summary.textContent.trim();
            const index = (counts.get(title) || 0) + 1;
            counts.set(title, index);
            const key = 'ndms_portal_collapse_' + scope + ':' + title + ':' + index;
            details.dataset.npChoiceKey = key;
            let choice = detailsChoices.get(key);
            if (choice === undefined) {
                try {
                    const stored = localStorage.getItem(key);
                    if (stored === 'open' || stored === 'closed') choice = stored === 'open';
                } catch (_) {}
            }
            if (choice !== undefined) details.open = choice;
        }
    }

    function rememberDetails(details, opening) {
        const key = details.dataset.npChoiceKey;
        if (!key) return;
        detailsChoices.set(key, opening);
        try { localStorage.setItem(key, opening ? 'open' : 'closed'); } catch (_) {}
    }

    function animateDetails(event) {
        const hitActions = event.target.closest('.np-sec-head-actions');
        if (hitActions && hitActions.classList?.contains('np-sec-head-actions')) return;
        const summary = event.target.closest('summary');
        if (!summary?.closest(PORTAL)) return;
        const details = summary.parentElement;
        if (details.tagName !== 'DETAILS') return;
        const content = summary.nextElementSibling;
        const previous = transitions.get(details);
        const opening = previous ? !previous.opening : !details.open;
        rememberDetails(details, opening);
        if (!opening) {
            closeDropdown(content, false);
            closeKeypad(content);
        }
        if (!summary.matches('.np-filter-toggle, .np-sec-head')) return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        if (!content?.animate) return;
        event.preventDefault();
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
        document.addEventListener('scroll', queueKeypadPosition, true);
        window.addEventListener('resize', queueKeypadPosition);
        window.visualViewport?.addEventListener('resize', queueKeypadPosition);
    }

    return { name: 'NdmsPortalUI', version: '1.0.0', init, mountInputs, mountDropdowns, normalizeDates, restoreDetails, closeKeypad, activeInput, activeDropdown, closeDropdown };
}));
