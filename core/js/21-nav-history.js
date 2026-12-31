(function () {
            const screenStack = ['screen-menu'];
            let handlingPop = false;

            try {
                history.replaceState({ screen: 'screen-menu', root: true }, '', window.location.href);
                history.pushState({ screen: 'screen-menu', guard: true }, '', window.location.href);
            } catch (e) {}

            if (typeof showScreen === 'function') {
                const _prevShowScreen = showScreen;
                showScreen = function (id) {
                    const current = document.querySelector('.screen.active');
                    const currentId = current ? current.id : 'screen-menu';
                    if (!handlingPop && id === 'screen-menu' && currentId === 'screen-ndms-portal') {
                        if (window.NdmsPortalModule?.handleBack()) return;
                        _prevShowScreen('screen-menu');
                        screenStack.length = 1;
                        screenStack[0] = 'screen-menu';
                        try { history.replaceState({ screen: 'screen-menu', guard: true }, '', window.location.href); } catch (e) {}
                        return;
                    }
                    if (!handlingPop && id === 'screen-menu' && window.NdmsClaimsModule) {
                        if (typeof window.NdmsClaimsModule.handleBack === 'function' && window.NdmsClaimsModule.handleBack()) return;
                        if (currentId === 'screen-ndms-claims') {
                            // Explicit app Back never leaves this document or revisits the login page.
                            _prevShowScreen('screen-menu');
                            screenStack.length = 1;
                            screenStack[0] = 'screen-menu';
                            try { history.replaceState({ screen: 'screen-menu', guard: true }, '', window.location.href); } catch (e) {}
                            return;
                        }
                    }
                    _prevShowScreen(id);
                    if (!document.getElementById(id)?.classList.contains('active')) return;
                    if (currentId === 'screen-ndms-portal' && id !== currentId) window.NdmsPortalModule?.onScreenExit?.();
                    if (!handlingPop && id && id !== currentId) {
                        if (id === 'screen-menu') {
                            screenStack.length = 1;
                            screenStack[0] = 'screen-menu';
                        } else {
                            if (screenStack[screenStack.length - 1] !== id) {
                                screenStack.push(id);
                                try { history.pushState({ screen: id }, '', window.location.href); } catch (e) {}
                            }
                        }
                    }
                };
            }

            window._waNdmsHistoryIntegrated = true;
            window.addEventListener('popstate', function (event) {
                const active = document.querySelector('.screen.active');
                const activeId = active ? active.id : 'screen-menu';

                // Close open modals first
                const auditModal = document.getElementById('audit-modal');
                if (auditModal && auditModal.classList.contains('active') && typeof closeModal === 'function') {
                    closeModal();
                    try { history.pushState({ screen: activeId }, '', window.location.href); } catch (e) {}
                    return;
                }

                // Close Active Tabs drawer first if open
                if (window.ActiveTabsModule && typeof window.ActiveTabsModule.isOpen === 'function' &&
                    window.ActiveTabsModule.isOpen()) {
                    window.ActiveTabsModule.close();
                    try { history.pushState({ screen: activeId }, '', window.location.href); } catch (e) {}
                    return;
                }

                // Drawer UI is body-portaled, so dismiss it before changing the active screen.
                if (window.NdmsPortalModule && typeof window.NdmsPortalModule.handleHistoryPop === 'function' &&
                    window.NdmsPortalModule.handleHistoryPop(event)) return;
                if (window.NdmsClaimsModule && typeof window.NdmsClaimsModule.handleHistoryPop === 'function' &&
                    window.NdmsClaimsModule.handleHistoryPop(event)) return;

                // Never navigate away / logout when already on Home (screen-menu)
                if (activeId === 'screen-menu') {
                    try { history.pushState({ screen: 'screen-menu', guard: true }, '', window.location.href); } catch (e) {}
                    return;
                }

                // Navigate back through screen hierarchy
                handlingPop = true;
                try {
                    if (activeId === 'screen-ndms-claims' || activeId === 'screen-ndms-portal') {
                        // Hardware Back from the list always returns to the app dashboard.
                        screenStack.length = 1;
                        screenStack[0] = 'screen-menu';
                        if (typeof showScreen === 'function') showScreen('screen-menu');
                        try {
                            if (history.state && history.state.root) history.pushState({ screen: 'screen-menu', guard: true }, '', window.location.href);
                            else history.replaceState({ screen: 'screen-menu', guard: true }, '', window.location.href);
                        } catch (e) {}
                    } else if (activeId === 'screen-workspace' && typeof requestExitWorkspace === 'function') {
                        try { history.pushState({ screen: 'screen-workspace' }, '', window.location.href); } catch (e) {}
                        requestExitWorkspace();
                    } else if (window.ActiveTabsModule && typeof window.ActiveTabsModule.goBack === 'function') {
                        window.ActiveTabsModule.goBack();
                    } else {
                        if (screenStack.length > 1) screenStack.pop();
                        const target = screenStack[screenStack.length - 1] || 'screen-menu';
                        if (typeof showScreen === 'function') showScreen(target);
                    }
                } finally {
                    handlingPop = false;
                }
            });
        })();
