// --- BATCH CODE DECODER GLUE ---
        function getBatchDecoder() {
            const frame = document.getElementById('prdcal-iframe');
            return frame ? frame.contentWindow.BatchDecoder : null;
        }

        function handleBatchCodeChange() {
            const decoder = getBatchDecoder();
            if (!decoder) return;

            const codeInput = document.getElementById('modal-batch-code');
            if (!codeInput) return;
            const code = codeInput.value.trim().toUpperCase();
            const baseYear = parseInt(document.getElementById('modal-batch-category').value);
            const resMsg = document.getElementById('modal-batch-val-msg');
            const decodedInput = document.getElementById('modal-prod-date-decoded');
            const claimDateInput = document.getElementById('modal-claim-table-date');

            if (code.length < 3) {
                decodedInput.value = '';
                resMsg.style.display = 'none';
                return;
            }

            const decoded = decoder.decode(code, baseYear);
            if (decoded.error) {
                decodedInput.value = 'Invalid';
                resMsg.style.display = 'block';
                resMsg.className = 'result invalid';
                resMsg.innerText = "Error: " + decoded.error;
                resMsg.style.background = 'rgba(239, 68, 68, 0.1)';
                resMsg.style.color = 'var(--danger)';
                resMsg.style.border = '1px solid var(--danger)';
            } else {
                const ds = decoded.date.toLocaleDateString('en-GB').replace(/\//g, '-');
                decodedInput.value = ds;

                // Validate if claim date is present
                if (claimDateInput.value) {
                    const claimDate = new Date(claimDateInput.value);
                    const validation = decoder.validate(decoded.date, claimDate);

                    resMsg.style.display = 'block';
                    resMsg.innerText = (validation.status === 'valid' ? '' : 'Error: ') + validation.message;
                    if (validation.status === 'valid') {
                        resMsg.style.background = 'rgba(16, 185, 129, 0.1)';
                        resMsg.style.color = 'var(--success)';
                        resMsg.style.border = '1px solid var(--success)';
                    } else {
                        resMsg.style.background = 'rgba(239, 68, 68, 0.1)';
                        resMsg.style.color = 'var(--danger)';
                        resMsg.style.border = '1px solid var(--danger)';
                    }
                } else {
                    resMsg.style.display = 'none';
                }
            }
        }

        // Initialize event listeners for batch section
        document.addEventListener('DOMContentLoaded', () => {
            const codeInput = document.getElementById('modal-batch-code');
            const catSelect = document.getElementById('modal-batch-category');
            const claimDateInput = document.getElementById('modal-claim-table-date');

            if (codeInput) codeInput.addEventListener('input', handleBatchCodeChange);
            if (catSelect) catSelect.addEventListener('change', handleBatchCodeChange);
            if (claimDateInput) claimDateInput.addEventListener('change', handleBatchCodeChange);
        });
