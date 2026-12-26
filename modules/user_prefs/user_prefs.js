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
        'auditor_compact_level',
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
            const lvl = parseInt(data.auditor_compact_level, 10);
            if (lvl >= 1 && lvl <= 4 && typeof window.applyCompactLevel === 'function') {
                window.applyCompactLevel(lvl, false);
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
        if (!force && activeUserId === dealerId) return;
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
            startWatcher(dealerId);
        } catch (err) {
            activeUserId = null;
            hasInitialPullDone = false;
            console.warn('UserPrefsSync pull skipped:', err && err.message ? err.message : err);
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
        if (getDealerId() && window._fbAuthVerified && window._fbDb) {
            pullPrefs(true);
        }
    });

    setInterval(() => {
        const dealerId = getDealerId();
        if (!dealerId) {
            if (activeUserId) {
                activeUserId = null;
                hasInitialPullDone = false;
                stopWatcher();
            }
            return;
        }
        if (window._fbAuthVerified && window._fbDb && activeUserId !== dealerId) {
            pullPrefs(true);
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
