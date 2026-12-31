// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 13 — KEYBOARD SHORTCUTS
        // ═══════════════════════════════════════════════════════ââ€¢
        function toggleShortcutOverlay() {
            const el = document.getElementById('shortcut-overlay');
            el.classList.toggle('active');
        }
        function closeShortcutOverlay(e) {
            if (e.target === document.getElementById('shortcut-overlay')) toggleShortcutOverlay();
        }

        // ◀◀ DROPDOWN keyboard navigation ◀◀

        // ═════════════════════════════════════════════════ââ€¢
        // CUSTOM MONTH-YEAR PICKER
        // ═════════════════════════════════════════════════ââ€¢
        const MP_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const _mpState = {}; // { wrapperId: { year, month } }
