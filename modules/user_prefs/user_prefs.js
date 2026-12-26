/**
 * Per-User UI Preferences Cloud Sync Module
 * Automatically syncs menu reorder, accent color, theme, density, and panel preferences
 * to Firestore under /users/{dealerId}/preferences/ui on every login & across devices in real time.
 */
(function () {
    'use strict';

    const EXACT_KEYS = new Set([
        'menu_tile_groups_v2',
        'auditor_accent_id',
        'auditor_accent_mode',
        'auditor_theme',
        'auditor_compact_level',
        'nc_import_collapsed'
    ]);
    // Numpad / keyboard modes stay strictly local per device (never synced to Firebase)
    const KEY_PREFIXES = [];

    let syncTimer = null;
    let applyingRemote = false;
    let activeUserId = null;
    let unsubPrefs = null;

    function isTrackedKey(k) {
        if (!k || typeof k !== 'string') return false;
        if (EXACT_KEYS.has(k)) return true;
        return KEY_PREFIXES.some(p => k.startsWith(p));
    }

    function getDealerId() {
        const u = window._fbUser || (window._fbAuth && window._fbAuth.currentUser) || null;
        if (!u || !u.email) return '';
        return String(u.email).split('@')[0].toUpperCase();
    }

    function collectPrefs() {
        const out = { updated_at: new Date().toISOString() };
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (!isTrackedKey(k)) continue;
                const v = localStorage.getItem(k);
                if (v !== null && v !== undefined && String(v).length <= 8000) {
                    out[k] = v;
                }
            }
        } catch (_) {}
        return out;
    }

    async function pushPrefs() {
        const dealerId = getDealerId();
        if (!dealerId || !navigator.onLine) return;
        if (!window._fbDb || !window._fbDoc || !window._fbSetDoc) return;
        try {
            const ref = window._fbDoc(window._fbDb, 'users', dealerId, 'preferences', 'ui');
            const payload = collectPrefs();
            await window._fbSetDoc(ref, payload, { merge: true });
        } catch (err) {
            console.warn('UserPrefsSync push skipped:', err && err.message ? err.message : err);
        }
    }

    function schedulePush() {
        if (applyingRemote) return;
        if (!getDealerId()) return;
        clearTimeout(syncTimer);
        syncTimer = setTimeout(pushPrefs, 350);
    }

    function applyRemotePrefs(data) {
        if (!data || typeof data !== 'object') return;
        applyingRemote = true;
        let changedMenu = false;
        try {
            Object.keys(data).forEach(k => {
                if (!isTrackedKey(k)) return;
                const val = data[k];
                if (typeof val !== 'string') return;
                if (localStorage.getItem(k) === val) return;
                localStorage.setItem(k, val);
                if (k === 'menu_tile_groups_v2') changedMenu = true;
            });

            const theme = data.auditor_theme;
            if ((theme === 'dark' || theme === 'light') && typeof window.applyTheme === 'function') {
                window.applyTheme(theme);
            }
            const accId = data.auditor_accent_id;
            const accMode = data.auditor_accent_mode === 'gradient' ? 'gradient' : 'solid';
            if (accId && typeof window.setAccentTab === 'function') {
                window.setAccentTab(accMode, false);
            }
            if (accId && typeof window.applyAccent === 'function') {
                window.applyAccent(accId, accMode, false);
            }
            const lvl = parseInt(data.auditor_compact_level, 10);
            if (lvl >= 1 && lvl <= 4 && typeof window.applyCompactLevel === 'function') {
                window.applyCompactLevel(lvl);
            }
            if (typeof window.restoreSavedKeyboardModes === 'function') {
                window.restoreSavedKeyboardModes();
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
        try {
            const ref = window._fbDoc(window._fbDb, 'users', dealerId, 'preferences', 'ui');
            const snap = await window._fbGetDoc(ref);
            if (snap && snap.exists()) {
                applyRemotePrefs(snap.data());
            } else {
                await pushPrefs();
            }
            startWatcher(dealerId);
        } catch (err) {
            activeUserId = null;
            console.warn('UserPrefsSync pull skipped:', err && err.message ? err.message : err);
        }
    }

    // Intercept localStorage writes for tracked preference keys
    const origSet = localStorage.setItem.bind(localStorage);
    const origRemove = localStorage.removeItem.bind(localStorage);
    localStorage.setItem = function (k, v) {
        origSet(k, v);
        if (isTrackedKey(k)) schedulePush();
    };
    localStorage.removeItem = function (k) {
        origRemove(k);
        if (isTrackedKey(k)) schedulePush();
    };

    // Re-sync automatically when coming back online or refocusing after login
    window.addEventListener('online', () => {
        if (getDealerId() && window._fbAuthVerified && window._fbDb) {
            pullPrefs(true);
        }
    });

    // Wait for authenticated Firebase session, pull immediately & handle user switch/re-login
    setInterval(() => {
        const dealerId = getDealerId();
        if (!dealerId) {
            if (activeUserId) {
                activeUserId = null;
                stopWatcher();
            }
            return;
        }
        if (window._fbAuthVerified && window._fbDb && activeUserId !== dealerId) {
            pullPrefs(true);
        }
    }, 800);

    window.UserPrefsSync = {
        push: pushPrefs,
        pull: pullPrefs,
        onLogin: () => pullPrefs(true)
    };
})();
