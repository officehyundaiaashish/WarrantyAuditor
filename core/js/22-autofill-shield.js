// Aggressive Anti-Google-Password-Manager & Anti-Payment-Manager Shield for Mobile
        (function () {
            const TEXT_LIKE = new Set(['', 'text', 'search', 'tel', 'number', 'email', 'url', 'password']);
            let _nfSeq = 1;
            function hardenEl(el) {
                if (!el || el.nodeType !== 1) return;
                if (el.tagName === 'FORM') {
                    el.setAttribute('autocomplete', 'off');
                    return;
                }
                if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return;
                const t = (el.getAttribute('type') || 'text').toLowerCase();
                if (el.tagName === 'INPUT' && !TEXT_LIKE.has(t)) return;

                if (t === 'password') {
                    el.style.webkitTextSecurity = 'disc';
                    el.style.textSecurity = 'disc';
                }
                if (el.tagName === 'INPUT' && t !== 'search') {
                    el.setAttribute('type', 'search');
                }
                el.setAttribute('autocomplete', 'off');
                el.setAttribute('autocorrect', 'off');
                el.setAttribute('autocapitalize', 'off');
                el.setAttribute('spellcheck', 'false');
                el.setAttribute('aria-autocomplete', 'none');
                el.setAttribute('data-lpignore', 'true');
                el.setAttribute('data-1p-ignore', 'true');
                el.setAttribute('data-bwignore', 'true');
                el.setAttribute('data-form-type', 'other');
                if (!el.dataset.nfBound) {
                    el.dataset.nfBound = '1';
                    el.setAttribute('name', 'wa_q_' + (_nfSeq++));
                }
            }
            function scanAll(root) {
                (root || document).querySelectorAll('form, input, textarea').forEach(hardenEl);
            }
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => scanAll(document));
            } else {
                scanAll(document);
            }
            new MutationObserver(muts => {
                muts.forEach(m => {
                    m.addedNodes.forEach(n => {
                        if (n.nodeType === 1) {
                            hardenEl(n);
                            if (n.querySelectorAll) scanAll(n);
                        }
                    });
                });
            }).observe(document.documentElement, { childList: true, subtree: true });
        })();
