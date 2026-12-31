(function () {
            const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            let _calInput = null;
            let _calView = 'days';
            const pop = () => document.getElementById('wa-calendar-popover');

            function syncCalHeader() {
                const m = parseInt(document.getElementById('wa-cal-month')?.value || '0', 10);
                const y = parseInt(document.getElementById('wa-cal-year')?.value || String(new Date().getFullYear()), 10);
                const mBtn = document.getElementById('wa-cal-month-btn');
                const yBtn = document.getElementById('wa-cal-year-btn');
                if (mBtn) {
                    mBtn.textContent = `${MONTHS[m] || 'Jan'} ▾`;
                    mBtn.classList.toggle('active', _calView === 'months');
                }
                if (yBtn) {
                    yBtn.textContent = `${y} ▾`;
                    yBtn.classList.toggle('active', _calView === 'years');
                }
            }

            window.waCalToggleView = function (mode) {
                _calView = (_calView === mode) ? 'days' : mode;
                window.waCalRender();
            };

            window.waCalRender = function () {
                const mSel = document.getElementById('wa-cal-month');
                const ySel = document.getElementById('wa-cal-year');
                const wdEl = document.getElementById('wa-cal-weekdays');
                const daysEl = document.getElementById('wa-cal-days');
                const pickEl = document.getElementById('wa-cal-picker');
                if (!mSel || !ySel || !daysEl || !pickEl) return;
                const y = parseInt(ySel.value, 10);
                const m = parseInt(mSel.value, 10);
                syncCalHeader();

                if (_calView === 'months') {
                    if (wdEl) wdEl.style.display = 'none';
                    daysEl.style.display = 'none';
                    pickEl.style.display = 'grid';
                    pickEl.className = 'wa-cal-grid-picker';
                    pickEl.innerHTML = MONTHS.map((name, idx) =>
                        `<button type="button" class="wa-cal-grid-item${idx === m ? ' selected' : ''}" data-m="${idx}">${name}</button>`
                    ).join('');
                    pickEl.querySelectorAll('button').forEach(b => {
                        b.onclick = () => {
                            mSel.value = b.dataset.m;
                            _calView = 'days';
                            window.waCalRender();
                        };
                    });
                    return;
                }

                if (_calView === 'years') {
                    if (wdEl) wdEl.style.display = 'none';
                    daysEl.style.display = 'none';
                    pickEl.style.display = 'grid';
                    pickEl.className = 'wa-cal-grid-picker years';
                    const curY = new Date().getFullYear();
                    const yrs = [];
                    for (let yr = 1950; yr <= curY + 5; yr++) {
                        yrs.push(`<button type="button" class="wa-cal-grid-item${yr === y ? ' selected' : ''}" data-y="${yr}">${yr}</button>`);
                    }
                    pickEl.innerHTML = yrs.join('');
                    pickEl.querySelectorAll('button').forEach(b => {
                        b.onclick = () => {
                            ySel.value = b.dataset.y;
                            _calView = 'days';
                            window.waCalRender();
                        };
                    });
                    const selBtn = pickEl.querySelector('.selected');
                    if (selBtn) setTimeout(() => selBtn.scrollIntoView({ block: 'center' }), 10);
                    return;
                }

                if (wdEl) wdEl.style.display = '';
                daysEl.style.display = '';
                pickEl.style.display = 'none';

                const firstDay = new Date(y, m, 1).getDay();
                const daysInMonth = new Date(y, m + 1, 0).getDate();
                const todayIso = new Date().toISOString().split('T')[0];
                const selIso = _calInput ? _calInput.value : '';

                daysEl.innerHTML = '';
                for (let i = 0; i < firstDay; i++) {
                    const sp = document.createElement('span');
                    daysEl.appendChild(sp);
                }
                for (let d = 1; d <= daysInMonth; d++) {
                    const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'wa-cal-day' + (iso === todayIso ? ' today' : '') + (iso === selIso ? ' selected' : '');
                    btn.textContent = d;
                    btn.onclick = () => {
                        if (_calInput) {
                            _calInput.value = iso;
                            _calInput.dispatchEvent(new Event('input', { bubbles: true }));
                            _calInput.dispatchEvent(new Event('change', { bubbles: true }));
                        }
                        pop().style.display = 'none';
                    };
                    daysEl.appendChild(btn);
                }
            };

            window.waCalMoveMonth = function (delta) {
                const mSel = document.getElementById('wa-cal-month');
                const ySel = document.getElementById('wa-cal-year');
                let m = parseInt(mSel.value, 10) + delta;
                let y = parseInt(ySel.value, 10);
                if (m < 0) { m = 11; y--; }
                if (m > 11) { m = 0; y++; }
                mSel.value = String(m);
                ySel.value = String(y);
                _calView = 'days';
                window.waCalRender();
            };

            window.waCalToday = function () {
                const iso = new Date().toISOString().split('T')[0];
                if (_calInput) {
                    _calInput.value = iso;
                    _calInput.dispatchEvent(new Event('input', { bubbles: true }));
                    _calInput.dispatchEvent(new Event('change', { bubbles: true }));
                }
                pop().style.display = 'none';
            };

            window.waCalClear = function () {
                if (_calInput) {
                    _calInput.value = '';
                    _calInput.dispatchEvent(new Event('input', { bubbles: true }));
                    _calInput.dispatchEvent(new Event('change', { bubbles: true }));
                }
                pop().style.display = 'none';
            };

            function openCalFor(inp) {
                if (!inp) return;
                _calInput = inp;
                _calView = 'days';
                const p = pop();
                if (p.parentElement !== document.body) document.body.appendChild(p);

                const dt = (inp.value && /^\d{4}-\d{2}-\d{2}$/.test(inp.value)) ? new Date(inp.value + 'T00:00:00') : new Date();
                document.getElementById('wa-cal-month').value = String(dt.getMonth());
                document.getElementById('wa-cal-year').value = String(dt.getFullYear());
                window.waCalRender();

                if (p._calCloseTimer) { clearTimeout(p._calCloseTimer); p._calCloseTimer = null; }
                p.classList.remove('is-closing');
                p.style.display = 'block';
                const r = inp.getBoundingClientRect();
                const pW = p.offsetWidth || 268;
                const pH = p.offsetHeight || 290;
                let top = r.bottom + 6;
                if (top + pH > window.innerHeight - 8) {
                    top = Math.max(8, r.top - pH - 6);
                }
                let left = r.left;
                if (left + pW > window.innerWidth - 8) left = window.innerWidth - pW - 8;
                if (left < 8) left = 8;
                p.style.top = Math.round(top) + 'px';
                p.style.left = Math.round(left) + 'px';
            }
            window.waOpenCalFor = openCalFor;

            function bindDateInput(el) {
                if (!el || el.tagName !== 'INPUT' || el.type !== 'date' || el.dataset.waDate) return;
                if (el.closest('#screen-ndms-portal, #npModalBg, #npDrawerBg')) return;
                el.dataset.waDate = '1';
                el.type = 'text';
                el.readOnly = true;
                if (!el.placeholder) el.placeholder = 'YYYY-MM-DD';
                el.style.cursor = 'pointer';
                el.addEventListener('click', (e) => { e.preventDefault(); openCalFor(el); });
                el.addEventListener('focus', () => openCalFor(el));
            }

            function scanDates(root) {
                (root || document).querySelectorAll('input[type="date"]').forEach(bindDateInput);
            }
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => scanDates(document));
            } else {
                scanDates(document);
            }
            new MutationObserver(muts => {
                muts.forEach(m => m.addedNodes.forEach(n => {
                    if (n.nodeType === 1) {
                        if (n.tagName === 'INPUT') bindDateInput(n);
                        if (n.querySelectorAll) scanDates(n);
                    }
                }));
            }).observe(document.documentElement, { childList: true, subtree: true });

            function closeCalSmooth() {
                const p = pop();
                if (!p || p.style.display !== 'block' || p.classList.contains('is-closing')) return;
                p.classList.add('is-closing');
                if (p._calCloseTimer) clearTimeout(p._calCloseTimer);
                p._calCloseTimer = setTimeout(() => {
                    p._calCloseTimer = null;
                    p.classList.remove('is-closing');
                    p.style.display = 'none';
                }, 155);
            }
            window.waCalClose = closeCalSmooth;

            document.addEventListener('pointerdown', (e) => {
                const p = pop();
                if (!p || p.style.display !== 'block') return;
                if (e.target.closest('#wa-calendar-popover')) return;
                if (_calInput && e.target === _calInput) return;
                closeCalSmooth();
            });
        })();
