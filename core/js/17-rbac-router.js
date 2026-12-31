// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 17 — RBAC & UNIFIED showScreen
        // ═══════════════════════════════════════════════════════ââ€¢
        function updateMenuRBAC() {
            const perms = window._fbUserPerms || [];

            // ◀◀ RACE CONDITION FIX ◀◀
            if (perms.length === 0) return;

            const isMaster = !!window._fbIsMaster;

            // ◀◀ MASTER: show all tiles ◀◀
            if (isMaster) {
                document.querySelectorAll('.menu-card').forEach(c => c.style.display = 'flex');
                const tileSec = document.getElementById('tile-security');
                const tileUser = document.getElementById('tile-user-management');
                if (tileSec) tileSec.style.display = 'flex';
                if (tileUser) tileUser.style.display = 'flex';
                return;
            }

            // ◀◀ REGULAR USER: show only permitted tiles ◀◀
            const cards = document.querySelectorAll('.menu-card');
            cards.forEach(card => {
                const onClickStr = card.getAttribute('onclick') || '';
                const screenMatch = onClickStr.match(/showScreen\('([^']+)'\)/);
                const screenId = screenMatch ? screenMatch[1] : null;

                if (onClickStr.includes('openArchive')) {
                    card.style.display = perms.includes('screen-archive') ? 'flex' : 'none';
                } else if (onClickStr.includes('buildDashboard')) {
                    card.style.display = perms.includes('screen-dashboard') ? 'flex' : 'none';
                } else if (onClickStr.includes('openReportingMenu')) {
                    card.style.display = perms.includes('screen-reports') ? 'flex' : 'none';
                } else if (onClickStr.includes('openSettingsScreen')) {
                    card.style.display = perms.includes('screen-settings') ? 'flex' : 'none';
                } else if (onClickStr.includes('openUserManagement')) {
                    card.style.display = perms.includes('screen-users') ? 'flex' : 'none';
                } else if (screenId) {
                    card.style.display = perms.includes(screenId) ? 'flex' : 'none';
                }
            });

            const tileSec = document.getElementById('tile-security');
            const tileUser = document.getElementById('tile-user-management');
            const tileAud = document.getElementById('tile-auditors');
            if (tileSec) tileSec.style.display = perms.includes('screen-security') ? 'flex' : 'none';
            if (tileUser) tileUser.style.display = perms.includes('screen-users') ? 'flex' : 'none';
            if (tileAud) tileAud.style.display = 'flex';
        }

        // ◀◀ Unified showScreen: RBAC + backup screen hooks + user mgmt cleanup ◀◀
        const _showScreenBase = showScreen;
        showScreen = function (id) {
            if (id !== 'screen-menu' && id !== 'screen-auditors') {
                const isMaster = !!window._fbIsMaster;
                if (!isMaster) {
                    const perms = window._fbUserPerms || [];
                    if (!perms.includes(id)) {
                        return showAppAlert("Access Denied: You do not have permission to access this area.");
                    }
                }
            }
            // Cleanup realtime user listener when leaving user management
            if (id !== 'screen-users' && typeof _userMgmtUnsubscribe !== 'undefined' && _userMgmtUnsubscribe) {
                _userMgmtUnsubscribe();
                _userMgmtUnsubscribe = null;
            }
            if (id === 'screen-new-audit' && !window._skipNewAuditAuditorGate) {
                ensureAuditorProfileForNewAudit({ navigateOnOk: true });
                return;
            }
            if (id === 'screen-new-audit') {
                window._skipNewAuditAuditorGate = false;
            }
            _showScreenBase(id);
            if (id === 'screen-auditors') {
                const resumeBtn = document.getElementById('auditors-resume-audit-btn');
                if (resumeBtn) resumeBtn.style.display = window._pendingDraftSessionKey ? 'inline-flex' : 'none';
                if (window._pendingNewAuditAfterAuditorCreate) {
                    const createDetails = document.querySelector('#screen-auditors details');
                    if (createDetails) createDetails.open = true;
                }
                setTimeout(() => loadAuditorProfiles(false, false), 30);
            }
            if (id === 'screen-backup') {
                setTimeout(initGistUI, 50);
                setTimeout(initGdriveUI, 80);
            }
            if (id === 'screen-workspace') {
                if (currentSessionKey && Array.isArray(currentData) && currentData.length > 0) {
                    const activeSession = { finalized: false, col_map: colMap, audit_data: currentAuditData };
                    let wsSynced = 0;
                    if (window.FreightClaimsModule && typeof window.FreightClaimsModule.syncSession === 'function') {
                        wsSynced += window.FreightClaimsModule.syncSession(activeSession, currentData, colMap);
                    }
                    wsSynced += autoMarkTmaLabourClaims(activeSession, currentData, colMap);
                    if (wsSynced > 0) {
                        currentAuditData = activeSession.audit_data;
                        if (typeof applyWorkspaceFilters === 'function') applyWorkspaceFilters(true);
                        if (typeof updateStats === 'function') updateStats();
                    }
                }
                if (window.RevisionAuditModule) {
                    setTimeout(() => window.RevisionAuditModule.initWorkspace(currentSessionKey), 50);
                }
            }
        };
