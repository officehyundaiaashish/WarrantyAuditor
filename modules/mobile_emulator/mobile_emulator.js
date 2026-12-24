/**
 * Temporary Mobile Emulator Module
 * (modules/mobile_emulator/mobile_emulator.js)
 *
 * Self-contained, zero-dependency UMD module that adds a temporary
 * Mobile Emulator button to:
 *   - Warranty Auditor main header (.app-header)
 *   - NDMS Portal topbar (#screen-ndms-portal .np-top-right)
 *   - NDMS Claims header (#screen-ndms-claims .nc-wrap > .flex-between)
 *
 * Renders the full website inside a real same-origin mobile-sized <iframe>
 * so @media queries, viewport units, fixed drawers/modals, sticky bars,
 * and touch/scroll layouts behave identically to a real mobile device.
 *
 * Easy removal:
 *   1. Delete modules/mobile_emulator/mobile_emulator.js
 *   2. Remove the single <script src="modules/mobile_emulator/mobile_emulator.js"> line from audit-it.html
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.MobileEmulatorModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const PRESETS = [
        { id: 'iphone14', name: 'iPhone 14', width: 390, height: 844 },
        { id: 's23', name: 'Galaxy S23', width: 360, height: 800 },
        { id: 'pixel8', name: 'Pixel 8', width: 412, height: 915 },
        { id: 'iphone15pm', name: 'iPhone Pro Max', width: 430, height: 932 }
    ];

    const EMU_PARAM = '__mobile_emu';
    const STYLE_ID = 'me-module-style';
    const OVERLAY_ID = 'me-overlay';
    const HEADER_BTN_ID = 'me-header-btn';
    const PORTAL_BTN_ID = 'me-ndms-portal-btn';
    const CLAIMS_BTN_ID = 'me-ndms-claims-btn';

    const PHONE_ICON_SVG =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<rect x="6" y="2" width="12" height="20" rx="2.5" ry="2.5"></rect>' +
        '<line x1="12" y1="18" x2="12.01" y2="18"></line>' +
        '</svg>';

    const isInsideEmulator = (function () {
        try {
            if (window.self !== window.top) return true;
        } catch (e) {
            return true;
        }
        try {
            return new URLSearchParams(window.location.search).get(EMU_PARAM) === '1';
        } catch (e) {
            return window.location.search.indexOf(EMU_PARAM + '=1') !== -1;
        }
    }());

    let initialized = false;
    let isOpen = false;
    let presetId = PRESETS[0].id;
    let landscape = false;
    let fitMode = true;
    let prevBodyOverflow = '';
    let observer = null;
    let mountTimer = null;
    let overlayEl = null;
    let iframeEl = null;
    let frameShellEl = null;
    let frameStageEl = null;
    let sizeBadgeEl = null;
    let presetSelectEl = null;
    let fitBtnEl = null;
    let rotateBtnEl = null;

    const CSS = `
        /* Temporary Mobile Emulator Button Styles */
        #${HEADER_BTN_ID} {
            position: relative;
        }
        #${HEADER_BTN_ID} svg {
            width: 16px;
            height: 16px;
            stroke: currentColor;
        }
        #${HEADER_BTN_ID}::after,
        #${PORTAL_BTN_ID}::after,
        #${CLAIMS_BTN_ID}::after {
            content: '';
            position: absolute;
            top: 4px;
            right: 4px;
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: #f59e0b;
            box-shadow: 0 0 0 1.5px var(--surface, #ffffff);
            pointer-events: none;
        }
        #${PORTAL_BTN_ID},
        #${CLAIMS_BTN_ID} {
            position: relative;
            display: inline-flex;
            align-items: center;
            gap: 5px;
            cursor: pointer;
            white-space: nowrap;
        }
        #${PORTAL_BTN_ID} svg,
        #${CLAIMS_BTN_ID} svg {
            width: 14px;
            height: 14px;
            flex-shrink: 0;
        }
        #${CLAIMS_BTN_ID} {
            padding: 7px 12px;
            border-radius: 10px;
            border: 1px solid var(--border, #e5e7eb);
            background: var(--surface, #ffffff);
            color: var(--text-main, #1f2937);
            font-size: 0.78rem;
            font-weight: 600;
            transition: border-color 0.2s ease, background-color 0.2s ease, color 0.2s ease;
        }
        #${CLAIMS_BTN_ID}:hover {
            border-color: var(--primary, #2ab5a5);
            color: var(--primary, #2ab5a5);
        }

        /* Full-Screen Emulator Overlay */
        #${OVERLAY_ID} {
            position: fixed;
            inset: 0;
            z-index: 2147483000;
            display: none;
            flex-direction: column;
            background: radial-gradient(circle at top, #1e293b 0%, #0b1120 75%);
            color: #f8fafc;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            overflow: hidden;
        }
        #${OVERLAY_ID}.me-open {
            display: flex;
        }
        .me-toolbar {
            flex: 0 0 auto;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 10px 16px;
            background: rgba(15, 23, 42, 0.92);
            border-bottom: 1px solid rgba(148, 163, 184, 0.22);
            backdrop-filter: blur(10px);
            flex-wrap: wrap;
        }
        .me-tb-group {
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
        }
        .me-brand {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            font-size: 13px;
            font-weight: 700;
            color: #f8fafc;
            letter-spacing: -0.01em;
        }
        .me-brand svg {
            width: 16px;
            height: 16px;
            color: #2ab5a5;
        }
        .me-temp-tag {
            font-size: 10px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            color: #fcd34d;
            background: rgba(245, 158, 11, 0.16);
            border: 1px solid rgba(245, 158, 11, 0.38);
            border-radius: 999px;
            padding: 2px 7px;
        }
        .me-select,
        .me-ctrl-btn {
            height: 32px;
            border-radius: 8px;
            border: 1px solid rgba(148, 163, 184, 0.3);
            background: #1e293b;
            color: #f1f5f9;
            font-size: 12px;
            font-weight: 600;
            padding: 0 10px;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 5px;
            transition: background-color 0.15s ease, border-color 0.15s ease;
        }
        .me-select:hover,
        .me-ctrl-btn:hover {
            background: #334155;
            border-color: rgba(148, 163, 184, 0.55);
        }
        .me-ctrl-btn.me-active {
            background: rgba(42, 181, 165, 0.2);
            border-color: #2ab5a5;
            color: #5eead4;
        }
        .me-ctrl-btn.me-close {
            background: rgba(239, 68, 68, 0.18);
            border-color: rgba(239, 68, 68, 0.45);
            color: #fca5a5;
        }
        .me-ctrl-btn.me-close:hover {
            background: #ef4444;
            border-color: #ef4444;
            color: #ffffff;
        }
        .me-ctrl-btn svg {
            width: 14px;
            height: 14px;
        }
        .me-size-badge {
            font-size: 11px;
            font-weight: 600;
            font-variant-numeric: tabular-nums;
            color: #cbd5e1;
            background: rgba(51, 65, 85, 0.65);
            border: 1px solid rgba(148, 163, 184, 0.2);
            border-radius: 6px;
            padding: 4px 8px;
        }

        .me-stage {
            flex: 1 1 auto;
            min-height: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            overflow: auto;
            padding: 18px;
        }
        .me-scale-box {
            display: flex;
            align-items: center;
            justify-content: center;
            transform-origin: center center;
            will-change: transform;
        }
        .me-device {
            display: flex;
            flex-direction: column;
            align-items: center;
            padding: 12px;
            border-radius: 40px;
            background: linear-gradient(145deg, #273244 0%, #0f172a 100%);
            border: 2px solid #475569;
            box-shadow:
                0 28px 65px rgba(0, 0, 0, 0.65),
                0 0 0 1px rgba(255, 255, 255, 0.06) inset;
            transition: border-radius 0.2s ease;
        }
        .me-device.me-landscape {
            border-radius: 30px;
            padding: 12px 22px;
        }
        .me-speaker {
            width: 82px;
            height: 5px;
            border-radius: 999px;
            background: rgba(148, 163, 184, 0.32);
            margin-bottom: 10px;
            flex-shrink: 0;
        }
        .me-device.me-landscape .me-speaker {
            display: none;
        }
        .me-viewport {
            position: relative;
            background: #ffffff;
            border-radius: 26px;
            overflow: hidden;
            box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.45);
        }
        .me-device.me-landscape .me-viewport {
            border-radius: 18px;
        }
        .me-iframe {
            display: block;
            border: 0;
            width: 100%;
            height: 100%;
            background: #ffffff;
        }
        .me-home-bar {
            width: 112px;
            height: 4px;
            border-radius: 999px;
            background: rgba(148, 163, 184, 0.38);
            margin-top: 10px;
            flex-shrink: 0;
        }
        .me-device.me-landscape .me-home-bar {
            display: none;
        }
    `;

    function injectStyles() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.setAttribute('data-me-temp', '1');
        style.textContent = CSS;
        document.head.appendChild(style);
    }

    function getPreset() {
        return PRESETS.find(function (p) { return p.id === presetId; }) || PRESETS[0];
    }

    function getDimensions() {
        const p = getPreset();
        return landscape
            ? { width: p.height, height: p.width, name: p.name }
            : { width: p.width, height: p.height, name: p.name };
    }

    function getActiveScreenId() {
        const active = document.querySelector('.screen.active');
        return active && active.id ? active.id : 'screen-menu';
    }

    function buildEmulatorUrl() {
        let url;
        try {
            url = new URL(window.location.href);
        } catch (e) {
            return window.location.href;
        }
        url.searchParams.set(EMU_PARAM, '1');

        // Carry session token into iframe if parent uses sessionStorage auth
        try {
            const token = sessionStorage.getItem('audit_session_token');
            if (token && (!url.hash || url.hash.indexOf('st=') === -1)) {
                url.hash = 'st=' + encodeURIComponent(token);
            }
        } catch (e) {
            // ignore storage errors
        }
        return url.toString();
    }

    function syncIframeScreen(targetScreenId) {
        if (!iframeEl || !targetScreenId || targetScreenId === 'screen-menu') return;
        try {
            const win = iframeEl.contentWindow;
            if (!win) return;
            if (targetScreenId === 'screen-ndms-portal' && win.NdmsPortalModule && typeof win.NdmsPortalModule.open === 'function') {
                win.NdmsPortalModule.open();
            } else if (targetScreenId === 'screen-ndms-claims' && win.NdmsClaimsModule && typeof win.NdmsClaimsModule.open === 'function') {
                win.NdmsClaimsModule.open();
            } else if (typeof win.showScreen === 'function') {
                win.showScreen(targetScreenId);
            }
        } catch (e) {
            // Ignore cross-origin or early load issues
        }
    }

    function applyLayout() {
        if (!overlayEl || !frameShellEl || !frameStageEl || !iframeEl) return;
        const dims = getDimensions();
        const deviceEl = frameShellEl.querySelector('.me-device');
        const viewportEl = frameShellEl.querySelector('.me-viewport');

        if (deviceEl) {
            deviceEl.classList.toggle('me-landscape', landscape);
        }
        if (viewportEl) {
            viewportEl.style.width = dims.width + 'px';
            viewportEl.style.height = dims.height + 'px';
        }

        const bezelW = landscape ? 48 : 28;
        const bezelH = landscape ? 28 : 52;
        const totalW = dims.width + bezelW;
        const totalH = dims.height + bezelH;

        const availW = Math.max(200, frameStageEl.clientWidth - 36);
        const availH = Math.max(200, frameStageEl.clientHeight - 36);

        let scale = 1;
        if (fitMode) {
            scale = Math.min(1, availW / totalW, availH / totalH);
        }
        frameShellEl.style.transform = scale < 0.999 ? 'scale(' + scale.toFixed(4) + ')' : 'none';

        if (sizeBadgeEl) {
            sizeBadgeEl.textContent = dims.width + ' × ' + dims.height + ' • ' + Math.round(scale * 100) + '%';
        }
        if (fitBtnEl) {
            fitBtnEl.classList.toggle('me-active', fitMode);
            fitBtnEl.textContent = fitMode ? 'Fit' : '100%';
        }
        if (rotateBtnEl) {
            rotateBtnEl.classList.toggle('me-active', landscape);
        }
    }

    function createOverlay() {
        if (overlayEl) return overlayEl;

        const ov = document.createElement('div');
        ov.id = OVERLAY_ID;
        ov.setAttribute('data-me-temp', '1');
        ov.setAttribute('role', 'dialog');
        ov.setAttribute('aria-modal', 'true');
        ov.setAttribute('aria-label', 'Mobile Emulator');

        const optionsHtml = PRESETS.map(function (p) {
            return '<option value="' + p.id + '"' + (p.id === presetId ? ' selected' : '') + '>' +
                p.name + ' (' + p.width + '×' + p.height + ')</option>';
        }).join('');

        ov.innerHTML =
            '<div class="me-toolbar">' +
                '<div class="me-tb-group">' +
                    '<span class="me-brand">' + PHONE_ICON_SVG + '<span>Mobile Emulator</span></span>' +
                    '<span class="me-temp-tag">Temp</span>' +
                    '<select class="me-select" id="me-preset-select" aria-label="Device preset">' + optionsHtml + '</select>' +
                    '<span class="me-size-badge" id="me-size-badge"></span>' +
                '</div>' +
                '<div class="me-tb-group">' +
                    '<button type="button" class="me-ctrl-btn" id="me-rotate-btn" title="Rotate Portrait / Landscape">' +
                        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
                            '<path d="M16 3h5v5"></path>' +
                            '<path d="M4 20L21 3"></path>' +
                            '<rect x="3" y="9" width="12" height="12" rx="2"></rect>' +
                        '</svg>' +
                        '<span>Rotate</span>' +
                    '</button>' +
                    '<button type="button" class="me-ctrl-btn me-active" id="me-fit-btn" title="Toggle Fit / 100%">Fit</button>' +
                    '<button type="button" class="me-ctrl-btn" id="me-reload-btn" title="Reload preview">' +
                        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
                            '<polyline points="23 4 23 10 17 10"></polyline>' +
                            '<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>' +
                        '</svg>' +
                        '<span>Reload</span>' +
                    '</button>' +
                    '<button type="button" class="me-ctrl-btn me-close" id="me-close-btn" title="Close (Esc)">' +
                        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
                            '<line x1="18" y1="6" x2="6" y2="18"></line>' +
                            '<line x1="6" y1="6" x2="18" y2="18"></line>' +
                        '</svg>' +
                        '<span>Close</span>' +
                    '</button>' +
                '</div>' +
            '</div>' +
            '<div class="me-stage" id="me-stage">' +
                '<div class="me-scale-box" id="me-scale-box">' +
                    '<div class="me-device">' +
                        '<div class="me-speaker"></div>' +
                        '<div class="me-viewport">' +
                            '<iframe class="me-iframe" id="me-iframe" title="Mobile Emulator Preview"></iframe>' +
                        '</div>' +
                        '<div class="me-home-bar"></div>' +
                    '</div>' +
                '</div>' +
            '</div>';

        document.body.appendChild(ov);

        overlayEl = ov;
        frameStageEl = ov.querySelector('#me-stage');
        frameShellEl = ov.querySelector('#me-scale-box');
        iframeEl = ov.querySelector('#me-iframe');
        sizeBadgeEl = ov.querySelector('#me-size-badge');
        presetSelectEl = ov.querySelector('#me-preset-select');
        fitBtnEl = ov.querySelector('#me-fit-btn');
        rotateBtnEl = ov.querySelector('#me-rotate-btn');

        presetSelectEl.addEventListener('change', function () {
            presetId = presetSelectEl.value;
            applyLayout();
        });
        rotateBtnEl.addEventListener('click', function () {
            landscape = !landscape;
            applyLayout();
        });
        fitBtnEl.addEventListener('click', function () {
            fitMode = !fitMode;
            applyLayout();
        });
        ov.querySelector('#me-reload-btn').addEventListener('click', function () {
            const screenId = getActiveScreenId();
            loadPreview(screenId);
        });
        ov.querySelector('#me-close-btn').addEventListener('click', close);

        ov.addEventListener('click', function (e) {
            if (e.target === frameStageEl) close();
        });

        return ov;
    }

    function loadPreview(targetScreenId) {
        if (!iframeEl) return;
        const onLoad = function () {
            iframeEl.removeEventListener('load', onLoad);
            setTimeout(function () {
                syncIframeScreen(targetScreenId);
            }, 180);
        };
        iframeEl.addEventListener('load', onLoad);
        iframeEl.src = buildEmulatorUrl();
    }

    function open(screenOverride) {
        if (isInsideEmulator) return;
        injectStyles();
        createOverlay();

        const targetScreenId = screenOverride || getActiveScreenId();

        if (!isOpen) {
            prevBodyOverflow = document.body.style.overflow;
            document.body.style.overflow = 'hidden';
            isOpen = true;
        }

        overlayEl.classList.add('me-open');
        applyLayout();
        loadPreview(targetScreenId);
        requestAnimationFrame(applyLayout);
    }

    function close() {
        if (!isOpen || !overlayEl) return;
        overlayEl.classList.remove('me-open');
        if (iframeEl) {
            iframeEl.src = 'about:blank';
        }
        document.body.style.overflow = prevBodyOverflow;
        isOpen = false;
    }

    function handleKeydown(e) {
        if (isOpen && e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close();
        }
    }

    function handleResize() {
        if (isOpen) applyLayout();
    }

    function mountHeaderButton() {
        const header = document.querySelector('.app-header');
        if (!header || document.getElementById(HEADER_BTN_ID)) return;
        const menuBtn = header.querySelector('#header-menu-btn');
        const controlsWrap = menuBtn ? menuBtn.parentElement : header.lastElementChild;
        if (!controlsWrap) return;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = HEADER_BTN_ID;
        btn.className = 'theme-toggle';
        btn.setAttribute('data-me-temp', '1');
        btn.title = 'Mobile Emulator (Temporary)';
        btn.setAttribute('aria-label', 'Open Mobile Emulator');
        btn.innerHTML = PHONE_ICON_SVG;
        btn.addEventListener('click', function () { open(); });

        if (menuBtn) {
            controlsWrap.insertBefore(btn, menuBtn);
        } else {
            controlsWrap.appendChild(btn);
        }
    }

    function mountNdmsPortalButton() {
        const topRight = document.querySelector('#screen-ndms-portal .np-top-right');
        if (!topRight || document.getElementById(PORTAL_BTN_ID)) return;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = PORTAL_BTN_ID;
        btn.className = 'np-icon-btn';
        btn.setAttribute('data-me-temp', '1');
        btn.title = 'Mobile Emulator (Temporary)';
        btn.setAttribute('aria-label', 'Open Mobile Emulator');
        btn.innerHTML = PHONE_ICON_SVG + '<span>Mobile</span>';
        btn.addEventListener('click', function () { open('screen-ndms-portal'); });

        topRight.appendChild(btn);
    }

    function mountNdmsClaimsButton() {
        const claimsHost = document.getElementById('screen-ndms-claims');
        if (!claimsHost || document.getElementById(CLAIMS_BTN_ID)) return;
        const backBtn = claimsHost.querySelector('#ncBtnBack');
        const row = backBtn ? backBtn.parentElement : null;
        if (!row) return;

        let group = row.querySelector('.me-claims-btn-group');
        if (!group) {
            group = document.createElement('div');
            group.className = 'me-claims-btn-group';
            group.setAttribute('data-me-temp', '1');
            group.style.cssText = 'display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;';
            row.insertBefore(group, backBtn);
            group.appendChild(backBtn);
        }

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = CLAIMS_BTN_ID;
        btn.setAttribute('data-me-temp', '1');
        btn.title = 'Mobile Emulator (Temporary)';
        btn.setAttribute('aria-label', 'Open Mobile Emulator');
        btn.innerHTML = PHONE_ICON_SVG + '<span>Mobile</span>';
        btn.addEventListener('click', function () { open('screen-ndms-claims'); });

        group.insertBefore(btn, backBtn);
    }

    function mountAllButtons() {
        if (isInsideEmulator) return;
        injectStyles();
        mountHeaderButton();
        mountNdmsPortalButton();
        mountNdmsClaimsButton();
    }

    function scheduleMount() {
        if (mountTimer) return;
        mountTimer = setTimeout(function () {
            mountTimer = null;
            mountAllButtons();
        }, 60);
    }

    function init() {
        if (initialized || isInsideEmulator) return;
        initialized = true;

        mountAllButtons();

        window.addEventListener('keydown', handleKeydown, true);
        window.addEventListener('resize', handleResize);

        observer = new MutationObserver(function () {
            scheduleMount();
        });
        if (document.body) {
            observer.observe(document.body, { childList: true, subtree: true });
        }
    }

    function destroy() {
        close();
        if (observer) {
            observer.disconnect();
            observer = null;
        }
        if (mountTimer) {
            clearTimeout(mountTimer);
            mountTimer = null;
        }
        window.removeEventListener('keydown', handleKeydown, true);
        window.removeEventListener('resize', handleResize);

        document.querySelectorAll('[data-me-temp="1"]').forEach(function (el) {
            el.remove();
        });

        overlayEl = null;
        iframeEl = null;
        frameShellEl = null;
        frameStageEl = null;
        sizeBadgeEl = null;
        presetSelectEl = null;
        fitBtnEl = null;
        rotateBtnEl = null;
        initialized = false;
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        name: 'MobileEmulatorModule',
        version: '1.0.0',
        presets: PRESETS,
        init: init,
        open: open,
        close: close,
        destroy: destroy
    };
}));
