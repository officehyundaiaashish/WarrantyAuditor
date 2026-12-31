// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 3 — SECURITY (SHA256, PASSWORD, APP LOCK)
        // ═══════════════════════════════════════════════════════ââ€¢
        async function sha256(message) { const msgBuffer = new TextEncoder().encode(message); const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer); return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join(''); }

        function updateSecurityUI() {
            const appBtn = document.getElementById('btn-toggle-app-sec');
            if (appBtn) { if (secConfig.appLock) appBtn.classList.add('on'); else appBtn.classList.remove('on'); }

            const arcBtn = document.getElementById('btn-toggle-arc-sec');
            if (arcBtn) { if (secConfig.protectArchive) arcBtn.classList.add('on'); else arcBtn.classList.remove('on'); }
        }

        async function getServerMasterPinHash(strictBackend = false) {
            try {
                if (navigator.onLine && window._fbUser && window._fbDb && window._fbDoc && window._fbGetDoc) {
                    const uid = window._fbUser.email.split('@')[0].toUpperCase();
                    const snap = await window._fbGetDoc(window._fbDoc(window._fbDb, 'users', uid));
                    if (snap.exists() && typeof snap.data().masterPinHash === 'string' && snap.data().masterPinHash.length > 0) {
                        secConfig.masterHash = snap.data().masterPinHash;
                        localStorage.setItem('auditor_sec', JSON.stringify(secConfig));
                        return snap.data().masterPinHash;
                    }
                    if (strictBackend) return '';
                } else if (strictBackend) {
                    return null;
                }
            } catch (e) {
                console.warn('Master PIN fetch failed:', e.message);
                if (strictBackend) return null;
            }
            return strictBackend ? '' : (secConfig.masterHash || '');
        }

        async function saveServerMasterPin(hash, appLock, protectArchive) {
            try {
                if (window._fbUser && window._fbDb && window._fbDoc && window._fbUpdateDoc) {
                    const uid = window._fbUser.email.split('@')[0].toUpperCase();
                    await window._fbUpdateDoc(window._fbDoc(window._fbDb, 'users', uid), {
                        masterPinHash: hash,
                        appLock: !!appLock,
                        protectArchive: !!protectArchive
                    });
                }
            } catch (e) { console.warn('Master PIN sync failed:', e.message); }
        }

        async function verifyPasswordFlow(onSuccess) {
            if (!navigator.onLine || !window._fbUser || !window._fbDb || !window._fbDoc || !window._fbGetDoc) {
                return showAppAlert("Please check your internet connection and sign in to verify this action.");
            }
            showAppPrompt('Enter Master Password / PIN:', true, async (attempt) => {
                showLoader(true);
                try {
                    const serverHash = await getServerMasterPinHash(true);
                    showLoader(false);
                    if (serverHash === null) {
                        return showAppAlert("Unable to reach backend for Master PIN verification. Access Denied.");
                    }
                    if (!serverHash) {
                        return showAppConfirm("No Master PIN is configured yet.\n\nWould you like to create and save a Master PIN now?", () => {
                            showAppPrompt('Create Master Password / PIN:', true, (p1) => {
                                showAppPrompt('Confirm Master Password / PIN:', true, async (p2) => {
                                    if (p1 !== p2) return showAppAlert("Passwords do not match. Aborted.");
                                    showLoader(true);
                                    try {
                                        const newHash = await sha256(p1);
                                        secConfig.masterHash = newHash;
                                        localStorage.setItem('auditor_sec', JSON.stringify(secConfig));
                                        await saveServerMasterPin(newHash, secConfig.appLock, secConfig.protectArchive);
                                        showLoader(false);
                                        showToast('Master PIN saved.', 'success', 2500);
                                        onSuccess();
                                    } catch (err) {
                                        showLoader(false);
                                        showAppAlert(getFriendlyFirebaseError(err, "Unable to save Master PIN right now. Please try again."));
                                    }
                                });
                            });
                        });
                    }
                    if (await sha256(attempt) === serverHash) {
                        onSuccess();
                    } else {
                        showAppAlert("Incorrect Password. Access Denied.");
                    }
                } catch (e) {
                    showLoader(false);
                    showAppAlert(getFriendlyFirebaseError(e, "Unable to verify right now. Please try again."));
                }
            });
        }

        function changeMasterPinFlow() {
            verifyPasswordFlow(() => {
                showAppPrompt('Enter New Master PIN:', true, (p1) => {
                    showAppPrompt('Confirm New Master PIN:', true, async (p2) => {
                        if (p1 !== p2) return showAppAlert("Master PINs do not match. Aborted.");
                        showLoader(true);
                        try {
                            const newHash = await sha256(p1);
                            secConfig.masterHash = newHash;
                            localStorage.setItem('auditor_sec', JSON.stringify(secConfig));
                            await saveServerMasterPin(newHash, secConfig.appLock, secConfig.protectArchive);
                            showLoader(false);
                            showAppAlert("Master PIN updated.");
                        } catch (err) {
                            showLoader(false);
                            showAppAlert(getFriendlyFirebaseError(err, "Unable to update Master PIN right now. Please try again."));
                        }
                    });
                });
            });
        }

        function toggleSecurity(type) {
            const isApp = type === 'app'; const isProtected = isApp ? secConfig.appLock : secConfig.protectArchive;

            if (isProtected) {
                verifyPasswordFlow(async () => {
                    if (isApp) secConfig.appLock = false; else secConfig.protectArchive = false;
                    if (!secConfig.appLock && !secConfig.protectArchive) secConfig.masterHash = '';
                    localStorage.setItem('auditor_sec', JSON.stringify(secConfig));
                    await saveServerMasterPin(secConfig.masterHash, secConfig.appLock, secConfig.protectArchive);
                    updateSecurityUI(); showAppAlert("Protection Disabled.");
                });
            } else {
                if (!secConfig.masterHash) {
                    showAppPrompt('Create Master Password for App & Archive:', true, (p1) => {
                        showAppPrompt("Confirm Master Password:", true, async (p2) => {
                            if (p1 !== p2) return showAppAlert("Passwords do not match. Aborted.");
                            secConfig.masterHash = await sha256(p1);
                            if (isApp) secConfig.appLock = true; else secConfig.protectArchive = true;
                            localStorage.setItem('auditor_sec', JSON.stringify(secConfig));
                            await saveServerMasterPin(secConfig.masterHash, secConfig.appLock, secConfig.protectArchive);
                            updateSecurityUI(); showAppAlert("Protection Enabled.");
                        });
                    });
                } else {
                    verifyPasswordFlow(async () => {
                        if (isApp) secConfig.appLock = true; else secConfig.protectArchive = true;
                        localStorage.setItem('auditor_sec', JSON.stringify(secConfig));
                        await saveServerMasterPin(secConfig.masterHash, secConfig.appLock, secConfig.protectArchive);
                        updateSecurityUI(); showAppAlert("Protection Enabled.");
                    });
                }
            }
        }

        let _startupLoaderHidden = false;
        window._hideStartupLoader = function () {
            if (_startupLoaderHidden) return;
            _startupLoaderHidden = true;
            requestAnimationFrame(() => requestAnimationFrame(() => showLoader(false)));
        };

        async function initApp() {
            // Keep smooth loading screen up until full account verification & home render complete
            showLoader(true);
            const savedIndex = await localforage.getItem('db_index');
            if (savedIndex && typeof savedIndex === 'object') {
                const merged = Object.assign({}, savedIndex);
                Object.keys(dbIndex || {}).forEach(k => {
                    if (dbIndex[k] && (dbIndex[k]._remoteUpdatedAtMs || !merged[k])) {
                        merged[k] = dbIndex[k];
                    }
                });
                dbIndex = merged;
            }
            window.dbIndex = dbIndex;
            if (secConfig.appLock) {
                window._hideStartupLoader();
                const enforceAppLock = () => {
                    showAppPrompt("Audit-it is locked. Enter your password to continue:", true, async (attempt) => {
                        if (await sha256(attempt) === secConfig.masterHash) {
                            document.getElementById('screen-menu').classList.add('active');
                            loadDashboardNotifications();
                        } else {
                            showAppAlert("Incorrect Password.");
                            setTimeout(enforceAppLock, 500);
                        }
                    }, true);
                };
                enforceAppLock();
            } else {
                document.getElementById('screen-menu').classList.add('active');
                setTimeout(loadDashboardNotifications, 200);
            }
            updateSecurityUI();
            if (window._fbAuthVerified === true || !navigator.onLine) {
                window._hideStartupLoader();
            } else {
                // Safety fallback so user is never stuck forever on slow/offline networks
                setTimeout(() => window._hideStartupLoader(), 5500);
            }
        }

        window.addEventListener('DOMContentLoaded', () => {
            initApp();
        });

        // --- BACKUP AND RESTORE ---
