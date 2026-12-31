// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 16 — FIREBASE / GOOGLE DRIVE BACKUP
        // ═══════════════════════════════════════════════════════ââ€¢
        function isGdriveConnected() { return !!localStorage.getItem('gdrive_connected') && !!window._fbUser; }

        // Connect Google Drive — now uses Firebase Auth (one-time login, never expires)
        async function connectGoogleDrive() {
            showLoader(true);
            try {
                if (!window._fbSignIn || !window._fbAuth || !window._fbProvider) {
                    showLoader(false);
                    return showAppAlert("Connection is still starting. Please wait a moment and try again.");
                }
                const result = await window._fbSignIn(window._fbAuth, window._fbProvider);
                window._fbUser = result.user;
                localStorage.setItem('gdrive_connected', 'true');
                localStorage.setItem('gdrive_user_email', result.user.email || '');
                localStorage.setItem('gdrive_user_name', result.user.displayName || '');
                showLoader(false);
                initGdriveUI();
                await checkGdriveBackupStatus();
            } catch (e) {
                showLoader(false);
                if (e.code !== 'auth/popup-closed-by-user') {
                    showAppAlert("Sign-In Failed: " + getFriendlyFirebaseError(e, "Could not complete sign-in. Please try again."));
                }
            }
        }

        // Check what backup exists on Firestore
        // Helper: fetch all Firebase backup versions sorted newest-first
        async function getFirebaseBackupVersions(dealerID) {
            const backupsCol = window._fbCollection(window._fbDb, 'users', dealerID, 'backups');
            const snap = await window._fbGetDocs(backupsCol);
            const versions = [];
            snap.forEach(d => {
                const data = d.data() || {};
                const ts = data._createdAtMs || (data._savedAt ? Date.parse(data._savedAt) : 0) || data._batchId || 0;
                versions.push({ id: d.id, ts: isNaN(ts) ? 0 : ts, data });
            });
            versions.sort((a, b) => b.ts - a.ts);
            return versions;
        }

        // Helper: delete a single Firebase backup version and its chunks
        async function _deleteFirebaseBackupDoc(dealerID, versionId) {
            const chunksCol = window._fbCollection(window._fbDb, 'users', dealerID, 'backups', versionId, 'chunks');
            const chunksSnap = await window._fbGetDocs(chunksCol);
            const delChunks = [];
            chunksSnap.forEach(d => delChunks.push(window._fbDeleteDoc(d.ref)));
            if (delChunks.length) await Promise.all(delChunks);
            const docRef = window._fbDoc(window._fbDb, 'users', dealerID, 'backups', versionId);
            await window._fbDeleteDoc(docRef);
        }

        // ─── Device Identity, Unique Backup ID & Manifest Helpers ───
        function _detectDeviceName() {
            const ua = navigator.userAgent || '';
            let os = 'Device';
            if (/Android/i.test(ua)) os = 'Android';
            else if (/iPhone/i.test(ua)) os = 'iPhone';
            else if (/iPad/i.test(ua)) os = 'iPad';
            else if (/Windows/i.test(ua)) os = 'Windows PC';
            else if (/Macintosh|Mac OS X/i.test(ua)) os = 'Mac';
            else if (/Linux/i.test(ua)) os = 'Linux PC';
            let br = '';
            if (/Edg\//i.test(ua)) br = 'Edge';
            else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) br = 'Chrome';
            else if (/Firefox\//i.test(ua)) br = 'Firefox';
            else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) br = 'Safari';
            return br ? `${os} (${br})` : os;
        }
        function getOrCreateBackupDeviceId() {
            let id = localStorage.getItem('auditor_device_id');
            if (!id) {
                const rand = Math.random().toString(36).slice(2, 10).toUpperCase();
                id = 'DEV-' + rand;
                localStorage.setItem('auditor_device_id', id);
            }
            return id;
        }
        function getBackupDeviceName() {
            let name = localStorage.getItem('auditor_device_name');
            if (!name) {
                name = _detectDeviceName();
                localStorage.setItem('auditor_device_name', name);
            }
            return name;
        }
        function renderBackupDeviceInfo() {
            const el = document.getElementById('fb-device-info-line');
            if (!el) return;
            el.innerHTML = `<span><b>Device:</b> ${escapeHtml(getBackupDeviceName())}</span><span><b>ID:</b> <code>${escapeHtml(getOrCreateBackupDeviceId())}</code></span>`;
        }
        function renameBackupDevice() {
            showAppPrompt('Enter a name for this device:', false, (val) => {
                const trimmed = String(val || '').trim().slice(0, 48);
                if (!trimmed) return;
                localStorage.setItem('auditor_device_name', trimmed);
                renderBackupDeviceInfo();
                showToast('Device renamed to ' + trimmed, 'success', 2500);
            });
            setTimeout(() => {
                const inp = document.getElementById('dialog-input');
                if (inp) inp.value = getBackupDeviceName();
            }, 60);
        }
        function _generateBackupId(tsMs) {
            const d = new Date(tsMs || Date.now());
            const p = (n) => String(n).padStart(2, '0');
            const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
            const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
            return `BK-${stamp}-${suffix}`;
        }
        function _escFb(s) {
            return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        }
        function _fmtFbDate(iso) {
            if (!iso) return 'Unknown';
            const d = new Date(iso);
            if (isNaN(d.getTime())) return 'Unknown';
            return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
        }
        function _buildBackupManifest(data) {
            const months = [];
            let totalAuditRows = 0;
            const keys = Object.keys(data || {});
            for (const k of keys) {
                if (!k.startsWith('audit_')) continue;
                const s = data[k];
                const label = (s && (s.month || s.period)) || k;
                const rows = (s && Array.isArray(s.filtered_data)) ? s.filtered_data.length
                    : (s && Array.isArray(s.raw_data)) ? s.raw_data.length : 0;
                totalAuditRows += rows;
                const audited = (s && s.audit_data && typeof s.audit_data === 'object') ? Object.keys(s.audit_data).length : 0;
                months.push({ key: k, label: String(label), rows, audited, closed: !!(s && s.finalized) });
            }
            months.sort((a, b) => a.key.localeCompare(b.key));
            const mrsCount = Array.isArray(data.mrs_ledger) ? data.mrs_ledger.length : 0;
            const freightCount = (data.freight_claims_ledger && Array.isArray(data.freight_claims_ledger.claims)) ? data.freight_claims_ledger.claims.length : 0;
            const ndmsClaimsCount = (data.ndms_wc_store_v1 && data.ndms_wc_store_v1.claims && typeof data.ndms_wc_store_v1.claims === 'object') ? Object.keys(data.ndms_wc_store_v1.claims).length : 0;
            let customCodesCount = 0;
            try {
                const cc = typeof data._customCodes === 'string' ? JSON.parse(data._customCodes || '{}') : (data._customCodes || {});
                customCodesCount = Object.keys(cc || {}).length;
            } catch (_) {}
            const hasSettings = !!(data._theme || data._accentId || data._secConfig || data._supabaseConfig);
            return {
                auditCount: months.length,
                totalAuditRows,
                mrsCount,
                freightCount,
                ndmsClaimsCount,
                customCodesCount,
                hasSettings,
                months
            };
        }
        async function _buildLocalBackupObject() {
            const bk = {};
            const ks = await localforage.keys();
            for (const k of ks) {
                bk[k] = await localforage.getItem(k);
            }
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
            return bk;
        }
        function _renderManifestHtml(opts) {
            const { manifest, meta, diff, safetyNote } = opts;
            const m = manifest || { auditCount: 0, totalAuditRows: 0, mrsCount: 0, freightCount: 0, ndmsClaimsCount: 0, customCodesCount: 0, hasSettings: false, months: [] };
            let html = '';
            if (meta) {
                html += `<div class="fb-meta-grid">
                    <div class="fb-meta-box"><div class="fb-meta-lbl">Backup ID</div><div class="fb-meta-val"><code>${_escFb(meta.backupId || 'Legacy')}</code>${meta.isSafetyBackup ? ' <span class="fb-pill safe">Safety</span>' : ''}</div></div>
                    <div class="fb-meta-box"><div class="fb-meta-lbl">Date &amp; Time</div><div class="fb-meta-val">${_escFb(_fmtFbDate(meta.savedAt))}</div></div>
                    <div class="fb-meta-box"><div class="fb-meta-lbl">Source Device</div><div class="fb-meta-val">${_escFb(meta.deviceName || 'Unknown Device')}</div></div>
                    <div class="fb-meta-box"><div class="fb-meta-lbl">Device ID</div><div class="fb-meta-val"><code>${_escFb(meta.deviceId || 'N/A')}</code></div></div>
                </div>`;
            }
            html += `<div><div class="fb-sec-title">Data Categories</div>
                <div class="fb-cat-grid">
                    <div class="fb-cat-card"><span class="fb-cat-n">${m.auditCount}</span><span class="fb-cat-k">Audit Months</span></div>
                    <div class="fb-cat-card"><span class="fb-cat-n">${m.totalAuditRows}</span><span class="fb-cat-k">Audit Rows</span></div>
                    <div class="fb-cat-card"><span class="fb-cat-n">${m.mrsCount}</span><span class="fb-cat-k">MRS Ledger</span></div>
                    <div class="fb-cat-card"><span class="fb-cat-n">${m.freightCount}</span><span class="fb-cat-k">Freight Claims</span></div>
                    <div class="fb-cat-card"><span class="fb-cat-n">${m.ndmsClaimsCount}</span><span class="fb-cat-k">NDMS Claims</span></div>
                    <div class="fb-cat-card"><span class="fb-cat-n">${m.customCodesCount}</span><span class="fb-cat-k">Custom Codes</span></div>
                </div></div>`;
            if (Array.isArray(m.months) && m.months.length > 0) {
                const rowsHtml = m.months.map(x => `<tr><td>${_escFb(x.label)} <span class="fb-pill ${x.closed ? 'keep' : 'add'}">${x.closed ? 'Closed' : 'Draft'}</span></td><td class="r">${x.rows}</td><td class="r">${x.audited}</td></tr>`).join('');
                html += `<div><div class="fb-sec-title">Month-wise Audit Records (${m.months.length})</div>
                    <div class="fb-tbl-wrap"><table class="fb-tbl"><thead><tr><th>Month / Status</th><th class="r">Claims</th><th class="r">Audited</th></tr></thead><tbody>${rowsHtml}</tbody></table></div></div>`;
            } else {
                html += `<div class="fb-meta-box"><div class="fb-meta-lbl">Month-wise Records</div><div class="fb-meta-val" style="font-weight:500;color:var(--text-muted);">No audit month breakdown available.</div></div>`;
            }
            if (diff && Array.isArray(diff) && diff.length > 0) {
                const dRows = diff.map(d => `<div class="fb-diff-row"><span><b>${_escFb(d.label)}</b> — ${_escFb(d.detail)}</span><span class="fb-pill ${d.cls}">${_escFb(d.badge)}</span></div>`).join('');
                html += `<div><div class="fb-sec-title">Impact Preview (Added / Replaced / Unchanged)</div><div class="fb-diff-list">${dRows}</div></div>`;
            }
            if (safetyNote) {
                html += `<div class="fb-safety-note">${safetyNote}</div>`;
            }
            return html;
        }
        let _fbSumResolve = null;
        function _resolveFbSummary(ok) {
            const modal = document.getElementById('fb-summary-modal');
            if (modal) _animateCloseOverlay(modal, 160);
            if (_fbSumResolve) {
                const fn = _fbSumResolve;
                _fbSumResolve = null;
                fn(!!ok);
            }
        }
        function _openFbSummaryModal({ title, subtitle, bodyHtml, confirmLabel, cancelLabel, danger }) {
            return new Promise((resolve) => {
                _fbSumResolve = resolve;
                const tEl = document.getElementById('fb-sum-title');
                const sEl = document.getElementById('fb-sum-subtitle');
                const bEl = document.getElementById('fb-sum-body');
                const cBtn = document.getElementById('fb-sum-confirm');
                const xBtn = document.getElementById('fb-sum-cancel');
                if (tEl) tEl.textContent = title || 'Summary';
                if (sEl) sEl.textContent = subtitle || '';
                if (bEl) bEl.innerHTML = bodyHtml || '';
                if (cBtn) {
                    cBtn.textContent = confirmLabel || 'Confirm';
                    cBtn.className = danger ? 'btn danger' : 'btn primary';
                }
                if (xBtn) xBtn.textContent = cancelLabel || 'Cancel';
                const modal = document.getElementById('fb-summary-modal');
                if (modal) { _cancelCloseTimer(modal); modal.classList.add('active'); }
            });
        }
        function _computeRestoreDiff(backupManifest, localManifest) {
            const diffs = [];
            const localMonthMap = new Map((localManifest.months || []).map(x => [x.key, x]));
            const bkMonths = backupManifest.months || [];
            let addMonths = 0, repMonths = 0;
            for (const bm of bkMonths) {
                if (localMonthMap.has(bm.key)) repMonths++;
                else addMonths++;
            }
            if (addMonths > 0) diffs.push({ label: 'New Audit Months', detail: `${addMonths} month(s) from backup`, badge: 'Added', cls: 'add' });
            if (repMonths > 0) diffs.push({ label: 'Matching Audit Months', detail: `${repMonths} month(s) overwritten`, badge: 'Replaced', cls: 'rep' });
            const localOnly = (localManifest.months || []).filter(lm => !bkMonths.some(bm => bm.key === lm.key)).length;
            if (localOnly > 0) diffs.push({ label: 'Local-Only Audit Months', detail: `${localOnly} month(s) cleared (saved in safety backup)`, badge: 'Replaced', cls: 'rep' });
            const catRow = (label, bkVal, locVal) => {
                if (bkVal > 0 && locVal === 0) diffs.push({ label, detail: `0 → ${bkVal} records`, badge: 'Added', cls: 'add' });
                else if (bkVal > 0 && locVal > 0) diffs.push({ label, detail: `${locVal} → ${bkVal} records`, badge: 'Replaced', cls: 'rep' });
                else if (bkVal === 0 && locVal > 0) diffs.push({ label, detail: `${locVal} local cleared (in safety backup)`, badge: 'Replaced', cls: 'rep' });
                else diffs.push({ label, detail: 'Empty on both', badge: 'Unchanged', cls: 'keep' });
            };
            catRow('MRS Ledger', backupManifest.mrsCount, localManifest.mrsCount);
            catRow('Freight Claims', backupManifest.freightCount, localManifest.freightCount);
            catRow('NDMS Claims', backupManifest.ndmsClaimsCount, localManifest.ndmsClaimsCount);
            catRow('Custom Codes', backupManifest.customCodesCount, localManifest.customCodesCount);
            diffs.push({ label: 'Local Device ID & Name', detail: `${getBackupDeviceName()} (${getOrCreateBackupDeviceId()})`, badge: 'Unchanged', cls: 'keep' });
            return diffs;
        }
        async function _uploadBackupPayload(bk, dealerID, { isSafetyBackup = false } = {}) {
            const fullJson = JSON.stringify(bk);
            JSON.parse(fullJson); // integrity check before upload
            const manifest = _buildBackupManifest(bk);
            let batchId = Date.now();
            const versionId = `v_${batchId}`;
            const backupId = bk._backupId || _generateBackupId(batchId);
            const deviceId = bk._deviceId || getOrCreateBackupDeviceId();
            const deviceName = bk._deviceName || getBackupDeviceName();
            const savedAt = bk._savedAt || new Date(batchId).toISOString();
            const chunksCol = window._fbCollection(window._fbDb, 'users', dealerID, 'backups', versionId, 'chunks');

            let uploadPayload = fullJson;
            let compressedMode = '';
            if (typeof CompressionStream === 'function' && typeof Blob === 'function') {
                try {
                    const cs = new CompressionStream('gzip');
                    const gzBlob = await new Response(new Blob([fullJson]).stream().pipeThrough(cs)).blob();
                    const bytes = new Uint8Array(await gzBlob.arrayBuffer());
                    let bin = '';
                    const step = 0x8000;
                    for (let p = 0; p < bytes.length; p += step) {
                        bin += String.fromCharCode.apply(null, bytes.subarray(p, p + step));
                    }
                    uploadPayload = btoa(bin);
                    compressedMode = 'gzip-b64';
                } catch (_) {
                    uploadPayload = fullJson;
                    compressedMode = '';
                }
            }
            const CHUNK_SIZE = 800000;
            const totalChunks = Math.ceil(uploadPayload.length / CHUNK_SIZE);
            for (let i = 0; i < totalChunks; i++) {
                const chunkData = uploadPayload.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
                const chunkRef = window._fbDoc(chunksCol, 'chunk_' + i);
                await window._fbSetDoc(chunkRef, { idx: i, data: chunkData, batch: batchId });
            }
            const verifySnap = await window._fbGetDocs(chunksCol);
            const newChunks = [];
            verifySnap.forEach(d => { const cd = d.data(); if (cd.batch === batchId) newChunks.push(cd); });
            if (newChunks.length !== totalChunks) {
                throw new Error(`Backup verification failed: only ${newChunks.length}/${totalChunks} chunks written.`);
            }
            const versionRef = window._fbDoc(window._fbDb, 'users', dealerID, 'backups', versionId);
            await window._fbSetDoc(versionRef, {
                _backupId: backupId,
                _deviceId: deviceId,
                _deviceName: deviceName,
                _isSafetyBackup: !!isSafetyBackup,
                _savedAt: savedAt,
                _createdAtMs: batchId,
                _totalChunks: totalChunks,
                _totalSize: uploadPayload.length,
                _rawSize: fullJson.length,
                _compressed: compressedMode,
                _auditCount: manifest.auditCount,
                _totalAuditRows: manifest.totalAuditRows,
                _mrsCount: manifest.mrsCount,
                _freightCount: manifest.freightCount,
                _ndmsClaimsCount: manifest.ndmsClaimsCount,
                _customCodesCount: manifest.customCodesCount,
                _manifest: manifest,
                _batchId: batchId,
                _version: 2
            });
            return { versionId, backupId, sizeMB: (fullJson.length / (1024 * 1024)).toFixed(2), totalChunks, savedAt };
        }
        async function _downloadBackupData(dealerID, targetId, meta) {
            if (meta._version === 2 && meta._totalChunks) {
                const chunksCol = window._fbCollection(window._fbDb, 'users', dealerID, 'backups', targetId, 'chunks');
                const chunksSnap = await window._fbGetDocs(chunksCol);
                const chunks = [];
                const targetBatch = meta._batchId;
                chunksSnap.forEach(d => {
                    const cd = d.data();
                    if (!targetBatch || cd.batch === targetBatch) chunks.push({ idx: cd.idx, data: cd.data });
                });
                chunks.sort((a, b) => a.idx - b.idx);
                if (chunks.length !== meta._totalChunks) {
                    throw new Error(`Backup incomplete (${chunks.length}/${meta._totalChunks} chunks found). Local data is untouched.`);
                }
                let fullJson = chunks.map(c => c.data).join('');
                if (meta._compressed === 'gzip-b64') {
                    if (typeof DecompressionStream !== 'function') throw new Error('This browser cannot decompress gzip backups. Please update your browser.');
                    const bin = atob(fullJson);
                    const bytes = new Uint8Array(bin.length);
                    for (let p = 0; p < bin.length; p++) bytes[p] = bin.charCodeAt(p);
                    const ds = new DecompressionStream('gzip');
                    fullJson = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).text();
                }
                return JSON.parse(fullJson);
            }
            return meta;
        }

        async function checkGdriveBackupStatus() {
            const statusBody = document.getElementById('gdrive-cloud-status-body');
            const hintBox = document.getElementById('gdrive-new-device-hint');
            const hintDate = document.getElementById('gdrive-hint-date');
            const restoreBtn = document.getElementById('gdrive-restore-btn');
            renderBackupDeviceInfo();
            if (!statusBody) return;

            if (!window._fbUser) {
                statusBody.innerHTML = '<div style="color:var(--text-muted);font-size:0.78rem;">Sign in to check backup status.</div>';
                return;
            }

            const refreshBtn = document.getElementById('gdrive-refresh-btn');
            if (refreshBtn) refreshBtn.classList.add('is-refreshing');
            statusBody.innerHTML = '<div style="color:var(--text-muted);font-size:0.78rem;">Checking Firestore...</div>';

            try {
                const dealerID = window._fbUser.email.split('@')[0].toUpperCase();
                const versions = await getFirebaseBackupVersions(dealerID);

                if (versions.length > 0) {
                    const newest = versions[0];
                    const newestDate = _fmtFbDate(newest.data._savedAt);
                    localStorage.setItem('gdrive_last_sync', newestDate);

                    const rowsHtml = versions.map((v, idx) => {
                        const d = v.data;
                        const dt = _fmtFbDate(d._savedAt);
                        const sizeMB = d._totalSize ? (d._totalSize / (1024 * 1024)).toFixed(2) + ' MB' : '';
                        const audits = typeof d._auditCount === 'number' ? d._auditCount + ' audits' : '';
                        const mrs = typeof d._mrsCount === 'number' && d._mrsCount > 0 ? d._mrsCount + ' MRS' : '';
                        const fc = typeof d._freightCount === 'number' && d._freightCount > 0 ? d._freightCount + ' freight' : '';
                        const nc = typeof d._ndmsClaimsCount === 'number' && d._ndmsClaimsCount > 0 ? d._ndmsClaimsCount + ' NDMS' : '';
                        const metaParts = [audits, mrs, fc, nc, sizeMB].filter(Boolean).join(' · ');
                        const bkId = d._backupId || v.id;
                        const devLabel = d._deviceName ? `${_escFb(d._deviceName)}${d._deviceId ? ` (${_escFb(d._deviceId)})` : ''}` : (d._deviceId ? _escFb(d._deviceId) : 'Legacy backup');
                        const badges = [
                            idx === 0 ? '<span class="fb-pill add">Latest</span>' : `<span class="fb-pill keep">#${idx + 1}</span>`,
                            d._isSafetyBackup ? '<span class="fb-pill safe">Safety</span>' : ''
                        ].join(' ');
                        return `
                        <div class="fb-ver-card">
                            <div style="min-width:0;flex:1;">
                                <div style="font-size:0.75rem;font-weight:700;color:var(--text-main);display:flex;align-items:center;flex-wrap:wrap;gap:5px;">
                                    <span>${_escFb(dt)}</span>${badges}
                                </div>
                                <div style="font-size:0.65rem;color:var(--text-muted);margin-top:2px;overflow-wrap:anywhere;">
                                    <b>ID:</b> <code>${_escFb(bkId)}</code> · <b>Device:</b> ${devLabel}
                                </div>
                                ${metaParts ? `<div style="font-size:0.65rem;color:var(--text-muted);margin-top:2px;">${_escFb(metaParts)}</div>` : ''}
                            </div>
                            <div class="fb-ver-actions">
                                <button type="button" class="btn primary" onclick="restoreFromGoogleDrive('${_escFb(v.id)}')" style="width:auto;margin:0;padding:5px 12px;font-size:0.68rem;">Restore</button>
                                <button type="button" class="btn danger" onclick="deleteFirebaseBackupVersion('${_escFb(v.id)}')" style="width:auto;margin:0;padding:5px 10px;font-size:0.68rem;background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.35);color:var(--danger);">Delete</button>
                            </div>
                        </div>`;
                    }).join('');

                    statusBody.innerHTML = `
                    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;margin-top:6px;">
                        <div style="display:flex;align-items:center;gap:6px;">
                            <svg style="width:16px;height:16px;stroke:var(--success);fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0;" viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                            <span style="font-size:0.78rem;font-weight:700;color:var(--text-main);">${versions.length} Backup Version${versions.length === 1 ? '' : 's'} Saved (No Auto-Overwrite)</span>
                        </div>
                    </div>
                    ${rowsHtml}`;

                    const localKeys = await localforage.keys();
                    const hasLocalData = localKeys.some(k => k.startsWith('audit_'));
                    if (!hasLocalData) {
                        if (hintBox) hintBox.style.display = 'block';
                        if (hintDate) hintDate.textContent = newestDate;
                        if (restoreBtn) restoreBtn.style.cssText = 'margin:0; font-weight:700; background:var(--accent); color:white; border-color:var(--accent);';
                    } else {
                        if (hintBox) hintBox.style.display = 'none';
                        if (restoreBtn) restoreBtn.style.cssText = 'margin:0; font-weight:700;';
                    }
                } else {
                    if (hintBox) hintBox.style.display = 'none';
                    statusBody.innerHTML = `
                    <div style="display:flex;align-items:center;gap:8px;margin-top:6px;">
                        <svg style="width:18px;height:18px;stroke:var(--text-muted);fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0;" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                        <div style="font-size:0.78rem;color:var(--text-muted);">No backup found. Click <b>Backup Now</b> to create one.</div>
                    </div>`;
                }
            } catch (e) {
                statusBody.innerHTML = `<div style="color:var(--danger);font-size:0.76rem;">${getFriendlyFirebaseError(e, 'Could not check backup status. Please check your connection.')}</div>`;
            } finally {
                if (refreshBtn) refreshBtn.classList.remove('is-refreshing');
            }
        }

        // Delete a specific backup version (explicit user action only)
        async function deleteFirebaseBackupVersion(versionId) {
            if (!window._fbUser) return showAppAlert("Please sign in with Google first.");
            showAppConfirm("Delete this backup version?\n\nThis version will be permanently removed.", async () => {
                showLoader(true);
                try {
                    const dealerID = window._fbUser.email.split('@')[0].toUpperCase();
                    await _deleteFirebaseBackupDoc(dealerID, versionId);
                    showLoader(false);
                    await checkGdriveBackupStatus();
                    showToast("Backup version deleted.", "success", 3000);
                } catch (e) {
                    showLoader(false);
                    showAppAlert(getFriendlyFirebaseError(e, "Could not delete the backup. Please try again."));
                }
            });
        }

        // Backup to Firestore — unique Backup ID, device metadata, full pre-backup summary & confirmation.
        // Never silently overwrites or auto-deletes older backups.
        async function uploadToGoogleDrive() {
            if (!window._fbUser) return showAppAlert("Please sign in with Google first.");
            showLoader(true);
            try {
                const bk = await _buildLocalBackupObject();
                const nowMs = Date.now();
                const backupId = _generateBackupId(nowMs);
                const deviceId = getOrCreateBackupDeviceId();
                const deviceName = getBackupDeviceName();
                bk._savedAt = new Date(nowMs).toISOString();
                bk._backupId = backupId;
                bk._deviceId = deviceId;
                bk._deviceName = deviceName;

                const manifest = _buildBackupManifest(bk);
                const dealerID = window._fbUser.email.split('@')[0].toUpperCase();
                const existingVersions = await getFirebaseBackupVersions(dealerID);
                showLoader(false);

                if (manifest.auditCount === 0 && manifest.mrsCount === 0 && manifest.freightCount === 0 && manifest.ndmsClaimsCount === 0) {
                    return showAppAlert("Backup Blocked — Empty Device!\n\nThis device has no audit months, MRS, Freight, or NDMS Claims records to back up.");
                }

                let safetyNote = 'Older backups will <b>never</b> be overwritten or auto-deleted. This will be saved as a new version in your history.';
                if (existingVersions.length > 0 && typeof existingVersions[0].data._auditCount === 'number' && manifest.auditCount < existingVersions[0].data._auditCount) {
                    safetyNote = `<b>Heads up:</b> Your latest backup has <b>${existingVersions[0].data._auditCount}</b> audit month(s), while this device has <b>${manifest.auditCount}</b>. Both versions will be kept safely.`;
                }

                const ok = await _openFbSummaryModal({
                    title: 'Confirm Backup',
                    subtitle: 'Review the records and device info before uploading',
                    bodyHtml: _renderManifestHtml({
                        manifest,
                        meta: { backupId, savedAt: bk._savedAt, deviceId, deviceName },
                        safetyNote
                    }),
                    confirmLabel: 'Confirm & Backup',
                    cancelLabel: 'Cancel'
                });
                if (!ok) return;

                showLoader(true);
                const res = await _uploadBackupPayload(bk, dealerID, { isSafetyBackup: false });
                const ds = _fmtFbDate(res.savedAt);
                localStorage.setItem('gdrive_last_sync', ds);
                showLoader(false);
                await checkGdriveBackupStatus();
                showToast(`Backup saved (${res.backupId} · ${res.sizeMB} MB · ${res.totalChunks} chunks)`, 'success', 5000);
            } catch (e) {
                showLoader(false);
                showAppAlert(getFriendlyFirebaseError(e, "Could not complete the backup. Your existing backups are still safe."));
            }
        }

        // Restore from Firestore — full pre-restore summary + diff, auto safety backup, confirmation, post-restore integrity check.
        async function restoreFromGoogleDrive(versionId) {
            if (!window._fbUser) return showAppAlert("Please sign in with Google first.");
            showLoader(true);
            try {
                const dealerID = window._fbUser.email.split('@')[0].toUpperCase();
                let targetId = versionId;
                let meta;

                if (!targetId) {
                    const versions = await getFirebaseBackupVersions(dealerID);
                    if (!versions.length) {
                        showLoader(false);
                        return showAppAlert("No backup found. Please backup first.");
                    }
                    targetId = versions[0].id;
                    meta = versions[0].data;
                } else {
                    const metaRef = window._fbDoc(window._fbDb, 'users', dealerID, 'backups', targetId);
                    const metaSnap = await window._fbGetDoc(metaRef);
                    if (!metaSnap.exists()) {
                        showLoader(false);
                        return showAppAlert("Selected backup version was not found.");
                    }
                    meta = metaSnap.data();
                }

                // Download & verify selected backup BEFORE touching local data
                const data = await _downloadBackupData(dealerID, targetId, meta);
                const bkManifest = _buildBackupManifest(data);
                if (bkManifest.auditCount === 0 && bkManifest.mrsCount === 0 && bkManifest.freightCount === 0 && bkManifest.ndmsClaimsCount === 0 && !data['_customCodes'] && !data['_secConfig'] && !data['_supabaseConfig']) {
                    showLoader(false);
                    return showAppAlert("Restore aborted: backup appears empty.\n\nLocal data is untouched.");
                }

                const localBk = await _buildLocalBackupObject();
                const localManifest = _buildBackupManifest(localBk);
                const hasLocalData = localManifest.auditCount > 0 || localManifest.mrsCount > 0 || localManifest.freightCount > 0 || localManifest.ndmsClaimsCount > 0;
                const diff = _computeRestoreDiff(bkManifest, localManifest);
                showLoader(false);

                const ok = await _openFbSummaryModal({
                    title: 'Confirm Restore',
                    subtitle: 'Review backup contents and impact before restoring',
                    bodyHtml: _renderManifestHtml({
                        manifest: bkManifest,
                        meta: {
                            backupId: meta._backupId || data._backupId || targetId,
                            savedAt: meta._savedAt || data._savedAt,
                            deviceId: meta._deviceId || data._deviceId || 'N/A',
                            deviceName: meta._deviceName || data._deviceName || 'Legacy Device',
                            isSafetyBackup: !!meta._isSafetyBackup
                        },
                        diff,
                        safetyNote: hasLocalData
                            ? '<b>Automatic Safety Backup:</b> Before replacing local data, your current device data will be automatically backed up to the cloud with a <b>Safety</b> tag.'
                            : 'This device currently has no audit records, so restoring will cleanly populate it.'
                    }),
                    confirmLabel: 'Confirm & Restore',
                    cancelLabel: 'Cancel'
                });
                if (!ok) return;

                showLoader(true);
                // Step 1: Automatic Safety Backup if local device has data
                let safetyBackupId = '';
                if (hasLocalData) {
                    const sMs = Date.now();
                    localBk._savedAt = new Date(sMs).toISOString();
                    localBk._backupId = _generateBackupId(sMs);
                    localBk._deviceId = getOrCreateBackupDeviceId();
                    localBk._deviceName = getBackupDeviceName();
                    localBk._isSafetyBackup = true;
                    const sRes = await _uploadBackupPayload(localBk, dealerID, { isSafetyBackup: true });
                    safetyBackupId = sRes.backupId;
                }

                // Step 2: Restore into localforage & localStorage (preserve local Device ID/Name)
                const keepDeviceId = getOrCreateBackupDeviceId();
                const keepDeviceName = getBackupDeviceName();
                await localforage.clear();
                let restoredFreightCount = 0;

                const metaSkip = new Set(['_savedAt', '_totalChunks', '_totalSize', '_rawSize', '_compressed', '_version', '_batchId', '_createdAtMs', '_auditCount', '_totalAuditRows', '_mrsCount', '_freightCount', '_ndmsClaimsCount', '_customCodesCount', '_manifest', '_backupId', '_deviceId', '_deviceName', '_isSafetyBackup']);
                for (const k in data) {
                    if (k === '_secConfig') {
                        localStorage.setItem('auditor_sec', typeof data[k] === 'string' ? data[k] : JSON.stringify(data[k]));
                    } else if (k === '_theme') {
                        localStorage.setItem('auditor_theme', data[k]);
                        applyTheme(data[k]);
                    } else if (k === '_accentId') {
                        if (data[k]) { localStorage.setItem('auditor_accent_id', data[k]); savedAccentId = data[k]; }
                    } else if (k === '_accentMode') {
                        if (data[k]) { localStorage.setItem('auditor_accent_mode', data[k]); savedAccentMode = data[k]; }
                    } else if (k === '_customCodes') {
                        localStorage.setItem('auditor_custom_codes', typeof data[k] === 'string' ? data[k] : JSON.stringify(data[k]));
                    } else if (k === '_autosync') {
                        localStorage.setItem('gist_autosync', data[k]);
                    } else if (k === '_supabaseConfig') {
                        if (data[k]) {
                            if (window.NdmsSupabaseClient) window.NdmsSupabaseClient.importConfigFromBackup(data[k]);
                            else localStorage.setItem('supabase_config_v1', typeof data[k] === 'string' ? data[k] : JSON.stringify(data[k]));
                        }
                    } else if (k === 'freight_claims_ledger') {
                        restoredFreightCount = await saveFreightLedgerFromRestore(data[k]);
                    } else if (metaSkip.has(k)) {
                        // metadata only
                    } else {
                        await localforage.setItem(k, data[k]);
                    }
                }
                localStorage.setItem('auditor_device_id', keepDeviceId);
                localStorage.setItem('auditor_device_name', keepDeviceName);
                localStorage.setItem('gdrive_connected', 'true');

                // Step 3: Post-restore data integrity verification
                const verifyKeys = await localforage.keys();
                const verifiedAudits = verifyKeys.filter(k => k.startsWith('audit_')).length;
                const verifiedMrs = (await localforage.getItem('mrs_ledger') || []).length;
                const verifiedNcObj = await localforage.getItem('ndms_wc_store_v1');
                const verifiedNc = (verifiedNcObj && verifiedNcObj.claims) ? Object.keys(verifiedNcObj.claims).length : 0;
                const integrityOk =
                    verifiedAudits === bkManifest.auditCount &&
                    verifiedMrs === bkManifest.mrsCount &&
                    verifiedNc === bkManifest.ndmsClaimsCount &&
                    (bkManifest.freightCount === 0 || restoredFreightCount > 0);

                showLoader(false);
                const verifyMsg =
                    `Integrity Check: ${integrityOk ? 'PASSED ✓' : 'WARNING — Count mismatch'}\n\n` +
                    `• Audit Months: ${verifiedAudits} / ${bkManifest.auditCount}\n` +
                    `• MRS Ledger: ${verifiedMrs} / ${bkManifest.mrsCount}\n` +
                    `• Freight Claims: ${restoredFreightCount} / ${bkManifest.freightCount}\n` +
                    `• NDMS Claims: ${verifiedNc} / ${bkManifest.ndmsClaimsCount}` +
                    (safetyBackupId ? `\n\nSafety Backup Created: ${safetyBackupId}` : '') +
                    `\n\nThe app will now reload.`;
                showAppAlert(verifyMsg);
                setTimeout(() => window.location.reload(), 2800);
            } catch (e) {
                showLoader(false);
                showAppAlert(getFriendlyFirebaseError(e, "Could not restore the backup. Your local data is untouched."));
            }
        }

        // Disconnect
        function disconnectGoogleDrive() {
            showAppConfirm("Disconnect Google account?\n\nYour backup stays safe.", async () => {
                ['gdrive_connected', 'gdrive_user_email', 'gdrive_user_name', 'gdrive_last_sync'].forEach(k => localStorage.removeItem(k));
                if (window._fbAuth && window._fbSignOut) await window._fbSignOut(window._fbAuth);
                window._fbUser = null;
                initGdriveUI();
                showAppAlert("Disconnected.");
            });
        }

        function initGdriveUI() {
            const setup = document.getElementById('gdrive-setup-section');
            const conn = document.getElementById('gdrive-connected-section');
            const dot = document.getElementById('gdrive-status-dot');
            if (!setup || !conn || !dot) return;

            const isLoggedIn = !!window._fbUser;

            if (isLoggedIn) {
                setup.style.display = 'none';
                conn.style.display = 'block';
                dot.innerText = 'Connected';
                dot.style.background = 'rgba(16,185,129,0.1)';
                dot.style.color = 'var(--success)';
                const email = localStorage.getItem('gdrive_user_email') || '';
                const name = localStorage.getItem('gdrive_user_name') || '';
                const infoEl = document.getElementById('gdrive-info-text');
                if (infoEl) infoEl.innerHTML = `Signed in as: <b>${name}</b><br><span style="font-family:monospace;color:var(--accent);font-size:0.78rem;">${email}</span>`;
                setTimeout(checkGdriveBackupStatus, 300);
            } else {
                setup.style.display = 'block';
                conn.style.display = 'none';
                dot.innerText = 'Not Connected';
                dot.style.background = 'rgba(100,116,139,0.1)';
                dot.style.color = 'var(--text-muted)';
            }
        }

        setTimeout(initGdriveUI, 900);

        // ◀◀ Backup Tabs ◀◀
        function switchBackupTab(tab) {
            document.querySelectorAll('.backup-tab').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.backup-tab-panel').forEach(p => p.classList.remove('active'));
            document.getElementById('btab-' + tab).classList.add('active');
            document.getElementById('bpanel-' + tab).classList.add('active');
        }
        function updateBackupTabBadges() {
            const driveConnected = !!localStorage.getItem('gdrive_connected');
            const githubConnected = !!localStorage.getItem('gist_token_enc');
            const driveBadge = document.getElementById('btab-drive-badge');
            const githubBadge = document.getElementById('btab-github-badge');
            if (driveBadge) driveBadge.classList.toggle('show', driveConnected);
            if (githubBadge) githubBadge.classList.toggle('show', githubConnected);
        }
        document.addEventListener('DOMContentLoaded', () => setTimeout(updateBackupTabBadges, 500));

        // ═════════════════════════════════════════════════════════════ââ€¢
        // USER MANAGEMENT & RBAC LOGIC
        // ═════════════════════════════════════════════════════════════ââ€¢
