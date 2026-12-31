window.addEventListener('message', function (e) {
            if (e && e.data && e.data.type === 'audit_it_show_menu' && typeof showScreen === 'function') {
                showScreen('screen-menu');
            }
        });

        document.addEventListener('contextmenu', function (e) {
            if (e.target.closest('.app-header, .app-footer')) e.preventDefault();
        });
        document.addEventListener('dragstart', function (e) {
            if (e.target.closest('.app-header, .app-footer')) e.preventDefault();
        });
        document.addEventListener('copy', function (e) {
            if (e.target.closest('.app-header, .app-footer')) e.preventDefault();
        });

        // Mobile footer: float for 5s when at top, fade out downward, then stay docked at bottom on scroll
        (function () {
            function startMobileFooterFloat() {
                if (!window.matchMedia || !window.matchMedia('(max-width: 600px)').matches) return;
                const menu = document.getElementById('screen-menu');
                const footer = menu && menu.querySelector('.app-footer');
                if (!footer || !menu.classList.contains('active')) return;
                if (window.scrollY > 40) return;

                let docked = false;
                let fadeTimer = null;
                let dockTimer = null;

                const dockNow = () => {
                    if (docked) return;
                    docked = true;
                    if (fadeTimer) clearTimeout(fadeTimer);
                    if (dockTimer) clearTimeout(dockTimer);
                    window.removeEventListener('scroll', onScroll);
                    footer.classList.remove('is-mobile-fading');
                    footer.classList.remove('is-mobile-floating');
                };

                const onScroll = () => {
                    const nearBottom = (window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 140);
                    if (nearBottom) dockNow();
                };

                footer.classList.add('is-mobile-floating');
                window.addEventListener('scroll', onScroll, { passive: true });
                onScroll();
                if (docked) return;

                fadeTimer = setTimeout(() => {
                    if (docked) return;
                    footer.classList.add('is-mobile-fading');
                    dockTimer = setTimeout(dockNow, 560);
                }, 5000);
            }

            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', startMobileFooterFloat);
            } else {
                startMobileFooterFloat();
            }
        })();
