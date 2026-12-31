import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
        import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
        import { getFirestore, doc, setDoc, getDoc, query, collection, getDocs, onSnapshot, updateDoc, deleteDoc, deleteField, runTransaction } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

        const firebaseConfig = {
            apiKey: "AIzaSyAJZDURUl_Xh2FWjoVwGLZ4yuhVdFUZMHc",
            authDomain: "warranty-auditor.firebaseapp.com",
            projectId: "warranty-auditor",
            storageBucket: "warranty-auditor.firebasestorage.app",
            messagingSenderId: "972734980479",
            appId: "1:972734980479:web:21cfbcf8a1d195f3fffa4a"
        };

        const app = initializeApp(firebaseConfig);
        const auth = getAuth(app);
        const db = getFirestore(app);
        const provider = new GoogleAuthProvider();

        // Session read/write/delete counter (in-memory only, zero extra server calls)
        const _opsStats = {
            reads: 0,
            writes: 0,
            deletes: 0,
            startedAt: new Date().toLocaleTimeString(),
            byType: { getDoc: 0, getDocs: 0, onSnapshot: 0, setDoc: 0, updateDoc: 0, deleteDoc: 0 },
            log: []
        };
        function _refLabel(ref) {
            try {
                if (!ref) return 'unknown';
                if (typeof ref.path === 'string' && ref.path) return ref.path;
                if (ref._query && ref._query.path && Array.isArray(ref._query.path.segments)) {
                    return ref._query.path.segments.join('/');
                }
                if (ref._path && Array.isArray(ref._path.segments)) return ref._path.segments.join('/');
                return String(ref.type || 'query');
            } catch (_) { return 'unknown'; }
        }
        function _getOpsOwnerId() {
            try {
                const u = window._fbUser || (window._fbAuth && window._fbAuth.currentUser) || null;
                if (u && u.email) return String(u.email).split('@')[0].toUpperCase();
                const cached = localStorage.getItem('gdrive_user_email') || '';
                if (cached) return String(cached).split('@')[0].toUpperCase();
            } catch (_) {}
            return 'DEFAULT';
        }
        // Firestore Spark daily quota limits & exact Pacific midnight reset helper (1:30 PM IST)
        const _QUOTA_LIMITS = { reads: 50000, writes: 20000, deletes: 20000 };
        const _QUOTA_SEED_VER = '2026-12-28-console-seed-v1';
        function _getCurrentQuotaDay() {
            try {
                // Firestore Spark daily quotas reset at 00:00 America/Los_Angeles (1:30 PM IST standard / 12:30 PM IST DST)
                return new Intl.DateTimeFormat('en-CA', {
                    timeZone: 'America/Los_Angeles',
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit'
                }).format(new Date());
            } catch (_) {
                const d = new Date(Date.now() - 8 * 3600 * 1000);
                return d.toISOString().slice(0, 10);
            }
        }
        function _loadOverallOps(ownerId) {
            const key = 'wa_ops_overall_' + ownerId;
            const todayQuotaDay = _getCurrentQuotaDay();
            try {
                const raw = localStorage.getItem(key);
                if (raw) {
                    const p = JSON.parse(raw);
                    if (p && typeof p === 'object') {
                        // Auto-reset if a new Firestore quota day has started (after midnight PT / ~1:30 PM IST)
                        if (p.quotaDay && p.quotaDay !== todayQuotaDay) {
                            const resetObj = {
                                ownerId,
                                quotaDay: todayQuotaDay,
                                seedVer: _QUOTA_SEED_VER,
                                reads: 0,
                                writes: 0,
                                deletes: 0,
                                startedAt: new Date().toLocaleString()
                            };
                            try { localStorage.setItem(key, JSON.stringify(resetObj)); } catch (_) {}
                            return resetObj;
                        }
                        // One-time seed with user-provided Firebase Console analytics for today's quota day
                        if (p.seedVer !== _QUOTA_SEED_VER && todayQuotaDay === '2026-12-27') {
                            const seeded = {
                                ownerId,
                                quotaDay: todayQuotaDay,
                                seedVer: _QUOTA_SEED_VER,
                                reads: 43000,
                                writes: 513,
                                deletes: 210,
                                startedAt: '28/12/2026 (synced from Firebase Console)'
                            };
                            try { localStorage.setItem(key, JSON.stringify(seeded)); } catch (_) {}
                            return seeded;
                        }
                        return {
                            ownerId,
                            quotaDay: p.quotaDay || todayQuotaDay,
                            seedVer: p.seedVer || _QUOTA_SEED_VER,
                            reads: Number(p.reads) || 0,
                            writes: Number(p.writes) || 0,
                            deletes: Number(p.deletes) || 0,
                            startedAt: p.startedAt || new Date().toLocaleString()
                        };
                    }
                }
            } catch (_) {}
            // First load today: seed with exact Firebase Console analytics if still on 2026-12-27 PT quota day
            const useSeed = todayQuotaDay === '2026-12-27';
            const fresh = {
                ownerId,
                quotaDay: todayQuotaDay,
                seedVer: _QUOTA_SEED_VER,
                reads: useSeed ? 43000 : 0,
                writes: useSeed ? 513 : 0,
                deletes: useSeed ? 210 : 0,
                startedAt: useSeed ? '28/12/2026 (synced from Firebase Console)' : new Date().toLocaleString()
            };
            try { localStorage.setItem(key, JSON.stringify(fresh)); } catch (_) {}
            return fresh;
        }
        function _saveOverallOps(ov) {
            if (!ov || !ov.ownerId) return;
            try { localStorage.setItem('wa_ops_overall_' + ov.ownerId, JSON.stringify(ov)); } catch (_) {}
        }
        function _bumpOverallOps(kind, n) {
            const ownerId = _getOpsOwnerId();
            const ov = _loadOverallOps(ownerId);
            ov[kind] = (Number(ov[kind]) || 0) + n;
            _saveOverallOps(ov);
        }
        window._getFbOverallStats = function () {
            const ov = _loadOverallOps(_getOpsOwnerId());
            return Object.assign({}, ov, { limits: _QUOTA_LIMITS });
        };
        window._resetFbOverallStats = function () {
            const ownerId = _getOpsOwnerId();
            const fresh = {
                ownerId,
                quotaDay: _getCurrentQuotaDay(),
                seedVer: _QUOTA_SEED_VER,
                reads: 0,
                writes: 0,
                deletes: 0,
                startedAt: new Date().toLocaleString()
            };
            _saveOverallOps(fresh);
            if (typeof window._updateSessionOpsUI === 'function') window._updateSessionOpsUI();
        };

        function _recordOp(kind, type, count, target) {
            const n = Math.max(0, Number(count) || 0);
            if (n <= 0) return;
            _opsStats[kind] += n;
            _opsStats.byType[type] = (_opsStats.byType[type] || 0) + n;
            _bumpOverallOps(kind, n);
            _opsStats.log.unshift({
                time: new Date().toLocaleTimeString(),
                kind,
                type,
                count: n,
                target: String(target || 'unknown').slice(0, 90)
            });
            if (_opsStats.log.length > 40) _opsStats.log.length = 40;
            if (typeof window._updateSessionOpsUI === 'function') window._updateSessionOpsUI();
        }
        window._fbSessionStats = _opsStats;
        window._resetFbSessionStats = function () {
            _opsStats.reads = 0; _opsStats.writes = 0; _opsStats.deletes = 0;
            _opsStats.startedAt = new Date().toLocaleTimeString();
            _opsStats.byType = { getDoc: 0, getDocs: 0, onSnapshot: 0, setDoc: 0, updateDoc: 0, deleteDoc: 0 };
            _opsStats.log = [];
            if (typeof window._updateSessionOpsUI === 'function') window._updateSessionOpsUI();
        };

        // ── 4-Hour Session Expiration Guard (server-enforced via auth_time in firestore.rules) ──
        const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;
        const _activeSnapshotUnsubs = new Set();
        let _sessionExpiredObserver = null;
        window._sessionExpired = false;
        window._sessionExpiresAtMs = Number(sessionStorage.getItem('audit_session_expires_at') || 0) || 0;

        function _isSessionExpiredNow() {
            return window._sessionExpired === true
                || (window._sessionExpiresAtMs > 0 && Date.now() >= window._sessionExpiresAtMs);
        }

        function _makeSessionExpiredError() {
            const err = new Error('Your session has expired. Please login again.');
            err.code = 'permission-denied';
            err.sessionExpired = true;
            return err;
        }

        function _unsubscribeAllSnapshots() {
            _activeSnapshotUnsubs.forEach(unsub => {
                try { if (typeof unsub === 'function') unsub(); } catch (_) {}
            });
            _activeSnapshotUnsubs.clear();
        }

        async function _completeExpiredLoginRedirect(btn) {
            if (btn) {
                btn.disabled = true;
                btn.textContent = 'Redirecting...';
            }
            window._isLoggingOut = true;
            try { if (typeof clearSessionRamCache === 'function') clearSessionRamCache(); } catch (_) {}
            try {
                const _rawTok = (typeof getSessionCookie === 'function' ? getSessionCookie('audit_session') : '')
                    || sessionStorage.getItem('audit_session_token')
                    || localStorage.getItem('audit_session_token') || '';
                const _u = window._fbUser || auth.currentUser;
                if (_u && _u.email && _rawTok) {
                    const _luid = _u.email.split('@')[0].toUpperCase();
                    const _devId = (localStorage.getItem('auditor_device_id') || '').replace(/[^a-zA-Z0-9_-]/g, '');
                    if (_devId && _devId.length >= 8) {
                        await deleteDoc(doc(db, 'users', _luid, 'sessions', _devId));
                    } else {
                        const _tokHash = await sha256HexModule(_rawTok);
                        await deleteDoc(doc(db, 'users', _luid, 'sessions', _tokHash));
                    }
                }
            } catch (_) {}
            try { clearAllLocalSession(); } catch (_) {}
            try { sessionStorage.removeItem('audit_session_expires_at'); } catch (_) {}
            try {
                if (window.CloudSyncModule && typeof window.CloudSyncModule.wipeDeviceBusinessData === 'function') {
                    await window.CloudSyncModule.wipeDeviceBusinessData();
                }
            } catch (_) {}
            try { await signOut(auth); } catch (_) {}
            window.location.replace('login.html?reason=expired');
        }

        function _ensureSessionExpiredDialog() {
            if (!document.body) return;
            let overlay = document.getElementById('wa-session-expired-overlay');
            if (!overlay) {
                overlay = document.createElement('div');
                overlay.id = 'wa-session-expired-overlay';
                overlay.setAttribute('role', 'alertdialog');
                overlay.setAttribute('aria-modal', 'true');
                overlay.setAttribute('aria-labelledby', 'wa-session-expired-title');
                overlay.style.cssText = [
                    'position:fixed', 'inset:0', 'z-index:2147483647',
                    'display:flex', 'align-items:center', 'justify-content:center',
                    'padding:20px', 'background:rgba(15,23,42,0.76)',
                    'backdrop-filter:blur(6px)', '-webkit-backdrop-filter:blur(6px)',
                    'pointer-events:all'
                ].join(';');
                overlay.innerHTML = `
                    <div id="wa-session-expired-card" style="
                        width:100%;max-width:380px;background:var(--surface,#ffffff);
                        color:var(--text-main,#0f172a);border:1px solid var(--border,#e2e8f0);
                        border-radius:18px;padding:26px 24px;text-align:center;
                        box-shadow:0 24px 60px rgba(0,0,0,0.35);font-family:inherit;">
                        <div style="width:52px;height:52px;margin:0 auto 14px;border-radius:50%;
                            background:rgba(239,68,68,0.14);color:#ef4444;
                            display:flex;align-items:center;justify-content:center;">
                            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
                            </svg>
                        </div>
                        <h3 id="wa-session-expired-title" style="margin:0 0 10px;font-size:1.12rem;font-weight:800;">Session Expired</h3>
                        <p style="margin:0 0 22px;font-size:0.93rem;line-height:1.5;color:var(--text-muted,#475569);">Your session has expired. Please login again.</p>
                        <button type="button" id="wa-session-expired-login-btn" style="
                            width:100%;padding:12px 18px;border:none;border-radius:12px;
                            background:var(--primary,#1a73e8);color:#fff;font-size:0.95rem;
                            font-weight:700;cursor:pointer;">Login</button>
                    </div>`;
                // Block backdrop clicks / outside interaction
                overlay.addEventListener('click', (e) => {
                    if (e.target === overlay) {
                        e.preventDefault();
                        e.stopPropagation();
                    }
                }, true);
                overlay.addEventListener('mousedown', (e) => {
                    if (e.target === overlay) {
                        e.preventDefault();
                        e.stopPropagation();
                    }
                }, true);
                document.body.appendChild(overlay);
                const btn = document.getElementById('wa-session-expired-login-btn');
                if (btn) {
                    btn.addEventListener('click', () => _completeExpiredLoginRedirect(btn));
                    try { btn.focus(); } catch (_) {}
                }
            } else {
                overlay.style.display = 'flex';
                overlay.style.visibility = 'visible';
                overlay.style.opacity = '1';
                overlay.style.pointerEvents = 'all';
            }
            if (!window._sessionExpiredKeyBound) {
                window._sessionExpiredKeyBound = true;
                document.addEventListener('keydown', (e) => {
                    if (!window._sessionExpired) return;
                    if (e.key === 'Escape' || e.key === 'Esc') {
                        e.preventDefault();
                        e.stopImmediatePropagation();
                    }
                }, true);
            }
            if (!_sessionExpiredObserver && typeof MutationObserver === 'function') {
                _sessionExpiredObserver = new MutationObserver(() => {
                    if (!window._sessionExpired) return;
                    const el = document.getElementById('wa-session-expired-overlay');
                    if (!el || el.style.display === 'none' || el.style.visibility === 'hidden' || el.style.opacity === '0') {
                        _ensureSessionExpiredDialog();
                    }
                });
                _sessionExpiredObserver.observe(document.body, {
                    childList: true,
                    attributes: true,
                    attributeFilter: ['style', 'class', 'hidden']
                });
            }
        }

        function _triggerSessionExpired(reason) {
            const already = window._sessionExpired === true;
            window._sessionExpired = true;
            window._fbAuthVerified = false;
            if (window._sessionExpiryTimeout) { clearTimeout(window._sessionExpiryTimeout); window._sessionExpiryTimeout = null; }
            if (window._sessionExpiryTimer) { clearInterval(window._sessionExpiryTimer); window._sessionExpiryTimer = null; }
            _unsubscribeAllSnapshots();
            try {
                if (window.CloudSyncModule && typeof window.CloudSyncModule.stop === 'function') {
                    window.CloudSyncModule.stop();
                }
            } catch (_) {}
            try { if (typeof window.showLoader === 'function') window.showLoader(false); } catch (_) {}
            if (!already) {
                console.warn('[Session] Expired:', reason || 'timeout');
            }
            _ensureSessionExpiredDialog();
        }

        function _handlePossibleSessionError(err) {
            const code = String((err && err.code) || '').toLowerCase();
            if (code !== 'permission-denied' && code !== 'unauthenticated') return;
            if (_isSessionExpiredNow()) {
                _triggerSessionExpired('server_rejected');
                return;
            }
            const u = auth.currentUser;
            if (u && typeof u.getIdTokenResult === 'function') {
                u.getIdTokenResult(false).then(tok => {
                    const authMs = tok && tok.authTime ? Date.parse(tok.authTime) : 0;
                    if (authMs > 0 && !isNaN(authMs) && Date.now() >= authMs + FOUR_HOURS_MS) {
                        window._sessionExpiresAtMs = authMs + FOUR_HOURS_MS;
                        _triggerSessionExpired('auth_time_rejected');
                    }
                }).catch(() => {});
            }
        }

        function _guardExpiredOp(ref, isDelete) {
            if (!_isSessionExpiredNow()) return null;
            // Allow deleting own session doc only during explicit logout redirect
            if (isDelete && window._isLoggingOut && String(_refLabel(ref) || '').includes('/sessions/')) {
                return null;
            }
            _triggerSessionExpired('blocked_operation');
            return _makeSessionExpiredError();
        }

        // Expose globally (wrapped with lightweight session usage counters + expiry enforcement)
        window._fbAuth = auth;
        window._fbDb = db;
        window._fbDoc = doc;
        window._fbSetDoc = function (ref, ...args) {
            const blocked = _guardExpiredOp(ref, false);
            if (blocked) return Promise.reject(blocked);
            _recordOp('writes', 'setDoc', 1, _refLabel(ref));
            return setDoc(ref, ...args).catch(err => { _handlePossibleSessionError(err); throw err; });
        };
        window._fbGetDoc = function (ref, ...args) {
            const blocked = _guardExpiredOp(ref, false);
            if (blocked) return Promise.reject(blocked);
            _recordOp('reads', 'getDoc', 1, _refLabel(ref));
            return getDoc(ref, ...args).catch(err => { _handlePossibleSessionError(err); throw err; });
        };
        window._fbQuery = query;
        window._fbCollection = collection;
        window._fbGetDocs = function (qOrCol, ...args) {
            const blocked = _guardExpiredOp(qOrCol, false);
            if (blocked) return Promise.reject(blocked);
            const label = _refLabel(qOrCol);
            return getDocs(qOrCol, ...args).then(snap => {
                const cnt = (snap && typeof snap.size === 'number') ? Math.max(1, snap.size) : 1;
                _recordOp('reads', 'getDocs', cnt, label);
                return snap;
            }).catch(err => {
                _recordOp('reads', 'getDocs', 1, label + ' (err)');
                _handlePossibleSessionError(err);
                throw err;
            });
        };
        window._fbUpdateDoc = function (ref, ...args) {
            const blocked = _guardExpiredOp(ref, false);
            if (blocked) return Promise.reject(blocked);
            _recordOp('writes', 'updateDoc', 1, _refLabel(ref));
            return updateDoc(ref, ...args).catch(err => { _handlePossibleSessionError(err); throw err; });
        };
        window._fbDeleteDoc = function (ref, ...args) {
            const blocked = _guardExpiredOp(ref, true);
            if (blocked) return Promise.reject(blocked);
            _recordOp('deletes', 'deleteDoc', 1, _refLabel(ref));
            return deleteDoc(ref, ...args).catch(err => { _handlePossibleSessionError(err); throw err; });
        };
        window._fbDeleteField = deleteField;
        window._fbRunTransaction = function (dbRef, updateFn, options) {
            const blocked = _guardExpiredOp(dbRef, false);
            if (blocked) return Promise.reject(blocked);
            return runTransaction(dbRef, updateFn, options).catch(err => { _handlePossibleSessionError(err); throw err; });
        };
        window._fbOnSnapshot = function (target, ...args) {
            const blocked = _guardExpiredOp(target, false);
            if (blocked) return function () {};
            const label = _refLabel(target);
            let first = true;
            const wrappedArgs = args.map((arg, idx) => {
                if (idx === 0 && typeof arg === 'function') {
                    return function (snap) {
                        if (_isSessionExpiredNow()) {
                            _triggerSessionExpired('snapshot_expired');
                            return;
                        }
                        let cnt = 0;
                        if (snap && typeof snap.docChanges === 'function') {
                            cnt = snap.docChanges().length;
                            if (first && cnt === 0) cnt = 1;
                        } else if (snap) {
                            cnt = 1;
                        }
                        first = false;
                        _recordOp('reads', 'onSnapshot', cnt, label);
                        return arg(snap);
                    };
                }
                if (idx === 1 && typeof arg === 'function') {
                    return function (err) {
                        _handlePossibleSessionError(err);
                        return arg(err);
                    };
                }
                return arg;
            });
            const rawUnsub = onSnapshot(target, ...wrappedArgs);
            const trackedUnsub = function () {
                _activeSnapshotUnsubs.delete(trackedUnsub);
                try { if (typeof rawUnsub === 'function') rawUnsub(); } catch (_) {}
            };
            _activeSnapshotUnsubs.add(trackedUnsub);
            return trackedUnsub;
        };
        window._triggerSessionExpired = _triggerSessionExpired;
        window._isSessionExpiredNow = _isSessionExpiredNow;
        window._fbProvider = provider;
        window._fbSignIn = signInWithPopup;
        window._fbSignOut = signOut;

        // Auth state — fires on EVERY page load/refresh SILENTLY
        // No popup, no login page — Firebase restores session automatically
        function getSessionCookie(name) {
            const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
            return m ? decodeURIComponent(m[1]) : '';
        }
        window._getSessionCookie = getSessionCookie;

        function clearSessionCookie(name) {
            const secure = location.protocol === 'https:' ? '; Secure' : '';
            document.cookie = name + '=; path=/; max-age=0; SameSite=Strict' + secure;
        }

        async function sha256HexModule(str) {
            const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
            return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
        }
        window._sha256Hex = sha256HexModule;

        function clearAllLocalSession() {
            clearSessionCookie('audit_session');
            sessionStorage.removeItem('audit_session_token');
            localStorage.removeItem('audit_session_token');
            sessionStorage.removeItem('totp_verified');
            sessionStorage.removeItem('totp_verified_uid');
            sessionStorage.removeItem('wau_uid');
            localStorage.removeItem('totp_verified_at');
            localStorage.removeItem('totp_verified_uid');
        }

        onAuthStateChanged(auth, async (user) => {
            if (user) {
                window._fbUser = user;
                localStorage.setItem('gdrive_connected', 'true');
                localStorage.setItem('gdrive_user_email', user.email || '');
                localStorage.setItem('gdrive_user_name', user.displayName || '');

                try {
                    const expectedUid = (user.email || '').split('@')[0].toUpperCase();
                    if (!expectedUid) {
                        clearAllLocalSession();
                        await signOut(auth);
                        window.location.href = 'login.html?reason=no_uid';
                        return;
                    }

                    const getDocWithRetry = async (ref, attempts = 3) => {
                        let lastErr;
                        for (let i = 0; i < attempts; i++) {
                            try {
                                return await getDoc(ref);
                            } catch (err) {
                                lastErr = err;
                                const code = String((err && err.code) || '').toLowerCase();
                                const msg = String((err && err.message) || '').toLowerCase();
                                const isTransient = ['unavailable', 'deadline-exceeded', 'aborted', 'internal', 'resource-exhausted'].includes(code)
                                    || /offline|network|fetch|timeout|unavailable/.test(msg);
                                if (!isTransient || i === attempts - 1) throw err;
                                await new Promise(r => setTimeout(r, 500 * (i + 1)));
                            }
                        }
                        throw lastErr;
                    };

                    // Check Firebase Auth signed auth_time BEFORE making any Firestore reads (saves reads on expired sessions)
                    let authTimeMs = 0;
                    try {
                        const idTok = await user.getIdTokenResult();
                        authTimeMs = idTok && idTok.authTime ? Date.parse(idTok.authTime) : 0;
                    } catch (_) {}
                    const authMaxExp = (authTimeMs > 0 && !isNaN(authTimeMs)) ? (authTimeMs + FOUR_HOURS_MS) : (Date.now() + FOUR_HOURS_MS);
                    if (Date.now() >= authMaxExp) {
                        window._sessionExpiresAtMs = authMaxExp;
                        if (typeof window._hideStartupLoader === 'function') window._hideStartupLoader();
                        _triggerSessionExpired('auth_time_expired_on_load');
                        return;
                    }

                    const docRef = doc(db, 'users', expectedUid);
                    const snap = await getDocWithRetry(docRef);
                    if (!snap.exists()) {
                        clearAllLocalSession();
                        await signOut(auth);
                        window.location.href = 'login.html?reason=no_user_doc';
                        return;
                    }

                    const data = snap.data();
                    if (data.status === 'blocked') {
                        clearAllLocalSession();
                        await signOut(auth);
                        window.location.href = 'login.html?error=blocked';
                        return;
                    }

                    // Verify real session cookie/token against Firestore session
                    let hashToken = '';
                    if (window.location.hash && window.location.hash.includes('st=')) {
                        const hm = window.location.hash.match(/st=([^&]+)/);
                        if (hm) {
                            hashToken = decodeURIComponent(hm[1]);
                            sessionStorage.setItem('audit_session_token', hashToken);
                            localStorage.removeItem('audit_session_token');
                            const sec = location.protocol === 'https:' ? '; Secure' : '';
                            // Session cookie (no max-age): persists while session is open, clears when browser/session closes
                            document.cookie = 'audit_session=' + encodeURIComponent(hashToken) + '; path=/; SameSite=Strict' + sec;
                            try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) {}
                        }
                    }
                    const rawSessionToken = hashToken || getSessionCookie('audit_session') || sessionStorage.getItem('audit_session_token') || '';
                    const tokenHash = rawSessionToken ? await sha256HexModule(rawSessionToken) : '';
                    let sessValid = false;
                    let why = 'no_local_token';
                    let resolvedExpiresAt = authMaxExp;
                    if (Date.now() >= authMaxExp) {
                        why = 'expired';
                    } else if (tokenHash) {
                        // Prefer fixed per-device session doc (1 doc per device forever on free Spark plan)
                        const _devId = (localStorage.getItem('auditor_device_id') || '').replace(/[^a-zA-Z0-9_-]/g, '');
                        let sessSnap = (_devId && _devId.length >= 8)
                            ? await getDocWithRetry(doc(db, 'users', expectedUid, 'sessions', _devId))
                            : null;
                        let matchedDeviceDoc = false;
                        if (sessSnap && sessSnap.exists()) {
                            const dData = sessSnap.data() || {};
                            if (dData.tokenHash && dData.tokenHash === tokenHash) {
                                matchedDeviceDoc = true;
                            }
                        }
                        if (!matchedDeviceDoc) {
                            // Fallback for any legacy {tokenHash} session docs created before per-device rollout
                            sessSnap = await getDocWithRetry(doc(db, 'users', expectedUid, 'sessions', tokenHash));
                        }
                        if (sessSnap && sessSnap.exists()) {
                            const sData = sessSnap.data() || {};
                            const serverExp = Number(sData.expiresAt || 0);
                            const createdMs = sData.createdAt ? Date.parse(sData.createdAt) : 0;
                            // Enforce 4-hour max continuous login tied to signed auth_time + session doc
                            const docMaxExp = (createdMs > 0 && !isNaN(createdMs)) ? (createdMs + FOUR_HOURS_MS) : authMaxExp;
                            const effectiveMax = Math.min(authMaxExp, docMaxExp);
                            resolvedExpiresAt = (serverExp > 0 && serverExp <= effectiveMax) ? serverExp : effectiveMax;
                            const hashOk = !sData.tokenHash || sData.tokenHash === tokenHash;
                            if (hashOk && sData.active !== false && Date.now() < resolvedExpiresAt) {
                                sessValid = true;
                            } else {
                                why = hashOk ? 'expired' : 'no_server_session';
                            }
                        } else if (data.sessionTokenHash && data.sessionTokenHash === tokenHash) {
                            // Never extend past signed Firebase auth_time + 4h
                            resolvedExpiresAt = authMaxExp;
                            sessValid = Date.now() < resolvedExpiresAt;
                            if (!sessValid) why = 'expired';
                        } else {
                            why = 'no_server_session';
                        }
                    }

                    if (!sessValid) {
                        if (why === 'expired') {
                            window._sessionExpiresAtMs = resolvedExpiresAt || Date.now();
                            if (typeof window._hideStartupLoader === 'function') window._hideStartupLoader();
                            _triggerSessionExpired('expired_on_load');
                            return;
                        }
                        clearAllLocalSession();
                        await signOut(auth);
                        window.location.href = 'login.html?reason=' + why;
                        return;
                    }

                    // Store expiry locally & monitor continuously with exact timeout + backup interval (ZERO extra Firestore reads)
                    window._sessionExpired = false;
                    window._sessionExpiresAtMs = Math.min(resolvedExpiresAt || authMaxExp, authMaxExp);
                    try { sessionStorage.setItem('audit_session_expires_at', String(window._sessionExpiresAtMs)); } catch (_) {}
                    if (window._sessionExpiryTimeout) clearTimeout(window._sessionExpiryTimeout);
                    if (window._sessionExpiryTimer) clearInterval(window._sessionExpiryTimer);
                    const _enforceSessionExpiry = () => {
                        if (!window._sessionExpiresAtMs || Date.now() < window._sessionExpiresAtMs) return;
                        _triggerSessionExpired('4h_limit_reached');
                    };
                    const _remainingMs = Math.max(0, window._sessionExpiresAtMs - Date.now());
                    window._sessionExpiryTimeout = setTimeout(_enforceSessionExpiry, _remainingMs);
                    window._sessionExpiryTimer = setInterval(_enforceSessionExpiry, 15000);
                    if (!window._sessionVisBound) {
                        window._sessionVisBound = true;
                        document.addEventListener('visibilitychange', () => {
                            if (document.visibilityState === 'visible') _enforceSessionExpiry();
                        });
                        window.addEventListener('focus', _enforceSessionExpiry);
                    }

                    // Refresh local session flags from verified server state
                    sessionStorage.setItem('totp_verified', 'true');
                    sessionStorage.setItem('totp_verified_uid', expectedUid);
                    localStorage.setItem('totp_verified_uid', expectedUid);

                    // Determine Master Admin strictly from Firestore document (no hardcoded identifier)
                    const perms = Array.isArray(data.permissions) ? data.permissions : Object.values(data.permissions || []);
                    window._fbIsMaster = (data.role === 'master') || perms.includes('screen-users');
                    window._fbUserPerms = perms;

                    // Sync Master PIN hash & lock flags from Firebase Firestore
                    if (typeof data.masterPinHash === 'string' && typeof secConfig === 'object') {
                        secConfig.masterHash = data.masterPinHash;
                        if (typeof data.appLock === 'boolean') secConfig.appLock = data.appLock;
                        if (typeof data.protectArchive === 'boolean') secConfig.protectArchive = data.protectArchive;
                        localStorage.setItem('auditor_sec', JSON.stringify(secConfig));
                        if (typeof updateSecurityUI === 'function') updateSecurityUI();
                    }
                    // Cache profile avatar & nickname from the already-fetched user doc (avoids extra read in openUserSheet)
                    if (data.avatar) localStorage.setItem('profile_avatar_' + expectedUid, String(data.avatar));
                    if (typeof data.nickname === 'string') localStorage.setItem('profile_nickname_' + expectedUid, data.nickname);
                    window._userProfileLoadedUid = expectedUid;

                    window._fbAuthVerified = true;
                    if (window.UserPrefsSync && typeof window.UserPrefsSync.pull === 'function') {
                        window.UserPrefsSync.pull(true);
                    }
                    if (typeof window._hideStartupLoader === 'function') window._hideStartupLoader();
                } catch (e) {
                    const errCode = String((e && e.code) || '').toLowerCase();
                    const errMsg = String((e && e.message) || e || '');
                    console.warn("Session verification error:", errCode, errMsg);
                    // Only force logout on real auth/permission rejection when there is no valid local token.
                    // Never aggressively wipe session on transient Firestore/network hiccups.
                    const isHardAuthError = errCode === 'permission-denied' || errCode === 'unauthenticated';
                    const hasLocalToken = !!(getSessionCookie('audit_session') || sessionStorage.getItem('audit_session_token'));
                    if (isHardAuthError && navigator.onLine && !window._isLoggingOut) {
                        if (_isSessionExpiredNow()) {
                            if (typeof window._hideStartupLoader === 'function') window._hideStartupLoader();
                            _triggerSessionExpired('server_rejected_on_load');
                            return;
                        }
                        clearAllLocalSession();
                        await signOut(auth);
                        window.location.href = 'login.html?reason=verify_error';
                        return;
                    }
                    if (!hasLocalToken && navigator.onLine && !window._isLoggingOut) {
                        clearAllLocalSession();
                        await signOut(auth);
                        window.location.href = 'login.html?reason=verify_error';
                        return;
                    }
                    if (typeof showToast === 'function') {
                        showToast('Connection unstable — keeping your active session.', 'warning', 3000);
                    }
                } finally {
                    if (typeof initGdriveUI === 'function') setTimeout(initGdriveUI, 100);
                    if (typeof updateMenuRBAC === 'function') updateMenuRBAC();
                }
            } else {
                window._fbUser = null;
                window._fbIsMaster = false;
                window._fbUserPerms = [];
                if (!window._isLoggingOut && !window.location.pathname.endsWith('login.html')) {
                    window.location.href = 'login.html?reason=firebase_no_user';
                }
            }
        });
