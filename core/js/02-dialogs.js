// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 2 — DIALOG / ALERT / CONFIRM / PROMPT
        // ═══════════════════════════════════════════════════════ââ€¢
        function _openAppDialog() {
            const d = document.getElementById('app-dialog');
            if (!d) return;
            _cancelCloseTimer(d);
            d.classList.add('active');
        }
        function closeDialog() {
            if (typeof closeFloatingNumpad === 'function' && typeof _npTargetId !== 'undefined' && _npTargetId === 'dialog-input') {
                closeFloatingNumpad(true);
            }
            const d = document.getElementById('app-dialog');
            window._lastDialogClosedAt = Date.now();
            _animateCloseOverlay(d, 160, () => {
                const di = document.getElementById('dialog-input');
                const kbBtn = document.getElementById('kb-toggle');
                const savedDialogMode = getSavedKeyboardMode('dialog-input') || 'numeric';
                if (di) {
                    di.value = '';
                    di.style.cssText = 'text-align:center; letter-spacing:4px; font-size:1.2rem; margin:0; padding-right:44px; -webkit-text-security:disc; text-security:disc;';
                    di.placeholder = '••••••••';
                }
                if (kbBtn) {
                    kbBtn.style.display = 'flex';
                }
                applyKeyboardMode('dialog-input', kbBtn, savedDialogMode, false);
            });
        }
        function _inferToastType(msg) {
            const s = String(msg || '').toLowerCase();
            if (/(error|failed|danger|could not|couldn't|cannot|invalid|denied|rejected|wrong|missing|blocked|required)/.test(s)) return 'error';
            if (/(warning|heads up|notice|no changes|already|offline|internet|slow|too many|limit|duplicate|paused|locked)/.test(s)) return 'warning';
            if (/(success|saved|updated|synced|completed|approved|deleted|removed|restored|backed up|connected|verified|done)/.test(s)) return 'success';
            return 'info';
        }

        function _showSpringToast(msg, type, title, dur) {
            const text = String(msg == null ? '' : msg).replace(/<[^>]+>/g, '').trim();
            if (!text) return;
            let stack = document.getElementById('wa-toast-stack');
            if (!stack) {
                stack = document.createElement('div');
                stack.id = 'wa-toast-stack';
                document.body.appendChild(stack);
            }
            // Keep max 3 stacked toasts so mobile stays super clean
            while (stack.children.length >= 3) {
                stack.firstElementChild.remove();
            }
            const t = String(type || 'info').toLowerCase();
            const isOk = t === 'success';
            const isWarn = t === 'warning';
            const isErr = t === 'error' || t === 'danger';
            const accent = isOk ? '#10b981' : (isWarn ? '#d97706' : (isErr ? '#ef4444' : 'var(--primary, #1a73e8)'));
            const iconSvg = isOk
                ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
                : (isWarn
                    ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
                    : (isErr
                        ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>'
                        : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'));

            const el = document.createElement('div');
            el.className = 'wa-toast';
            el.setAttribute('role', 'status');
            el.style.setProperty('--toast-accent', accent);
            const iconDiv = document.createElement('span');
            iconDiv.className = 'wa-toast-icon';
            iconDiv.innerHTML = iconSvg;
            const bodyDiv = document.createElement('div');
            bodyDiv.className = 'wa-toast-body';
            if (title) {
                const titleEl = document.createElement('div');
                titleEl.className = 'wa-toast-title';
                titleEl.textContent = String(title);
                bodyDiv.appendChild(titleEl);
            }
            const msgEl = document.createElement('div');
            msgEl.className = 'wa-toast-msg';
            msgEl.textContent = text;
            bodyDiv.appendChild(msgEl);
            const closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'wa-toast-close';
            closeBtn.setAttribute('aria-label', 'Dismiss notification');
            closeBtn.innerHTML = '&times;';

            const autoMs = typeof dur === 'number' && dur > 0
                ? Math.max(2200, dur)
                : Math.min(7000, Math.max(isErr ? 4800 : 3400, text.length * 42));

            el.appendChild(iconDiv);
            el.appendChild(bodyDiv);
            el.appendChild(closeBtn);
            stack.appendChild(el);

            let dismissed = false;
            let timerId = null;
            let remaining = autoMs;
            let startedAt = Date.now();
            const dismiss = () => {
                if (dismissed || el.classList.contains('is-leaving')) return;
                dismissed = true;
                if (timerId) clearTimeout(timerId);
                el.classList.add('is-leaving');
                setTimeout(() => { el.remove(); }, 270);
            };
            const startTimer = () => {
                startedAt = Date.now();
                timerId = setTimeout(dismiss, remaining);
            };
            closeBtn.addEventListener('click', (e) => { e.stopPropagation(); dismiss(); });
            el.addEventListener('click', dismiss);
            el.addEventListener('mouseenter', () => {
                if (timerId) { clearTimeout(timerId); timerId = null; }
                remaining = Math.max(300, remaining - (Date.now() - startedAt));
            });
            el.addEventListener('mouseleave', () => {
                if (!dismissed) startTimer();
            });
            startTimer();
        }

        function showAppAlert(msg) {
            _showSpringToast(msg, _inferToastType(msg), '', 0);
        }
        function showAppConfirm(msg, onYes) {
            const iconEl = document.getElementById('dialog-icon');
            if (iconEl) iconEl.innerHTML = '<svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
            document.getElementById('dialog-msg').innerText = msg;
            document.getElementById('dialog-input-wrapper').style.display = 'none';
            document.getElementById('dialog-btn-no').style.display = 'block';
            const yesHandler = () => { closeDialog(); if (onYes) onYes(); };
            document.getElementById('dialog-btn-yes').onclick = yesHandler;
            document.getElementById('dialog-btn-no').onclick = closeDialog;
            _openAppDialog();
        }

        function showAppPrompt(msg, isPassword, onConfirm, disableCancel = false) {
            document.getElementById('dialog-msg').innerText = msg;
            const inputWrap = document.getElementById('dialog-input-wrapper'); const input = document.getElementById('dialog-input'); const kbBtn = document.getElementById('kb-toggle');

            input.type = 'search'; input.style.webkitTextSecurity = isPassword ? 'disc' : 'none'; input.style.textSecurity = isPassword ? 'disc' : 'none'; input.setAttribute('autocomplete', 'off'); input.setAttribute('data-lpignore', 'true'); input.setAttribute('data-form-type', 'other');
            kbBtn.style.display = 'flex';
            applyKeyboardMode('dialog-input', kbBtn, getSavedKeyboardMode('dialog-input') || 'numeric', false);
            input.placeholder = isPassword ? '••••••••' : '';

            inputWrap.style.display = 'block'; input.value = '';
            document.getElementById('dialog-btn-no').style.display = disableCancel ? 'none' : 'block';

            document.getElementById('dialog-btn-yes').onclick = () => { const val = input.value; if (val) { closeDialog(); if (onConfirm) onConfirm(val); } else { input.focus(); } };
            document.getElementById('dialog-btn-no').onclick = closeDialog; _openAppDialog();
            setTimeout(() => input.focus(), 150);
        }

        window.addEventListener('message', (e) => {
            if (e.data && e.data.type === 'theme-change') applyTheme(e.data.theme);
            if (e.data && e.data.type === 'mrs-data-changed') {
                loadDashboardNotifications();
                if (window.CloudSyncModule && typeof window.CloudSyncModule.queueLedgerSync === 'function') {
                    window.CloudSyncModule.queueLedgerSync('mrs_ledger');
                }
                if (isAutoSyncOn() && localStorage.getItem('gist_token_enc')) {
                    localStorage.setItem('gist_dirty_flag', 'true');
                }
            }
        });



        // --- UNIFIED SECURITY MODULE ---
        let secConfig = JSON.parse(localStorage.getItem('auditor_sec')) || { protectArchive: false, appLock: false, masterHash: '' };

        // Auto-migrate old disjointed passwords to Unified Master Password
        if (secConfig.appHash || secConfig.archiveHash) {
            secConfig.masterHash = secConfig.appHash || secConfig.archiveHash;
            delete secConfig.appHash; delete secConfig.archiveHash;
            localStorage.setItem('auditor_sec', JSON.stringify(secConfig));
        }
