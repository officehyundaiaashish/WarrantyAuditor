/**
 * Warranty Auditor — Home Menu Tile Reorder Module
 * Easy, tactile & playful home-screen reordering with:
 * - Touch drag-and-drop (mobile) & mouse drag-and-drop (desktop)
 * - Friendly hint bar & instant zero-reload reset
 * - Subtle wiggle & settle-pop animations + optional haptic ticks
 * - Quick one-tap arrow nudges across & within groups
 * - Automatic persistence in localStorage (menu_tile_groups_v2)
 */

(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.MenuReorderModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const STORAGE_KEY = 'menu_tile_groups_v2';
    let reorderMode = false;
    let dragSrcEl = null;
    let touchState = null;
    let defaultOrder = null;
    let initialized = false;

    function haptic(ms) {
        try {
            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                navigator.vibrate(ms || 12);
            }
        } catch (_) {}
    }

    function toast(msg, type) {
        try {
            if (typeof window.showToast === 'function') {
                window.showToast(msg, type || 'success', 2000);
            }
        } catch (_) {}
    }

    const styles = `
    .menu-groups-wrap {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px;
        width: 100%;
    }
    @media (max-width: 860px) {
        .menu-groups-wrap {
            grid-template-columns: 1fr;
            gap: 10px;
        }
    }
    @media (max-width: 600px) {
        .menu-groups-wrap {
            gap: 8px;
        }
        .menu-group {
            padding: 9px 10px 10px;
            border-radius: 13px;
            gap: 7px;
        }
        .menu-group-label {
            font-size: 0.64rem;
            padding-bottom: 5px;
            letter-spacing: 0.5px;
        }
        .menu-group .menu-grid {
            grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)) !important;
            gap: 7px !important;
        }
        .menu-group .menu-card {
            padding: 10px 6px !important;
            min-height: 70px;
            border-radius: 11px !important;
            font-size: 0.72rem !important;
            gap: 5px !important;
        }
    }
    html[data-compact="3"] .menu-group,
    html[data-compact="4"] .menu-group {
        padding: 8px 9px;
        border-radius: 11px;
        gap: 6px;
    }
    html[data-compact="3"] .menu-group .menu-card,
    html[data-compact="4"] .menu-group .menu-card {
        padding: 8px 6px !important;
        min-height: 62px;
    }
    .menu-group {
        background: var(--surface, #ffffff);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 16px;
        padding: 12px 14px 14px;
        box-shadow: var(--shadow, 0 2px 8px rgba(0,0,0,0.04));
        display: flex;
        flex-direction: column;
        gap: 10px;
        transition: border-color 0.2s ease, background-color 0.2s ease, box-shadow 0.2s ease;
    }
    .menu-group-label {
        font-size: 0.72rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.65px;
        color: var(--text-muted, #64748b);
        padding-bottom: 7px;
        border-bottom: 1px solid var(--border, #e2e8f0);
        display: flex;
        align-items: center;
        gap: 7px;
    }
    .menu-group-label::before {
        content: '';
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--primary, #1a73e8);
        flex-shrink: 0;
    }
    .menu-group[data-group-id="claims"] .menu-group-label::before {
        background: var(--accent, #0ea5e9);
    }
    .menu-group[data-group-id="reports"] .menu-group-label::before {
        background: #8b5cf6;
    }
    .menu-group[data-group-id="settings"] .menu-group-label::before {
        background: #64748b;
    }
    .menu-group .menu-grid {
        grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)) !important;
        gap: 10px !important;
        min-height: 44px;
    }
    .menu-group .menu-card {
        background: var(--bg-base, #f8fafc);
        border: 1px solid var(--border, #e2e8f0);
        padding: 14px 10px !important;
        min-height: 92px;
        justify-content: center;
        transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.2s ease, border-color 0.2s ease, opacity 0.2s ease;
    }

    /* ── Professional Toolbar & Hint Pill ── */
    .mr-bar {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 8px;
        width: 100%;
    }
    .mr-hint {
        display: none;
        align-items: center;
        gap: 7px;
        margin-right: auto;
        font-size: 0.74rem;
        font-weight: 600;
        color: var(--primary, #1a73e8);
        background: color-mix(in srgb, var(--primary, #1a73e8) 10%, var(--surface, #ffffff));
        border: 1px solid color-mix(in srgb, var(--primary, #1a73e8) 28%, transparent);
        padding: 5px 12px;
        border-radius: 999px;
        animation: mrFadeIn 0.22s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .mr-hint.visible {
        display: inline-flex;
    }
    .mr-hint-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--primary, #1a73e8);
        flex-shrink: 0;
        animation: mrDotPulse 1.4s ease-in-out infinite;
    }
    @keyframes mrDotPulse {
        0%, 100% { transform: scale(1); opacity: 1; }
        50% { transform: scale(1.35); opacity: 0.55; }
    }
    @keyframes mrFadeIn {
        from { opacity: 0; transform: translateY(-4px); }
        to { opacity: 1; transform: translateY(0); }
    }
    .mr-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 6px 13px;
        font-size: 0.74rem;
        font-weight: 700;
        border-radius: 999px;
        border: 1px solid var(--border, #e2e8f0);
        background: var(--surface, #ffffff);
        color: var(--text-main, #0f172a);
        cursor: pointer;
        box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
        transition: all 0.18s cubic-bezier(0.22, 1, 0.36, 1);
        user-select: none;
        -webkit-user-select: none;
    }
    .mr-btn:hover {
        border-color: var(--primary, #1a73e8);
        color: var(--primary, #1a73e8);
        transform: translateY(-1px);
    }
    .mr-btn:active {
        transform: scale(0.96);
    }
    .mr-btn.mr-btn-subtle {
        color: var(--text-muted, #64748b);
    }
    .mr-btn.active {
        background: var(--primary, #1a73e8);
        border-color: var(--primary, #1a73e8);
        color: #ffffff;
        box-shadow: 0 4px 12px color-mix(in srgb, var(--primary, #1a73e8) 32%, transparent);
    }
    .mr-btn.active:hover {
        color: #ffffff;
        filter: brightness(1.06);
    }
    @media (max-width: 600px) {
        .mr-hint {
            width: 100%;
            margin-right: 0;
            justify-content: center;
            font-size: 0.71rem;
        }
    }

    /* ── Playful Home-Screen Edit Mode ── */
    @keyframes mrWiggleA {
        0%, 100% { transform: rotate(-0.8deg) translateY(0); }
        50% { transform: rotate(0.8deg) translateY(-1px); }
    }
    @keyframes mrWiggleB {
        0%, 100% { transform: rotate(0.8deg) translateY(-1px); }
        50% { transform: rotate(-0.8deg) translateY(0); }
    }
    @keyframes mrPopIn {
        0% { transform: scale(0.9); }
        55% { transform: scale(1.05); }
        100% { transform: scale(1); }
    }
    .menu-groups-wrap.mr-editing .menu-group {
        border: 1.5px dashed color-mix(in srgb, var(--primary, #1a73e8) 42%, var(--border, #e2e8f0));
        background: color-mix(in srgb, var(--primary, #1a73e8) 4%, var(--surface, #ffffff));
    }
    .menu-groups-wrap.mr-editing .menu-group.mr-group-over {
        border-color: var(--primary, #1a73e8);
        background: color-mix(in srgb, var(--primary, #1a73e8) 9%, var(--surface, #ffffff));
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary, #1a73e8) 18%, transparent);
    }
    .menu-groups-wrap.mr-editing .menu-card {
        position: relative;
        cursor: grab;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
        border: 1.5px dashed color-mix(in srgb, var(--primary, #1a73e8) 55%, var(--border, #e2e8f0)) !important;
        animation: mrWiggleA 0.44s ease-in-out infinite;
    }
    .menu-groups-wrap.mr-editing .menu-card:nth-child(2n) {
        animation-name: mrWiggleB;
        animation-delay: 0.08s;
    }
    .menu-groups-wrap.mr-editing .menu-card:active {
        cursor: grabbing;
    }
    .menu-groups-wrap.mr-editing .menu-card.mr-dragging {
        opacity: 0.35;
        transform: scale(0.94);
        animation: none;
    }
    .menu-groups-wrap.mr-editing .menu-card.mr-over {
        animation: none;
        border-style: solid !important;
        border-color: var(--primary, #1a73e8) !important;
        background: color-mix(in srgb, var(--primary, #1a73e8) 12%, var(--surface, #ffffff)) !important;
        box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary, #1a73e8) 28%, transparent);
        transform: scale(1.03);
    }
    .menu-card.mr-pop {
        animation: mrPopIn 0.28s cubic-bezier(0.34, 1.56, 0.64, 1) !important;
    }

    /* ── Floating Ghost Card (Touch Drag) ── */
    .mr-ghost {
        position: fixed;
        z-index: 999999;
        pointer-events: none;
        transform: scale(1.07) rotate(2deg);
        opacity: 0.96;
        box-shadow: 0 18px 36px rgba(15, 23, 42, 0.28), 0 0 0 2px var(--primary, #1a73e8) !important;
        border-color: var(--primary, #1a73e8) !important;
        border-style: solid !important;
        background: var(--surface, #ffffff) !important;
        border-radius: 14px !important;
        margin: 0 !important;
        animation: none !important;
    }
    .mr-ghost .mr-card-controls,
    .mr-ghost .mr-drag-badge {
        display: none !important;
    }

    /* ── Friendly Controls on Each Tile in Edit Mode ── */
    .mr-drag-badge {
        position: absolute;
        top: 5px;
        left: 5px;
        display: none;
        align-items: center;
        justify-content: center;
        width: 22px;
        height: 22px;
        border-radius: 50%;
        background: color-mix(in srgb, var(--primary, #1a73e8) 14%, var(--surface, #ffffff));
        color: var(--primary, #1a73e8);
        pointer-events: none;
        z-index: 9;
    }
    .menu-groups-wrap.mr-editing .mr-drag-badge {
        display: inline-flex;
    }
    .mr-card-controls {
        position: absolute;
        top: 5px;
        right: 5px;
        display: none;
        gap: 3px;
        z-index: 10;
    }
    .menu-groups-wrap.mr-editing .mr-card-controls {
        display: flex;
    }
    .mr-move-btn {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        border: 1px solid var(--border, #e2e8f0);
        background: var(--surface, #ffffff);
        color: var(--text-main, #0f172a);
        font-size: 0.65rem;
        font-weight: 800;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        box-shadow: 0 2px 5px rgba(15, 23, 42, 0.14);
        transition: transform 0.12s ease, background-color 0.15s ease, color 0.15s ease;
    }
    .mr-move-btn:hover,
    .mr-move-btn:active {
        background: var(--primary, #1a73e8);
        color: #ffffff;
        border-color: var(--primary, #1a73e8);
        transform: scale(1.08);
    }
    `;

    function injectStyles() {
        const existing = document.getElementById('mr-module-styles');
        if (existing) {
            existing.textContent = styles;
            return;
        }
        const styleEl = document.createElement('style');
        styleEl.id = 'mr-module-styles';
        styleEl.textContent = styles;
        document.head.appendChild(styleEl);
    }

    function getTileId(card) {
        if (card.dataset.tileId) return card.dataset.tileId;
        const label = card.querySelector('span');
        const id = label ? label.textContent.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_') : '';
        card.dataset.tileId = id;
        return id;
    }

    function snapshotOrder(wrap) {
        const data = {};
        wrap.querySelectorAll('.menu-group').forEach(grp => {
            const gid = grp.getAttribute('data-group-id');
            if (!gid) return;
            data[gid] = Array.from(grp.querySelectorAll('.menu-card')).map(getTileId).filter(Boolean);
        });
        return data;
    }

    function saveCurrentOrder(wrap) {
        try {
            const json = JSON.stringify(snapshotOrder(wrap));
            localStorage.setItem(STORAGE_KEY, json);
            if (window.UserPrefsSync && typeof window.UserPrefsSync.pushKeys === 'function') {
                window.UserPrefsSync.pushKeys({ [STORAGE_KEY]: json }).then(ok => {
                    if (!ok && navigator.onLine && typeof window.showToast === 'function') {
                        const reason = typeof window.UserPrefsSync.getLastError === 'function' ? window.UserPrefsSync.getLastError() : '';
                        window.showToast(reason ? `Menu order sync failed: ${reason}` : 'Could not sync menu order to server.', 'warning', 3000);
                    }
                });
            }
        } catch (_) {}
    }

    function applyOrderObject(wrap, orderObj) {
        if (!orderObj || typeof orderObj !== 'object') return;
        const allCards = Array.from(wrap.querySelectorAll('.menu-card'));
        const byId = new Map();
        allCards.forEach(c => byId.set(getTileId(c), c));
        const placed = new Set();

        wrap.querySelectorAll('.menu-group').forEach(grp => {
            const gid = grp.getAttribute('data-group-id');
            const grid = grp.querySelector('.menu-grid');
            if (!gid || !grid || !Array.isArray(orderObj[gid])) return;

            orderObj[gid].forEach(id => {
                const card = byId.get(id);
                if (card) {
                    grid.appendChild(card);
                    placed.add(card);
                }
            });
        });

        allCards.forEach(c => {
            if (!placed.has(c) && c.parentElement) {
                c.parentElement.appendChild(c);
            }
        });
    }

    function applySavedOrder(wrap) {
        let saved = null;
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) saved = JSON.parse(raw);
        } catch (_) {}
        if (saved) applyOrderObject(wrap, saved);
    }

    function popCard(card) {
        card.classList.remove('mr-pop');
        void card.offsetWidth;
        card.classList.add('mr-pop');
        setTimeout(() => card.classList.remove('mr-pop'), 320);
    }

    function placeRelative(src, target) {
        if (!src || !target || src === target) return false;
        const dstGrid = target.parentElement;
        if (!dstGrid) return false;
        if (src.parentElement === dstGrid) {
            const list = Array.from(dstGrid.querySelectorAll('.menu-card'));
            if (list.indexOf(src) < list.indexOf(target)) {
                dstGrid.insertBefore(src, target.nextSibling);
            } else {
                dstGrid.insertBefore(src, target);
            }
        } else {
            dstGrid.insertBefore(src, target);
        }
        return true;
    }

    function clearDropHighlights(wrap) {
        wrap.querySelectorAll('.menu-card.mr-over').forEach(c => c.classList.remove('mr-over'));
        wrap.querySelectorAll('.menu-group.mr-group-over').forEach(g => g.classList.remove('mr-group-over'));
    }

    function attachCardControls(wrap) {
        const allCards = Array.from(wrap.querySelectorAll('.menu-card'));
        const allGrids = Array.from(wrap.querySelectorAll('.menu-grid'));

        allGrids.forEach(grid => {
            if (!grid.dataset.mrGridBound) {
                grid.dataset.mrGridBound = '1';
                grid.addEventListener('dragover', function (e) {
                    if (!reorderMode) return;
                    e.preventDefault();
                    const grp = this.closest('.menu-group');
                    if (grp) grp.classList.add('mr-group-over');
                });
                grid.addEventListener('dragleave', function (e) {
                    if (!this.contains(e.relatedTarget)) {
                        const grp = this.closest('.menu-group');
                        if (grp) grp.classList.remove('mr-group-over');
                    }
                });
                grid.addEventListener('drop', function (e) {
                    if (!reorderMode || !dragSrcEl) return;
                    const grp = this.closest('.menu-group');
                    if (grp) grp.classList.remove('mr-group-over');
                    if (e.target === this) {
                        e.preventDefault();
                        this.appendChild(dragSrcEl);
                        popCard(dragSrcEl);
                        saveCurrentOrder(wrap);
                        haptic(14);
                    }
                });
            }
        });

        allCards.forEach(card => {
            getTileId(card);

            if (!card.querySelector('.mr-drag-badge')) {
                const badge = document.createElement('span');
                badge.className = 'mr-drag-badge';
                badge.setAttribute('aria-hidden', 'true');
                badge.innerHTML = '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="2"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/><circle cx="15" cy="18" r="2"/></svg>';
                card.appendChild(badge);
            }

            if (!card.querySelector('.mr-card-controls')) {
                const ctrl = document.createElement('div');
                ctrl.className = 'mr-card-controls';
                ctrl.innerHTML = `
                    <button type="button" class="mr-move-btn mr-left" title="Move Left / Up" aria-label="Move left">&#9664;</button>
                    <button type="button" class="mr-move-btn mr-right" title="Move Right / Down" aria-label="Move right">&#9654;</button>
                `;
                ctrl.querySelector('.mr-left').addEventListener('click', function (e) {
                    e.stopPropagation();
                    e.preventDefault();
                    const grid = card.parentElement;
                    const prev = card.previousElementSibling;
                    if (prev && prev.classList.contains('menu-card')) {
                        grid.insertBefore(card, prev);
                    } else {
                        const gIdx = allGrids.indexOf(grid);
                        if (gIdx > 0) allGrids[gIdx - 1].appendChild(card);
                    }
                    popCard(card);
                    saveCurrentOrder(wrap);
                    haptic(10);
                });
                ctrl.querySelector('.mr-right').addEventListener('click', function (e) {
                    e.stopPropagation();
                    e.preventDefault();
                    const grid = card.parentElement;
                    const next = card.nextElementSibling;
                    if (next && next.classList.contains('menu-card')) {
                        grid.insertBefore(next, card);
                    } else {
                        const gIdx = allGrids.indexOf(grid);
                        if (gIdx !== -1 && gIdx < allGrids.length - 1) {
                            const targetGrid = allGrids[gIdx + 1];
                            targetGrid.insertBefore(card, targetGrid.firstChild);
                        }
                    }
                    popCard(card);
                    saveCurrentOrder(wrap);
                    haptic(10);
                });
                card.appendChild(ctrl);
            }

            if (!card.dataset.mrBound) {
                card.dataset.mrBound = '1';
                card.addEventListener('click', function (e) {
                    if (reorderMode) {
                        e.stopImmediatePropagation();
                        e.preventDefault();
                    }
                }, true);

                // Desktop HTML5 Drag & Drop
                card.addEventListener('dragstart', function (e) {
                    if (!reorderMode) { e.preventDefault(); return; }
                    dragSrcEl = this;
                    this.classList.add('mr-dragging');
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', getTileId(this));
                    haptic(10);
                });
                card.addEventListener('dragover', function (e) {
                    if (!reorderMode) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    this.classList.add('mr-over');
                });
                card.addEventListener('dragleave', function () {
                    this.classList.remove('mr-over');
                });
                card.addEventListener('drop', function (e) {
                    if (!reorderMode) return;
                    e.stopPropagation();
                    e.preventDefault();
                    clearDropHighlights(wrap);
                    if (placeRelative(dragSrcEl, this)) {
                        popCard(dragSrcEl);
                        saveCurrentOrder(wrap);
                        haptic(15);
                    }
                });
                card.addEventListener('dragend', function () {
                    this.classList.remove('mr-dragging');
                    clearDropHighlights(wrap);
                    dragSrcEl = null;
                });

                // Mobile Touch Drag & Drop (smooth floating card + haptic tick)
                card.addEventListener('touchstart', function (e) {
                    if (!reorderMode) return;
                    if (e.target.closest('.mr-card-controls')) return;
                    if (e.touches.length !== 1) return;
                    const t = e.touches[0];
                    const rect = this.getBoundingClientRect();
                    touchState = {
                        src: this,
                        startX: t.clientX,
                        startY: t.clientY,
                        offsetX: t.clientX - rect.left,
                        offsetY: t.clientY - rect.top,
                        width: rect.width,
                        height: rect.height,
                        ghost: null,
                        active: false,
                        overCard: null,
                        overGroup: null
                    };
                }, { passive: true });

                card.addEventListener('touchmove', function (e) {
                    if (!reorderMode || !touchState || touchState.src !== this) return;
                    const t = e.touches[0];
                    const dx = t.clientX - touchState.startX;
                    const dy = t.clientY - touchState.startY;
                    if (!touchState.active && Math.hypot(dx, dy) < 8) return;
                    e.preventDefault();

                    if (!touchState.active) {
                        touchState.active = true;
                        const ghost = this.cloneNode(true);
                        ghost.classList.add('mr-ghost');
                        ghost.style.width = touchState.width + 'px';
                        ghost.style.height = touchState.height + 'px';
                        document.body.appendChild(ghost);
                        touchState.ghost = ghost;
                        this.classList.add('mr-dragging');
                        haptic(14);
                    }

                    touchState.ghost.style.left = (t.clientX - touchState.offsetX) + 'px';
                    touchState.ghost.style.top = (t.clientY - touchState.offsetY) + 'px';

                    // Highlight drop target under finger
                    const el = document.elementFromPoint(t.clientX, t.clientY);
                    const targetCard = el && el.closest('.menu-card');
                    const targetGroup = el && el.closest('.menu-group');

                    clearDropHighlights(wrap);
                    if (targetCard && targetCard !== touchState.src && wrap.contains(targetCard)) {
                        targetCard.classList.add('mr-over');
                        touchState.overCard = targetCard;
                        touchState.overGroup = null;
                    } else if (targetGroup && wrap.contains(targetGroup)) {
                        targetGroup.classList.add('mr-group-over');
                        touchState.overCard = null;
                        touchState.overGroup = targetGroup;
                    } else {
                        touchState.overCard = null;
                        touchState.overGroup = null;
                    }
                }, { passive: false });

                const finishTouch = function () {
                    if (!touchState || touchState.src !== card) return;
                    const st = touchState;
                    touchState = null;
                    if (st.ghost && st.ghost.parentNode) st.ghost.parentNode.removeChild(st.ghost);
                    st.src.classList.remove('mr-dragging');
                    clearDropHighlights(wrap);
                    if (!st.active) return;

                    let moved = false;
                    if (st.overCard && placeRelative(st.src, st.overCard)) {
                        moved = true;
                    } else if (st.overGroup) {
                        const grid = st.overGroup.querySelector('.menu-grid');
                        if (grid) {
                            grid.appendChild(st.src);
                            moved = true;
                        }
                    }
                    if (moved) {
                        popCard(st.src);
                        saveCurrentOrder(wrap);
                        haptic(16);
                    }
                };

                card.addEventListener('touchend', finishTouch);
                card.addEventListener('touchcancel', finishTouch);
            }
        });
    }

    function injectToolbar(wrap) {
        if (document.getElementById('mr-toolbar')) return;
        const bar = document.createElement('div');
        bar.id = 'mr-toolbar';
        bar.className = 'mr-bar';
        bar.innerHTML = `
            <span class="mr-hint" id="mr-hint">
                <span class="mr-hint-dot"></span>
                <span>Drag any tile or tap arrows — saves automatically!</span>
            </span>
            <button type="button" class="mr-btn mr-btn-subtle" id="mr-reset-btn" style="display:none;" title="Restore default tile order">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="1 4 1 10 7 10"></polyline>
                    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
                </svg>
                <span>Reset</span>
            </button>
            <button type="button" class="mr-btn" id="mr-toggle-btn" title="Arrange home screen tiles">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="9" cy="6" r="1.4" fill="currentColor"></circle>
                    <circle cx="15" cy="6" r="1.4" fill="currentColor"></circle>
                    <circle cx="9" cy="12" r="1.4" fill="currentColor"></circle>
                    <circle cx="15" cy="12" r="1.4" fill="currentColor"></circle>
                    <circle cx="9" cy="18" r="1.4" fill="currentColor"></circle>
                    <circle cx="15" cy="18" r="1.4" fill="currentColor"></circle>
                </svg>
                <span>Arrange</span>
            </button>
        `;
        wrap.parentNode.insertBefore(bar, wrap);

        const toggleBtn = document.getElementById('mr-toggle-btn');
        const resetBtn = document.getElementById('mr-reset-btn');
        const hintEl = document.getElementById('mr-hint');

        toggleBtn.addEventListener('click', function () {
            reorderMode = !reorderMode;
            wrap.classList.toggle('mr-editing', reorderMode);
            toggleBtn.classList.toggle('active', reorderMode);
            toggleBtn.querySelector('span').textContent = reorderMode ? 'Done' : 'Arrange';
            resetBtn.style.display = reorderMode ? 'inline-flex' : 'none';
            if (hintEl) hintEl.classList.toggle('visible', reorderMode);
            wrap.querySelectorAll('.menu-card').forEach(c => {
                c.setAttribute('draggable', reorderMode ? 'true' : 'false');
            });
            haptic(reorderMode ? 12 : 18);
            if (!reorderMode) {
                clearDropHighlights(wrap);
                saveCurrentOrder(wrap);
                toast('Home layout saved!', 'success');
            }
        });

        resetBtn.addEventListener('click', function () {
            try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
            if (defaultOrder) {
                applyOrderObject(wrap, defaultOrder);
                wrap.querySelectorAll('.menu-card').forEach(popCard);
                haptic(16);
                toast('Default home layout restored.', 'success');
            } else {
                window.location.reload();
            }
        });
    }

    function init() {
        if (initialized) return;
        const wrap = document.getElementById('menu-groups-wrap') || document.querySelector('#screen-menu .menu-grid');
        if (!wrap) return;
        initialized = true;
        defaultOrder = snapshotOrder(wrap);
        injectStyles();
        applySavedOrder(wrap);
        attachCardControls(wrap);
        injectToolbar(wrap);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        name: 'MenuReorderModule',
        version: '2.0.0',
        init: init
    };
}));
