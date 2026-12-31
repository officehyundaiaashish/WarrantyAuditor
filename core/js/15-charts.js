// ═══════════════════════════════════════════════════════ââ€¢
        // JS § 15 — CHART (DASHBOARD)
        // ═══════════════════════════════════════════════════════ââ€¢
        function toggleDashChart() {
            const container = document.getElementById('dash-chart-container');
            const label = document.getElementById('chart-toggle-label');
            if (container.style.display === 'none' || container.style.display === '') {
                container.style.display = 'block';
                if (label) label.textContent = 'Hide Chart';
                setTimeout(() => { syncChartLegend(); renderDashChart(); }, 50);
            } else {
                container.style.display = 'none';
                if (label) label.textContent = 'Show Chart';
            }
        }

        function syncChartLegend() {
            const cln = parseInt(document.getElementById('dash-clean')?.innerText) || 0;
            const unc = parseInt(document.getElementById('dash-unclear')?.innerText) || 0;
            const pen = parseInt(document.getElementById('dash-pending')?.innerText) || 0;
            const total = cln + unc + pen;
            const pctNum = (n) => total > 0 ? Math.round(n / total * 100) : 0;
            const pct = (n) => pctNum(n) + '%';
            const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
            set('chart-leg-clean', cln);
            set('chart-leg-unclear', unc);
            set('chart-leg-pending', pen);
            set('chart-leg-clean-pct', pct(cln));
            set('chart-leg-unclear-pct', pct(unc));
            set('chart-leg-pending-pct', pct(pen));
            set('chart-leg-total-badge', total + ' Claims');
            const bar = (id, p) => { const el = document.getElementById(id); if (el) el.style.width = p + '%'; };
            bar('chart-bar-clean', pctNum(cln));
            bar('chart-bar-unclear', pctNum(unc));
            bar('chart-bar-pending', pctNum(pen));
        }

        function renderDashChart() {
            const ctx = document.getElementById('auditChart');
            if (!ctx) return;
            if (dashChartInstance) dashChartInstance.destroy();

            const cln = parseInt(document.getElementById('dash-clean').innerText) || 0;
            const unc = parseInt(document.getElementById('dash-unclear').innerText) || 0;
            const pen = parseInt(document.getElementById('dash-pending').innerText) || 0;
            const total = cln + unc + pen;
            const allZero = total === 0;

            const cs = getComputedStyle(document.body);
            const textMain = cs.getPropertyValue('--text-main').trim() || '#0f172a';
            const textMuted = cs.getPropertyValue('--text-muted').trim() || '#94a3b8';
            const bgSurface = cs.getPropertyValue('--surface').trim() || '#ffffff';
            const borderCol = cs.getPropertyValue('--border').trim() || '#e2e8f0';

            dashChartInstance = new Chart(ctx.getContext('2d'), {
                type: 'doughnut',
                data: {
                    datasets: [{
                        data: allZero ? [1, 0, 0] : [cln, unc, pen],
                        backgroundColor: allZero
                            ? [borderCol, 'transparent', 'transparent']
                            : ['#10b981', '#f59e0b', '#94a3b8'],
                        borderColor: bgSurface,
                        borderWidth: allZero ? 0 : 2,
                        borderRadius: allZero ? 0 : 6,
                        hoverOffset: allZero ? 0 : 7,
                        hoverBorderWidth: 2,
                        spacing: allZero ? 0 : 3
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    layout: { padding: 10 },
                    cutout: '74%',
                    animation: {
                        animateRotate: true,
                        animateScale: true,
                        duration: 750,
                        easing: 'easeOutQuart'
                    },
                    plugins: {
                        legend: { display: false },
                        tooltip: {
                            enabled: !allZero,
                            backgroundColor: bgSurface,
                            titleColor: textMain,
                            bodyColor: textMuted,
                            borderColor: borderCol,
                            borderWidth: 1,
                            padding: 12,
                            cornerRadius: 10,
                            displayColors: false,
                            callbacks: {
                                title: (items) => ['Clean', 'Unclear', 'Pending'][items[0].dataIndex] || '',
                                label: (item) => {
                                    const v = item.parsed;
                                    const p = total > 0 ? Math.round(v / total * 100) : 0;
                                    return `  ${v} claims  ·  ${p}%`;
                                }
                            }
                        }
                    }
                },
                plugins: [{
                    id: 'centreText',
                    afterDraw(chart) {
                        const { ctx: c, chartArea: { left, top, right, bottom } } = chart;
                        const cx = (left + right) / 2, cy = (top + bottom) / 2;
                        const r = Math.min(right - left, bottom - top);
                        c.save();
                        c.textAlign = 'center'; c.textBaseline = 'middle';
                        c.fillStyle = allZero ? textMuted : textMain;
                        c.font = `800 ${Math.round(r * 0.18)}px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`;
                        c.fillText(allZero ? '—' : total, cx, cy - Math.round(r * 0.065));
                        c.fillStyle = textMuted;
                        c.font = `500 ${Math.round(r * 0.07)}px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`;
                        c.fillText('Total', cx, cy + Math.round(r * 0.1));
                        c.restore();
                    }
                }]
            });
        }

        // Magic Trick: Filter change hone par chart apne aap update ho jayega!
        const originalApplyDashFilters = applyDashFilters;
        applyDashFilters = function () {
            originalApplyDashFilters();
            const chartEl = document.getElementById('dash-chart-container');
            if (chartEl && chartEl.style.display === 'block') {
                syncChartLegend();
                renderDashChart();
            }
        };

        // ═════════════════════════════════════════════════════════════ââ€¢
        // FIREBASE FIRESTORE CLOUD BACKUP & RESTORE
        // Replaces Google Drive — no token expiry, always logged in
        // ═════════════════════════════════════════════════════════════ââ€¢
