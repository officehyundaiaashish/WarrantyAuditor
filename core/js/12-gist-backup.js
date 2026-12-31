// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 12 — GITHUB GIST BACKUP
        // ═══════════════════════════════════════════════════════ââ€¢
        function showMethodPicker(action, anchorId) {
            const hasGithub = !!localStorage.getItem('gist_token_enc');
            const hasFirebase = !!window._fbUser;

            const options = [];
            if (hasFirebase) options.push({
                key: 'firebase', label: 'Account', sub: 'Online Backup',
                icon: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 22 22 7 12 2"/><line x1="12" y1="22" x2="12" y2="2"/><line x1="2" y1="7" x2="22" y2="7"/></svg>`
            });
            if (hasGithub) options.push({
                key: 'github', label: 'GitHub', sub: 'Secret Gist Backup',
                icon: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"/></svg>`
            });

            if (options.length === 0) {
                showAppAlert("No backup account connected.\nGo to Backup & Restore to connect.");
                return;
            }
            if (options.length === 1) {
                action === 'backup' ? _doHeaderBackup(options[0].key) : _doHeaderRestore(options[0].key);
                return;
            }

            const existing = document.getElementById('method-picker-overlay');
            if (existing) { existing.remove(); return; }

            // Position anchored to button
            const anchor = document.getElementById(anchorId);
            const rect = anchor ? anchor.getBoundingClientRect() : { bottom: 60, right: 16, left: null };

            const overlay = document.createElement('div');
            overlay.id = 'method-picker-overlay';
            overlay.style.cssText = 'position:fixed;inset:0;z-index:3000;';

            const isLeft = rect.left < window.innerWidth / 2;
            const posStyle = isLeft
                ? `left:${Math.max(8, rect.left)}px;`
                : `right:${Math.max(8, window.innerWidth - rect.right)}px;`;

            const actionLabel = action === 'backup' ? 'Save backup to' : 'Restore data from';
            const actionIcon = action === 'backup'
                ? `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/></svg>`
                : `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/><polyline points="8 13 12 17 16 13"/><line x1="12" y1="17" x2="12" y2="9"/></svg>`;

            overlay.innerHTML = `
            <div id="method-picker-card" style="
                position:fixed;
                top:${rect.bottom + 8}px;
                ${posStyle}
                background:var(--surface);
                border:1px solid var(--border);
                border-radius:14px;
                padding:6px;
                min-width:210px;
                box-shadow:0 20px 40px -8px rgba(0,0,0,0.18), 0 0 0 1px rgba(0,0,0,0.04);
                animation:pickerFadeIn 0.15s ease;
            ">
                <div style="display:flex;align-items:center;gap:6px;padding:8px 10px 6px;color:var(--text-muted);font-size:0.7rem;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;border-bottom:1px solid var(--border);margin-bottom:4px;">
                    ${actionIcon} ${actionLabel}
                </div>
                ${options.map(o => `
                <button onclick="document.getElementById('method-picker-overlay').remove(); ${action === 'backup' ? '_doHeaderBackup' : '_doHeaderRestore'}('${o.key}')"
                    style="display:flex;align-items:center;gap:12px;width:100%;padding:10px 12px;border:none;border-radius:10px;background:transparent;cursor:pointer;text-align:left;transition:background 0.12s;color:var(--text-main);"
                    onmouseover="this.style.background='var(--bg-base)'" onmouseout="this.style.background='transparent'">
                    <span style="width:34px;height:34px;border-radius:9px;background:var(--bg-base);border:1px solid var(--border);display:flex;align-items:center;justify-content:center;flex-shrink:0;color:var(--text-main);">${o.icon}</span>
                    <span>
                        <span style="display:block;font-size:0.85rem;font-weight:700;line-height:1.3;">${o.label}</span>
                        <span style="display:block;font-size:0.7rem;color:var(--text-muted);font-weight:400;">${o.sub}</span>
                    </span>
                </button>`).join('')}
            </div>
            <style>@keyframes pickerFadeIn{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:translateY(0)}}</style>`;

            overlay.addEventListener('click', e => {
                if (!document.getElementById('method-picker-card').contains(e.target)) overlay.remove();
            });
            document.body.appendChild(overlay);
        }

        async function _doHeaderBackup(method) {
            const btn = document.getElementById('header-upload-btn');
            if (btn) btn.classList.add('syncing');
            try {
                if (method === 'github') {
                    await syncToGist(false);
                } else {
                    await uploadToGoogleDrive();
                }
                if (btn) { btn.classList.remove('syncing'); btn.classList.add('done'); setTimeout(() => btn.classList.remove('done'), 600); }
                showToast('Backup successful!', 'success', 3000);
            } catch (e) {
                if (btn) btn.classList.remove('syncing');
                showToast('Backup could not be completed. Please try again.', 'danger', 4000);
            }
        }

        async function _doHeaderRestore(method) {
            const btn = document.getElementById('header-restore-btn');
            if (btn) btn.classList.add('loading');
            try {
                if (method === 'github') {
                    const tok = await getDecryptedToken(); if (!tok) { if (btn) btn.classList.remove('loading'); return; }
                    let gid = localStorage.getItem('gist_id');
                    if (!gid) {
                        let page = 1, found = false;
                        while (!found) {
                            const gr = await fetch('https://api.github.com/gists?per_page=100&page=' + page, { headers: { 'Authorization': 'token ' + tok } }); bumpRate();
                            if (!gr.ok) throw new Error('Could not search Gists.');
                            const gists = await gr.json();
                            if (gists.length === 0) throw new Error("No backup found.");
                            const match = gists.find(g => g.files && g.files['auditor_backup.json']);
                            if (match) { gid = match.id; localStorage.setItem('gist_id', gid); found = true; }
                            else if (gists.length < 100) throw new Error("No backup found in your GitHub Gists.");
                            else page++;
                        }
                    }
                    const r = await fetch('https://api.github.com/gists/' + gid, { headers: { 'Authorization': 'token ' + tok } }); bumpRate();
                    if (!r.ok) throw new Error('Could not fetch backup.');
                    const j = await r.json(), ct = j.files['auditor_backup.json']?.content;
                    if (!ct) throw new Error("Backup file not found.");
                    showAppConfirm("Restore from GitHub?\n\nThis will OVERWRITE all local data.", async () => {
                        const data = JSON.parse(ct); await localforage.clear();
                        for (let k in data) { if (k === '_secConfig') localStorage.setItem('auditor_sec', data[k]); else if (k === '_autosync') localStorage.setItem('gist_autosync', data[k]); else if (k === '_theme') { localStorage.setItem('auditor_theme', data[k]); applyTheme(data[k]); } else if (k === '_accentId') { if (data[k]) localStorage.setItem('auditor_accent_id', data[k]); } else if (k === '_accentMode') { if (data[k]) localStorage.setItem('auditor_accent_mode', data[k]); } else if (k === '_customCodes') { localStorage.setItem('auditor_custom_codes', data[k]); } else if (k === '_supabaseConfig') { if (data[k]) localStorage.setItem('supabase_config_v1', typeof data[k] === 'string' ? data[k] : JSON.stringify(data[k])); } else await localforage.setItem(k, data[k]); }
                        localStorage.setItem('gist_id', gid);
                        if (btn) { btn.classList.remove('loading'); btn.classList.add('done'); }
                        showToast('Restore Successful! Reloading...', 'success', 3000);
                        setTimeout(() => window.location.reload(), 2000);
                    });
                } else {
                    // restoreFromGoogleDrive handles its own confirm + loader + toast
                    if (btn) btn.classList.remove('loading');
                    await restoreFromGoogleDrive();
                }
            } catch (e) {
                if (btn) btn.classList.remove('loading');
                showToast('Restore could not be completed. Please try again.', 'danger', 4000);
            }
        }

        async function headerUploadNow() { showMethodPicker('backup', 'header-menu-btn'); }
        async function headerRestoreNow() { showMethodPicker('restore', 'header-menu-btn'); }

        // Update header buttons visibility based on connection state
        function updateHeaderUploadBtn() {
            const connected = !!localStorage.getItem('gist_token_enc') || !!window._fbUser;
            const up = document.getElementById('header-upload-btn');
            if (up) { up.style.opacity = connected ? '1' : '0.35'; up.title = 'Backup Now'; }
            const re = document.getElementById('header-restore-btn');
            if (re) { re.style.opacity = connected ? '1' : '0.35'; re.title = 'Restore Backup'; }
        }

        function initGistUI() {
            const hasEnc = !!localStorage.getItem('gist_token_enc'), gid = localStorage.getItem('gist_id');
            const setup = document.getElementById('gist-setup-section'), conn = document.getElementById('gist-connected-section'), dot = document.getElementById('gist-status-dot');
            if (!setup || !conn || !dot) return;
            if (hasEnc) {
                setup.style.display = 'none'; conn.style.display = 'block'; dot.innerText = 'Connected'; dot.style.background = 'rgba(16,185,129,0.1)'; dot.style.color = 'var(--success)';
                const ls = localStorage.getItem('gist_last_sync'), gi = document.getElementById('gist-info-text');
                if (gi) gi.innerHTML = gid ? 'Gist: <span style="font-family:monospace;color:var(--accent);">' + gid.substring(0, 20) + '...</span>' + (ls ? '<br><small style="color:var(--text-muted);">Last sync: ' + ls + '</small>' : '') : 'Connected. No backup yet.';
                updateSyncUI(); if (isAutoSyncOn() && !_syncTimer) startSyncTimer();
            } else {
                setup.style.display = 'block'; conn.style.display = 'none'; dot.innerText = 'Not Connected'; dot.style.background = 'rgba(100,116,139,0.1)'; dot.style.color = 'var(--text-muted)'; stopSyncTimer();
            }
            updateHeaderUploadBtn();
        }

        // NOTE: showScreen backup hooks handled in unified override below

        function toggleGistTokenVisibility() { const i = document.getElementById('gist-token-input'), b = document.getElementById('gist-token-eye'); const hidden = i.style.webkitTextSecurity === 'disc'; i.style.webkitTextSecurity = hidden ? 'none' : 'disc'; i.style.textSecurity = hidden ? 'none' : 'disc'; b.innerHTML = hidden ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>` : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`; }

        async function connectGist() {
            const tok = document.getElementById('gist-token-input').value.trim();
            if (!tok || !tok.startsWith('ghp_')) return showAppAlert("Invalid token. Must start with ghp_");
            showLoader(true);
            try {
                const r = await fetch('https://api.github.com/user', { headers: { 'Authorization': 'token ' + tok } });
                if (!r.ok) throw new Error("Token invalid or expired.");
                const u = await r.json(); showLoader(false);
                showAppPrompt('Verified as @' + u.login + '! Set a Passphrase to encrypt your token (needed on new devices):', true, p1 => {
                    if (p1.length < 4) return showAppAlert("Passphrase too short. Min 4 characters.");
                    showAppPrompt('Confirm Passphrase:', true, async p2 => {
                        if (p1 !== p2) return showAppAlert("Passphrases do not match.");
                        showLoader(true);
                        try { const e = await encryptToken(tok, p1); localStorage.setItem('gist_token_enc', e); _gistPassCache = p1; document.getElementById('gist-token-input').value = ''; showLoader(false); initGistUI(); showAppAlert('Connected as @' + u.login + '. Token encrypted with AES-256. Raw token never stored.'); }
                        catch (e) { showLoader(false); console.warn('Encryption failed:', e); showAppAlert("Unable to encrypt backup right now. Please try again."); }
                    });
                });
            } catch (e) { showLoader(false); console.warn('Connection failed:', e); showAppAlert("Unable to connect right now. Please check your internet connection and try again."); }
        }

        async function syncToGist(alert) {
            const tok = await getDecryptedToken(); if (!tok) return;
            if (alert) showLoader(true);
            try {
                let bk = {};
                const ks = await localforage.keys();
                for (let k of ks) bk[k] = await localforage.getItem(k);

                // Ensure MRS, Freight Claims & NDMS Claims data are included
                bk['mrs_ledger'] = await localforage.getItem('mrs_ledger') || [];
                bk['mrs_is_locked'] = await localforage.getItem('mrs_is_locked') || 'false';
                const fcData = await getFreightLedgerForBackup();
                if (fcData) bk['freight_claims_ledger'] = fcData;
                const ncData = await localforage.getItem('ndms_wc_store_v1');
                if (ncData) bk['ndms_wc_store_v1'] = ncData;

                bk['_secConfig'] = localStorage.getItem('auditor_sec') || '{}';
                bk['_autosync'] = localStorage.getItem('gist_autosync') || 'false';
                bk['_theme'] = localStorage.getItem('auditor_theme') || 'light';
                bk['_accentId'] = localStorage.getItem('auditor_accent_id') || 'blue';
                bk['_accentMode'] = localStorage.getItem('auditor_accent_mode') || 'solid';
                bk['_customCodes'] = localStorage.getItem('auditor_custom_codes') || '{}';
                bk['_supabaseConfig'] = localStorage.getItem('supabase_config_v1') || '';
                const gid = localStorage.getItem('gist_id'), ds = new Date().toLocaleString();
                const res = await fetch(gid ? 'https://api.github.com/gists/' + gid : 'https://api.github.com/gists', { method: gid ? 'PATCH' : 'POST', headers: { 'Authorization': 'token ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ description: 'Audit-it Backup ' + ds, public: false, files: { 'auditor_backup.json': { content: JSON.stringify(bk) } } }) });
                bumpRate();
                if (!res.ok) { const e = await res.json(); throw new Error(e.message || 'API error'); }
                const j = await res.json(); localStorage.setItem('gist_id', j.id); localStorage.setItem('gist_last_sync', ds); localStorage.setItem('gist_last_sync_iso', new Date().toISOString()); localStorage.removeItem('gist_dirty_flag');
                if (alert) { showLoader(false); initGistUI(); showAppAlert('Upload Successful! ' + ds); } else initGistUI();
            } catch (e) { if (alert) { showLoader(false); console.warn('Upload failed:', e); showAppAlert("Upload could not be completed. Please try again."); } }
        }

        async function restoreFromGist() {
            if (!localStorage.getItem('gist_token_enc')) return showAppAlert("Not connected.");
            showAppConfirm("Restore from GitHub? This will OVERWRITE all local data.", async () => {
                const tok = await getDecryptedToken(); if (!tok) return;
                showLoader(true);
                try {
                    // Use stored gist_id if available, otherwise search all gists for the backup file
                    let gid = localStorage.getItem('gist_id');
                    if (!gid) {
                        showLoader(true);
                        let page = 1, found = false;
                        while (!found) {
                            const gr = await fetch('https://api.github.com/gists?per_page=100&page=' + page, { headers: { 'Authorization': 'token ' + tok } }); bumpRate();
                            if (!gr.ok) throw new Error('Could not search Gists.');
                            const gists = await gr.json();
                            if (gists.length === 0) throw new Error("No backup found in your GitHub Gists. Please upload from your other device first.");
                            const match = gists.find(g => g.files && g.files['auditor_backup.json']);
                            if (match) { gid = match.id; localStorage.setItem('gist_id', gid); found = true; }
                            else if (gists.length < 100) { throw new Error("No backup found in your GitHub Gists. Please upload from your other device first."); }
                            else { page++; }
                        }
                    }
                    const r = await fetch('https://api.github.com/gists/' + gid, { headers: { 'Authorization': 'token ' + tok } }); bumpRate();
                    if (!r.ok) throw new Error('Could not fetch backup.');
                    const j = await r.json(), ct = j.files['auditor_backup.json']?.content;
                    if (!ct) throw new Error("Backup file not found in Gist.");
                    const data = JSON.parse(ct); await localforage.clear();
                    for (let k in data) { if (k === '_secConfig') localStorage.setItem('auditor_sec', data[k]); else if (k === '_autosync') localStorage.setItem('gist_autosync', data[k]); else if (k === '_theme') { localStorage.setItem('auditor_theme', data[k]); applyTheme(data[k]); } else if (k === '_accentId') { if (data[k]) localStorage.setItem('auditor_accent_id', data[k]); } else if (k === '_accentMode') { if (data[k]) localStorage.setItem('auditor_accent_mode', data[k]); } else if (k === '_customCodes') { localStorage.setItem('auditor_custom_codes', data[k]); } else if (k === '_supabaseConfig') { if (data[k]) localStorage.setItem('supabase_config_v1', typeof data[k] === 'string' ? data[k] : JSON.stringify(data[k])); } else if (k === 'freight_claims_ledger') { await saveFreightLedgerFromRestore(data[k]); } else await localforage.setItem(k, data[k]); }
                    localStorage.setItem('gist_id', gid);
                    showLoader(false); showAppAlert("Restore Successful! App will reload."); setTimeout(() => window.location.reload(), 2000);
                } catch (e) { showLoader(false); console.warn('Restore failed:', e); showAppAlert("Restore could not be completed. Please try again."); }
            });
        }

        async function deleteGistFile() {
            if (!localStorage.getItem('gist_token_enc')) return showAppAlert("Not connected.");
            const gid = localStorage.getItem('gist_id');
            if (!gid) return showAppAlert("No cloud file to delete.");
            verifyPasswordFlow(async () => {
                showAppConfirm("Delete backup file from GitHub? Local data is NOT affected.", async () => {
                    const tok = await getDecryptedToken(); if (!tok) return;
                    showLoader(true);
                    try {
                        const res = await fetch('https://api.github.com/gists/' + gid, { method: 'PATCH', headers: { 'Authorization': 'token ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ files: { 'auditor_backup.json': null } }) }); bumpRate();
                        if (!res.ok) { const e = await res.json(); throw new Error(e.message || 'Delete failed'); }
                        localStorage.removeItem('gist_last_sync'); localStorage.removeItem('gist_id'); showLoader(false); initGistUI(); showAppAlert("Cloud backup file deleted. Local data is safe.");
                    } catch (e) { showLoader(false); console.warn('Delete failed:', e); showAppAlert("Unable to delete right now. Please try again."); }
                });
            });
        }

        function disconnectGist() {
            showAppConfirm("Disconnect GitHub? Your backup stays safe. Only this device connection is removed.", () => {
                ['gist_token_enc', 'gist_id', 'gist_last_sync', 'gist_autosync', 'gist_dirty_flag', 'gist_rate_data'].forEach(k => localStorage.removeItem(k));
                _gistPassCache = null; stopSyncTimer(); initGistUI(); showAppAlert("Disconnected from GitHub.");
            });
        }

        const _oFA = finalizeAuditFlow;
        finalizeAuditFlow = async function () { await _oFA(); if (isAutoSyncOn() && localStorage.getItem('gist_token_enc')) setTimeout(() => silentAutoSync('close'), 1500); };

        setTimeout(() => {
            if (isAutoSyncOn() && localStorage.getItem('gist_token_enc')) { startSyncTimer(); const d = getRateData(); if (d.c >= RATE_WARN) checkRate(d.c); } updateHeaderUploadBtn();
        }, 800);


        // --- PC KEYBOARD SHORTCUTS (Workspace / Auditing only) ---
        // ◀◀ SHORTCUT OVERLAY helpers ◀◀
