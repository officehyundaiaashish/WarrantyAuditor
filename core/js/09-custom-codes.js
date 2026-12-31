// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 9 — CUSTOM CODES / SETTINGS
        // ═══════════════════════════════════════════════════════ââ€¢
        function openSettingsScreen() {
            renderSettingsCodes();
            syncBulkMarkCleanUI();
            showScreen('screen-settings');
        }
        syncBulkMarkCleanUI();

        function renderSettingsCodes() {
            const tbody = document.getElementById('settings-codes-tbody');
            tbody.innerHTML = '';
            for (let key in DISCREPANCY_TYPES) {
                let isDefault = DEFAULT_DISCREPANCIES[key] ? true : false;
                const actions = isDefault
                    ? '<span class="badge">Default</span>'
                    : `<div style="display:flex;gap:4px;"><button class="btn" style="padding:4px 8px; margin:0; font-size:0.7rem;" onclick="editCustomCode('${key}')">Edit</button><button class="btn danger" style="padding:4px 8px; margin:0; font-size:0.7rem;" onclick="deleteCustomCode('${key}')">Del</button></div>`;
                tbody.innerHTML += `<tr>
                <td style="font-weight:700;">${key}</td>
                <td style="white-space:normal;">${DISCREPANCY_TYPES[key].replace(/ \[CLN\]$/, '')}</td>
                <td>${actions}</td>
            </tr>`;
            }
            updateModalDropdown();
        }

        function editCustomCode(key) {
            const currentDesc = DISCREPANCY_TYPES[key].replace(/ \[CLN\]$/, '');
            const isCln = DISCREPANCY_TYPES[key].endsWith('[CLN]');
            document.getElementById('new-code-id').value = key;
            document.getElementById('new-code-desc').value = currentDesc;
            setCustomSelectValue('wrap-new-code-type', isCln ? 'clean' : 'unclear');
            // Change Add button to Update for this edit session
            const addBtn = document.querySelector('#screen-settings .btn.primary[onclick="addCustomCode()"]');
            if (addBtn) {
                addBtn.innerText = `Update Code ${key}`;
                addBtn.onclick = () => {
                    delete DISCREPANCY_TYPES[key];
                    localStorage.setItem('auditor_custom_codes', JSON.stringify(DISCREPANCY_TYPES));
                    addCustomCode();
                    addBtn.innerText = '+ Add Code';
                    addBtn.onclick = addCustomCode;
                };
            }
            document.getElementById('new-code-id').scrollIntoView({ behavior: 'smooth', block: 'center' });
        }

        function addCustomCode() {
            const id = document.getElementById('new-code-id').value.trim();
            let desc = document.getElementById('new-code-desc').value.trim();
            const codeType = document.getElementById('new-code-type').value; // Dropdown ki value yahan read hogi

            if (!id || !desc) return showAppAlert("Enter both Code and Description.");
            if (DISCREPANCY_TYPES[id]) return showAppAlert("This Code already exists!");

            // Agar clean select kiya hai, toh description mein invisibly [CLN] add kar do
            if (codeType === 'clean') {
                desc = desc + " [CLN]";
            }

            DISCREPANCY_TYPES[id] = desc;
            localStorage.setItem('auditor_custom_codes', JSON.stringify(DISCREPANCY_TYPES));
            if (window.CloudSyncModule && typeof window.CloudSyncModule.queueLedgerSync === 'function') {
                window.CloudSyncModule.queueLedgerSync('custom_codes');
            }
            document.getElementById('new-code-id').value = '';
            document.getElementById('new-code-desc').value = '';

            // Dropdown ko wapas default (unclear) par set karne ke liye
            setCustomSelectValue('wrap-new-code-type', 'unclear');

            renderSettingsCodes();
            showAppAlert("Custom code saved.");
        }

        async function deleteCustomCode(key) {
            // Check how many saved audit claims use this code's text
            const codeText = DISCREPANCY_TYPES[key];
            let usedIn = 0;
            try {
                const ramAudits = (window._sessionRamCache && window._sessionRamCache.audits) ? window._sessionRamCache.audits : {};
                const allKeys = new Set([...Object.keys(ramAudits), ...(await localforage.keys())]);
                for (const k of allKeys) {
                    if (!k.startsWith('audit_')) continue;
                    const session = ramAudits[k] || await localforage.getItem(k);
                    if (!session || !session.audit_data) continue;
                    for (const claimNo in session.audit_data) {
                        const entry = session.audit_data[claimNo];
                        if (entry && entry.findings && entry.findings[0] && entry.findings[0].includes(codeText)) {
                            usedIn++;
                        }
                    }
                }
            } catch (e) { }

            const doDelete = () => {
                verifyPasswordFlow(() => {
                    delete DISCREPANCY_TYPES[key];
                    localStorage.setItem('auditor_custom_codes', JSON.stringify(DISCREPANCY_TYPES));
                    if (window.CloudSyncModule && typeof window.CloudSyncModule.queueLedgerSync === 'function') {
                        window.CloudSyncModule.queueLedgerSync('custom_codes');
                    }
                    renderSettingsCodes();
                    showAppAlert('Custom code deleted. Existing claim finding texts are preserved in saved audits.');
                });
            };

            if (usedIn > 0) {
                showAppConfirm(
                    `Code "${key}" is in use across ${usedIn} claim(s).\n\nExisting findings are preserved, but re-saving those claims will reset them to Clean.\n\nProceed?`,
                    doDelete
                );
            } else {
                showAppConfirm(`Delete custom code "${key}: ${codeText}"?`, doDelete);
            }
        }

        function updateModalDropdown() {
            const wrap = document.getElementById('wrap-modal-disc');
            if (!wrap) return;
            const optsContainer = wrap.querySelector('.custom-options');
            if (!optsContainer) return;

            // Icon mapping for rich aesthetics
            const getIcon = (val, text) => {
                const sText = String(text || '').toLowerCase();
                const isClean = sText.includes('none found') || sText.includes('[cln]');
                if (isClean) return `<svg viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
                if (val === '1' || sText.includes('suspense')) return `<svg viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;
                if (val === '3' || sText.includes('missing')) return `<svg viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="9" y1="9" x2="15" y2="15"></line><line x1="15" y1="9" x2="9" y2="15"></line></svg>`;
                if (val === '4' || sText.includes('mismatch')) return `<svg viewBox="0 0 24 24" fill="none" stroke="#6366f1" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2.1l4 4-4 4"></path><path d="M3 12.2v-2a4 4 0 0 1 4-4h14"></path><path d="M7 21.9l-4-4 4-4"></path><path d="M21 11.8v2a4 4 0 0 1-4 4H3"></path></svg>`;
                return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`;
            };

            optsContainer.innerHTML = '';
            for (let key in DISCREPANCY_TYPES) {
                let text = DISCREPANCY_TYPES[key];
                if (!text) continue;
                let displayText = text === "None Found" ? "Part is Clean (None Found)" : text;
                const iconHtml = `<span class="custom-option-icon">${getIcon(key, text)}</span>`;
                optsContainer.innerHTML += `<div class="custom-option" data-value="${key}">${iconHtml} <span class="opt-text">${displayText}</span></div>`;
            }
        }

        // Auto-load custom codes into dropdown on start
        setTimeout(updateModalDropdown, 300);

        // ═════════════════════════════════════════════════ââ€¢
        // GITHUB GIST CLOUD SYNC MODULE (AES-GCM ENCRYPTED)
        // ═════════════════════════════════════════════════ââ€¢
