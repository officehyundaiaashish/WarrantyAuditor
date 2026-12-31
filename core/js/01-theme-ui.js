// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 1 — THEME & UI UTILITIES
        // ═══════════════════════════════════════════════════════ââ€¢
        function _mixHex(baseHex, accentHex, ratio) {
            try {
                const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
                const b = p(baseHex), a = p(accentHex);
                return '#' + b.map((v, i) => Math.round(v * (1 - ratio) + a[i] * ratio).toString(16).padStart(2, '0')).join('');
            } catch (_) {
                return baseHex;
            }
        }
        function _resolveAccentHex(isDark) {
            const id = (() => {
                try { return (typeof savedAccentId !== 'undefined' && savedAccentId) || localStorage.getItem('auditor_accent_id') || 'blue'; }
                catch (_) { try { return localStorage.getItem('auditor_accent_id') || 'blue'; } catch (__) { return 'blue'; } }
            })();
            try {
                if (typeof ACCENT_PRESETS !== 'undefined') {
                    const preset = ACCENT_PRESETS.find(p => p.id === id) || ACCENT_PRESETS[0];
                    if (preset) return isDark ? preset.dark : preset.light;
                }
            } catch (_) {}
            const fallback = {
                blue: isDark ? '#60a5fa' : '#1a73e8',
                purple: isDark ? '#a78bfa' : '#7c3aed',
                teal: isDark ? '#2dd4bf' : '#0d9488',
                coral: isDark ? '#fb7185' : '#e11d48',
                orange: isDark ? '#fb923c' : '#ea580c',
                gold: isDark ? '#fbbf24' : '#b45309',
                green: isDark ? '#4ade80' : '#15803d',
                magenta: isDark ? '#e879f9' : '#c026d3',
                indigo: isDark ? '#818cf8' : '#4338ca',
                slate: isDark ? '#94a3b8' : '#334155'
            };
            return fallback[id] || fallback.blue;
        }
        function _syncStatusBarColor(theme, accentHex) {
            const isDark = theme === 'dark';
            const base = isDark ? '#202124' : '#f0f4f9';
            const acc = /^#[0-9a-f]{6}$/i.test(accentHex || '') ? accentHex : _resolveAccentHex(isDark);
            const color = _mixHex(base, acc, isDark ? 0.09 : 0.10);
            // Update synchronously and re-insert meta node so Android Chrome / installed PWAs repaint status bar reliably
            let meta = document.getElementById('theme-color-meta') || document.querySelector('meta[name="theme-color"]');
            if (meta) {
                if (meta.getAttribute('content') !== color) {
                    meta.setAttribute('content', color);
                    const fresh = meta.cloneNode(false);
                    meta.parentNode.replaceChild(fresh, meta);
                }
            } else {
                meta = document.createElement('meta');
                meta.id = 'theme-color-meta';
                meta.name = 'theme-color';
                meta.content = color;
                document.head.appendChild(meta);
            }
            const appleMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
            if (appleMeta) appleMeta.setAttribute('content', isDark ? 'black' : 'default');
            document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
            document.documentElement.style.backgroundColor = color;
        }
        function applyTheme(theme) {
            const isDark = theme === 'dark';
            document.documentElement.classList.add('theme-switching');
            if (isDark) {
                document.documentElement.setAttribute('data-theme', 'dark');
                if (document.body) document.body.setAttribute('data-theme', 'dark');
            } else {
                document.documentElement.removeAttribute('data-theme');
                if (document.body) document.body.removeAttribute('data-theme');
            }
            try {
                if (typeof ACCENT_PRESETS !== 'undefined' && typeof savedAccentId !== 'undefined') {
                    applyAccent(savedAccentId, savedAccentMode, false);
                } else {
                    _syncStatusBarColor(theme);
                }
            } catch (_) {
                _syncStatusBarColor(theme);
            }

            // Sync with MRS Assigner Iframe
            const mrsIfrm = document.getElementById('mrs-assigner-iframe');
            if (mrsIfrm && mrsIfrm.contentWindow) {
                mrsIfrm.contentWindow.postMessage({ type: 'theme-change', theme: theme }, '*');
            }
            requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('theme-switching')));
        }
        let savedTheme = localStorage.getItem('auditor_theme') || 'light';
        applyTheme(savedTheme);

        function syncThemeToIframes() { const _cl = localStorage.getItem('auditor_compact_level') || (window.innerWidth <= 600 ? '2' : '1'); ['faq-iframe','mrs-assigner-iframe'].forEach(id=>{const el=document.getElementById(id);if(el&&el.contentWindow)try{el.contentWindow.postMessage({type:'audit_it_compact',level:Number(_cl)},'*');}catch(_){}});
            const isDark = document.body.getAttribute('data-theme') === 'dark';
            const theme = isDark ? 'dark' : 'light';
            ['faq-iframe', 'mrs-assigner-iframe'].forEach(id => {
                const f = document.getElementById(id);
                if (f && f.contentWindow) {
                    try { f.contentWindow.postMessage({ type: 'audit_it_theme', theme }, '*'); } catch (e) {}
                    try {
                        const preset = (typeof ACCENT_PRESETS !== 'undefined' && ACCENT_PRESETS.find(p => p.id === savedAccentId)) || null;
                        if (preset) {
                            f.contentWindow.postMessage({
                                type: 'audit_it_accent',
                                id: preset.id,
                                mode: savedAccentMode,
                                primary: isDark ? preset.dark : preset.light,
                                hover: isDark ? preset.darkHover : preset.lightHover,
                                grad: preset.grad
                            }, '*');
                        }
                    } catch (e) {}
                }
            });
        }
        // --- 10 NON-CONFLICTING SOLID & 10 GRADIENT ACCENTS (LIGHT & DARK SAFE) ---
        const ACCENT_PRESETS = [
            { id: 'blue',    name: 'Google Blue',     light: '#1a73e8', lightHover: '#1557b0', dark: '#60a5fa', darkHover: '#93c5fd', grad: 'linear-gradient(135deg, #1a73e8 0%, #06b6d4 100%)' },
            { id: 'purple',  name: 'Royal Purple',    light: '#7c3aed', lightHover: '#6d28d9', dark: '#a78bfa', darkHover: '#c4b5fd', grad: 'linear-gradient(135deg, #7c3aed 0%, #d946ef 100%)' },
            { id: 'teal',    name: 'Ocean Teal',      light: '#0d9488', lightHover: '#0f766e', dark: '#2dd4bf', darkHover: '#5eead4', grad: 'linear-gradient(135deg, #0d9488 0%, #10b981 100%)' },
            { id: 'coral',   name: 'Vibrant Coral',   light: '#e11d48', lightHover: '#be123c', dark: '#fb7185', darkHover: '#fda4af', grad: 'linear-gradient(135deg, #e11d48 0%, #f97316 100%)' },
            { id: 'orange',  name: 'Sunset Orange',   light: '#ea580c', lightHover: '#c2410c', dark: '#fb923c', darkHover: '#fdba74', grad: 'linear-gradient(135deg, #ea580c 0%, #facc15 100%)' },
            { id: 'gold',    name: 'Golden Amber',    light: '#b45309', lightHover: '#92400e', dark: '#fbbf24', darkHover: '#fcd34d', grad: 'linear-gradient(135deg, #d97706 0%, #84cc16 100%)' },
            { id: 'green',   name: 'Forest Green',    light: '#15803d', lightHover: '#166534', dark: '#4ade80', darkHover: '#86efac', grad: 'linear-gradient(135deg, #15803d 0%, #0d9488 100%)' },
            { id: 'magenta', name: 'Hot Magenta',     light: '#c026d3', lightHover: '#a21caf', dark: '#e879f9', darkHover: '#f0abfc', grad: 'linear-gradient(135deg, #c026d3 0%, #ec4899 100%)' },
            { id: 'indigo',  name: 'Deep Indigo',     light: '#4338ca', lightHover: '#3730a3', dark: '#818cf8', darkHover: '#a5b4fc', grad: 'linear-gradient(135deg, #4338ca 0%, #0284c7 100%)' },
            { id: 'slate',   name: 'Slate Graphite',  light: '#334155', lightHover: '#1e293b', dark: '#94a3b8', darkHover: '#cbd5e1', grad: 'linear-gradient(135deg, #334155 0%, #64748b 100%)' }
        ];
        let savedAccentId = localStorage.getItem('auditor_accent_id') || 'blue';
        let savedAccentMode = localStorage.getItem('auditor_accent_mode') || 'solid';

        function applyAccent(id, mode, persist = false) {
            const preset = ACCENT_PRESETS.find(p => p.id === id) || ACCENT_PRESETS[0];
            const finalMode = mode === 'gradient' ? 'gradient' : 'solid';
            savedAccentId = preset.id;
            savedAccentMode = finalMode;
            const isDark = document.documentElement.getAttribute('data-theme') === 'dark' || document.body?.getAttribute('data-theme') === 'dark';
            const root = document.documentElement;
            const targets = document.body ? [root, document.body] : [root];
            const primary = isDark ? preset.dark : preset.light;
            const hover = isDark ? preset.darkHover : preset.lightHover;
            targets.forEach(el => {
                el.style.setProperty('--primary', primary);
                el.style.setProperty('--primary-hover', hover);
                el.style.setProperty('--accent', primary);
                el.style.setProperty('--accent-grad', preset.grad);
                el.setAttribute('data-accent', preset.id);
                el.setAttribute('data-accent-mode', finalMode);
            });
            _syncStatusBarColor(isDark ? 'dark' : 'light', primary);
            if (persist) {
                localStorage.setItem('auditor_accent_id', preset.id);
                localStorage.setItem('auditor_accent_mode', finalMode);
                if (window.UserPrefsSync && typeof window.UserPrefsSync.pushKeys === 'function') {
                    window.UserPrefsSync.pushKeys({
                        auditor_accent_id: preset.id,
                        auditor_accent_mode: finalMode
                    }).then(ok => {
                        if (!ok && navigator.onLine && typeof window.showToast === 'function') {
                            const reason = (window.UserPrefsSync && typeof window.UserPrefsSync.getLastError === 'function')
                                ? window.UserPrefsSync.getLastError()
                                : '';
                            window.showToast(
                                reason ? `Accent sync failed: ${reason}` : 'Could not sync accent color.',
                                'warning',
                                3500
                            );
                        }
                    });
                }
            }
            document.querySelectorAll('.accent-swatch').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.accentId === preset.id && btn.dataset.accentMode === finalMode);
            });
            ['faq-iframe', 'mrs-assigner-iframe'].forEach(fid => {
                const f = document.getElementById(fid);
                if (f && f.contentWindow) {
                    try {
                        f.contentWindow.postMessage({
                            type: 'audit_it_accent',
                            id: preset.id,
                            mode: finalMode,
                            primary,
                            hover,
                            grad: preset.grad
                        }, '*');
                    } catch (_) {}
                }
            });
        }

        let _accentViewTab = savedAccentMode === 'gradient' ? 'gradient' : 'solid';
        function setAccentTab(mode, shouldPersist = true) {
            _accentViewTab = mode === 'gradient' ? 'gradient' : 'solid';
            renderAccentSwatches();
            applyAccent(savedAccentId, _accentViewTab, shouldPersist);
        }
        function renderAccentSwatches() {
            const grid = document.getElementById('accent-active-grid');
            const tabSolid = document.getElementById('accent-tab-solid');
            const tabGrad = document.getElementById('accent-tab-grad');
            if (!grid) return;
            const isGrad = _accentViewTab === 'gradient';
            if (tabSolid) tabSolid.classList.toggle('active', !isGrad);
            if (tabGrad) tabGrad.classList.toggle('active', isGrad);
            const isDark = (document.documentElement.getAttribute('data-theme') || document.body?.getAttribute('data-theme')) === 'dark';
            grid.innerHTML = ACCENT_PRESETS.map(p =>
                `<button type="button" class="accent-swatch" data-accent-id="${p.id}" data-accent-mode="${isGrad ? 'gradient' : 'solid'}" title="${p.name}${isGrad ? ' (Gradient)' : ''}" aria-label="${p.name}" style="background:${isGrad ? p.grad : (isDark ? p.dark : p.light)};" onclick="applyAccent('${p.id}','${isGrad ? 'gradient' : 'solid'}',true)"></button>`
            ).join('');
            applyAccent(savedAccentId, savedAccentMode, false);
        }

        function toggleTheme(evt) {
            const nextTheme = savedTheme === 'dark' ? 'light' : 'dark';
            const persistAfter = () => {
                localStorage.setItem('auditor_theme', nextTheme);
                if (window.UserPrefsSync && typeof window.UserPrefsSync.pushKeys === 'function') {
                    window.UserPrefsSync.pushKeys({ auditor_theme: nextTheme });
                }
                renderAccentSwatches();
            };

            const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            if (!document.startViewTransition || reduceMotion) {
                savedTheme = nextTheme;
                applyTheme(savedTheme);
                persistAfter();
                return;
            }

            let x = window.innerWidth - 40;
            let y = 32;
            const btn = (evt && evt.currentTarget) || document.querySelector('.theme-toggle');
            if (btn && btn.getBoundingClientRect) {
                const r = btn.getBoundingClientRect();
                x = r.left + r.width / 2;
                y = r.top + r.height / 2;
            } else if (evt && typeof evt.clientX === 'number') {
                x = evt.clientX;
                y = evt.clientY;
            }
            const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
            const root = document.documentElement;
            root.classList.add('wa-theme-switching');

            const transition = document.startViewTransition(() => {
                savedTheme = nextTheme;
                applyTheme(savedTheme);
            });
            transition.ready.then(() => {
                root.animate(
                    {
                        clipPath: [
                            `circle(0px at ${x}px ${y}px)`,
                            `circle(${endRadius}px at ${x}px ${y}px)`
                        ]
                    },
                    {
                        duration: 380,
                        easing: 'cubic-bezier(0.2, 0.9, 0.2, 1)',
                        pseudoElement: '::view-transition-new(root)'
                    }
                );
            }).catch(() => {});
            transition.finished.finally(() => {
                root.classList.remove('wa-theme-switching');
                setTimeout(persistAfter, 0);
            });
        }
        renderAccentSwatches();

        // --- AMOUNT HELPERS ---
        function parseAmt(val) { const cleaned = String(val).replace(/[^\d.-]/g, ''); const v = parseFloat(cleaned); return isNaN(v) ? 0 : v; }
        function fmtAmt(val) { const num = Math.round(parseAmt(val)); return '₹' + num.toLocaleString('en-IN'); }
        function pdfAmt(val) { const num = Math.round(parseAmt(val)); return 'Rs. ' + num.toLocaleString('en-IN'); }

        // --- KEYBOARD TOGGLE HELPER ---
        let _npTargetId = null;
        let _npPinned = false;
        let _npDragged = false;

        function applyCompactLevel(level, persist = true) {
            const lvl = Math.min(4, Math.max(1, parseInt(level, 10) || 1));
            document.documentElement.setAttribute('data-compact', String(lvl));
            if (persist) {
                localStorage.setItem('auditor_compact_level', String(lvl));
            }
            const lbl = document.getElementById('compact-level-label');
            const names = { 1: 'Normal', 2: 'Compact', 3: 'Dense', 4: 'Ultra' };
            if (lbl) lbl.textContent = names[lvl] || 'Compact';
            document.querySelectorAll('.density-seg-btn').forEach(btn => {
                btn.classList.toggle('active', Number(btn.getAttribute('data-density')) === lvl);
            });
            ['faq-iframe', 'mrs-assigner-iframe'].forEach(fid => {
                const f = document.getElementById(fid);
                if (f && f.contentWindow) {
                    try { f.contentWindow.postMessage({ type: 'audit_it_compact', level: lvl }, '*'); } catch (_) {}
                }
            });
        }
        (function initCompactLevel() {
            const saved = localStorage.getItem('auditor_compact_level');
            const defLvl = saved || (window.innerWidth <= 600 ? '2' : '1');
            applyCompactLevel(defLvl);
        })();
        /* Auto show/hide clear SVG button for all text/search inputs across the app */
        (function initGlobalAutoClearInputs() {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.id = 'wa-auto-clear-btn';
            btn.setAttribute('aria-label', 'Clear input');
            btn.title = 'Clear';
            btn.style.cssText = 'position:fixed;display:none;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;border:1px solid rgba(185,78,78,0.28);background:rgba(185,78,78,0.13);color:#8c3838;cursor:pointer;padding:0;z-index:1000080;transition:opacity .14s ease,transform .14s ease,background .14s ease;';
            btn.innerHTML = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
            document.body.appendChild(btn);
            let activeEl = null;
            let padEl = null;
            function restorePad() {
                if (!padEl) return;
                if (padEl.dataset.waOrigPadEnd !== undefined) {
                    if (padEl.dataset.waOrigPadEnd === '') padEl.style.removeProperty('padding-inline-end');
                    else padEl.style.setProperty('padding-inline-end', padEl.dataset.waOrigPadEnd, padEl.dataset.waOrigPadEndPri || '');
                    delete padEl.dataset.waOrigPadEnd;
                    delete padEl.dataset.waOrigPadEndPri;
                }
                padEl = null;
            }
            function isEligible(el) {
                if (!el || el.tagName !== 'INPUT') return false;
                if (el.disabled || el.readOnly) return false;
                if (el.id === 'dialog-input' || el.id === 'ncSearch') return false;
                // Skip tight NDMS Portal inputs that already house inline keypad/date buttons
                if (el.closest('.np-kb-wrap')) return false;
                const t = (el.type || 'text').toLowerCase();
                return t === 'text' || t === 'search' || t === 'number' || t === 'tel' || t === 'email';
            }
            function hide() { btn.style.display = 'none'; restorePad(); }
            function position() {
                if (!activeEl || !isEligible(activeEl) || !activeEl.value || !activeEl.isConnected) return hide();
                const r = activeEl.getBoundingClientRect();
                if (r.width < 92 || r.height < 22) return hide();
                const isDark = (document.documentElement.getAttribute('data-theme') || document.body?.getAttribute('data-theme')) === 'dark';
                btn.style.background = isDark ? 'rgba(200,92,92,0.22)' : 'rgba(185,78,78,0.13)';
                btn.style.borderColor = isDark ? 'rgba(200,92,92,0.38)' : 'rgba(185,78,78,0.28)';
                btn.style.color = isDark ? '#e4a6a6' : '#8c3838';
                const hasSiblingBtn = activeEl.parentElement && activeEl.parentElement.querySelector('button[onclick*="toggleKeyboardMode"]');
                const rightGap = hasSiblingBtn ? 42 : 8;
                const neededPad = rightGap + 24;
                if (padEl !== activeEl) {
                    restorePad();
                    activeEl.dataset.waOrigPadEnd = activeEl.style.getPropertyValue('padding-inline-end') || '';
                    activeEl.dataset.waOrigPadEndPri = activeEl.style.getPropertyPriority('padding-inline-end') || '';
                    padEl = activeEl;
                }
                const curPad = parseFloat(getComputedStyle(activeEl).paddingInlineEnd || getComputedStyle(activeEl).paddingRight) || 0;
                if (curPad < neededPad) activeEl.style.setProperty('padding-inline-end', neededPad + 'px', 'important');
                const left = Math.round(r.right - rightGap - 20);
                if (left < r.left + 8) return hide();
                btn.style.left = left + 'px';
                btn.style.top = Math.round(r.top + (r.height - 20) / 2) + 'px';
                btn.style.display = 'inline-flex';
            }
            btn.addEventListener('mousedown', (e) => {
                e.preventDefault();
                if (!activeEl) return;
                activeEl.value = '';
                activeEl.dispatchEvent(new Event('input', { bubbles: true }));
                activeEl.dispatchEvent(new Event('change', { bubbles: true }));
                activeEl.focus();
                hide();
            });
            document.addEventListener('focusin', (e) => { activeEl = isEligible(e.target) ? e.target : null; position(); });
            document.addEventListener('input', (e) => { if (e.target === activeEl) position(); });
            document.addEventListener('focusout', () => setTimeout(() => { if (document.activeElement !== activeEl) hide(); }, 100));
            window.addEventListener('scroll', position, true);
            window.addEventListener('resize', position);
        })();

        function toggleNumpadPin() {
            _npPinned = !_npPinned;
            const np = document.getElementById('floating-numpad');
            const pinBtn = document.getElementById('np-pin-btn');
            const grip = document.getElementById('np-grip-icon');
            if (np) np.classList.toggle('is-pinned', _npPinned);
            if (pinBtn) {
                pinBtn.classList.toggle('active', _npPinned);
                pinBtn.textContent = _npPinned ? 'Pinned' : 'Pin';
            }
            if (grip) grip.style.display = _npPinned ? 'inline-block' : 'none';
            if (!_npPinned && np) {
                _npDragged = false;
                np.classList.remove('is-dragged');
            }
        }

        let _npCloseTimer = null;

        function positionFloatingNumpad(input) {
            const np = document.getElementById('floating-numpad');
            if (!np || !input) return;
            if (_npCloseTimer) { clearTimeout(_npCloseTimer); _npCloseTimer = null; }
            if (np.parentElement !== document.body) document.body.appendChild(np);

            const wasHidden = np.style.display === 'none' || !np.classList.contains('np-open');
            np.style.display = 'block';

            if (!(_npPinned && _npDragged)) {
                const r = input.getBoundingClientRect();
                const npW = np.offsetWidth || 214;
                const npH = np.offsetHeight || 204;
                let top = r.top - npH - 12;
                let isBelow = false;
                if (top < 10) {
                    top = Math.min(window.innerHeight - npH - 10, r.bottom + 12);
                    isBelow = true;
                }
                let left = r.right - npW;
                if (left < 8) left = 8;
                if (left + npW > window.innerWidth - 8) left = window.innerWidth - npW - 8;

                np.classList.toggle('np-below', isBelow);
                np.style.top = Math.round(Math.max(8, top)) + 'px';
                np.style.left = Math.round(left) + 'px';
            }

            if (wasHidden) {
                requestAnimationFrame(() => requestAnimationFrame(() => np.classList.add('np-open')));
            } else {
                np.classList.add('np-open');
            }
        }

        function setNumpadOpacity(value, remember = false) {
            const slider = document.getElementById('np-opacity-slider');
            slider.value = value ?? slider.defaultValue;
            document.getElementById('np-opacity-value').value = slider.value + '%';
            document.getElementById('floating-numpad')
                .style.setProperty('--numpad-opacity', Number(slider.value) / 100);
            if (remember) {
                try { localStorage.setItem('auditor_numpad_opacity', slider.value); } catch (_) {}
            }
        }

        function openFloatingNumpad(inputId) {
            const input = document.getElementById(inputId);
            if (!input) return;
            let opacity;
            try { opacity = localStorage.getItem('auditor_numpad_opacity'); } catch (_) {}
            setNumpadOpacity(opacity);
            _npTargetId = inputId;
            input.inputMode = 'none';
            positionFloatingNumpad(input);
        }

        function closeFloatingNumpad(force) {
            if (_npPinned && !force) return;
            const np = document.getElementById('floating-numpad');
            if (np) {
                np.classList.remove('np-open');
                if (_npCloseTimer) clearTimeout(_npCloseTimer);
                _npCloseTimer = setTimeout(() => {
                    if (!np.classList.contains('np-open')) np.style.display = 'none';
                }, 200);
            }
            if (force && _npPinned) toggleNumpadPin();
            _npTargetId = null;
        }

        function editNumpadValue(edit) {
            if (!_npTargetId) return;
            const input = document.getElementById(_npTargetId);
            if (!input) return;
            navigator.vibrate?.(8);
            input.value = edit(input.value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        }

        function npPress(ch) {
            editNumpadValue(value => value + ch);
        }

        function npBackspace() {
            editNumpadValue(value => value.slice(0, -1));
        }

        function npClear() {
            editNumpadValue(() => '');
        }

        // Dragging only when pinned
        (function initNumpadDrag() {
            let dragging = false, startX = 0, startY = 0, origL = 0, origT = 0;
            document.addEventListener('pointerdown', (e) => {
                if (!_npPinned) return;
                const handle = e.target.closest('#np-drag-handle');
                if (!handle || e.target.closest('button')) return;
                const np = document.getElementById('floating-numpad');
                if (!np || np.style.display !== 'block') return;
                dragging = true;
                _npDragged = true;
                np.classList.add('is-dragged');
                const rect = np.getBoundingClientRect();
                startX = e.clientX; startY = e.clientY;
                origL = rect.left; origT = rect.top;
                e.preventDefault();
            });
            document.addEventListener('pointermove', (e) => {
                if (!dragging) return;
                const np = document.getElementById('floating-numpad');
                if (!np) return;
                const nx = Math.max(4, Math.min(window.innerWidth - np.offsetWidth - 4, origL + (e.clientX - startX)));
                const ny = Math.max(4, Math.min(window.innerHeight - np.offsetHeight - 4, origT + (e.clientY - startY)));
                np.style.left = Math.round(nx) + 'px';
                np.style.top = Math.round(ny) + 'px';
            });
            document.addEventListener('pointerup', () => { dragging = false; });
        })();

        document.addEventListener('pointerdown', function (e) {
            const np = document.getElementById('floating-numpad');
            if (!np || np.style.display !== 'block' || _npPinned) return;
            if (e.target.closest('#floating-numpad')) return;
            if (_npTargetId && e.target.id === _npTargetId) return;
            if (e.target.closest('[onclick*="toggleKeyboardMode"], [data-portal-keyboard-toggle]')) return;
            closeFloatingNumpad(false);
        });

        function getSavedKeyboardMode(inputId) {
            if (!inputId) return null;
            try {
                const key = document.getElementById(inputId)?.dataset.kbStorageKey || inputId;
                const mode = localStorage.getItem('auditor_kb_mode_' + key);
                return (mode === 'numeric' || mode === 'text' || mode === 'floating') ? mode : null;
            } catch (_) {
                return null;
            }
        }

        function saveKeyboardMode(inputId, mode) {
            if (!inputId) return;
            try {
                const key = document.getElementById(inputId)?.dataset.kbStorageKey || inputId;
                localStorage.setItem('auditor_kb_mode_' + key, mode);
            } catch (_) {}
        }

        function applyKeyboardMode(inputId, btn, mode, shouldFocus = false) {
            const input = document.getElementById(inputId);
            if (!input) return;
            const next = (mode === 'text' || mode === 'floating') ? mode : 'numeric';
            input.dataset.kbMode = next;

            if (next === 'text') {
                if (shouldFocus) closeFloatingNumpad();
                input.inputMode = 'text';
                if (btn) {
                    btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/></svg>`;
                    btn.style.background = 'var(--surface)';
                    btn.style.color = 'var(--text-muted)';
                    btn.style.borderColor = 'var(--border)';
                    btn.title = 'Textpad (tap for Floating Numpad)';
                }
                if (shouldFocus) input.focus();
            } else if (next === 'floating') {
                input.inputMode = 'none';
                if (btn) {
                    btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="5" height="5" rx="1"/><rect x="9.5" y="3" width="5" height="5" rx="1"/><rect x="16" y="3" width="5" height="5" rx="1"/><rect x="3" y="9.5" width="5" height="5" rx="1"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><rect x="16" y="9.5" width="5" height="5" rx="1"/><rect x="9.5" y="16" width="5" height="5" rx="1"/></svg>`;
                    btn.style.background = 'rgba(42,181,165,0.14)';
                    btn.style.color = 'var(--accent)';
                    btn.style.borderColor = 'var(--accent)';
                    btn.title = 'Floating Numpad (tap for Native Numpad)';
                }
                if (!input.dataset.npBound) {
                    input.dataset.npBound = '1';
                    const openIfFloating = () => {
                        if (input.dataset.kbMode === 'floating') openFloatingNumpad(inputId);
                    };
                    input.addEventListener('focus', openIfFloating);
                    input.addEventListener('click', openIfFloating);
                }
                if (shouldFocus) {
                    input.focus();
                    openFloatingNumpad(inputId);
                }
            } else {
                if (shouldFocus) closeFloatingNumpad();
                input.inputMode = 'numeric';
                if (btn) {
                    btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`;
                    btn.style.background = 'var(--bg-base)';
                    btn.style.color = 'var(--text-muted)';
                    btn.style.borderColor = 'var(--border)';
                    btn.title = 'Numpad (tap for Textpad)';
                }
                if (shouldFocus) input.focus();
            }
        }

        function inferSmartInputMode(el) {
            if (!el || el.tagName !== 'INPUT') return '';
            const t = (el.type || 'text').toLowerCase();
            if (t === 'email') return 'email';
            if (t === 'url') return 'url';
            if (t === 'tel') return 'tel';
            if (t === 'number') return 'decimal';
            if (t === 'date' || t === 'month' || t === 'file' || t === 'checkbox' || t === 'radio' || t === 'hidden' || t === 'password') return '';
            const hint = `${el.id || ''} ${el.name || ''} ${el.placeholder || ''}`.toLowerCase();
            if (/(email|password|pwd|remark|reason|note|desc|comment|name|customer|cust|dealer|model|vin|reg|engine|part|labor|labour|dtc|all fields|across all)/.test(hint)) {
                return 'text';
            }
            if (/(pin|otp|totp|code-id|phone|mobile|qty|amount|amt|price|claim no|claim number|r\/o no|ro no|ro number|audit no|month|numeric)/.test(hint)) {
                return 'numeric';
            }
            return '';
        }

        function restoreSavedKeyboardModes(rootEl) {
            const root = rootEl || document;
            // Smart auto-adapt inputmode for inputs that don't have a manual override
            root.querySelectorAll('input').forEach(inp => {
                if (inp.id && getSavedKeyboardMode(inp.id)) return;
                if (inp.dataset && inp.dataset.kbMode) return;
                const mode = inferSmartInputMode(inp);
                if (mode) inp.setAttribute('inputmode', mode);
            });
            root.querySelectorAll('[onclick*="toggleKeyboardMode"]').forEach(btn => {
                const attr = btn.getAttribute('onclick') || '';
                const m = attr.match(/toggleKeyboardMode\(\s*['"]([^'"]+)['"]/);
                if (!m) return;
                const inputId = m[1];
                const saved = getSavedKeyboardMode(inputId);
                if (saved) applyKeyboardMode(inputId, btn, saved, false);
            });
        }
        window.restoreSavedKeyboardModes = restoreSavedKeyboardModes;

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => restoreSavedKeyboardModes(document));
        } else {
            restoreSavedKeyboardModes(document);
        }

        function toggleKeyboardMode(inputId, btn) {
            const input = document.getElementById(inputId);
            if (!input) return;
            const cur = input.dataset.kbMode || (input.inputMode === 'text' ? 'text' : 'numeric');
            let next = 'text';
            if (cur === 'numeric') next = 'text';
            else if (cur === 'text') next = 'floating';
            else next = 'numeric';

            saveKeyboardMode(inputId, next);
            applyKeyboardMode(inputId, btn, next, true);
        }

        // --- GLOBAL OPEN/CLOSE ANIMATION HELPERS ---
        function _cancelCloseTimer(el) {
            if (!el) return;
            if (el._closeTimer) {
                clearTimeout(el._closeTimer);
                el._closeTimer = null;
            }
            el.classList.remove('is-closing');
        }
        function _animateCloseOverlay(el, durationMs, afterClose) {
            if (!el || !el.classList.contains('active')) {
                if (afterClose) afterClose();
                return;
            }
            if (el._closeTimer) clearTimeout(el._closeTimer);
            el.classList.add('is-closing');
            el._closeTimer = setTimeout(() => {
                el._closeTimer = null;
                el.classList.remove('active', 'is-closing');
                if (afterClose) afterClose();
            }, durationMs);
        }

        // --- CUSTOM DROPDOWN ENGINE ---
        document.addEventListener('click', (e) => {
            const closeDD = (w) => {
                if (!w || !w.classList.contains('open')) return;
                w.classList.remove('open');
                if (w._ddCloseTimer) clearTimeout(w._ddCloseTimer);
                w.classList.add('is-closing');
                w._ddCloseTimer = setTimeout(() => { w._ddCloseTimer = null; w.classList.remove('is-closing'); }, 180);
            };
            const trigger = e.target.closest('.custom-select-trigger');
            if (trigger) {
                e.stopPropagation();
                const wrapper = trigger.closest('.custom-select-wrapper');
                document.querySelectorAll('.custom-select-wrapper').forEach(w => {
                    if (w !== wrapper) closeDD(w);
                });
                if (wrapper.classList.contains('open')) {
                    closeDD(wrapper);
                } else {
                    if (wrapper._ddCloseTimer) { clearTimeout(wrapper._ddCloseTimer); wrapper._ddCloseTimer = null; }
                    wrapper.classList.remove('is-closing');
                    wrapper.classList.add('open');
                }
                if (wrapper.classList.contains('open') && wrapper.id !== 'wrap-modal-disc') {
                    wrapper.classList.remove('open-up');
                    const opts = wrapper.querySelector('.custom-options');
                    if (opts) {
                        opts.style.maxHeight = '';
                        const rect = trigger.getBoundingClientRect();
                        const spaceBelow = window.innerHeight - rect.bottom;
                        const spaceAbove = rect.top;
                        if (spaceBelow < 210 && spaceAbove > spaceBelow) {
                            wrapper.classList.add('open-up');
                            opts.style.maxHeight = Math.max(110, Math.min(240, spaceAbove - 16)) + 'px';
                        } else {
                            opts.style.maxHeight = Math.max(110, Math.min(260, spaceBelow - 16)) + 'px';
                        }
                    }
                }
                return;
            }

            const option = e.target.closest('.custom-option');
            if (option) {
                e.stopPropagation();
                const wrapper = option.closest('.custom-select-wrapper');
                const hiddenInput = wrapper.querySelector('input[type="hidden"]');
                const textDisplay = wrapper.querySelector('.trigger-text');

                wrapper.querySelectorAll('.custom-option').forEach(o => o.classList.remove('selected'));
                option.classList.add('selected');
                const val = option.getAttribute('data-value');
                const optTextEl = option.querySelector('.opt-text');
                const optIconEl = option.querySelector('.custom-option-icon');

                hiddenInput.value = val;
                textDisplay.innerHTML = (optIconEl ? optIconEl.outerHTML : '') + ' ' + (optTextEl ? optTextEl.innerText.trim() : option.innerText.trim());
                wrapper.classList.add('has-value');
                closeDD(wrapper);
                if (document.activeElement) document.activeElement.blur();

                if (hiddenInput.id === 'modal-discrepancy') handleDiscrepancyChange(val);
                if (hiddenInput.id === 'dash-scope') {
                    // No auto-fetch: only update pending selection, toggle range bar & keep card expanded for Fetch button
                    const rangeBar = document.getElementById('dash-range-bar');
                    if (rangeBar) rangeBar.style.display = val === '__all__' ? 'block' : 'none';
                    const actionPill = document.getElementById('dash-period-action-pill');
                    if (actionPill) {
                        actionPill.textContent = val === '__all__'
                            ? 'All Combined (tap Search)'
                            : (((typeof formatSessionLabel === 'function') ? formatSessionLabel(val, { hideStatus: true }) : ((dbIndex[val] && dbIndex[val].month) || val)) + ' • Tap Search');
                    }
                    const fetchBtn = document.getElementById('btn-dash-period-fetch');
                    if (fetchBtn) {
                        fetchBtn.focus({ preventScroll: true });
                    }
                    if (typeof toggleDashPeriodPanel === 'function') toggleDashPeriodPanel(true);
                }
                if (hiddenInput.id === 'dash-search-field') {
                    const label = optTextEl ? optTextEl.innerText.trim() : option.innerText.trim();
                    updateSearchPlaceholder('dash-search', val, label);
                    handleDashSearch();
                }
                if (hiddenInput.id === 'ws-search-field') {
                    const label = optTextEl ? optTextEl.innerText.trim() : option.innerText.trim();
                    updateSearchPlaceholder('search-claim', val, label);
                    handleSearch();
                }
                return;
            }

            document.querySelectorAll('.custom-select-wrapper').forEach(w => closeDD(w));
        });

        function setCustomSelectValue(wrapperId, val) {
            const wrapper = document.getElementById(wrapperId);
            if (!wrapper) return;
            const options = wrapper.querySelectorAll('.custom-option');
            const hiddenInput = wrapper.querySelector('input[type="hidden"]');
            const textDisplay = wrapper.querySelector('.trigger-text');

            options.forEach(o => {
                o.classList.remove('selected');
                if (String(o.getAttribute('data-value')) === String(val)) {
                    o.classList.add('selected');
                    hiddenInput.value = val;
                    textDisplay.innerText = o.textContent.trim();
                    wrapper.classList.add('has-value');
                }
            });

            if (wrapperId === 'wrap-modal-disc') handleDiscrepancyChange(val);
        }

        function handleDiscrepancyChange(val) {
            const extraBox = document.getElementById('modal-extra-inputs'); const label = document.getElementById('modal-extra-label'); const input = document.getElementById('modal-extra-text');
            const remarkBox = document.getElementById('modal-remark-box');
            if (val === '1') { extraBox.style.display = 'block'; label.innerText = "POD Number (Optional)"; input.placeholder = "Enter POD..."; }
            else if (val === '7') { extraBox.style.display = 'block'; label.innerText = "Missing Part Name (Required)"; input.placeholder = "Enter Part..."; }
            else { extraBox.style.display = 'none'; input.value = ''; }
            // Show optional remark for all non-clean statuses
            const isClean = (val === '0' || (DISCREPANCY_TYPES[val] && (DISCREPANCY_TYPES[val].includes('None Found') || DISCREPANCY_TYPES[val].includes('[CLN]'))));
            if (remarkBox) remarkBox.style.display = 'block';
        }

        function handleFileSelect(event, type) {
            const file = event.target.files[0];
            if (!file) return;

            const cardId = type + '-file-card';
            const cardElement = document.getElementById(cardId);
            let fileSize = (file.size / 1024).toFixed(2) + ' KB';
            if (file.size > 1024 * 1024) fileSize = (file.size / (1024 * 1024)).toFixed(2) + ' MB';

            cardElement.innerHTML = `
            <div class="file-card">
                <div class="file-card-icon">
                    <svg viewBox="0 0 24 24"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>
                </div>
                <div class="file-card-info">
                    <div class="file-card-name">${file.name}</div>
                    <div class="file-card-size"><span style="color:var(--accent); font-weight:700;">&#10003; Ready</span> &middot; ${fileSize}</div>
                </div>
                <div class="file-card-remove" onclick="clearFileSelect('${type}')" title="Change file">
                    <svg viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                </div>
            </div>
        `;
            cardElement.style.display = 'block';
        }

        function clearFileSelect(type) {
            const inputId = type + '-file';
            const cardId = type + '-file-card';
            document.getElementById(inputId).value = '';
            document.getElementById(cardId).style.display = 'none';
            document.getElementById(cardId).innerHTML = '';
        }

        function highlightError(el) {
            if (!el) return;
            const originalBorder = el.style.borderColor;
            const originalBoxShadow = el.style.boxShadow;
            el.style.transition = 'all 0.3s ease';
            el.style.borderColor = 'var(--danger)';
            el.style.boxShadow = '0 0 0 3px rgba(239, 68, 68, 0.2)';

            setTimeout(() => {
                el.style.borderColor = originalBorder;
                el.style.boxShadow = originalBoxShadow;
            }, 3000);
        }

        // --- SMART KEYBOARD & DIALOG ENGINE ---
