(function () {
            const pill = document.getElementById('session-ops-pill');
            const modal = document.getElementById('session-ops-modal');
            const closeBtn = document.getElementById('ops-close-btn');
            const resetBtn = document.getElementById('ops-reset-btn');
            const resetOverallBtn = document.getElementById('ops-reset-overall-btn');
            function esc(s) { return String(s || '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c])); }
            window._updateSessionOpsUI = function () {
                const st = window._fbSessionStats;
                if (!st) return;
                const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
                setTxt('ops-pill-r', st.reads);
                setTxt('ops-pill-w', st.writes);
                setTxt('ops-pill-d', st.deletes);
                if (modal && modal.style.display === 'flex') {
                    setTxt('ops-total-r', st.reads);
                    setTxt('ops-total-w', st.writes);
                    setTxt('ops-total-d', st.deletes);
                    setTxt('ops-started-at', 'Since ' + (st.startedAt || 'load') + ' (estimate)');
                    if (typeof window._getFbOverallStats === 'function') {
                        const ov = window._getFbOverallStats();
                        const lim = ov.limits || { reads: 50000, writes: 20000, deletes: 20000 };
                        const pctNum = (v, m) => m > 0 ? Math.min(100, (v / m) * 100) : 0;
                        const pctTxt = (v, m) => m > 0 ? `(${Math.min(999, (v / m) * 100).toFixed(1)}%)` : '';
                        const barColor = (p, base) => p >= 90 ? '#dc2626' : (p >= 70 ? '#d97706' : base);
                        const applyBar = (barId, pctId, val, max, base) => {
                            const p = pctNum(val, max);
                            const col = barColor(p, base);
                            const barEl = document.getElementById(barId);
                            if (barEl) { barEl.style.width = `${p.toFixed(1)}%`; barEl.style.background = col; }
                            const pEl = document.getElementById(pctId);
                            if (pEl) { pEl.textContent = pctTxt(val, max); pEl.style.color = col; }
                        };
                        const rVal = Number(ov.reads || 0), wVal = Number(ov.writes || 0), dVal = Number(ov.deletes || 0);
                        setTxt('ops-overall-id', ov.ownerId || '—');
                        setTxt('ops-overall-start', 'Tracking since ' + (ov.startedAt || '—'));
                        setTxt('ops-overall-r', rVal.toLocaleString());
                        setTxt('ops-overall-w', wVal.toLocaleString());
                        setTxt('ops-overall-d', dVal.toLocaleString());
                        applyBar('ops-overall-r-bar', 'ops-overall-r-pct', rVal, lim.reads, '#2563eb');
                        applyBar('ops-overall-w-bar', 'ops-overall-w-pct', wVal, lim.writes, '#16a34a');
                        applyBar('ops-overall-d-bar', 'ops-overall-d-pct', dVal, lim.deletes, '#dc2626');

                        // Compute exact next Firestore daily quota reset (08:00 UTC = 1:30 PM IST standard)
                        const now = new Date();
                        const nextReset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 8, 0, 0));
                        if (nextReset.getTime() <= now.getTime()) nextReset.setUTCDate(nextReset.getUTCDate() + 1);
                        const diffMs = Math.max(0, nextReset.getTime() - now.getTime());
                        const hrs = Math.floor(diffMs / 3600000);
                        const mins = Math.floor((diffMs % 3600000) / 60000);
                        const resetFmt = nextReset.toLocaleString('en-IN', {
                            timeZone: 'Asia/Kolkata',
                            day: '2-digit', month: 'short', year: 'numeric',
                            hour: 'numeric', minute: '2-digit', hour12: true
                        });
                        setTxt('ops-next-reset', `${resetFmt} IST · in ${hrs}h ${mins}m`);
                    }
                    const br = document.getElementById('ops-breakdown');
                    if (br) {
                        const bt = st.byType || {};
                        br.innerHTML = Object.keys(bt).map(k =>
                            `<div style="padding:4px 8px;border-radius:7px;background:var(--bg-base,#f8fafc);border:1px solid var(--border,#e2e8f0);display:flex;justify-content:space-between;gap:6px;"><span>${esc(k)}</span><b style="color:var(--text-main,#0f172a);">${bt[k]}</b></div>`
                        ).join('');
                    }
                    const ll = document.getElementById('ops-log-list');
                    if (ll) {
                        if (!st.log.length) {
                            ll.innerHTML = '<div style="color:var(--text-muted,#64748b);padding:8px 0;">No sync activity recorded yet in this session.</div>';
                        } else {
                            ll.innerHTML = st.log.map(item => {
                                const color = item.kind === 'reads' ? '#2563eb' : (item.kind === 'writes' ? '#16a34a' : '#dc2626');
                                return `<div style="display:flex;gap:8px;align-items:baseline;border-bottom:1px dashed var(--border,#e2e8f0);padding-bottom:3px;">
                                    <span style="color:var(--text-muted,#64748b);flex-shrink:0;">${esc(item.time)}</span>
                                    <span style="color:${color};font-weight:700;flex-shrink:0;">+${item.count} ${esc(item.type)}</span>
                                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.target)}</span>
                                </div>`;
                            }).join('');
                        }
                    }
                }
            };
            function closeOpsModal() {
                if (!modal || modal.style.display !== 'flex' || modal.classList.contains('is-closing')) return;
                modal.classList.add('is-closing');
                clearTimeout(modal._opsCloseTimer);
                modal._opsCloseTimer = setTimeout(() => {
                    modal._opsCloseTimer = null;
                    modal.classList.remove('is-closing');
                    modal.style.display = 'none';
                }, 155);
            }
            window.openSessionStatsDialog = function () {
                if (!modal) return;
                clearTimeout(modal._opsCloseTimer);
                modal.classList.remove('is-closing');
                modal.style.display = 'flex';
                window._updateSessionOpsUI();
            };
            if (pill) pill.addEventListener('click', window.openSessionStatsDialog);
            if (closeBtn) closeBtn.addEventListener('click', closeOpsModal);
            if (resetBtn) resetBtn.addEventListener('click', () => { if (window._resetFbSessionStats) window._resetFbSessionStats(); });
            if (resetOverallBtn) resetOverallBtn.addEventListener('click', () => { if (window._resetFbOverallStats) window._resetFbOverallStats(); });
            if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) closeOpsModal(); });
            window._updateSessionOpsUI();
        })();
