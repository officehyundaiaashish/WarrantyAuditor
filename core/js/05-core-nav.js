// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 5 — CORE: showLoader, showScreen (base)
        // ═══════════════════════════════════════════════════════ââ€¢
        let _loaderTimeoutTimer = null;
        function showLoader(show) {
            const el = document.getElementById('loader');
            if (!el) return;
            if (_loaderTimeoutTimer) { clearTimeout(_loaderTimeoutTimer); _loaderTimeoutTimer = null; }
            const oldHint = document.getElementById('loader-timeout-hint');
            if (oldHint) oldHint.remove();
            el.onclick = null;
            el.style.cursor = '';
            el.style.display = show ? 'flex' : 'none';
            if (show) {
                _loaderTimeoutTimer = setTimeout(() => {
                    if (el.style.display !== 'flex') return;
                    el.style.cursor = 'pointer';
                    const hint = document.createElement('div');
                    hint.id = 'loader-timeout-hint';
                    hint.style.cssText = 'position:fixed;bottom:28px;left:50%;transform:translateX(-50%);background:rgba(15,23,42,0.86);color:#fff;padding:8px 16px;border-radius:9999px;font-size:0.78rem;font-weight:600;z-index:100001;box-shadow:0 8px 24px rgba(0,0,0,0.22);pointer-events:none;';
                    hint.textContent = 'Taking too long? Tap anywhere to cancel';
                    el.appendChild(hint);
                    el.onclick = () => showLoader(false);
                }, 15000);
            }
        }
        function dismissNotif(e, id, key) {
            e.stopPropagation(); // don't trigger parent onclick
            const el = document.getElementById(id);
            if (el) { el.style.transition = 'opacity 0.22s ease, transform 0.22s ease'; el.style.opacity = '0'; el.style.transform = 'translateY(-6px)'; setTimeout(() => { el.style.display = 'none'; el.style.opacity = ''; el.style.transform = ''; el.style.transition = ''; }, 230); }
            sessionStorage.setItem(key + '_dismissed', '1');
        }

        // ◀◀ Shared helper: returns dbIndex keys sorted newest → oldest by month ◀◀
        function getSortedKeys(forFinalized, includeAllRevisions = false) {
            const parseKeyDate = k => {
                const km = (k || '').match(/^audit_(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})/);
                if (km) {
                    const dt = new Date(km[1]);
                    if (!isNaN(dt)) return dt.getTime();
                }
                return parseMonth(dbIndex[k]?.month);
            };
            const parseMonth = m => {
                if (!m) return 0;
                const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
                const match = m.match(/(?:(\d{1,2})\s+)?([a-zA-Z]+)[^0-9]*(\d{4})/);
                if (match) {
                    const day = match[1] ? parseInt(match[1]) : 1;
                    const mi = months.indexOf(match[2].toLowerCase().substring(0, 3));
                    return new Date(parseInt(match[3]), mi >= 0 ? mi : 0, day).getTime();
                }
                const d = new Date(m); return isNaN(d) ? 0 : d.getTime();
            };
            const getRevNum = k => dbIndex[k]?.revision_number || (k.includes('_rev_') ? parseInt(k.split('_rev_')[1].split('_')[0]) : 1);

            if (includeAllRevisions) {
                const keys = Object.keys(dbIndex);
                keys.sort((a, b) => {
                    const monthDiff = parseMonth(dbIndex[b]?.month) - parseMonth(dbIndex[a]?.month);
                    if (monthDiff !== 0) return monthDiff;
                    return getRevNum(b) - getRevNum(a);
                });
                return keys;
            }

            const familyMap = {};
            for (const k of Object.keys(dbIndex)) {
                const meta = dbIndex[k];
                if (!meta) continue;
                const root = meta.root_key || (k.includes('_rev_') ? k.split('_rev_')[0] : k);
                if (!familyMap[root]) familyMap[root] = [];
                familyMap[root].push({ key: k, meta: meta, revNum: getRevNum(k) });
            }

            const representativeKeys = [];
            for (const [root, members] of Object.entries(familyMap)) {
                members.sort((a, b) => b.revNum - a.revNum);
                if (typeof forFinalized === 'boolean') {
                    if (forFinalized) {
                        const hasFinalized = members.some(m => Boolean(m.meta.finalized) === true);
                        if (hasFinalized) {
                            representativeKeys.push(members[0].key);
                        }
                    } else {
                        const hasFinalized = members.some(m => Boolean(m.meta.finalized) === true);
                        if (!hasFinalized) {
                            representativeKeys.push(members[0].key);
                        }
                    }
                } else {
                    representativeKeys.push(members[0].key);
                }
            }

            representativeKeys.sort((a, b) => {
                const monthDiff = parseMonth(dbIndex[b]?.month) - parseMonth(dbIndex[a]?.month);
                if (monthDiff !== 0) return monthDiff;
                return getRevNum(b) - getRevNum(a);
            });

            return representativeKeys;
        }

        function formatShortMonthTitle(label) {
            if (!label) return '';
            const s = String(label).trim();
            const mNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            const fullMap = { january:0,february:1,march:2,april:3,may:4,june:5,july:6,august:7,september:8,october:9,november:10,december:11,jan:0,feb:1,mar:2,apr:3,jun:5,jul:6,aug:7,sep:8,sept:8,oct:9,nov:10,dec:11 };
            // Matches "1 Jun 2026 to 30 Jun 2026" / "01-Jun-2026 - 30-Jun-2026"
            let m = s.match(/(\d{1,2})[\s\-\/]([A-Za-z]+)[\s\-\/](\d{4})\s*(?:to|\-|–|—)\s*(\d{1,2})[\s\-\/]([A-Za-z]+)[\s\-\/](\d{4})/i);
            if (m) {
                const m1 = fullMap[m[2].toLowerCase()], y1 = m[3];
                const m2 = fullMap[m[5].toLowerCase()], y2 = m[6];
                if (m1 !== undefined && m2 !== undefined) {
                    if (m1 === m2 && y1 === y2) return `${mNames[m1]} ${y1}`;
                    if (y1 === y2) return `${mNames[m1]}–${mNames[m2]} ${y1}`;
                    return `${mNames[m1]} ${y1}–${mNames[m2]} ${y2}`;
                }
            }
            // Matches "2026-06-01 to 2026-06-30"
            m = s.match(/(\d{4})[\-\/](\d{1,2})[\-\/]\d{1,2}\s*(?:to|\-|–|—)\s*(\d{4})[\-\/](\d{1,2})[\-\/]\d{1,2}/i);
            if (m) {
                const y1 = m[1], m1 = parseInt(m[2], 10) - 1;
                const y2 = m[3], m2 = parseInt(m[4], 10) - 1;
                if (m1 >= 0 && m1 < 12 && m2 >= 0 && m2 < 12) {
                    if (m1 === m2 && y1 === y2) return `${mNames[m1]} ${y1}`;
                    if (y1 === y2) return `${mNames[m1]}–${mNames[m2]} ${y1}`;
                    return `${mNames[m1]} ${y1}–${mNames[m2]} ${y2}`;
                }
            }
            // Matches "01/06/2026 to 30/06/2026"
            m = s.match(/\d{1,2}[\-\/](\d{1,2})[\-\/](\d{4})\s*(?:to|\-|–|—)\s*\d{1,2}[\-\/](\d{1,2})[\-\/](\d{4})/i);
            if (m) {
                const m1 = parseInt(m[1], 10) - 1, y1 = m[2];
                const m2 = parseInt(m[3], 10) - 1, y2 = m[4];
                if (m1 >= 0 && m1 < 12 && m2 >= 0 && m2 < 12) {
                    if (m1 === m2 && y1 === y2) return `${mNames[m1]} ${y1}`;
                    if (y1 === y2) return `${mNames[m1]}–${mNames[m2]} ${y1}`;
                    return `${mNames[m1]} ${y1}–${mNames[m2]} ${y2}`;
                }
            }
            return s;
        }

        function formatFullMonthName(label) {
            if (!label) return '';
            const s = String(label).trim();
            const fullNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
            const shortMap = { january:0,february:1,march:2,april:3,may:4,june:5,july:6,august:7,september:8,october:9,november:10,december:11,jan:0,feb:1,mar:2,apr:3,jun:5,jul:6,aug:7,sep:8,sept:8,oct:9,nov:10,dec:11 };
            let m = s.match(/(\d{1,2})[\s\-\/]([A-Za-z]+)[\s\-\/](\d{4})\s*(?:to|\-|–|—)\s*(\d{1,2})[\s\-\/]([A-Za-z]+)[\s\-\/](\d{4})/i);
            if (m) {
                const m1 = shortMap[m[2].toLowerCase()], y1 = m[3];
                const m2 = shortMap[m[5].toLowerCase()], y2 = m[6];
                if (m1 !== undefined && m2 !== undefined) {
                    if (m1 === m2 && y1 === y2) return `${fullNames[m1]} ${y1}`;
                    return `${fullNames[m2]} ${y2}`;
                }
            }
            m = s.match(/([A-Za-z]+)\s+(\d{4})/i);
            if (m && shortMap[m[1].toLowerCase()] !== undefined) {
                return `${fullNames[shortMap[m[1].toLowerCase()]]} ${m[2]}`;
            }
            return s;
        }

        function formatSessionLabel(key, opts = {}) {
            if (!key) return '';
            if (key === '__all__') return opts.masterText || 'All Months Combined';
            if (key === 'master') return opts.masterText || 'Master Report (All Dates)';
            const meta = dbIndex[key];
            if (!meta) return key;
            const revNum = meta.revision_number || (key.includes('_rev_') ? parseInt(key.split('_rev_')[1].split('_')[0]) : 1);

            const root = meta.root_key || (key.includes('_rev_') ? key.split('_rev_')[0] : key);
            let familyCount = 0;
            for (const k of Object.keys(dbIndex)) {
                const kRoot = dbIndex[k]?.root_key || (k.includes('_rev_') ? k.split('_rev_')[0] : k);
                if (kRoot === root) familyCount++;
            }
            const showAuditLabel = revNum > 1 || familyCount > 1 || meta.revision_number;
            const revStr = showAuditLabel ? ` (Audit ${revNum})` : '';
            const numStr = meta.audit_number ? ` [${meta.audit_number}]` : '';
            const _isFrozenMeta = !!meta.audit_number;
            const _isReopenedMeta = !_isFrozenMeta && meta.audit_status === 'reopened';
            const statusStr = opts.shortStatus
                ? (_isFrozenMeta ? ' (Frz)' : (_isReopenedMeta ? ' (Reop)' : (meta.finalized ? ' (Cls)' : ' (Drf)')))
                : (_isFrozenMeta ? ' (Frozen)' : (_isReopenedMeta ? ' (Reopened)' : (meta.finalized ? ' (Closed)' : ' (Draft)')));
            const cleanPeriod = formatFullMonthName(meta.month);
            return `${cleanPeriod}${revStr}${numStr}${opts.hideStatus ? '' : statusStr}`;
        }

        async function openSuspenseFilter() {
            const keys = getSortedKeys();
            if (keys.length === 0) return showAppAlert("No audits saved.");

            // Clear any previous date range filter so Suspense(P) parts from ALL months appear
            const fromEl = document.getElementById('dash-range-from');
            const toEl = document.getElementById('dash-range-to');
            if (fromEl) fromEl.value = '';
            if (toEl) toEl.value = '';
            const fromLbl = document.getElementById('mp-dash-from-label');
            const toLbl = document.getElementById('mp-dash-to-label');
            if (fromLbl) { fromLbl.textContent = 'Select month'; fromLbl.classList.add('placeholder'); }
            if (toLbl) { toLbl.textContent = 'Select month'; toLbl.classList.add('placeholder'); }

            // Build options
            const optContainer = document.getElementById('options-dash-scope');
            optContainer.innerHTML = buildDashScopeOptionsHtml(keys);

            // Set trigger text directly — no DOM read
            const wrapper = document.getElementById('wrap-dash-scope');
            if (wrapper) {
                wrapper.querySelector('.trigger-text').innerText = 'All Months Combined';
                wrapper.classList.add('has-value');
            }
            const scopeEl = document.getElementById('dash-scope');
            if (scopeEl) scopeEl.value = '__all__';
            if (typeof toggleDashPeriodPanel === 'function') toggleDashPeriodPanel(false);

            showScreen('screen-dashboard');
            const dashContent = document.getElementById('dash-content-area');
            if (dashContent) dashContent.style.display = 'block';
            const dashTbody = document.getElementById('dash-tbody');
            if (dashTbody) {
                dashTbody.innerHTML = '<tr><td colspan="12"><div class="wa-table-loading"><span class="wa-table-spinner"></span><span>Loading Suspense(P) items...</span></div></td></tr>';
            }

            // Always use All Months Combined (version-gated fresh fetch) so suspense items from ALL months are visible
            optContainer.querySelectorAll('.custom-option').forEach(o => {
                o.classList.remove('selected');
                if (o.getAttribute('data-value') === '__all__') o.classList.add('selected');
            });
            sessionStorage.setItem('dash_last_key', '__all__');
            await loadDashboardMonth('__all__', true, true);
            setDashFilter('suspense');
        }

        function updateAuditPeriodDisplay() {
            const fromLabel = document.getElementById('mp-from-label');
            const toLabel = document.getElementById('mp-to-label');
            const display = document.getElementById('audit-period-display');
            if (!display) return;
            const from = fromLabel && !fromLabel.classList.contains('placeholder') ? fromLabel.innerText : null;
            const to = toLabel && !toLabel.classList.contains('placeholder') ? toLabel.innerText : null;
            if (from && to) {
                display.innerText = from === to ? from : from + ' – ' + to;
            } else if (from) {
                display.innerText = from;
            } else {
                display.innerText = '';
            }
        }

        function goHomeSafe() { const ws = document.getElementById('screen-workspace'); if (ws && ws.classList.contains('active') && typeof requestExitWorkspace === 'function') { requestExitWorkspace(); return; } showScreen('screen-menu'); }
        function showScreen(id) { if (typeof closeFloatingNumpad === 'function') closeFloatingNumpad(); const _menuEl = document.getElementById('screen-menu'); if (id !== 'screen-menu' && _menuEl && _menuEl.classList.contains('active')) { window._dashMenuScrollY = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0; window._dashMenuScrollTop = _menuEl.scrollTop || 0; } if (id !== 'screen-menu' && _menuEl) _menuEl.classList.add('menu-entered'); document.querySelectorAll('.screen').forEach(s => s.classList.remove('active')); document.getElementById(id).classList.add('active'); if (typeof window._trackActiveScreenTab === 'function') window._trackActiveScreenTab(id); if (id === 'screen-menu' && (window._dashMenuScrollY !== undefined || window._dashMenuScrollTop !== undefined)) { const _y = window._dashMenuScrollY || 0; const _st = window._dashMenuScrollTop || 0; const _restoreDash = () => { if (_menuEl) _menuEl.scrollTop = _st; document.documentElement.scrollTop = _y; document.body.scrollTop = _y; window.scrollTo({ top: _y, behavior: 'instant' }); }; _restoreDash(); requestAnimationFrame(_restoreDash); } if ((id === 'screen-faq' || id === 'screen-mrs-assigner') && typeof syncThemeToIframes === 'function') syncThemeToIframes(); if (id === 'screen-menu' && !window._notifsLoadedOnce) { window._notifsLoadedOnce = true; setTimeout(loadDashboardNotifications, 100); } if (id === 'screen-new-audit') { const today = new Date(); const y = today.getFullYear(); const m = today.getMonth(); const _p2 = n => String(n).padStart(2, '0'); const firstDay = `${y}-${_p2(m + 1)}-01`; const lastDay = `${y}-${_p2(m + 1)}-${_p2(new Date(y, m + 1, 0).getDate())}`; const fromEl = document.getElementById('audit-from'); const toEl = document.getElementById('audit-to'); if (!fromEl.value) { fromEl.value = firstDay; setTimeout(() => setMonthPickerValue('mp-from', y, m), 0); } if (!toEl.value) { toEl.value = lastDay; setTimeout(() => setMonthPickerValue('mp-to', y, m), 0); } } }
