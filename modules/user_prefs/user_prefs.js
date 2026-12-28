/**
 * Per-User UI Preferences Cloud Sync Module
 *
 * Dead-simple rule:
 *  - On every login / refresh: ONLY PULL from /users/{dealerId}/preferences/ui (never auto-push).
 *  - Push accent color / theme / density ONLY when the user explicitly selects them in the UI.
 *  - Menu reorder & panel collapse auto-push on change after initial pull finishes.
 *  - Real-time onSnapshot keeps every open device for the same user ID immediately in sync.
 */
(function () {
    'use strict';

    const ALL_TRACKED_KEYS = new Set([
        'menu_tile_groups_v2',
        'auditor_accent_id',
        'auditor_accent_mode',
        'auditor_theme',
        'nc_import_collapsed'
    ]);

    // Only these keys auto-push via localStorage hook; accent/theme/density push strictly from explicit user clicks!
    const AUTO_PUSH_KEYS = new Set([
        'menu_tile_groups_v2',
        'nc_import_collapsed'
    ]);

    let syncTimer = null;
    let applyingRemote = false;
    let activeUserId = null;
    let hasInitialPullDone = false;
    let isPulling = false;
    let lastFailedUserId = null;
    let pullFailedAt = 0;
    let pullRetryBlockedForUser = null;
    const PULL_RETRY_COOLDOWN_MS = 60000;
    let pendingKeys = new Set();
    let unsubPrefs = null;

    function getDealerId() {
        const u = window._fbUser || (window._fbAuth && window._fbAuth.currentUser) || null;
        if (!u || !u.email) return '';
        return String(u.email).split('@')[0].toUpperCase();
    }

    let lastError = '';

    async function pushKeys(obj) {
        const dealerId = getDealerId();
        if (!dealerId) { lastError = 'not signed in'; return false; }
        if (!navigator.onLine) { lastError = 'offline'; return false; }
        if (!window._fbDb || !window._fbDoc || !window._fbSetDoc) { lastError = 'Firebase not ready'; return false; }
        try {
            lastError = '';
            const ref = window._fbDoc(window._fbDb, 'users', dealerId, 'preferences', 'ui');
            const payload = Object.assign({ updated_at: new Date().toISOString() }, obj || {});
            await window._fbSetDoc(ref, payload, { merge: true });
            return true;
        } catch (err) {
            lastError = String((err && (err.code || err.message)) || err || 'unknown error');
            console.warn('UserPrefsSync push failed:', lastError, err);
            return false;
        }
    }

    async function pushPrefs(onlyKeys) {
        const out = {};
        try {
            const keys = onlyKeys && onlyKeys.length ? onlyKeys : Array.from(ALL_TRACKED_KEYS);
            keys.forEach(k => {
                if (!ALL_TRACKED_KEYS.has(k)) return;
                const v = localStorage.getItem(k);
                if (v !== null && v !== undefined && String(v).length <= 8000) {
                    out[k] = v;
                }
            });
        } catch (_) {}
        if (!Object.keys(out).length) return false;
        return pushKeys(out);
    }

    function scheduleAutoPush(key) {
        if (applyingRemote || !hasInitialPullDone) return;
        if (!getDealerId()) return;
        pendingKeys.add(key);
        clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
            const keysToPush = Array.from(pendingKeys);
            pendingKeys.clear();
            if (keysToPush.length) pushPrefs(keysToPush);
        }, 300);
    }

    function applyRemotePrefs(data) {
        if (!data || typeof data !== 'object') return;
        applyingRemote = true;
        let changedMenu = false;
        try {
            Object.keys(data).forEach(k => {
                if (!ALL_TRACKED_KEYS.has(k)) return;
                const val = data[k];
                if (typeof val !== 'string') return;
                if (localStorage.getItem(k) === val) return;
                origSet(k, val);
                if (k === 'menu_tile_groups_v2') changedMenu = true;
            });

            if (typeof data.showOpsPill === 'boolean') {
                origSet('wa_show_ops_pill', data.showOpsPill ? '1' : '0');
                const hostPill = document.getElementById('session-ops-pill');
                if (hostPill) hostPill.style.display = data.showOpsPill ? 'inline-flex' : 'none';
                const chk = document.getElementById('ps-toggle-ops-pill');
                if (chk) chk.checked = data.showOpsPill;
            }

            if (data.auditor_theme === 'dark' || data.auditor_theme === 'light') {
                if (typeof window.applyTheme === 'function') {
                    window.applyTheme(data.auditor_theme);
                }
            }
            if (data.auditor_accent_id) {
                const accMode = data.auditor_accent_mode === 'gradient' ? 'gradient' : 'solid';
                if (typeof window.setAccentTab === 'function') {
                    window.setAccentTab(accMode, false);
                }
                if (typeof window.applyAccent === 'function') {
                    window.applyAccent(data.auditor_accent_id, accMode, false);
                }
            }
            if (typeof window.renderAccentSwatches === 'function') {
                window.renderAccentSwatches();
            }
            if (changedMenu && window.MenuReorderModule && typeof window.MenuReorderModule.applySavedOrder === 'function') {
                window.MenuReorderModule.applySavedOrder();
            }
        } catch (err) {
            console.warn('UserPrefsSync apply warning:', err && err.message ? err.message : err);
        } finally {
            applyingRemote = false;
        }
    }

    function stopWatcher() {
        if (unsubPrefs) {
            try { unsubPrefs(); } catch (_) {}
            unsubPrefs = null;
        }
    }

    function startWatcher(dealerId) {
        if (!dealerId || !window._fbDb || !window._fbDoc || !window._fbOnSnapshot) return;
        stopWatcher();
        try {
            const ref = window._fbDoc(window._fbDb, 'users', dealerId, 'preferences', 'ui');
            unsubPrefs = window._fbOnSnapshot(ref, snap => {
                if (snap && snap.exists()) {
                    applyRemotePrefs(snap.data());
                }
            }, err => {
                console.warn('UserPrefsSync snapshot skipped:', err && err.message ? err.message : err);
            });
        } catch (_) {}
    }

    async function pullPrefs(force) {
        const dealerId = getDealerId();
        if (!dealerId || !navigator.onLine) return;
        if (!window._fbDb || !window._fbDoc || !window._fbGetDoc) return;
        if (isPulling) return;
        if (!force && activeUserId === dealerId && hasInitialPullDone) return;
        if (!force && pullRetryBlockedForUser === dealerId) return;
        if (!force && lastFailedUserId === dealerId && (Date.now() - pullFailedAt) < PULL_RETRY_COOLDOWN_MS) return;
        if (force) {
            pullRetryBlockedForUser = null;
            lastFailedUserId = null;
            pullFailedAt = 0;
        }
        isPulling = true;
        activeUserId = dealerId;
        hasInitialPullDone = false;
        pendingKeys.clear();
        try {
            const ref = window._fbDoc(window._fbDb, 'users', dealerId, 'preferences', 'ui');
            const snap = await window._fbGetDoc(ref);
            // ONLY PULL on login/refresh — never auto-push stale local settings to the server!
            if (snap && snap.exists()) {
                applyRemotePrefs(snap.data());
            }
            hasInitialPullDone = true;
            lastFailedUserId = null;
            pullFailedAt = 0;
            pullRetryBlockedForUser = null;
            // Skip starting a duplicate onSnapshot listener right after getDoc pull (saves 1 read per login/refresh).
        } catch (err) {
            const code = String((err && err.code) || '').toLowerCase();
            activeUserId = null;
            hasInitialPullDone = false;
            lastFailedUserId = dealerId;
            pullFailedAt = Date.now();
            if (code === 'permission-denied' || code === 'unauthenticated') {
                pullRetryBlockedForUser = dealerId;
            }
            console.warn('UserPrefsSync pull skipped:', err && err.message ? err.message : err);
        } finally {
            isPulling = false;
        }
    }

    // Intercept localStorage writes ONLY for menu reorder / panel collapse auto-sync
    const origSet = localStorage.setItem.bind(localStorage);
    const origRemove = localStorage.removeItem.bind(localStorage);
    localStorage.setItem = function (k, v) {
        const prev = localStorage.getItem(k);
        origSet(k, v);
        if (AUTO_PUSH_KEYS.has(k) && prev !== String(v)) scheduleAutoPush(k);
    };
    localStorage.removeItem = function (k) {
        origRemove(k);
        if (AUTO_PUSH_KEYS.has(k)) scheduleAutoPush(k);
    };

    window.addEventListener('online', () => {
        const dealerId = getDealerId();
        if (dealerId && window._fbAuthVerified && window._fbDb && (!hasInitialPullDone || activeUserId !== dealerId)) {
            pullPrefs(false);
        }
    });

    setInterval(() => {
        const dealerId = getDealerId();
        if (!dealerId) {
            if (activeUserId || lastFailedUserId || pullRetryBlockedForUser) {
                activeUserId = null;
                hasInitialPullDone = false;
                lastFailedUserId = null;
                pullFailedAt = 0;
                pullRetryBlockedForUser = null;
                stopWatcher();
            }
            return;
        }
        if (window._fbAuthVerified && window._fbDb && !isPulling && (activeUserId !== dealerId || !hasInitialPullDone)) {
            pullPrefs(false);
        }
    }, 600);

    window.UserPrefsSync = {
        push: pushPrefs,
        pushKeys: pushKeys,
        pull: pullPrefs,
        onLogin: () => pullPrefs(true),
        getLastError: () => lastError
    };
})();
