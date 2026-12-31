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
