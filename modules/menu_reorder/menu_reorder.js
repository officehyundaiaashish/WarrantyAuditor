/**
 * Warranty Auditor — Home Menu Tile Reorder Module
 * Supports grouped menu sections, drag & drop or arrow reordering
 * within and across groups, and persists custom order in localStorage.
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
    let initialized = false;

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
            min-height: 68px;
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
        min-height: 60px;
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
        background: var(--primary, #2ab5a5);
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
    }
    .menu-group .menu-card {
        background: var(--bg-base, #f8fafc);
        border: 1px solid var(--border, #e2e8f0);
        padding: 14px 10px !important;
        min-height: 92px;
        justify-content: center;
    }
    .mr-bar {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
        margin-bottom: 2px;
    }
    .mr-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 3px 9px;
        font-size: 0.7rem;
        font-weight: 600;
        border-radius: 999px;
        border: 1px solid transparent;
        background: transparent;
        color: var(--text-muted, #64748b);
        opacity: 0.5;
        cursor: pointer;
        transition: all 0.15s ease;
    }
    .mr-btn:hover {
        opacity: 1;
        background: var(--surface, #ffffff);
        border-color: var(--border, #e2e8f0);
        color: var(--primary, #2ab5a5);
    }
    .mr-btn.active {
        opacity: 1;
        background: var(--primary, #2ab5a5);
        border-color: var(--primary, #2ab5a5);
        color: #ffffff;
    }
    .menu-groups-wrap.mr-editing .menu-card {
        position: relative;
        cursor: grab;
        border: 1.5px dashed var(--primary, #2ab5a5) !important;
        animation: mrPulse 1.6s ease-in-out infinite;
    }
    .menu-groups-wrap.mr-editing .menu-group {
        padding: 8px 10px;
        border-radius: 14px;
        background: rgba(42, 181, 165, 0.03);
        border: 1px dashed rgba(42, 181, 165, 0.25);
    }
    .menu-groups-wrap.mr-editing .menu-card.mr-dragging {
        opacity: 0.45;
        transform: scale(0.96);
    }
    .menu-groups-wrap.mr-editing .menu-card.mr-over {
        border-color: var(--accent, #0ea5e9) !important;
        box-shadow: 0 0 0 3px rgba(14, 165, 233, 0.2);
    }
    @keyframes mrPulse {
        0%, 100% { transform: translateY(0); }
        50% { transform: translateY(-1.5px); }
    }
    .mr-card-controls {
        position: absolute;
        top: 6px;
        right: 6px;
        display: none;
        gap: 4px;
        z-index: 10;
    }
    .menu-groups-wrap.mr-editing .mr-card-controls {
        display: flex;
    }
    .mr-move-btn {
        width: 22px;
        height: 22px;
        border-radius: 6px;
        border: 1px solid var(--border, #e2e8f0);
        background: var(--surface, #ffffff);
        color: var(--text-main, #0f172a);
        font-size: 0.7rem;
        font-weight: 800;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        box-shadow: 0 1px 3px rgba(0,0,0,0.12);
    }
    .mr-move-btn:hover {
        background: var(--primary, #2ab5a5);
        color: #ffffff;
        border-color: var(--primary, #2ab5a5);
    }
    `;

    function injectStyles() {
        if (document.getElementById('mr-module-styles')) return;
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

    function saveCurrentOrder(wrap) {
        const data = {};
        wrap.querySelectorAll('.menu-group').forEach(grp => {
            const gid = grp.getAttribute('data-group-id');
            if (!gid) return;
            data[gid] = Array.from(grp.querySelectorAll('.menu-card')).map(getTileId).filter(Boolean);
        });
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        } catch (e) { }
    }

    function applySavedOrder(wrap) {
        let saved = null;
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) saved = JSON.parse(raw);
        } catch (e) { }
        if (!saved || typeof saved !== 'object') return;

        const allCards = Array.from(wrap.querySelectorAll('.menu-card'));
        const byId = new Map();
        allCards.forEach(c => byId.set(getTileId(c), c));
        const placed = new Set();

        wrap.querySelectorAll('.menu-group').forEach(grp => {
            const gid = grp.getAttribute('data-group-id');
            const grid = grp.querySelector('.menu-grid');
            if (!gid || !grid || !Array.isArray(saved[gid])) return;

            saved[gid].forEach(id => {
                const card = byId.get(id);
                if (card) {
                    grid.appendChild(card);
                    placed.add(card);
                }
            });
        });

        // Any newly added cards not in saved config stay in their default group
        allCards.forEach(c => {
            if (!placed.has(c) && c.parentElement) {
                c.parentElement.appendChild(c);
            }
        });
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
                });
                grid.addEventListener('drop', function (e) {
                    if (!reorderMode || !dragSrcEl) return;
                    if (e.target === this) {
                        e.preventDefault();
                        this.appendChild(dragSrcEl);
                        saveCurrentOrder(wrap);
                    }
                });
            }
        });

        allCards.forEach(card => {
            getTileId(card);

            if (!card.querySelector('.mr-card-controls')) {
                const ctrl = document.createElement('div');
                ctrl.className = 'mr-card-controls';
                ctrl.innerHTML = `
                    <button type="button" class="mr-move-btn mr-left" title="Move Left / Up">&#9664;</button>
                    <button type="button" class="mr-move-btn mr-right" title="Move Right / Down">&#9654;</button>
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
                    saveCurrentOrder(wrap);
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
                    saveCurrentOrder(wrap);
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

                card.addEventListener('dragstart', function (e) {
                    if (!reorderMode) { e.preventDefault(); return; }
                    dragSrcEl = this;
                    this.classList.add('mr-dragging');
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', getTileId(this));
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
                    this.classList.remove('mr-over');
                    if (dragSrcEl && dragSrcEl !== this) {
                        const dstGrid = this.parentElement;
                        if (dragSrcEl.parentElement === dstGrid) {
                            const list = Array.from(dstGrid.querySelectorAll('.menu-card'));
                            if (list.indexOf(dragSrcEl) < list.indexOf(this)) {
                                dstGrid.insertBefore(dragSrcEl, this.nextSibling);
                            } else {
                                dstGrid.insertBefore(dragSrcEl, this);
                            }
                        } else {
                            dstGrid.insertBefore(dragSrcEl, this);
                        }
                        saveCurrentOrder(wrap);
                    }
                });
                card.addEventListener('dragend', function () {
                    this.classList.remove('mr-dragging');
                    wrap.querySelectorAll('.menu-card').forEach(c => c.classList.remove('mr-over'));
                    dragSrcEl = null;
                });
            }
        });
    }

    function injectToolbar(wrap) {
        if (document.getElementById('mr-toolbar')) return;
        const bar = document.createElement('div');
        bar.id = 'mr-toolbar';
        bar.className = 'mr-bar';
        bar.innerHTML = `
            <button type="button" class="mr-btn" id="mr-reset-btn" style="display:none;" title="Reset to default tab order">Reset Order</button>
            <button type="button" class="mr-btn" id="mr-toggle-btn" title="Rearrange menu tabs">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="8" y1="6" x2="21" y2="6"></line>
                    <line x1="8" y1="12" x2="21" y2="12"></line>
                    <line x1="8" y1="18" x2="21" y2="18"></line>
                    <line x1="3" y1="6" x2="3.01" y2="6"></line>
                    <line x1="3" y1="12" x2="3.01" y2="12"></line>
                    <line x1="3" y1="18" x2="3.01" y2="18"></line>
                </svg>
                <span>Reorder Tabs</span>
            </button>
        `;
        wrap.parentNode.insertBefore(bar, wrap);

        const toggleBtn = document.getElementById('mr-toggle-btn');
        const resetBtn = document.getElementById('mr-reset-btn');

        toggleBtn.addEventListener('click', function () {
            reorderMode = !reorderMode;
            wrap.classList.toggle('mr-editing', reorderMode);
            toggleBtn.classList.toggle('active', reorderMode);
            toggleBtn.querySelector('span').textContent = reorderMode ? 'Done Reordering' : 'Reorder Tabs';
            resetBtn.style.display = reorderMode ? 'inline-flex' : 'none';
            wrap.querySelectorAll('.menu-card').forEach(c => {
                c.setAttribute('draggable', reorderMode ? 'true' : 'false');
            });
            if (!reorderMode) {
                saveCurrentOrder(wrap);
                if (typeof window.showToast === 'function') {
                    window.showToast('Tab order saved.', 'success', 2000);
                }
            }
        });

        resetBtn.addEventListener('click', function () {
            localStorage.removeItem(STORAGE_KEY);
            window.location.reload();
        });
    }

    function init() {
        if (initialized) return;
        const wrap = document.getElementById('menu-groups-wrap') || document.querySelector('#screen-menu .menu-grid');
        if (!wrap) return;
        initialized = true;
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
        version: '1.1.0',
        init: init
    };
}));
