// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 14 — MONTH PICKER COMPONENT
        // ═══════════════════════════════════════════════════════ââ€¢
        function _mpInit(wrapperId) {
            if (!_mpState[wrapperId]) {
                const now = new Date();
                _mpState[wrapperId] = { year: now.getFullYear(), month: now.getMonth() };
            }
        }

        function renderMonthGrid(wrapperId) {
            _mpInit(wrapperId);
            const state = _mpState[wrapperId];
            const now = new Date();
            const container = document.getElementById(wrapperId + '-months');
            const yearLabel = document.getElementById(wrapperId + '-year');
            if (!container || !yearLabel) return;

            yearLabel.innerText = state.year;

            // Get currently selected month for this picker (from hidden input)
            const wrapper = document.getElementById(wrapperId);
            const targetId = wrapper.getAttribute('data-target');
            const hiddenVal = document.getElementById(targetId).value; // YYYY-MM-DD or ''
            let selMonth = -1, selYear = -1;
            if (hiddenVal) {
                const d = new Date(hiddenVal);
                selMonth = d.getMonth(); selYear = d.getFullYear();
            }

            container.innerHTML = '';
            MP_MONTHS.forEach((name, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'mp-month-btn';
                btn.innerText = name;

                const isSelected = (idx === selMonth && state.year === selYear);
                const isCurrent = (idx === now.getMonth() && state.year === now.getFullYear());
                if (isSelected) btn.classList.add('selected');
                if (isCurrent && !isSelected) btn.classList.add('current-month');

                btn.onclick = (e) => {
                    e.stopPropagation();
                    selectMonth(wrapperId, state.year, idx);
                };
                container.appendChild(btn);
            });
        }

        function clearDashMonthRange() {
            const rf = document.getElementById('dash-range-from');
            const rt = document.getElementById('dash-range-to');
            if (rf) rf.value = '';
            if (rt) rt.value = '';
            ['mp-dash-from', 'mp-dash-to'].forEach(id => {
                const lbl = document.getElementById(id + '-label');
                if (lbl) { lbl.innerText = 'Select month'; lbl.classList.add('placeholder'); }
                if (typeof _mpState === 'object' && _mpState[id]) delete _mpState[id];
            });
            const scopeVal = document.getElementById('dash-scope')?.value || '';
            if (scopeVal === '__all__' && typeof loadDashboardMonth === 'function') {
                loadDashboardMonth('__all__');
            }
        }

        function _closeMonthPicker(w) {
            if (!w || !w.classList.contains('open')) return;
            w.classList.remove('open');
            if (w._mpCloseTimer) clearTimeout(w._mpCloseTimer);
            w.classList.add('is-closing');
            w._mpCloseTimer = setTimeout(() => { w._mpCloseTimer = null; w.classList.remove('is-closing'); }, 160);
        }

        function toggleMonthPicker(wrapperId) {
            const wrapper = document.getElementById(wrapperId);
            const isOpen = wrapper.classList.contains('open');

            // Close all pickers smoothly
            document.querySelectorAll('.mp-wrapper.open').forEach(w => _closeMonthPicker(w));

            if (!isOpen) {
                if (wrapper._mpCloseTimer) { clearTimeout(wrapper._mpCloseTimer); wrapper._mpCloseTimer = null; }
                wrapper.classList.remove('is-closing');
                _mpInit(wrapperId);
                renderMonthGrid(wrapperId);
                wrapper.classList.add('open');
            }
        }

        function shiftYear(wrapperId, delta) {
            _mpInit(wrapperId);
            _mpState[wrapperId].year += delta;
            renderMonthGrid(wrapperId);
        }

        function selectMonth(wrapperId, year, monthIdx) {
            // Build YYYY-MM-DD value (first day of month)
            const mm = String(monthIdx + 1).padStart(2, '0');
            const firstDay = `${year}-${mm}-01`;
            // Last day of month (local calendar date — avoid toISOString() UTC shift in IST)
            const lastDayNum = new Date(year, monthIdx + 1, 0).getDate();
            const lastDay = `${year}-${mm}-${String(lastDayNum).padStart(2, '0')}`;

            const wrapper = document.getElementById(wrapperId);
            const targetId = wrapper.getAttribute('data-target');

            // Set hidden input value: from = first day, to = last day
            const hiddenInput = document.getElementById(targetId);
            if (hiddenInput) {
                if (targetId === 'audit-from' || targetId === 'dash-range-from') hiddenInput.value = firstDay;
                else hiddenInput.value = lastDay;
            }
            if (targetId === 'dash-range-from' || targetId === 'dash-range-to') {
                setTimeout(() => {
                    const scopeVal = document.getElementById('dash-scope')?.value || '';
                    if (scopeVal === '__all__' && typeof loadDashboardMonth === 'function') {
                        loadDashboardMonth('__all__');
                    }
                }, 200);
            }

            // Update display label with animation
            const label = document.getElementById(wrapperId + '-label');
            label.classList.remove('placeholder');
            label.style.opacity = '0';
            label.style.transform = 'translateY(4px)';
            setTimeout(() => {
                label.innerText = MP_MONTHS[monthIdx] + ' ' + year;
                label.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
                label.style.opacity = '1';
                label.style.transform = 'translateY(0)';
            }, 80);

            // Update internal state
            _mpState[wrapperId] = { year, month: monthIdx };

            // Close picker with slight delay for selection animation
            setTimeout(() => {
                _closeMonthPicker(wrapper);
            }, 180);

            // Re-render to show selection
            renderMonthGrid(wrapperId);
        }

        function setMonthPickerValue(wrapperId, year, monthIdx) {
            _mpInit(wrapperId);
            _mpState[wrapperId] = { year, month: monthIdx };
            const label = document.getElementById(wrapperId + '-label');
            if (label) {
                label.classList.remove('placeholder');
                label.innerText = MP_MONTHS[monthIdx] + ' ' + year;
            }
            renderMonthGrid(wrapperId);
        }

        // Close picker on outside click
        document.addEventListener('click', function (e) {
            if (!e.target.closest('.mp-wrapper')) {
                document.querySelectorAll('.mp-wrapper.open').forEach(w => _closeMonthPicker(w));
            }
        });

        // Initialize labels as placeholder style on load
        document.addEventListener('DOMContentLoaded', function () {
            ['mp-from', 'mp-to'].forEach(id => {
                const lbl = document.getElementById(id + '-label');
                if (lbl && lbl.innerText === 'Select month') lbl.classList.add('placeholder');
            });
        });

        document.addEventListener('keydown', function (e) {
            const workspaceActive = document.getElementById('screen-workspace').classList.contains('active');
            const dashboardActive = document.getElementById('screen-dashboard').classList.contains('active');
            const menuActive = document.getElementById('screen-menu').classList.contains('active');
            const modalOpen = document.getElementById('audit-modal').classList.contains('active');
            const dialogOpen = document.getElementById('app-dialog').classList.contains('active');
            const shortcutOpen = document.getElementById('shortcut-overlay').classList.contains('active');
            const openDropdown = document.querySelector('.custom-select-wrapper.open');

            // --- Shortcut overlay: ? to toggle, Escape to close ---
            if (shortcutOpen) {
                if (e.key === 'Escape') { e.preventDefault(); toggleShortcutOverlay(); }
                return;
            }

            // --- ? anywhere = open shortcut help (#20) ---
            if (e.key === '?' && !dialogOpen && !modalOpen && !document.activeElement.matches('input, textarea')) {
                e.preventDefault(); toggleShortcutOverlay(); return;
            }

            // --- Dropdown keyboard navigation (#16, 17, 18) ---
            if (openDropdown) {
                const opts = Array.from(openDropdown.querySelectorAll('.custom-option'));
                const focused = openDropdown.querySelector('.custom-option.kb-focus');
                const idx = focused ? opts.indexOf(focused) : opts.findIndex(o => o.classList.contains('selected'));
                if (e.key === 'Escape') {
                    e.preventDefault();
                    document.querySelectorAll('.custom-select-wrapper').forEach(w => w.classList.remove('open'));
                    return;
                }
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    const next = opts[Math.min(idx + 1, opts.length - 1)];
                    opts.forEach(o => o.classList.remove('kb-focus'));
                    next.classList.add('kb-focus');
                    next.scrollIntoView({ block: 'nearest' });
                    return;
                }
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    const prev = opts[Math.max(idx - 1, 0)];
                    opts.forEach(o => o.classList.remove('kb-focus'));
                    prev.classList.add('kb-focus');
                    prev.scrollIntoView({ block: 'nearest' });
                    return;
                }
                if (e.key === 'Enter') {
                    e.preventDefault();
                    const target = focused || opts[Math.max(idx, 0)];
                    if (target) { opts.forEach(o => o.classList.remove('kb-focus')); target.click(); }
                    return;
                }
            }

            // --- Dialog keyboard: Enter = Confirm, Escape = Cancel ---
            if (dialogOpen) {
                if (e.key === 'Escape') {
                    e.preventDefault();
                    const noBtn = document.getElementById('dialog-btn-no');
                    if (noBtn && noBtn.style.display !== 'none') { noBtn.click(); }
                    else { document.getElementById('dialog-btn-yes').click(); }
                }
                if (e.key === 'Enter') {
                    e.preventDefault();
                    document.getElementById('dialog-btn-yes').click();
                }
                return;
            }

            // --- Audit modal bindings ---
            if (modalOpen) {
                const activeEl = document.activeElement;
                if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }

                // --- Tab Focus Trap ---
                if (e.key === 'Tab') {
                    const focusable = Array.from(document.getElementById('audit-modal').querySelectorAll('button, [tabindex="0"], input, select, textarea')).filter(el => el.offsetParent !== null);
                    if (focusable.length > 0) {
                        const first = focusable[0];
                        const last = focusable[focusable.length - 1];
                        if (e.shiftKey && activeEl === first) { e.preventDefault(); last.focus(); return; }
                        if (!e.shiftKey && activeEl === last) { e.preventDefault(); first.focus(); return; }
                    }
                }

                // --- ArrowDown/ArrowUp anywhere in modal (when dropdown is closed) opens the dropdown trigger ---
                if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !openDropdown) {
                    if (activeEl && (activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'INPUT')) {
                        // Allow default input behavior
                    } else {
                        e.preventDefault();
                        const trigger = document.querySelector('#audit-modal .custom-select-trigger');
                        if (trigger) {
                            trigger.click();
                            return;
                        }
                    }
                }

                if (e.key === 'Enter') {
                    e.preventDefault();
                    if (activeEl && activeEl.tagName === 'TEXTAREA') return; // Allow newline
                    if (activeEl && activeEl.classList.contains('custom-select-trigger')) {
                        activeEl.click();
                        return;
                    }
                    saveClaimAudit();
                }
                return;
            }

            // --- Escape: back to menu from any simple screen (#1, 3, 4, 5, 6, 7) ---
            if (e.key === 'Escape') {
                e.preventDefault();
                if (workspaceActive) { requestExitWorkspace(); return; } // #8
                const screens = ['screen-dashboard', 'screen-archive', 'screen-reports', 'screen-security', 'screen-backup', 'screen-settings', 'screen-new-audit', 'screen-audit-rules', 'screen-batch-decoder', 'screen-freight-claims', 'screen-sublet-claims', 'screen-ndms-claims', 'screen-ndms-portal', 'screen-photo-storage'];
                for (const sid of screens) {
                    if (document.getElementById(sid).classList.contains('active')) {
                        showScreen('screen-menu'); return;
                    }
                }
            }

            // --- Dashboard: search autofocus + arrow pagination (#12) ---
            if (dashboardActive) {
                const dashSearch = document.getElementById('dash-search');
                const isTyping = document.activeElement === dashSearch;
                const canDashPaginate = !openDropdown && !e.ctrlKey && !e.altKey && !e.metaKey && (!isTyping || !dashSearch || dashSearch.value === '');
                if ((e.key === 'ArrowLeft' || e.key === 'PageUp') && canDashPaginate) { e.preventDefault(); changeDashPage(-1); return; }
                if ((e.key === 'ArrowRight' || e.key === 'PageDown') && canDashPaginate) { e.preventDefault(); changeDashPage(1); return; }
                if (!isTyping && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
                    e.preventDefault(); dashSearch.focus(); dashSearch.value += e.key; handleDashSearch(); return;
                }
                if (!isTyping && e.key === 'Backspace') { e.preventDefault(); dashSearch.focus(); return; }
            }

            // --- Archive (Drafts & Previous Audits): arrow pagination ---
            const archiveActive = document.getElementById('screen-archive')?.classList.contains('active');
            if (archiveActive && !openDropdown && !e.ctrlKey && !e.altKey && !e.metaKey) {
                const activeEl = document.activeElement;
                const isEditable = activeEl && activeEl.matches && activeEl.matches('input, textarea, select, [contenteditable="true"]');
                if (!isEditable || (activeEl.tagName === 'INPUT' && activeEl.value === '')) {
                    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); changeArchivePage(-1); return; }
                    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); changeArchivePage(1); return; }
                }
            }

            // --- Menu grid arrow navigation (#27) ---
            if (menuActive) {
                const cards = Array.from(document.querySelectorAll('.menu-card'));
                const focused = document.activeElement;
                const idx = cards.indexOf(focused);
                if (idx === -1) return;
                const cols = window.innerWidth >= 500 ? Math.round(cards.length / Math.ceil(cards.length / 2)) : 1;
                let next = -1;
                if (e.key === 'ArrowRight') next = Math.min(idx + 1, cards.length - 1);
                else if (e.key === 'ArrowLeft') next = Math.max(idx - 1, 0);
                else if (e.key === 'ArrowDown') next = Math.min(idx + cols, cards.length - 1);
                else if (e.key === 'ArrowUp') next = Math.max(idx - cols, 0);
                if (next !== -1) { e.preventDefault(); cards[next].focus(); return; }
            }

            // --- Workspace bindings ---
            if (!workspaceActive) return;

            const searchInput = document.getElementById('search-claim');
            const isTypingInSearch = document.activeElement === searchInput;

            // #11 — Arrow keys / PageUp / PageDown: paginate (also works when search box is focused & empty)
            const canWsPaginate = !openDropdown && !e.ctrlKey && !e.altKey && !e.metaKey && (!isTypingInSearch || !searchInput || searchInput.value === '');
            if ((e.key === 'ArrowLeft' || e.key === 'PageUp') && canWsPaginate) { e.preventDefault(); changePage(-1); return; }
            if ((e.key === 'ArrowRight' || e.key === 'PageDown') && canWsPaginate) { e.preventDefault(); changePage(1); return; }

            const dialogCooldown = window._lastDialogClosedAt && (Date.now() - window._lastDialogClosedAt < 300);

            if (isTypingInSearch) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    if (dialogCooldown) return;
                    const firstRow = document.querySelector('#claims-tbody tr');
                    if (firstRow) { searchInput.blur(); firstRow.click(); }
                }
                return;
            }

            if (e.key === 'Enter') {
                e.preventDefault();
                if (dialogCooldown) return;
                const firstRow = document.querySelector('#claims-tbody tr');
                if (firstRow) firstRow.click();
                return;
            }

            if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
                e.preventDefault(); searchInput.focus(); searchInput.value += e.key; handleSearch();
            }
            if (e.key === 'Backspace') { e.preventDefault(); searchInput.focus(); }
        });

        // ◀◀ Dropdown: clear kb-focus when dropdown closes ◀◀
        document.addEventListener('click', function (e) {
            if (!e.target.closest('.custom-select-wrapper')) {
                document.querySelectorAll('.custom-option.kb-focus').forEach(o => o.classList.remove('kb-focus'));
            }
        }, true);

        let dashChartInstance = null;
