// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 10 — ENCRYPTION (AES-256)
        // ═══════════════════════════════════════════════════════ââ€¢
        async function deriveKey(pass, salt) { const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), { name: 'PBKDF2' }, false, ['deriveKey']); return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, km, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
        async function encryptToken(plain, pass) { const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), key = await deriveKey(pass, salt), c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain)), o = new Uint8Array(16 + 12 + c.byteLength); o.set(salt, 0); o.set(iv, 16); o.set(new Uint8Array(c), 28); return btoa(String.fromCharCode(...o)); }
        async function decryptToken(b64, pass) { const b = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), key = await deriveKey(pass, b.slice(0, 16)); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(16, 28) }, key, b.slice(28))); }

        let _gistPassCache = null;
        async function getDecryptedToken() {
            const enc = localStorage.getItem('gist_token_enc');
            if (!enc) return null;
            if (_gistPassCache) { try { return await decryptToken(enc, _gistPassCache); } catch { _gistPassCache = null; } }
            return new Promise(resolve => {
                showAppPrompt('Enter Token Passphrase:', true, async pass => {
                    try { const t = await decryptToken(enc, pass); _gistPassCache = pass; if (localStorage.getItem('gist_dirty_flag') === 'true') { localStorage.removeItem('gist_dirty_flag'); setTimeout(() => silentAutoSync('crash-recovery'), 2000); } resolve(t); }
                    catch { showAppAlert('Wrong passphrase.'); resolve(null); }
                });
            });
        }

        const RATE_WARN = 4000, RATE_MAX = 4500;
        function getRateData() { try { return JSON.parse(localStorage.getItem('gist_rate_data')) || { c: 0, t: Date.now() }; } catch { return { c: 0, t: Date.now() }; } }
        function bumpRate() { let d = getRateData(); if (Date.now() - d.t > 3600000) d = { c: 0, t: Date.now() }; d.c++; localStorage.setItem('gist_rate_data', JSON.stringify(d)); checkRate(d.c); }
        function checkRate(c) {
            if (c >= RATE_MAX && isAutoSyncOn()) { localStorage.setItem('gist_autosync', 'false'); stopSyncTimer(); updateSyncUI(); showToast('Auto-Sync disabled — GitHub rate limit almost reached (' + c + '/5000 this hour). You can still upload manually.', 'danger', 12000); }
            else if (c >= RATE_WARN && c < RATE_MAX) { showToast('GitHub rate limit warning: ' + c + '/5000 requests used this hour. Auto-sync will disable at 4500.', 'warning', 7000); }
        }
