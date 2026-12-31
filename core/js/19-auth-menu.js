// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 19 — AUTH: LOGOUT, DROPDOWN MENU, INACTIVITY
        // ═══════════════════════════════════════════════════════ââ€¢
        function getFriendlyFirebaseError(err, fallback) {
            const code = (err && err.code) ? String(err.code) : '';
            switch (code) {
                case 'auth/invalid-credential':
                case 'auth/wrong-password':
                    return 'The current password you entered is incorrect.';
                case 'auth/user-not-found':
                case 'auth/invalid-email':
                    return 'Account details could not be found. Please check and try again.';
                case 'auth/email-already-in-use':
                    return 'This User ID already exists. Please choose a different User ID.';
                case 'auth/weak-password':
                    return 'Please choose a stronger password (at least 8 characters with letters and numbers).';
                case 'auth/too-many-requests':
                    return 'Too many attempts right now. Please wait a few minutes and try again.';
                case 'auth/requires-recent-login':
                    return 'For your security, please log out and log back in before making this change.';
                case 'auth/user-disabled':
                    return 'This account has been disabled. Please contact your administrator.';
                case 'auth/network-request-failed':
                case 'unavailable':
                case 'deadline-exceeded':
                    return 'Unable to connect right now. Please check your internet connection and try again.';
                case 'permission-denied':
                    return 'You do not have permission to perform this action. Please contact your administrator.';
                case 'not-found':
                    return 'The requested record could not be found.';
                case 'resource-exhausted':
                case 'quota-exceeded':
                    return 'The service is temporarily busy. Please try again in a moment.';
                default:
                    return fallback || 'Something went wrong while syncing your data. Please try again.';
            }
        }

        function openChangePasswordSheet() {
            const s = document.getElementById('change-pwd-sheet');
            const b = document.getElementById('change-pwd-backdrop');
            if (s) { s.style.display = 'block'; }
            if (b) { b.style.display = 'block'; }
            const c = document.getElementById('cpwd-current');
            const n = document.getElementById('cpwd-new');
            const cf = document.getElementById('cpwd-confirm');
            if (c) c.value = ''; if (n) n.value = ''; if (cf) cf.value = '';
        }

        function closeChangePwdSheet() {
            const s = document.getElementById('change-pwd-sheet');
            const b = document.getElementById('change-pwd-backdrop');
            if (s) s.style.display = 'none';
            if (b) b.style.display = 'none';
        }

        async function submitChangePassword() {
            const current = document.getElementById('cpwd-current').value;
            const newPwd = document.getElementById('cpwd-new').value;
            const confirm = document.getElementById('cpwd-confirm').value;
            if (!current || !newPwd || !confirm) return showAppAlert('All fields are required.');
            if (newPwd.length < 8) return showAppAlert('New password must be at least 8 characters.');
            if (!/[a-zA-Z]/.test(newPwd)) return showAppAlert('Password must contain at least one letter (A–Z).');
            if (!/[0-9]/.test(newPwd)) return showAppAlert('Password must contain at least one number (0–9).');
            const commonPasswords = ['password', 'password1', 'password123', '123456', '12345678', '1234567890', 'qwerty', 'abc123', 'letmein', 'welcome', 'admin', 'admin123', 'iloveyou', 'sunshine', 'monkey', 'shadow', 'master', 'dragon', 'passw0rd', '111111', '000000'];
            if (commonPasswords.includes(newPwd.toLowerCase())) return showAppAlert('This password is too common. Please choose a more unique password.');
            if (newPwd !== confirm) return showAppAlert('New passwords do not match.');
            showLoader(true);
            try {
                const { getAuth, reauthenticateWithCredential, EmailAuthProvider, updatePassword } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js');
                const auth = window._fbAuth;
                const user = auth.currentUser;
                if (!user || !user.email) { showLoader(false); return showAppAlert('Not logged in.'); }
                const cred = EmailAuthProvider.credential(user.email, current);
                await reauthenticateWithCredential(user, cred);
                await updatePassword(user, newPwd);
                // Also update Firestore record
                const uid = user.email.split('@')[0].toUpperCase();
                const ref = window._fbDoc(window._fbDb, 'users', uid);
                await window._fbUpdateDoc(ref, { passwordLastChanged: new Date().toISOString() });
                showLoader(false);
                closeChangePwdSheet();
                showToast('Password updated successfully!', 'success', 3000);
            } catch (e) {
                showLoader(false);
                showAppAlert(getFriendlyFirebaseError(e, 'Could not change your password. Please try again.'));
            }
        }

        async function logoutUser() {
            const pendingSyncCount = (window.CloudSyncModule && typeof window.CloudSyncModule.getPendingCount === 'function')
                ? window.CloudSyncModule.getPendingCount()
                : 0;
            let tempDraftCount = 0;
            try {
                if (window.CloudSyncModule && typeof window.CloudSyncModule.getAllTempDrafts === 'function') {
                    const tdMap = await window.CloudSyncModule.getAllTempDrafts();
                    tempDraftCount = tdMap ? Object.keys(tdMap).length : 0;
                }
            } catch (_) {}
            const warnParts = [];
            if (pendingSyncCount > 0) warnParts.push(`${pendingSyncCount} offline update(s) waiting to sync`);
            if (tempDraftCount > 0) warnParts.push(`${tempDraftCount} unsaved temporary draft(s)`);
            const logoutMsg = warnParts.length > 0
                ? `You have ${warnParts.join(' and ')}.\nLogging out will clear all local data and temporary drafts from this device for privacy.\n\nStill logout?`
                : "Are you sure you want to logout?";
            showAppConfirm(logoutMsg, async () => {
                window._isLoggingOut = true;
                if (typeof clearSessionRamCache === 'function') clearSessionRamCache();
                const _rawTok = (window._getSessionCookie ? window._getSessionCookie('audit_session') : '') || sessionStorage.getItem('audit_session_token') || localStorage.getItem('audit_session_token') || '';
                document.cookie = 'audit_session=; path=/; max-age=0; SameSite=Strict' + (location.protocol === 'https:' ? '; Secure' : '');
                sessionStorage.removeItem('audit_session_token');
                localStorage.removeItem('audit_session_token');
                if (window._fbUser && window._fbDb && window._fbDoc && window._fbDeleteDoc) {
                    try {
                        const _luid = window._fbUser.email.split('@')[0].toUpperCase();
                        if (_rawTok && window._sha256Hex) {
                            const _devId = (localStorage.getItem('auditor_device_id') || '').replace(/[^a-zA-Z0-9_-]/g, '');
                            if (_devId && _devId.length >= 8) {
                                await window._fbDeleteDoc(window._fbDoc(window._fbDb, 'users', _luid, 'sessions', _devId));
                            } else {
                                const _tokHash = await window._sha256Hex(_rawTok);
                                await window._fbDeleteDoc(window._fbDoc(window._fbDb, 'users', _luid, 'sessions', _tokHash));
                            }
                        }
                    } catch (e) {}
                }
                sessionStorage.removeItem('totp_verified');
                sessionStorage.removeItem('totp_verified_uid');
                sessionStorage.removeItem('wau_uid');
                localStorage.removeItem('wa_last_uid');
                localStorage.removeItem('totp_verified_at');
                localStorage.removeItem('totp_verified_uid');
                if (window.CloudSyncModule && typeof window.CloudSyncModule.wipeDeviceBusinessData === 'function') {
                    try { await window.CloudSyncModule.wipeDeviceBusinessData(); } catch (e) {}
                }
                if (window._fbSignOut && window._fbAuth) {
                    try { await window._fbSignOut(window._fbAuth); } catch (e) { }
                }
                window.location.href = 'login.html';
            });
        }

        // ═ââ€¢ DROPDOWN POPUP FUNCTIONS ═ââ€¢
        const PROFILE_AVATARS = [
            { id: 1, bg: 'linear-gradient(135deg,#2ab5a5,#0ea5e9)', svg: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>' },
            { id: 2, bg: 'linear-gradient(135deg,#6366f1,#8b5cf6)', svg: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>' },
            { id: 3, bg: 'linear-gradient(135deg,#f59e0b,#ef4444)', svg: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>' },
            { id: 4, bg: 'linear-gradient(135deg,#10b981,#059669)', svg: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>' },
            { id: 5, bg: 'linear-gradient(135deg,#ec4899,#f43f5e)', svg: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>' }
        ];

        function _getCurrentDealerId() {
            const email = (window._fbUser && window._fbUser.email) || localStorage.getItem('gdrive_user_email') || '';
            return email ? email.split('@')[0].toUpperCase() : '';
        }

        function _applyProfileToSheet(avatarId, nickname) {
            const av = document.getElementById('sheet-avatar');
            const nameEl = document.getElementById('sheet-dealer-id');
            const subEl = document.getElementById('sheet-email');
            const chosen = PROFILE_AVATARS.find(a => a.id === Number(avatarId)) || PROFILE_AVATARS[0];
            if (av) {
                av.innerHTML = chosen.svg;
                av.style.background = chosen.bg;
                av.style.display = 'flex';
                av.style.alignItems = 'center';
                av.style.justifyContent = 'center';
            }
            const isMaster = !!window._fbIsMaster;
            if (nameEl) nameEl.textContent = (nickname && nickname.trim()) ? nickname.trim() : (isMaster ? 'Master Admin' : 'Auditor');
        }

        async function openProfileEditor() {
            closeUserSheet();
            const dealerID = _getCurrentDealerId();
            if (!dealerID) return showAppAlert('Please sign in first.');

            let curAvatar = Number(localStorage.getItem('profile_avatar_' + dealerID) || 1);
            let curNick = localStorage.getItem('profile_nickname_' + dealerID) || '';

            const existing = document.getElementById('profile-editor-modal');
            if (existing) existing.remove();

            const modal = document.createElement('div');
            modal.id = 'profile-editor-modal';
            modal.style.cssText = 'position:fixed;inset:0;z-index:10050;background:rgba(15,23,42,0.55);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:16px;';

            const avatarBtns = PROFILE_AVATARS.map(a => `
                <button type="button" data-av="${a.id}" onclick="document.querySelectorAll('#profile-editor-modal [data-av]').forEach(b=>{b.style.outline='none';b.style.transform='scale(1)';}); this.style.outline='3px solid var(--accent)'; this.style.transform='scale(1.1)'; window._selProfileAv=${a.id};"
                    style="width:44px;height:44px;border-radius:50%;border:none;background:${a.bg};display:flex;align-items:center;justify-content:center;cursor:pointer;transition:transform 0.15s ease;${a.id===curAvatar?'outline:3px solid var(--accent);transform:scale(1.1);':''}">
                    ${a.svg}
                </button>
            `).join('');

            window._selProfileAv = curAvatar;
            modal.innerHTML = `
                <div style="background:var(--surface);color:var(--text-main);border:1px solid var(--border);border-radius:16px;padding:18px;width:100%;max-width:340px;box-shadow:0 20px 44px rgba(0,0,0,0.22);">
                    <div style="font-size:0.95rem;font-weight:800;margin-bottom:12px;">Edit Profile</div>
                    <div style="font-size:0.72rem;font-weight:700;color:var(--text-muted);margin-bottom:8px;">Choose Avatar</div>
                    <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:16px;">${avatarBtns}</div>
                    <div style="font-size:0.72rem;font-weight:700;color:var(--text-muted);margin-bottom:6px;">Nickname</div>
                    <input id="profile-nick-input" type="text" maxlength="28" value="${curNick.replace(/"/g, '&quot;')}" placeholder="Enter your nickname"
                        style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-base);color:var(--text-main);font-size:0.85rem;margin-bottom:16px;box-sizing:border-box;">
                    <div style="display:flex;gap:8px;justify-content:flex-end;">
                        <button type="button" onclick="document.getElementById('profile-editor-modal').remove()" class="btn" style="margin:0;padding:8px 14px;">Cancel</button>
                        <button type="button" onclick="saveProfileChanges()" class="btn" style="margin:0;padding:8px 16px;background:var(--accent);color:#fff;border-color:var(--accent);font-weight:700;">Save</button>
                    </div>
                </div>`;
            document.body.appendChild(modal);
        }

        async function saveProfileChanges() {
            const dealerID = _getCurrentDealerId();
            if (!dealerID) return;
            const avId = Number(window._selProfileAv || 1);
            const nick = (document.getElementById('profile-nick-input')?.value || '').trim();
            localStorage.setItem('profile_avatar_' + dealerID, String(avId));
            localStorage.setItem('profile_nickname_' + dealerID, nick);
            _applyProfileToSheet(avId, nick);
            const modal = document.getElementById('profile-editor-modal');
            if (modal) modal.remove();
            try {
                if (window._fbDb && window._fbDoc && window._fbUpdateDoc) {
                    const userRef = window._fbDoc(window._fbDb, 'users', dealerID);
                    await window._fbUpdateDoc(userRef, { avatar: avId, nickname: nick });
                }
                showToast('Profile saved!', 'success', 2500);
            } catch (e) {
                showToast('Saved locally (sync failed).', 'warning', 3000);
            }
        }

        async function openUserSheet() {
            const menu = document.getElementById('user-sheet');
            const backdrop = document.getElementById('user-sheet-backdrop');
            if (!menu) return;

            const dealerID = _getCurrentDealerId();
            if (dealerID) {
                let avId = Number(localStorage.getItem('profile_avatar_' + dealerID) || 1);
                let nick = localStorage.getItem('profile_nickname_' + dealerID) || '';
                _applyProfileToSheet(avId, nick);

                // Sync avatar & nickname from Firebase only if startup auth check didn't already load this profile
                if (window._userProfileLoadedUid !== dealerID && window._fbDb && window._fbDoc && window._fbGetDoc) {
                    window._fbGetDoc(window._fbDoc(window._fbDb, 'users', dealerID)).then(snap => {
                        if (snap.exists()) {
                            const d = snap.data() || {};
                            if (d.avatar) localStorage.setItem('profile_avatar_' + dealerID, String(d.avatar));
                            if (typeof d.nickname === 'string') localStorage.setItem('profile_nickname_' + dealerID, d.nickname);
                            window._userProfileLoadedUid = dealerID;
                            _applyProfileToSheet(d.avatar || avId, typeof d.nickname === 'string' ? d.nickname : nick);
                        }
                    }).catch(() => {});
                }
            }

            // Position under the button
            const btn = document.getElementById('header-menu-btn');
            if (btn) {
                const rect = btn.getBoundingClientRect();
                menu.style.top = (rect.bottom + 8) + 'px';
                menu.style.right = (window.innerWidth - rect.right) + 'px';
            }

            menu.style.display = 'block';
            backdrop.style.display = 'block';
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    menu.classList.add('active');
                });
            });
        }

        function closeUserSheet() {
            const menu = document.getElementById('user-sheet');
            const backdrop = document.getElementById('user-sheet-backdrop');
            if (!menu) return;
            menu.classList.remove('active');
            backdrop.classList.remove('active');
            setTimeout(() => {
                menu.style.display = 'none';
                backdrop.style.display = 'none';
            }, 200);
        }

        // Close on Escape key or outside click already handled by backdrop
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') closeUserSheet();
        });

        function updateHeaderUserBadge() {
            // User info shown in dropdown only
        }

        // Sessions persist without inactivity timeout until explicit logout or session close.

        // ◀◀ RACE CONDITION FIX ◀◀
        // updateMenuRBAC ko yahan se NAHI bulana chahiye.
        // Yeh sirf onAuthStateChanged ke andar call hona chahiye,
        // jab Firebase se permissions poori tarah load ho chuki hoti hain.
        // Pehle yahan tha: setTimeout(updateMenuRBAC, 1500) — woh blank permissions ke saath
        // menu reset kar deta tha, isliye Master ke sare menu cards gayab ho jaate the.
        setTimeout(updateHeaderUserBadge, 1600);

        // ◀◀ GLOBAL PASSWORD VISIBILITY TOGGLE ◀◀
        // Used by all password input eye buttons throughout the app
        const _eyeShow = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
        const _eyeHide = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

        function togglePwdVisibility(inputId, btn) {
            const input = document.getElementById(inputId);
            if (!input) return;
            const isHidden = input.type === 'password' || input.style.webkitTextSecurity !== 'none';
            input.type = 'search';
            input.style.webkitTextSecurity = isHidden ? 'none' : 'disc';
            input.style.textSecurity = isHidden ? 'none' : 'disc';
            btn.innerHTML = isHidden ? _eyeHide : _eyeShow;
            btn.title = isHidden ? 'Hide Password' : 'Show Password';
        }

        // Also add eye buttons to the self-change-password sheet inputs (they don't have them)
        (function addSelfChangePwdEyes() {
            const fields = [
                { id: 'cpwd-current', label: 'Current Password' },
                { id: 'cpwd-new', label: 'New Password' },
                { id: 'cpwd-confirm', label: 'Confirm Password' }
            ];
            fields.forEach(f => {
                const inp = document.getElementById(f.id);
                if (!inp) return;
                const wrapper = inp.parentElement;
                // Only wrap if not already wrapped
                if (wrapper && wrapper.style.position !== 'relative') {
                    const div = document.createElement('div');
                    div.style.cssText = 'position:relative;margin-bottom:14px;';
                    inp.parentNode.insertBefore(div, inp);
                    div.appendChild(inp);
                    inp.style.marginBottom = '0';
                    inp.style.paddingRight = '44px';
                    const eyeBtn = document.createElement('button');
                    eyeBtn.type = 'button';
                    eyeBtn.title = 'Show Password';
                    eyeBtn.style.cssText = 'position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:none;cursor:pointer;color:var(--text-muted);padding:4px;';
                    eyeBtn.innerHTML = _eyeShow;
                    eyeBtn.addEventListener('click', () => togglePwdVisibility(f.id, eyeBtn));
                    div.appendChild(eyeBtn);
                }
            });
        })();

        // ═══════════════════════════════════════════════════════ââ€¢
        // JS — FAQ SCREEN
        // ═══════════════════════════════════════════════════════ââ€¢


        // PWA Install Prompt inside Dashboard (native browser install dialog + "Later" option)
        let _dashPwaPrompt = null;
        function _isPwaStandalone() {
            return window.matchMedia('(display-mode: standalone)').matches ||
                window.matchMedia('(display-mode: window-controls-overlay)').matches ||
                window.navigator.standalone === true;
        }
        function _isPcDevice() {
            const isMobileUa = /Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle/i.test(navigator.userAgent || '');
            const hasFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
            return !isMobileUa && hasFinePointer;
        }
        function _updatePcRefreshButton() {
            const refreshBtn = document.getElementById('header-refresh-btn');
            if (!refreshBtn) return;
            refreshBtn.style.display = 'flex';
        }
        let _isScreenRefreshing = false;
        async function refreshCurrentScreenLive() {
            if (_isScreenRefreshing) return;
            if (!navigator.onLine) {
                if (typeof showToast === 'function') {
                    showToast('You appear to be offline right now. Connect to the internet to check for the latest updates.', 'warning', 3500);
                } else if (typeof showAppAlert === 'function') {
                    showAppAlert('You appear to be offline right now. Connect to the internet to check for the latest updates.');
                }
                return;
            }
            const activeEl = document.querySelector('.screen.active');
            const activeId = activeEl ? activeEl.id : '';

            const doRefresh = async () => {
                const refreshBtn = document.getElementById('header-refresh-btn');
                _isScreenRefreshing = true;
                if (refreshBtn) refreshBtn.classList.add('header-refresh-spinning');
                try {
                    if (activeId === 'screen-workspace' && currentSessionKey) {
                        let fresh = null;
                        if (window.CloudSyncModule && typeof window.CloudSyncModule.fetchFreshAuditSession === 'function') {
                            fresh = await window.CloudSyncModule.fetchFreshAuditSession(currentSessionKey);
                        }
                        if (!fresh) {
                            if (typeof showToast === 'function') {
                                showToast('Could not fetch the latest version right now. Please try again in a moment.', 'warning', 3200);
                            }
                            return;
                        }
                        const hasFiltered = fresh.filtered_data && fresh.filtered_data.length > 0;
                        const hasRaw = fresh.raw_data && fresh.raw_data.length > 0;
                        const validColMap = fresh.col_map && fresh.col_map.claim_type && fresh.col_map.amount;
                        if (hasFiltered) {
                            currentData = fresh.filtered_data;
                        } else if (hasRaw && validColMap) {
                            currentData = applyAuditFilter(fresh.raw_data, fresh.col_map);
                        } else {
                            currentData = [];
                        }
                        currentAuditData = fresh.audit_data || {};
                        colMap = fresh.col_map || {};
                        _sessionSnapshot = JSON.parse(JSON.stringify(currentAuditData || {}));
                        if (window._sessionRamCache && window._sessionRamCache.audits) {
                            window._sessionRamCache.audits[currentSessionKey] = fresh;
                        }
                        updateStats();
                        applyWorkspaceFilters(true);
                        updateWorkspaceDirtyUI();
                        if (typeof showToast === 'function') showToast('Updated with the latest changes.', 'success', 2400);
                        return;
                    }

                    if (activeId === 'screen-archive') {
                        if (window.CloudSyncModule && typeof window.CloudSyncModule.manualSyncNow === 'function') {
                            await window.CloudSyncModule.manualSyncNow({ silent: true });
                        }
                        if (window.CloudSyncModule && typeof window.CloudSyncModule.getAllTempDrafts === 'function') {
                            _archiveTempDrafts = await window.CloudSyncModule.getAllTempDrafts();
                        }
                        if (typeof renderArchive === 'function' && !_archiveHasSearched) {
                            await renderArchive();
                        } else if (_archiveHasSearched && typeof applyArchiveSearchFilters === 'function') {
                            const updatedIndex = await localforage.getItem('db_index');
                            if (updatedIndex && typeof updatedIndex === 'object') {
                                dbIndex = updatedIndex;
                                _archiveAllEntries = Object.entries(dbIndex).sort((a, b) => (b[1]?.created_at || 0) - (a[1]?.created_at || 0));
                            }
                            applyArchiveSearchFilters();
                        }
                        if (typeof showToast === 'function') showToast('Records list refreshed.', 'success', 2400);
                        return;
                    }

                    if (activeId === 'screen-dashboard') {
                        const dashKey = (document.getElementById('dash-scope')?.value) || sessionStorage.getItem('dash_last_key') || '';
                        if (dashKey && typeof loadDashboardMonth === 'function') {
                            await loadDashboardMonth(dashKey, true, true);
                        }
                        if (typeof showToast === 'function') showToast('Insights updated with the latest data.', 'success', 2400);
                        return;
                    }

                    if (activeId === 'screen-photo-storage') {
                        if (window.PhotoStorageModule && typeof window.PhotoStorageModule.refresh === 'function') {
                            await window.PhotoStorageModule.refresh(true);
                        }
                        if (typeof showToast === 'function') showToast('Media & quota refreshed with latest uploads.', 'success', 2400);
                        return;
                    }

                    if (activeId === 'screen-freight-claims') {
                        if (window.CloudSyncModule && typeof window.CloudSyncModule.manualSyncNow === 'function') {
                            await window.CloudSyncModule.manualSyncNow({ silent: true });
                        }
                        if (window.FreightClaimsModule && typeof window.FreightClaimsModule.reloadFromStorage === 'function') {
                            await window.FreightClaimsModule.reloadFromStorage();
                        }
                        if (typeof showToast === 'function') showToast('Freight claims refreshed.', 'success', 2400);
                        return;
                    }

                    if (activeId === 'screen-sublet-claims') {
                        if (window.CloudSyncModule && typeof window.CloudSyncModule.manualSyncNow === 'function') {
                            await window.CloudSyncModule.manualSyncNow({ silent: true });
                        }
                        if (window.SubletClaimsModule && typeof window.SubletClaimsModule.refresh === 'function') {
                            await window.SubletClaimsModule.refresh();
                        }
                        if (typeof showToast === 'function') showToast('Sublet claims refreshed.', 'success', 2400);
                        return;
                    }

                    if (activeId === 'screen-auditors') {
                        if (typeof loadAuditorProfiles === 'function') {
                            await loadAuditorProfiles(true, false);
                        }
                        if (typeof showToast === 'function') showToast('Auditor profiles refreshed.', 'success', 2400);
                        return;
                    }

                    // Menu or any other screen: refresh lightweight summaries & notifications
                    if (window.CloudSyncModule && typeof window.CloudSyncModule.manualSyncNow === 'function') {
                        await window.CloudSyncModule.manualSyncNow({ silent: true });
                    }
                    if (typeof loadDashboardNotifications === 'function') {
                        await loadDashboardNotifications();
                    }
                    if (typeof showToast === 'function') showToast('Everything is up to date.', 'success', 2400);
                } catch (err) {
                    console.warn('[LiveRefresh] Error:', err);
                    if (typeof showToast === 'function') {
                        showToast('Could not refresh right now. Please try again in a moment.', 'warning', 3200);
                    }
                } finally {
                    _isScreenRefreshing = false;
                    if (refreshBtn) refreshBtn.classList.remove('header-refresh-spinning');
                }
            };

            if (activeId === 'screen-workspace' && currentSessionKey && typeof getWorkspaceDirtyCount === 'function' && getWorkspaceDirtyCount() > 0) {
                const dirty = getWorkspaceDirtyCount();
                showAppConfirm(
                    `You have ${dirty} unsaved change${dirty === 1 ? '' : 's'} on this screen.\n\nRefreshing will replace them with the latest saved version. Continue?`,
                    () => { doRefresh(); }
                );
                return;
            }
            if (typeof showAppConfirm === 'function') {
                showAppConfirm(
                    'Refresh this screen with the latest data?',
                    () => { doRefresh(); }
                );
                return;
            }
            if (window.confirm('Refresh this screen with the latest data?')) {
                await doRefresh();
            }
        }
        function confirmFullPageReload() {
            const msg = 'Reload the entire app? Any unsaved in-memory view state will be reset.';
            if (typeof showAppConfirm === 'function') {
                showAppConfirm(msg, () => { refreshInstalledApp(); });
                return;
            }
            if (window.confirm(msg)) {
                refreshInstalledApp();
            }
        }
        async function refreshInstalledApp() {
            const refreshBtn = document.getElementById('header-refresh-btn');
            const icon = refreshBtn ? refreshBtn.querySelector('svg') : null;
            if (icon) {
                icon.style.transition = 'transform 0.55s ease';
                icon.style.transform = 'rotate(360deg)';
            }
            if ('serviceWorker' in navigator) {
                try {
                    const reg = await Promise.race([
                        navigator.serviceWorker.getRegistration(),
                        new Promise(r => setTimeout(() => r(null), 300))
                    ]);
                    if (reg && typeof reg.update === 'function') {
                        await Promise.race([reg.update(), new Promise(r => setTimeout(r, 300))]);
                    }
                } catch (_) {}
            }
            window.location.reload();
        }
        _updatePcRefreshButton();
        try {
            window.matchMedia('(display-mode: standalone)').addEventListener('change', _updatePcRefreshButton);
            window.matchMedia('(hover: hover) and (pointer: fine)').addEventListener('change', _updatePcRefreshButton);
        } catch (_) {}
        window.addEventListener('appinstalled', _updatePcRefreshButton);
        function _showPwaInstallBanner() {
            if (_isPwaStandalone() || !_dashPwaPrompt) return;
            const laterAt = Number(localStorage.getItem('pwa_install_later_at') || 0);
            if (laterAt && (Date.now() - laterAt) < 24 * 60 * 60 * 1000) return;
            if (document.getElementById('pwa-dash-banner')) return;

            const bar = document.createElement('div');
            bar.id = 'pwa-dash-banner';
            bar.style.cssText = 'position:fixed;inset:0;z-index:99995;display:flex;align-items:flex-end;justify-content:center;padding:16px;pointer-events:none;';
            bar.innerHTML = `
                <div style="pointer-events:auto;width:100%;max-width:360px;background:var(--surface);color:var(--text-main);border:1px solid var(--border);border-radius:9999px;padding:8px 10px;box-shadow:0 18px 48px rgba(15,23,42,0.22);display:flex;align-items:center;justify-content:space-between;gap:10px;animation:npPopIn 0.22s cubic-bezier(0.16,1,0.3,1) both;">
                <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
                    <img src="./icon-192.png?v=2" alt="Audit-it" style="width:32px;height:32px;border-radius:9999px;flex-shrink:0;border:1px solid var(--border);">
                    <div style="min-width:0;flex:1;text-align:center;">
                        <div style="font-size:0.8rem;font-weight:700;line-height:1.2;">Install Audit-it</div>
                        <div style="font-size:0.68rem;color:var(--text-muted);line-height:1.2;">Fast, native access</div>
                    </div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                    <button type="button" onclick="dismissDashboardPwaInstall()" style="padding:6px 11px;border-radius:9999px;border:1px solid var(--border);background:transparent;color:var(--text-muted);font-size:0.72rem;font-weight:600;cursor:pointer;">Not now</button>
                    <button type="button" onclick="triggerDashboardPwaInstall()" style="padding:6px 13px;border-radius:9999px;border:none;background:var(--primary,#1e9587);color:#fff;font-size:0.72rem;font-weight:700;cursor:pointer;">Install</button>
                </div>
                </div>`;
            document.body.appendChild(bar);
        }
        function dismissDashboardPwaInstall() {
            localStorage.setItem('pwa_install_later_at', String(Date.now()));
            const bar = document.getElementById('pwa-dash-banner');
            if (bar) bar.remove();
        }
        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            _dashPwaPrompt = e;
            const btn = document.getElementById('sheet-install-btn');
            if (btn) btn.style.display = 'flex';
            setTimeout(_showPwaInstallBanner, 1200);
        });
        window.addEventListener('appinstalled', () => {
            _dashPwaPrompt = null;
            const btn = document.getElementById('sheet-install-btn');
            if (btn) btn.style.display = 'none';
            const bar = document.getElementById('pwa-dash-banner');
            if (bar) bar.remove();
        });
        function triggerDashboardPwaInstall() {
            const bar = document.getElementById('pwa-dash-banner');
            if (bar) bar.remove();
            if (!_dashPwaPrompt) return showToast('Use browser menu → Add to Home screen / Install App.', 'info', 3500);
            _dashPwaPrompt.prompt();
            _dashPwaPrompt.userChoice.then((choice) => {
                if (choice && choice.outcome === 'dismissed') {
                    localStorage.setItem('pwa_install_later_at', String(Date.now()));
                }
                _dashPwaPrompt = null;
                const btn = document.getElementById('sheet-install-btn');
                if (btn) btn.style.display = 'none';
            });
        }

        // Service Worker registration
        if ('serviceWorker' in navigator) {
            window.addEventListener('load', () => {
                navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
                    .then(reg => { reg.update(); })
                    .catch(e => console.warn('SW failed:', e));
            });
        }
        // Force remove any badge/number on MRS Assignor button
        setTimeout(() => {
            document.querySelectorAll('.menu-card[onclick*="mrs"], .menu-card[onclick*="assignor"]').forEach(card => {
                const badge = card.querySelector('.menu-card-notif');
                if (badge) {
                    badge.style.display = 'none';
                    badge.classList.remove('show');
                }
            });
        }, 1000);
