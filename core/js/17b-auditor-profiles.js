// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 18 — USER MANAGEMENT
        // ═══════════════════════════════════════════════════════ââ€¢
        // ═══════════════════════════════════════════════════════
        // JS § 17B — TAMPER-PROOF AUDITOR PROFILES (FIREBASE)
        // ═══════════════════════════════════════════════════════
        function escapeHtml(str) {
            return String(str ?? '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');
        }
        function escapeAttr(str) {
            return escapeHtml(str);
        }

        function getCurrentDealerId() {
            const email = window._fbUser && window._fbUser.email ? window._fbUser.email : '';
            if (email && email.includes('@')) return email.split('@')[0].toUpperCase();
            return '';
        }

        function openAuditorProfiles() {
            showScreen('screen-auditors');
        }

        async function loadAuditorProfiles(forceRemote = false, silent = false) {
            const dealerId = getCurrentDealerId();
            const cacheKey = dealerId ? `auditor_profiles_${dealerId}` : 'auditor_profiles_local';
            const container = document.getElementById('auditors-list-container');
            if (!forceRemote && dealerId && window._auditorProfilesLoadedDealerId === dealerId && Array.isArray(window._auditorProfilesCache)) {
                if (!silent && container) renderAuditorProfilesList(window._auditorProfilesCache);
                return window._auditorProfilesCache;
            }
            if (!silent && container) {
                container.innerHTML = '<div style="text-align:center; padding: 20px; color: var(--text-muted);">Loading auditor profiles...</div>';
            }
            let profiles = [];
            if (dealerId && window._fbDb && window._fbCollection && window._fbGetDocs) {
                try {
                    const colRef = window._fbCollection(window._fbDb, 'users', dealerId, 'auditors');
                    const snap = await window._fbGetDocs(colRef);
                    snap.forEach(d => {
                        const data = d.data();
                        if (data && data.auditorId) profiles.push(data);
                    });
                    profiles.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
                    await localforage.setItem(cacheKey, profiles);
                    window._auditorProfilesLoadedDealerId = dealerId;
                } catch (err) {
                    console.warn('Firebase auditor load failed, using cache:', err);
                    profiles = (await localforage.getItem(cacheKey)) || [];
                }
            } else {
                profiles = (await localforage.getItem(cacheKey)) || [];
            }
            window._auditorProfilesCache = profiles;
            if (!silent && container) renderAuditorProfilesList(profiles);
            return profiles;
        }

        async function verifyRegisteredAuditorProfilesRemote() {
            const dealerId = getCurrentDealerId();
            if (!navigator.onLine || !dealerId || !window._fbDb || !window._fbCollection || !window._fbGetDocs) {
                return { ok: false, offline: true, profiles: [] };
            }
            try {
                const colRef = window._fbCollection(window._fbDb, 'users', dealerId, 'auditors');
                const snap = await window._fbGetDocs(colRef);
                const profiles = [];
                snap.forEach(d => {
                    const data = d.data();
                    if (data && data.auditorId) profiles.push(data);
                });
                profiles.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
                const cacheKey = `auditor_profiles_${dealerId}`;
                try { await localforage.setItem(cacheKey, profiles); } catch (_) {}
                window._auditorProfilesCache = profiles;
                window._auditorProfilesLoadedDealerId = dealerId;
                return { ok: true, offline: false, profiles };
            } catch (err) {
                console.warn('Strict server auditor profile check failed:', err);
                return { ok: false, offline: !navigator.onLine, error: err, profiles: [] };
            }
        }

        async function ensureAuditorProfileForNewAudit(opts = {}) {
            const alreadyLoading = !!opts.alreadyLoading;
            const navigateOnOk = !!opts.navigateOnOk;
            const dealerId = getCurrentDealerId();
            if (!opts.forceRemote && dealerId && window._auditorVerifiedInSession && window._auditorVerifiedInSession.dealerId === dealerId && window._auditorVerifiedInSession.profile) {
                if (navigateOnOk) {
                    window._skipNewAuditAuditorGate = true;
                    showScreen('screen-new-audit');
                }
                return window._auditorVerifiedInSession.profile;
            }
            if (!alreadyLoading) showLoader(true);
            try {
                const check = await verifyRegisteredAuditorProfilesRemote();
                if (!check.ok) {
                    showLoader(false);
                    showAppAlert("Internet connection is required to verify your registered Auditor Profile before starting a new audit.");
                    return null;
                }
                if (!Array.isArray(check.profiles) || check.profiles.length === 0) {
                    window._auditorVerifiedInSession = null;
                    window._pendingNewAuditAfterAuditorCreate = true;
                    showLoader(false);
                    openAuditorProfiles();
                    showAppAlert("Auditor Profile Required\n\nPlease register your Auditor Profile before starting or loading a new audit. This is enforced automatically and cannot be skipped.");
                    return null;
                }
                window._auditorVerifiedInSession = { dealerId, profile: check.profiles[0] };
                if (!alreadyLoading) showLoader(false);
                if (navigateOnOk) {
                    window._skipNewAuditAuditorGate = true;
                    showScreen('screen-new-audit');
                }
                return check.profiles[0];
            } catch (err) {
                showLoader(false);
                showAppAlert("Could not verify your Auditor Profile right now. Please check your connection and try again.");
                return null;
            }
        }

        function renderAuditorProfilesList(profiles) {
            const container = document.getElementById('auditors-list-container');
            if (!container) return;
            if (!profiles || profiles.length === 0) {
                container.innerHTML = '<div style="text-align:center; padding: 24px; color: var(--text-muted); font-size:0.86rem;">No auditor profiles registered yet. Create one above to close audits.</div>';
                return;
            }
            container.innerHTML = profiles.map(p => {
                const editCount = Number(p.editCount || 0);
                const freeLeft = Math.max(0, 3 - editCount);
                const isApproved = p.editApproved === true;
                const isRequested = p.editRequested === true && !isApproved;
                const canFreeEdit = !isApproved && editCount < 3 && p.frozen !== true;

                let badgeHtml = `<span style="background:rgba(100,116,139,0.14); color:var(--text-main); padding:3px 9px; border-radius:999px; font-size:0.72rem; font-weight:700;">Locked (${editCount}/3 edits used)</span>`;
                if (isApproved) {
                    badgeHtml = `<span style="background:rgba(16,185,129,0.15); color:var(--success); padding:3px 9px; border-radius:999px; font-size:0.72rem; font-weight:700;">Admin Approved (1 Edit)</span>`;
                } else if (isRequested) {
                    badgeHtml = `<span style="background:rgba(245,158,11,0.16); color:#d97706; padding:3px 9px; border-radius:999px; font-size:0.72rem; font-weight:700;">Edit Approval Pending</span>`;
                } else if (canFreeEdit) {
                    badgeHtml = `<span style="background:rgba(59,130,246,0.14); color:var(--accent); padding:3px 9px; border-radius:999px; font-size:0.72rem; font-weight:700;">${freeLeft} Free ${freeLeft === 1 ? 'Edit' : 'Edits'} Left (${editCount}/3)</span>`;
                }

                const buildEditFieldsHtml = (btnLabel, approvedFlag) => `
                    <div class="grid-2" style="gap:10px;">
                        <input type="text" id="aud-edit-name-${escapeAttr(p.auditorId)}" class="input" maxlength="80" value="${escapeAttr(p.name || '')}" placeholder="Auditor Full Name *" required style="margin:0;">
                        <input type="text" id="aud-edit-emp-${escapeAttr(p.auditorId)}" class="input" maxlength="40" value="${escapeAttr(p.employeeCode || p.auditorId || '')}" readonly disabled style="margin:0; opacity:0.75; cursor:not-allowed;">
                        <input type="date" id="aud-edit-dob-${escapeAttr(p.auditorId)}" class="input" value="${escapeAttr(p.dob || '')}" placeholder="Date of Birth *" required style="margin:0;">
                        <input type="text" id="aud-edit-dealercode-${escapeAttr(p.auditorId)}" class="input" maxlength="40" value="${escapeAttr(p.dealerCode || '')}" placeholder="Dealer Code *" required style="margin:0;">
                        <input type="text" id="aud-edit-desig-${escapeAttr(p.auditorId)}" class="input" maxlength="60" value="${escapeAttr(p.designation || '')}" placeholder="Designation *" required style="margin:0;">
                        <input type="text" id="aud-edit-phone-${escapeAttr(p.auditorId)}" class="input" maxlength="20" value="${escapeAttr(p.phone || '')}" placeholder="Phone Number *" required style="margin:0;">
                        <input type="email" id="aud-edit-email-${escapeAttr(p.auditorId)}" class="input" maxlength="128" value="${escapeAttr(p.email || '')}" placeholder="Email ID *" required style="margin:0;">
                        <div class="custom-select-wrapper${p.maritalStatus ? ' has-value' : ''}" id="wrap-aud-edit-marital-${escapeAttr(p.auditorId)}" style="margin:0; width:100%;">
                            <input type="hidden" id="aud-edit-marital-${escapeAttr(p.auditorId)}" value="${escapeAttr(p.maritalStatus || '')}">
                            <div class="custom-select-trigger"><span class="trigger-text">${escapeHtml(p.maritalStatus || 'Marital Status (Optional)')}</span><svg style="width:16px;height:16px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg></div>
                            <div class="custom-options">
                                <div class="custom-option${!p.maritalStatus ? ' selected' : ''}" data-value="">Marital Status (Optional)</div>
                                <div class="custom-option${p.maritalStatus === 'Single' ? ' selected' : ''}" data-value="Single">Single</div>
                                <div class="custom-option${p.maritalStatus === 'Married' ? ' selected' : ''}" data-value="Married">Married</div>
                                <div class="custom-option${p.maritalStatus === 'Other' ? ' selected' : ''}" data-value="Other">Other</div>
                            </div>
                        </div>
                    </div>
                    <button class="btn primary" style="margin-top:10px; width:100%;" onclick="saveAuditorProfileEdit('${escapeAttr(p.auditorId)}', ${approvedFlag ? 'true' : 'false'})">${btnLabel}</button>
                `;

                const editFormHtml = isApproved ? `
                    <div style="margin-top:12px; padding-top:12px; border-top:1px dashed var(--border);">
                        <div style="font-size:0.78rem; font-weight:700; color:var(--success); margin-bottom:8px;">Admin approved 1 edit. Saving will re-lock this profile.</div>
                        ${buildEditFieldsHtml('Save Approved Edit &amp; Lock Profile', true)}
                    </div>` : (canFreeEdit ? `
                    <div style="margin-top:10px;">
                        <div class="auditor-card-actions">
                            <button class="btn" style="width:auto; margin:0; padding:6px 12px; font-size:0.78rem;" onclick="toggleFreeAuditorEditBox('${escapeAttr(p.auditorId)}')">Edit Profile (${freeLeft} left)</button>
                        </div>
                        <div id="aud-free-edit-box-${escapeAttr(p.auditorId)}" style="display:none; margin-top:10px; padding-top:10px; border-top:1px dashed var(--border);">
                            ${buildEditFieldsHtml('Save Profile Changes', false)}
                        </div>
                    </div>` : (isRequested ? `
                    <div style="margin-top:10px; padding:9px 12px; background:rgba(245,158,11,0.08); border:1px solid rgba(245,158,11,0.28); border-radius:8px; font-size:0.78rem; color:var(--text-main);">
                        <b>Pending Master Admin Approval</b>${p.editRequestReason ? ` — Reason: ${escapeHtml(p.editRequestReason)}` : ''}
                    </div>` : `
                    <div style="margin-top:10px;">
                        <div class="auditor-card-actions">
                            <button class="btn" style="width:auto; margin:0; padding:6px 12px; font-size:0.78rem;" onclick="toggleAuditorEditRequestBox('${escapeAttr(p.auditorId)}')">Request Admin Edit Approval</button>
                        </div>
                        <div id="aud-req-box-${escapeAttr(p.auditorId)}" style="display:none; margin-top:8px;">
                            <input type="text" id="aud-req-reason-${escapeAttr(p.auditorId)}" class="input" maxlength="200" placeholder="Reason for edit request *" required style="margin:0 0 8px 0; font-size:0.82rem;">
                            <div class="auditor-card-actions">
                                <button class="btn primary" style="width:auto; margin:0; padding:6px 14px; font-size:0.78rem;" onclick="submitAuditorEditRequest('${escapeAttr(p.auditorId)}')">Submit Edit Request</button>
                            </div>
                        </div>
                    </div>`));

                return `
                <div style="background:var(--bg-base); border:1px solid var(--border); border-radius:14px; padding:16px 18px; margin-bottom:14px;">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap; margin-bottom:10px;">
                        <div>
                            <div style="font-weight:800; font-size:1.02rem; margin-bottom:5px;">${escapeHtml(p.name)}</div>
                            <span style="display:inline-flex; align-items:center; gap:6px; background:rgba(59,130,246,0.12); border:1px solid rgba(59,130,246,0.34); color:var(--accent); padding:3px 10px; border-radius:8px; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:0.75rem; font-weight:800; letter-spacing:0.4px;">
                                EMP ID: ${escapeHtml(p.auditorId)}
                            </span>
                        </div>
                        ${badgeHtml}
                    </div>
                    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:6px 14px; font-size:0.77rem; color:var(--text-muted); padding:9px 12px; background:var(--surface); border:1px solid var(--border); border-radius:10px;">
                        ${p.dealerCode ? `<div><b style="color:var(--text-main);">Dealer Code:</b> ${escapeHtml(p.dealerCode)}</div>` : ''}
                        ${p.designation ? `<div><b style="color:var(--text-main);">Designation:</b> ${escapeHtml(p.designation)}</div>` : ''}
                        ${p.phone ? `<div><b style="color:var(--text-main);">Phone:</b> ${escapeHtml(p.phone)}</div>` : ''}
                        ${p.email ? `<div><b style="color:var(--text-main);">Email:</b> ${escapeHtml(p.email)}</div>` : ''}
                        ${p.dob ? `<div><b style="color:var(--text-main);">DOB:</b> ${escapeHtml(p.dob)}</div>` : ''}
                        ${p.maritalStatus ? `<div><b style="color:var(--text-main);">Marital Status:</b> ${escapeHtml(p.maritalStatus)}</div>` : ''}
                    </div>
                    ${editFormHtml}
                </div>`;
            }).join('');
        }

        async function createAuditorProfile() {
            const nameEl = document.getElementById('auditor-create-name');
            const dobEl = document.getElementById('auditor-create-dob');
            const dcEl = document.getElementById('auditor-create-dealercode');
            const desigEl = document.getElementById('auditor-create-designation');
            const phoneEl = document.getElementById('auditor-create-phone');
            const emailEl = document.getElementById('auditor-create-email');
            const marEl = document.getElementById('auditor-create-marital');

            const name = nameEl ? nameEl.value.trim() : '';
            const dob = dobEl ? dobEl.value.trim() : '';
            const dealerCode = dcEl ? dcEl.value.trim() : '';
            const designation = desigEl ? desigEl.value.trim() : '';
            const phone = phoneEl ? phoneEl.value.trim() : '';
            const email = emailEl ? emailEl.value.trim() : '';
            const maritalStatus = marEl ? marEl.value.trim() : '';

            if (!name || !dob || !dealerCode || !designation || !phone || !email) {
                return showAppAlert("All fields except Marital Status are mandatory (Full Name, Date of Birth, Dealer Code, Designation, Phone Number, and Email ID).");
            }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                return showAppAlert("Please enter a valid Email ID.");
            }

            const dealerId = getCurrentDealerId();
            if (!dealerId || !window._fbUser || !window._fbDb || !window._fbSetDoc || !window._fbDoc) {
                return showAppAlert("Please connect to the internet to register an Auditor ID.");
            }

            const now = new Date();
            const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
            const randHex = Math.floor(1000 + Math.random() * 9000).toString(16).toUpperCase();
            const auditorId = `AUD-${dealerId}-${ymd}-${randHex}`;
            const nowIso = now.toISOString();

            const payload = {
                auditorId,
                name: name.slice(0, 80),
                employeeCode: auditorId.slice(0, 40),
                dob: dob.slice(0, 20),
                dealerCode: dealerCode.slice(0, 40),
                designation: designation.slice(0, 60),
                phone: phone.slice(0, 20),
                email: email.slice(0, 128),
                maritalStatus: maritalStatus.slice(0, 30),
                dealerID: dealerId,
                editCount: 0,
                frozen: false,
                editApproved: false,
                editRequested: false,
                editRequestReason: '',
                editRequestedAt: '',
                createdAt: nowIso,
                createdByUid: window._fbUser.uid,
                updatedAt: nowIso
            };

            showLoader(true);
            try {
                const docRef = window._fbDoc(window._fbDb, 'users', dealerId, 'auditors', auditorId);
                await window._fbSetDoc(docRef, payload);
                if (nameEl) nameEl.value = '';
                if (dobEl) dobEl.value = '';
                if (dcEl) dcEl.value = '';
                if (desigEl) desigEl.value = '';
                if (phoneEl) phoneEl.value = '';
                if (emailEl) emailEl.value = '';
                if (marEl) marEl.value = '';
                const marWrap = document.getElementById('wrap-auditor-create-marital');
                if (marWrap) {
                    const tt = marWrap.querySelector('.trigger-text');
                    if (tt) tt.textContent = '-- Optional --';
                    marWrap.classList.remove('has-value', 'open');
                    marWrap.querySelectorAll('.custom-option').forEach((o, i) => o.classList.toggle('selected', i === 0));
                }
                await loadAuditorProfiles(true, false);
                if (window._pendingNewAuditAfterAuditorCreate) {
                    window._pendingNewAuditAfterAuditorCreate = false;
                    window._skipNewAuditAuditorGate = true;
                    showScreen('screen-new-audit');
                    showAppAlert(`Auditor Profile Created!\n\nEmployee / Auditor ID: ${auditorId}\nName: ${payload.name}\n(3 free edits available)\n\nYou can now start your new audit.`);
                } else {
                    showAppAlert(`Auditor Profile Created!\n\nEmployee / Auditor ID: ${auditorId}\nName: ${payload.name}\n(3 free edits available)`);
                }
            } catch (err) {
                showAppAlert("Could not create auditor profile right now. Please check your connection and try again.");
            } finally {
                showLoader(false);
            }
        }

        function toggleFreeAuditorEditBox(auditorId) {
            const box = document.getElementById('aud-free-edit-box-' + auditorId);
            if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
        }

        function toggleAuditorEditRequestBox(auditorId) {
            const box = document.getElementById('aud-req-box-' + auditorId);
            if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
        }

        async function submitAuditorEditRequest(auditorId) {
            const dealerId = getCurrentDealerId();
            if (!dealerId || !window._fbDb || !window._fbUpdateDoc || !window._fbDoc) {
                return showAppAlert("Please connect to the internet to request admin edit approval.");
            }
            const reasonEl = document.getElementById('aud-req-reason-' + auditorId);
            const reason = (reasonEl ? reasonEl.value.trim() : '').slice(0, 200);
            if (!reason) return showAppAlert("Please enter a reason for the edit request.");
            const nowIso = new Date().toISOString();
            showLoader(true);
            try {
                const docRef = window._fbDoc(window._fbDb, 'users', dealerId, 'auditors', auditorId);
                await window._fbUpdateDoc(docRef, {
                    editRequested: true,
                    editRequestReason: reason,
                    editRequestedAt: nowIso,
                    updatedAt: nowIso
                });
                await loadAuditorProfiles(true, false);
                showAppAlert("Edit approval request sent to Master Admin.");
            } catch (err) {
                showAppAlert(getFriendlyFirebaseError(err, "Unable to submit edit request right now. Please try again."));
            } finally {
                showLoader(false);
            }
        }

        async function saveAuditorProfileEdit(auditorId, isApprovedEdit) {
            const dealerId = getCurrentDealerId();
            if (!dealerId || !window._fbDb || !window._fbUpdateDoc || !window._fbDoc) {
                return showAppAlert("Please connect to the internet to save auditor edits.");
            }
            const name = (document.getElementById('aud-edit-name-' + auditorId)?.value || '').trim().slice(0, 80);
            const dob = (document.getElementById('aud-edit-dob-' + auditorId)?.value || '').trim().slice(0, 20);
            const dealerCode = (document.getElementById('aud-edit-dealercode-' + auditorId)?.value || '').trim().slice(0, 40);
            const designation = (document.getElementById('aud-edit-desig-' + auditorId)?.value || '').trim().slice(0, 60);
            const phone = (document.getElementById('aud-edit-phone-' + auditorId)?.value || '').trim().slice(0, 20);
            const email = (document.getElementById('aud-edit-email-' + auditorId)?.value || '').trim().slice(0, 128);
            const maritalStatus = (document.getElementById('aud-edit-marital-' + auditorId)?.value || '').trim().slice(0, 30);

            if (!name || !dob || !dealerCode || !designation || !phone || !email) {
                return showAppAlert("All fields except Marital Status are mandatory (Full Name, Date of Birth, Dealer Code, Designation, Phone Number, and Email ID).");
            }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                return showAppAlert("Please enter a valid Email ID.");
            }

            const existing = (window._auditorProfilesCache || []).find(x => x.auditorId === auditorId);
            const currentCount = Number(existing && existing.editCount != null ? existing.editCount : 0);
            const nextCount = currentCount + 1;

            const updatePayload = {
                name,
                dob,
                dealerCode,
                designation,
                phone,
                email,
                maritalStatus,
                editCount: nextCount,
                updatedAt: new Date().toISOString()
            };

            if (isApprovedEdit) {
                updatePayload.frozen = true;
                updatePayload.editApproved = false;
                updatePayload.editRequested = false;
                updatePayload.editRequestReason = '';
                updatePayload.editRequestedAt = '';
            } else {
                updatePayload.frozen = nextCount >= 3;
            }

            showLoader(true);
            try {
                const docRef = window._fbDoc(window._fbDb, 'users', dealerId, 'auditors', auditorId);
                await window._fbUpdateDoc(docRef, updatePayload);
                await loadAuditorProfiles(true, false);
                if (isApprovedEdit) {
                    showAppAlert("Approved edit saved. Profile is now locked.");
                } else if (nextCount >= 3) {
                    showAppAlert("Profile updated (3/3 free edits used). Further edits will require Master Admin approval.");
                } else {
                    showAppAlert(`Profile updated. ${3 - nextCount} free edit(s) remaining.`);
                }
            } catch (err) {
                showAppAlert("Could not save changes right now. Please check your connection and try again.");
            } finally {
                showLoader(false);
            }
        }

        function _renderUserCardAuditors(dealerId, auditors) {
            const titleEl = document.getElementById('user-auditors-title-' + dealerId);
            const listEl = document.getElementById('user-auditors-list-' + dealerId);
            if (titleEl) {
                const reqCount = auditors.filter(a => a.editRequested === true && a.editApproved !== true).length;
                titleEl.innerHTML = `Auditor Profiles (${auditors.length})${reqCount > 0 ? ` <span style="background:rgba(245,158,11,0.18);color:#d97706;padding:1px 7px;border-radius:999px;font-size:0.7rem;">${reqCount} edit req</span>` : ''}`;
            }
            if (!listEl) return;
            if (auditors.length === 0) {
                listEl.innerHTML = '<div style="font-size:0.76rem;color:var(--text-muted);padding:6px 0;">No auditor profiles registered for this login ID.</div>';
                return;
            }
            listEl.innerHTML = auditors.map(a => {
                const editCount = Number(a.editCount || 0);
                const statusLabel = a.editApproved === true
                    ? '<span style="color:var(--success);font-weight:700;">Approved (1 Edit)</span>'
                    : (a.editRequested === true
                        ? '<span style="color:#d97706;font-weight:700;">Edit Requested</span>'
                        : (a.frozen === true ? '<span style="color:var(--danger);font-weight:700;">Locked</span>' : '<span style="color:var(--accent);font-weight:700;">Active</span>'));
                return `
                    <div style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-top:8px;font-size:0.75rem;line-height:1.5;">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px;">
                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                                <b style="font-size:0.84rem;">${escapeHtml(a.name)}</b>
                                <span style="display:inline-block;background:rgba(59,130,246,0.12);border:1px solid rgba(59,130,246,0.32);color:var(--accent);padding:1px 8px;border-radius:6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.71rem;font-weight:800;">${escapeHtml(a.auditorId)}</span>
                            </div>
                            <div>${statusLabel} &nbsp;|&nbsp; Edits: <b>${editCount}/3</b></div>
                        </div>
                        <div style="color:var(--text-muted);margin-top:3px;">
                            ${a.dealerCode ? `Dealer: ${escapeHtml(a.dealerCode)} &nbsp;|&nbsp; ` : ''}${a.designation ? `${escapeHtml(a.designation)} &nbsp;|&nbsp; ` : ''}${a.phone ? `${escapeHtml(a.phone)} &nbsp;|&nbsp; ` : ''}${a.email ? `${escapeHtml(a.email)}` : ''}
                            ${a.dob ? ` &nbsp;|&nbsp; DOB: ${escapeHtml(a.dob)}` : ''}${a.maritalStatus ? ` &nbsp;|&nbsp; ${escapeHtml(a.maritalStatus)}` : ''}
                        </div>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:7px;">
                            ${a.editRequested === true && a.editApproved !== true ? `
                                <button class="btn primary" style="width:auto;margin:0;padding:4px 10px;font-size:0.72rem;" onclick="approveAuditorEdit('${escapeAttr(dealerId)}', '${escapeAttr(a.auditorId)}')">Approve 1 Edit</button>
                                <button class="btn danger" style="width:auto;margin:0;padding:4px 10px;font-size:0.72rem;" onclick="rejectAuditorEdit('${escapeAttr(dealerId)}', '${escapeAttr(a.auditorId)}')">Reject</button>
                            ` : (a.frozen === true && a.editApproved !== true ? `
                                <button class="btn" style="width:auto;margin:0;padding:4px 10px;font-size:0.72rem;" onclick="approveAuditorEdit('${escapeAttr(dealerId)}', '${escapeAttr(a.auditorId)}')">Grant 1 Edit</button>
                            ` : '')}
                            <button class="btn danger" style="width:auto;margin:0;padding:4px 10px;font-size:0.72rem;" onclick="deleteAdminAuditorProfile('${escapeAttr(dealerId)}', '${escapeAttr(a.auditorId)}')">Delete</button>
                        </div>
                    </div>
                `;
            }).join('');
        }

        async function loadAdminAuditorEditRequests(forceRefresh = false) {
            const container = document.getElementById('auditor-edit-requests-container');
            if (!container || !window._fbIsMaster || !window._fbDb) return;
            const cached = window._adminAudReqCache;
            if (!forceRefresh && cached && (Date.now() - cached.atMs) < 60000) {
                container.innerHTML = cached.html;
                return;
            }
            window._adminUserAuditorsCache = window._adminUserAuditorsCache || {};
            container.innerHTML = '<div style="text-align:center; padding: 14px; color: var(--text-muted); font-size:0.82rem;">Checking pending auditor edit requests...</div>';
            try {
                const usersSnap = await window._fbGetDocs(window._fbCollection(window._fbDb, 'users'));
                const pending = [];
                const nowMs = Date.now();
                for (const uDoc of usersSnap.docs) {
                    const dealerId = uDoc.id;
                    try {
                        const audSnap = await window._fbGetDocs(window._fbCollection(window._fbDb, 'users', dealerId, 'auditors'));
                        const auditors = [];
                        audSnap.forEach(aDoc => {
                            const a = aDoc.data();
                            if (a && a.auditorId) {
                                auditors.push(a);
                                if (a.editRequested === true) pending.push({ ...a, dealerID: a.dealerID || dealerId });
                            }
                        });
                        auditors.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
                        window._adminUserAuditorsCache[dealerId] = { atMs: nowMs, auditors };
                        const titleEl = document.getElementById('user-auditors-title-' + dealerId);
                        if (titleEl) {
                            const rc = auditors.filter(a => a.editRequested === true && a.editApproved !== true).length;
                            titleEl.innerHTML = `Auditor Profiles (${auditors.length})${rc > 0 ? ` <span style="background:rgba(245,158,11,0.18);color:#d97706;padding:1px 7px;border-radius:999px;font-size:0.7rem;">${rc} edit req</span>` : ''}`;
                        }
                    } catch (_) { /* ignore subcollection read errors */ }
                }
                if (pending.length === 0) {
                    const emptyHtml = '<div style="text-align:center; padding: 14px; color: var(--text-muted); font-size:0.82rem; background:var(--bg-base); border:1px solid var(--border); border-radius:10px;">No pending auditor edit requests.</div>';
                    container.innerHTML = emptyHtml;
                    window._adminAudReqCache = { atMs: Date.now(), html: emptyHtml };
                    return;
                }
                const listHtml = pending.map(req => `
                    <div style="background:rgba(245,158,11,0.08); border:1px solid rgba(245,158,11,0.35); border-radius:12px; padding:12px 14px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                        <div>
                            <div style="font-weight:800; font-size:0.88rem;">${escapeHtml(req.name)} <span style="color:var(--accent); font-size:0.78rem;">(${escapeHtml(req.auditorId)})</span></div>
                            <div style="font-size:0.76rem; color:var(--text-muted); margin-top:2px;">
                                Dealer: <b>${escapeHtml(req.dealerID)}</b>
                                ${req.editRequestReason ? ` &nbsp;|&nbsp; Reason: ${escapeHtml(req.editRequestReason)}` : ''}
                            </div>
                        </div>
                        <div style="display:flex; gap:8px;">
                            <button class="btn primary" style="width:auto; margin:0; padding:6px 12px; font-size:0.76rem;" onclick="approveAuditorEdit('${escapeAttr(req.dealerID)}', '${escapeAttr(req.auditorId)}')">Approve 1 Edit</button>
                            <button class="btn danger" style="width:auto; margin:0; padding:6px 12px; font-size:0.76rem;" onclick="rejectAuditorEdit('${escapeAttr(req.dealerID)}', '${escapeAttr(req.auditorId)}')">Reject</button>
                        </div>
                    </div>
                `).join('');
                container.innerHTML = listHtml;
                window._adminAudReqCache = { atMs: Date.now(), html: listHtml };
            } catch (err) {
                container.innerHTML = `<div style="color:var(--danger); font-size:0.8rem;">Unable to load requests right now. Please try again.</div>`;
            }
        }

        async function approveAuditorEdit(dealerId, auditorId) {
            if (!window._fbIsMaster) return showAppAlert("Only Master Admin can approve auditor edits.");
            showLoader(true);
            try {
                const docRef = window._fbDoc(window._fbDb, 'users', dealerId, 'auditors', auditorId);
                await window._fbUpdateDoc(docRef, {
                    editApproved: true,
                    frozen: false,
                    editRequested: false,
                    updatedAt: new Date().toISOString()
                });
                await loadAdminAuditorEditRequests(true);
                await loadUserCardAuditors(dealerId, false);
                showAppAlert(`Approved 1 edit for ${auditorId} (${dealerId}).`);
            } catch (err) {
                showAppAlert(getFriendlyFirebaseError(err, "Unable to approve edit request right now. Please try again."));
            } finally {
                showLoader(false);
            }
        }

        async function rejectAuditorEdit(dealerId, auditorId) {
            if (!window._fbIsMaster) return showAppAlert("Only Master Admin can reject auditor edits.");
            showLoader(true);
            try {
                const docRef = window._fbDoc(window._fbDb, 'users', dealerId, 'auditors', auditorId);
                await window._fbUpdateDoc(docRef, {
                    editApproved: false,
                    frozen: true,
                    editRequested: false,
                    editRequestReason: '',
                    editRequestedAt: '',
                    updatedAt: new Date().toISOString()
                });
                await loadAdminAuditorEditRequests(true);
                await loadUserCardAuditors(dealerId, false);
                showAppAlert(`Rejected edit request and kept ${auditorId} locked.`);
            } catch (err) {
                showAppAlert(getFriendlyFirebaseError(err, "Unable to reject edit request right now. Please try again."));
            } finally {
                showLoader(false);
            }
        }

        async function loadUserCardAuditors(dealerId, forceRefresh = false) {
            const listEl = document.getElementById('user-auditors-list-' + dealerId);
            if (!listEl || !window._fbDb || !window._fbGetDocs || !window._fbCollection) return;
            window._adminUserAuditorsCache = window._adminUserAuditorsCache || {};
            const cached = window._adminUserAuditorsCache[dealerId];
            if (!forceRefresh && cached && Array.isArray(cached.auditors) && (Date.now() - cached.atMs) < 60000) {
                _renderUserCardAuditors(dealerId, cached.auditors);
                return;
            }
            listEl.innerHTML = '<div style="font-size:0.76rem;color:var(--text-muted);padding:6px 0;">Loading auditor profiles...</div>';
            try {
                const snap = await window._fbGetDocs(window._fbCollection(window._fbDb, 'users', dealerId, 'auditors'));
                const auditors = [];
                snap.forEach(d => {
                    const a = d.data();
                    if (a && a.auditorId) auditors.push(a);
                });
                auditors.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
                window._adminUserAuditorsCache[dealerId] = { atMs: Date.now(), auditors };
                _renderUserCardAuditors(dealerId, auditors);
            } catch (err) {
                listEl.innerHTML = `<div style="font-size:0.75rem;color:var(--danger);">Unable to load auditor profiles right now. Please try again.</div>`;
            }
        }

        async function deleteAdminAuditorProfile(dealerId, auditorId) {
            if (!window._fbIsMaster || !window._fbDeleteDoc || !window._fbDoc) return;
            showAppConfirm(`Delete auditor profile ${auditorId} (${dealerId})?`, async () => {
                showLoader(true);
                try {
                    await window._fbDeleteDoc(window._fbDoc(window._fbDb, 'users', dealerId, 'auditors', auditorId));
                    await loadAdminAuditorEditRequests(true);
                    await loadUserCardAuditors(dealerId, false);
                    showAppAlert(`Deleted auditor profile ${auditorId}.`);
                } catch (err) {
                    showAppAlert(getFriendlyFirebaseError(err, "Unable to delete auditor profile right now. Please try again."));
                } finally {
                    showLoader(false);
                }
            });
        }

        let _userMgmtUnsubscribe = null; // holds realtime listener cleanup

        async function openUserManagement() {
            // Unsubscribe previous listener if any
            if (_userMgmtUnsubscribe) { _userMgmtUnsubscribe(); _userMgmtUnsubscribe = null; }

            showScreen('screen-users');
            loadAdminAuditorEditRequests();

            // Update bypass status
            // updateLoginBypassStatus(); (Bypass feature removed)

            const container = document.getElementById('users-list-container');
            container.innerHTML = '<div style="text-align:center; padding: 20px; color: var(--text-muted);">Fetching users...</div>';

            const q = window._fbQuery(window._fbCollection(window._fbDb, 'users'));

            _userMgmtUnsubscribe = window._fbOnSnapshot(q, (snap) => {
                showLoader(false);
                if (snap.empty) {
                    container.innerHTML = '<div style="text-align:center; padding: 20px; color: var(--text-muted);">No managed users found.</div>';
                    return;
                }

                container.innerHTML = '';
                snap.forEach(doc => {
                    const u = doc.data();
                    const uid = doc.id;
                    const isBlocked = u.status === 'blocked';
                    const hasTotp = !!u.totpSecret;

                    const card = document.createElement('div');
                    card.className = `user-card ${isBlocked ? 'blocked' : 'active-user'}`;

                    const userPerms = Array.isArray(u.permissions) ? u.permissions : Object.values(u.permissions || {});
                    const allScreens = [
                        { id: 'screen-new-audit', label: 'New Audit' },
                        { id: 'screen-archive', label: 'Drafts & Archives' },
                        { id: 'screen-dashboard', label: 'Insights' },
                        { id: 'screen-mrs-assigner', label: 'Warranty Payments' },
                        { id: 'screen-ndms-claims', label: 'NDMS Claims' },
                        { id: 'screen-ndms-portal', label: 'NDMS Portal' },
                        { id: 'screen-sublet-claims', label: 'Sublet Claims' },
                    { id: 'screen-audit-rules', label: 'Audit Filter Rules' },
                        { id: 'screen-batch-decoder', label: 'Batch Decoder' },
                        { id: 'screen-freight-claims', label: 'Freight Claims' },
                        { id: 'screen-reports', label: 'Reports Export' },
                        { id: 'screen-backup', label: 'Backup & Restore' },
                        { id: 'screen-settings', label: 'Custom Codes' },
                        { id: 'screen-photo-storage', label: 'Media & Quota' },
                        { id: 'screen-faq', label: "FAQ's" },
                        { id: 'screen-security', label: 'Security Settings' },
                        { id: 'screen-users', label: 'User Management' },
                    ];
                    // Check if this is a master-level user (has all 8 permissions)
                    const effectivePerms = (u.role === 'master' || userPerms.includes('screen-users'))
                        ? allScreens.map(s => s.id)
                        : userPerms;
                    const permCheckboxes = allScreens.map(s => `
                        <label style="display:flex;align-items:center;gap:8px;padding:6px 0;cursor:pointer;font-size:0.82rem;color:var(--text-main);">
                            <input type="checkbox" value="${s.id}" ${effectivePerms.includes(s.id) ? 'checked' : ''}
                                style="width:16px;height:16px;accent-color:var(--primary);cursor:pointer;">
                            ${s.label}
                        </label>
                    `).join('');

                    card.innerHTML = `
                        <div class="user-card-header">
                            <div style="display:flex; align-items:center;">
                                <div class="user-avatar">${u.dealerID ? escapeHtml(u.dealerID.charAt(0)) : '?'}</div>
                                <div class="user-info">
                                    <div class="user-name">${escapeHtml(u.dealerID || 'Unknown User')}</div>
                                    <div class="user-email">${escapeHtml(u.email || '')}</div>
                                </div>
                            </div>
                            <span class="user-status-badge ${isBlocked ? 'badge-blocked' : 'badge-active'}">${isBlocked ? 'Blocked' : 'Active'}</span>
                        </div>
                        ${u.pendingPasswordReset ? `
                        <div style="background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.3);border-radius:8px;padding:9px 12px;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                            <div style="font-size:0.78rem;color:#f59e0b;font-weight:700;display:flex;align-items:center;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle;margin-right:5px;flex-shrink:0;"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>Password Reset Requested</div>
                            <div style="display:flex;align-items:center;gap:6px;">
                                <button data-uid="${escapeAttr(uid)}" data-dealerid="${escapeAttr(u.dealerID || '')}" onclick="approvePasswordReset(this.dataset.uid, this.dataset.dealerid, this)"
                                    style="padding:5px 12px;border-radius:6px;border:none;background:#f59e0b;color:#000;font-size:0.75rem;font-weight:800;cursor:pointer;white-space:nowrap;flex-shrink:0;display:inline-flex;align-items:center;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle;margin-right:4px;flex-shrink:0;"><polyline points="20 6 9 17 4 12"/></svg>Approve
                                </button>
                                <button data-uid="${escapeAttr(uid)}" data-dealerid="${escapeAttr(u.dealerID || '')}" onclick="rejectPasswordReset(this.dataset.uid, this.dataset.dealerid, this)"
                                    style="padding:5px 10px;border-radius:6px;border:1px solid rgba(239,68,68,0.4);background:rgba(239,68,68,0.1);color:#ef4444;font-size:0.75rem;font-weight:700;cursor:pointer;white-space:nowrap;flex-shrink:0;">Reject
                                </button>
                            </div>
                        </div>` : ''}
                        <div style="font-size:0.75rem; color:var(--text-muted); margin-bottom:10px;">
                            <b>TOTP:</b> ${u.totpDisabled === true ? '<span style="color:var(--text-muted)">Disabled</span>' : (hasTotp ? '<span style="color:var(--success)">Configured</span>' : (u.pendingTotpSecret ? '<span style="color:var(--warning)">Pending Setup</span>' : '<span style="color:var(--danger)">Not Setup</span>'))}&nbsp;&nbsp;
                            <b>Last Login:</b> ${u.lastLogin ? new Date(u.lastLogin).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '<span style="color:var(--text-muted)">Never</span>'}
                        </div>

                        <!-- Permissions section -->
                        <div style="background:var(--bg-base);border-radius:10px;border:1px solid var(--border);overflow:hidden;margin-bottom:12px;">
                            <button onclick="this.nextElementSibling.style.display=this.nextElementSibling.style.display==='none'?'block':'none'; this.querySelector('.perm-arrow').style.transform=this.nextElementSibling.style.display==='none'?'rotate(0deg)':'rotate(180deg)';"
                                style="width:100%;display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:transparent;border:none;cursor:pointer;font-size:0.82rem;font-weight:700;color:var(--text-main);">
                                <span style="display:flex;align-items:center;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle;margin-right:4px;flex-shrink:0;"><circle cx="7.5" cy="15.5" r="5.5"/><path d="M21 2l-9.6 9.6"/><path d="M15.5 7.5l3 3L22 7l-3-3"/></svg>Screen Permissions (${effectivePerms.length} / ${allScreens.length})</span>
                                <svg class="perm-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="transition:transform 0.2s ease;flex-shrink:0;"><polyline points="6 9 12 15 18 9"/></svg>
                            </button>
                            <div style="display:none;padding:4px 14px 12px;border-top:1px solid var(--border);">
                                <div style="display:grid;grid-template-columns:1fr 1fr;gap:0 12px;">
                                    ${permCheckboxes}
                                </div>
                                <button onclick="saveUserPermissions('${uid}', this.closest('.user-card'))"
                                    style="margin-top:12px;width:100%;padding:9px;border-radius:8px;border:none;background:var(--primary);color:var(--primary-text);font-size:0.82rem;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:middle;margin-right:4px;flex-shrink:0;"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>Save Permissions
                                </button>
                            </div>
                        </div>

                        <!-- Auditor Profiles section (lazy-loaded on expand to avoid N+1 read storms on every snapshot) -->
                        <div style="background:var(--bg-base);border-radius:10px;border:1px solid var(--border);overflow:hidden;margin-bottom:12px;">
                            <button onclick="const p=this.nextElementSibling; const open=p.style.display==='none'; p.style.display=open?'block':'none'; this.querySelector('.aud-arrow').style.transform=open?'rotate(180deg)':'rotate(0deg)'; if(open) loadUserCardAuditors(this.dataset.uid);"
                                data-uid="${escapeAttr(uid)}"
                                style="width:100%;display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:transparent;border:none;cursor:pointer;font-size:0.82rem;font-weight:700;color:var(--text-main);">
                                <span id="user-auditors-title-${escapeAttr(uid)}" style="display:flex;align-items:center;gap:6px;">${(() => {
                                    const c = window._adminUserAuditorsCache && window._adminUserAuditorsCache[uid];
                                    if (c && Array.isArray(c.auditors)) {
                                        const rc = c.auditors.filter(a => a.editRequested === true && a.editApproved !== true).length;
                                        return `Auditor Profiles (${c.auditors.length})${rc > 0 ? ` <span style="background:rgba(245,158,11,0.18);color:#d97706;padding:1px 7px;border-radius:999px;font-size:0.7rem;">${rc} edit req</span>` : ''}`;
                                    }
                                    return 'Auditor Profiles';
                                })()}</span>
                                <svg class="aud-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="transition:transform 0.2s ease;flex-shrink:0;"><polyline points="6 9 12 15 18 9"/></svg>
                            </button>
                            <div id="user-auditors-list-${escapeAttr(uid)}" style="display:none;padding:8px 14px 12px;border-top:1px solid var(--border);">
                                <div style="font-size:0.76rem;color:var(--text-muted);">Tap to load auditor profiles...</div>
                            </div>
                        </div>

                        <div class="user-actions" style="display:flex !important; flex-wrap:wrap; gap:8px; margin-top:12px; border-top: 1px dashed var(--border); padding-top: 12px; visibility:visible !important; opacity:1 !important;">
                            <button class="btn" style="flex:1; min-width:80px; padding:6px 12px; font-size:0.75rem;" data-uid="${escapeAttr(uid)}" data-dealerid="${escapeAttr(u.dealerID || '')}" onclick="resetUserTOTP(this.dataset.uid, this.dataset.dealerid)">Reset TOTP</button>
                            <button class="btn" style="flex:1; min-width:80px; padding:6px 12px; font-size:0.75rem; color:#f59e0b; border-color:#f59e0b;" data-uid="${escapeAttr(uid)}" data-dealerid="${escapeAttr(u.dealerID || '')}" data-disabled="${u.totpDisabled === true ? '1' : '0'}" onclick="toggleUser2FA(this.dataset.uid, this.dataset.dealerid, this.dataset.disabled==='1')">${u.totpDisabled === true ? 'Enable 2FA' : 'Disable 2FA'}</button>
                            <button class="btn" style="flex:1; min-width:80px; padding:6px 12px; font-size:0.75rem; color:var(--accent);border-color:var(--accent);"
                                data-uid="${escapeAttr(uid)}" data-dealerid="${escapeAttr(u.dealerID || '')}"
                                onclick="openAdminChangePwd(this.dataset.uid, this.dataset.dealerid)">Change Password</button>
                            ${isBlocked
                            ? `<button class="btn" style="flex:1; min-width:80px; padding:6px 12px; font-size:0.75rem; color:var(--success); border-color:var(--success);" data-uid="${escapeAttr(uid)}" onclick="toggleUserBlock(this.dataset.uid, false)">Unblock</button>`
                            : `<button class="btn danger" style="flex:1; min-width:80px; padding:6px 12px; font-size:0.75rem;" data-uid="${escapeAttr(uid)}" onclick="toggleUserBlock(this.dataset.uid, true)">Block</button>`
                        }
                            <button class="btn danger"
                                style="flex:1; min-width:80px; padding:6px 12px; font-size:0.75rem;"
                                data-uid="${escapeAttr(uid)}" data-dealerid="${escapeAttr(u.dealerID || '')}"
                                onclick="deleteUserAccount(this.dataset.uid, this.dataset.dealerid)">Delete</button>
                        </div>
                    `;
                    container.appendChild(card);
                });
            }, (err) => {
                showLoader(false);
                showAppAlert(getFriendlyFirebaseError(err, "Unable to load users. Please check your connection and try again."));
            });
        }

        const PASSWORD_RESET_ENDPOINT = 'https://warranty-auditor.vercel.app/api/password-reset';

        async function _callPasswordResetApi(payload) {
            const user = window._fbAuth && window._fbAuth.currentUser;
            if (!user) throw new Error('Not logged in.');
            const idToken = await user.getIdToken();
            const res = await fetch(PASSWORD_RESET_ENDPOINT, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + idToken
                },
                body: JSON.stringify(payload)
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Request failed.');
            return data;
        }

        async function approvePasswordReset(uid, dealerID, btn) {
            const targetId = String(dealerID || uid || '').trim().toUpperCase();
            if (!targetId) return showAppAlert('User ID not found.');
            showLoader(true);
            try {
                const data = await _callPasswordResetApi({
                    action: 'approve',
                    dealerID: targetId
                });
                showLoader(false);
                showToast(data.message || `Password updated for ${targetId}. They can now login with their new password.`, 'success', 4000);
                setTimeout(openUserManagement, 400);
            } catch (e) {
                showLoader(false);
                showAppAlert(e && e.message ? e.message : 'Could not approve the password reset. Please try again.');
            }
        }

        async function rejectPasswordReset(uid, dealerID, btn) {
            const targetId = String(dealerID || uid || '').trim().toUpperCase();
            if (!targetId) return showAppAlert('User ID not found.');
            showLoader(true);
            try {
                const data = await _callPasswordResetApi({
                    action: 'reject',
                    dealerID: targetId
                });
                showLoader(false);
                showToast(data.message || `Password reset rejected for ${targetId}.`, 'info', 3500);
                setTimeout(openUserManagement, 400);
            } catch (e) {
                showLoader(false);
                showAppAlert(e && e.message ? e.message : 'Could not reject the password reset. Please try again.');
            }
        }

        let _adminPwdUid = null, _adminPwdDealerID = null;

        function openAdminChangePwd(uid, dealerID) {
            if (!uid) return showAppAlert('Cannot determine user ID. Please refresh and try again.');
            _adminPwdUid = uid; _adminPwdDealerID = dealerID;
            // Store uid in hidden field as a reliable fallback
            document.getElementById('admin-cpwd-uid').value = uid;
            document.getElementById('admin-cpwd-title').innerText = 'Set Password — ' + (dealerID || uid);
            document.getElementById('admin-cpwd-subtitle').innerText = 'Setting password for: ' + (dealerID || uid) + ' (' + uid + '). User will log in with this new password on their next login.';
            document.getElementById('admin-cpwd-new').value = '';
            document.getElementById('admin-cpwd-confirm').value = '';
            document.getElementById('admin-change-pwd-backdrop').style.display = 'block';
            document.getElementById('admin-change-pwd-sheet').style.display = 'block';
            setTimeout(() => document.getElementById('admin-cpwd-new').focus(), 100);
        }

        function closeAdminChangePwdSheet() {
            document.getElementById('admin-change-pwd-backdrop').style.display = 'none';
            document.getElementById('admin-change-pwd-sheet').style.display = 'none';
            document.getElementById('admin-cpwd-uid').value = '';
            _adminPwdUid = null; _adminPwdDealerID = null;
        }

        function submitAdminChangePwd() {
            // Always read uid from the hidden field — most reliable source
            const uid = (document.getElementById('admin-cpwd-uid').value || '').trim() || _adminPwdUid;
            const dealerID = _adminPwdDealerID || uid;
            const pwd = document.getElementById('admin-cpwd-new').value.trim();
            const conf = document.getElementById('admin-cpwd-confirm').value.trim();
            if (!uid) return showToast('Cannot detect user ID. Please close and reopen Change Password.', 'danger', 4000);
            if (!pwd) return showToast('Please enter a new password.', 'warning', 3000);
            if (pwd.length < 8) return showToast('Password must be at least 8 characters.', 'warning', 3000);
            if (!/[a-zA-Z]/.test(pwd)) return showToast('Password must contain at least one letter (A–Z).', 'warning', 3000);
            if (!/[0-9]/.test(pwd)) return showToast('Password must contain at least one number (0–9).', 'warning', 3000);
            const commonPasswords = ['password', 'password1', 'password123', '123456', '12345678', '1234567890', 'qwerty', 'abc123', 'letmein', 'welcome', 'admin', 'admin123', 'iloveyou', 'sunshine', 'monkey', 'shadow', 'master', 'dragon', 'passw0rd', '111111', '000000'];
            if (commonPasswords.includes(pwd.toLowerCase())) return showToast('This password is too common. Choose a more unique password.', 'warning', 4000);
            if (pwd !== conf) return showToast('Passwords do not match.', 'warning', 3000);
            closeAdminChangePwdSheet();
            _adminSetUserPassword(uid, dealerID, pwd);
        }

        async function _adminSetUserPassword(uid, dealerID, newPwd) {
            const targetId = String(dealerID || uid || '').trim().toUpperCase();
            if (!targetId || !newPwd) return showAppAlert('Missing user ID or password. Cannot proceed.');
            showLoader(true);
            try {
                const data = await _callPasswordResetApi({
                    action: 'admin-set',
                    dealerID: targetId,
                    newPassword: newPwd
                });
                showLoader(false);
                showToast(data.message || ('Password updated immediately for ' + targetId + '.'), 'success', 4000);
            } catch (e) {
                showLoader(false);
                showAppAlert(e && e.message ? e.message : 'Could not update the password. Please try again.');
            }
        }

        async function saveUserPermissions(uid, cardEl) {
            const checked = Array.from(cardEl.querySelectorAll('input[type="checkbox"]:checked')).map(cb => cb.value);
            if (checked.length === 0) return showAppAlert("User must have at least 1 permission.");
            showLoader(true);
            try {
                const docRef = window._fbDoc(window._fbDb, 'users', uid);
                await window._fbUpdateDoc(docRef, { permissions: checked });
                showLoader(false);
                showToast('Permissions saved for ' + uid, 'success', 3000);
            } catch (e) {
                showLoader(false);
                showAppAlert(getFriendlyFirebaseError(e, "Could not save permissions. Please try again."));
            }
        }

        async function createNewUser() {
            const dealerID = document.getElementById('new-user-id').value.trim().toUpperCase();
            const password = document.getElementById('new-user-pwd').value.trim();
            const permBoxes = document.querySelectorAll('#new-user-perms input:checked');
            const permissions = Array.from(permBoxes).map(cb => cb.value);

            if (!dealerID || !password) return showAppAlert("Please enter both User ID and Password.");
            if (password.length < 8) return showAppAlert("Password must be at least 8 characters.");
            if (!/[a-zA-Z]/.test(password)) return showAppAlert("Password must contain at least one letter (A–Z).");
            if (!/[0-9]/.test(password)) return showAppAlert("Password must contain at least one number (0–9).");
            const _commonPwds = ['password', 'password1', 'password123', '123456', '12345678', '1234567890', 'qwerty', 'abc123', 'letmein', 'welcome', 'admin', 'admin123', 'iloveyou', 'sunshine', 'monkey', 'shadow', 'master', 'dragon', 'passw0rd', '111111', '000000'];
            if (_commonPwds.includes(password.toLowerCase())) return showAppAlert("This password is too common. Please choose a more unique password.");

            showLoader(true);
            try {
                const email = `${dealerID.toLowerCase()}@warrantyauditor.app`;

                // 1. Dynamically import required Firebase modules
                const { initializeApp, deleteApp } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js");
                const { getAuth, createUserWithEmailAndPassword } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js");

                // 2. Create a temporary Firebase app to avoid logging out the Master ID
                const tempAppName = "TempApp_" + Date.now();
                const tempConfig = {
                    apiKey: "AIzaSyAJZDURUl_Xh2FWjoVwGLZ4yuhVdFUZMHc",
                    authDomain: "warranty-auditor.firebaseapp.com",
                    projectId: "warranty-auditor",
                    storageBucket: "warranty-auditor.firebasestorage.app",
                    messagingSenderId: "972734980479",
                    appId: "1:972734980479:web:21cfbcf8a1d195f3fffa4a"
                };
                const tempApp = initializeApp(tempConfig, tempAppName);
                const tempAuth = getAuth(tempApp);

                // 3. Create the actual login credentials in Firebase Auth
                await createUserWithEmailAndPassword(tempAuth, email, password);

                // 4. Delete the temporary connection immediately
                await deleteApp(tempApp);

                // 5. Save the user permissions to Firestore database
                const docRef = window._fbDoc(window._fbDb, 'users', dealerID);
                await window._fbSetDoc(docRef, {
                    dealerID,
                    email,
                    permissions,
                    status: 'active',
                    createdAt: new Date().toISOString()
                });

                showLoader(false);
                showAppAlert(`Success! User ${dealerID} created.\nThey can now log in immediately with the password you set.`);
                document.getElementById('new-user-id').value = '';
                document.getElementById('new-user-pwd').value = '';
                openUserManagement();
            } catch (e) {
                showLoader(false);
                showAppAlert(getFriendlyFirebaseError(e, "Could not create the user account. Please try again."));
            }
        }

        async function resetUserTOTP(uid, dealerID) {
            showAppConfirm(`Reset TOTP for ${dealerID}?\n\nThey will be prompted to setup a new Authenticator app on their next login.`, async () => {
                showLoader(true);
                try {
                    const docRef = window._fbDoc(window._fbDb, 'users', uid);
                    await window._fbUpdateDoc(docRef, {
                        totpSecret: window._fbDeleteField(),
                        pendingTotpSecret: window._fbDeleteField()
                    });
                    showLoader(false);
                    showAppAlert("TOTP Reset successful.");
                    openUserManagement();
                } catch (e) {
                    showLoader(false);
                    showAppAlert(getFriendlyFirebaseError(e, "Could not reset 2FA. Please try again."));
                }
            });
        }

        async function toggleUser2FA(uid, dealerID, currentlyDisabled) {
            const action = currentlyDisabled ? 'Enable' : 'Disable';
            showAppConfirm(`${action} 2FA for ${dealerID}?\n\n${currentlyDisabled ? 'User will be required to verify TOTP on next login.' : '2FA will be skipped for this user and their current verification will be cleared.'}`, async () => {
                showLoader(true);
                try {
                    const docRef = window._fbDoc(window._fbDb, 'users', uid);
                    const updateData = { totpDisabled: !currentlyDisabled };
                    // If disabling, also clear verified status for safety
                    if (!currentlyDisabled) updateData.totpVerifiedAt = window._fbDeleteField();

                    await window._fbUpdateDoc(docRef, updateData);
                    showLoader(false);
                    showToast(`2FA ${currentlyDisabled ? 'enabled (enforced)' : 'disabled (skipped)'} for ${dealerID}.`, 'success', 4000);
                    openUserManagement();
                } catch (e) {
                    showLoader(false);
                    showAppAlert(getFriendlyFirebaseError(e, `Could not ${action.toLowerCase()} 2FA. Please try again.`));
                }
            });
        }


        async function toggleUserBlock(uid, isBlocked) {
            const action = isBlocked ? 'Block' : 'Unblock';
            showAppConfirm(`${action} user account?`, async () => {
                showLoader(true);
                try {
                    const docRef = window._fbDoc(window._fbDb, 'users', uid);
                    await window._fbUpdateDoc(docRef, { status: isBlocked ? 'blocked' : 'active' });
                    showLoader(false);
                    showAppAlert(`User successfully ${isBlocked ? 'blocked' : 'unblocked'}.`);
                    openUserManagement();
                } catch (e) {
                    showLoader(false);
                    showAppAlert(getFriendlyFirebaseError(e, `Could not ${action.toLowerCase()} the user account. Please try again.`));
                }
            });
        }

        async function deleteUserAccount(uid, dealerID) {
            showAppConfirm(`DANGER: Delete user account ${dealerID}?\n\nThis removes their records. Please also remove their login access from the server console if needed.`, async () => {
                showLoader(true);
                try {
                    const docRef = window._fbDoc(window._fbDb, 'users', uid);
                    await window._fbDeleteDoc(docRef);
                    showLoader(false);
                    showAppAlert("User metadata deleted.");
                    openUserManagement();
                } catch (e) {
                    showLoader(false);
                    showAppAlert(getFriendlyFirebaseError(e, "Could not delete the user account. Please try again."));
                }
            });
        }

        // ═════════════════════════════════════════════════════════════ââ€¢
        // LOGOUT & SESSION MANAGEMENT
        // ═════════════════════════════════════════════════════════════ââ€¢
