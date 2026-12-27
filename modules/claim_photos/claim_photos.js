/**
 * WarrantyAuditor — Claim Photos Module (Cloudinary Unsigned Upload)
 * Standalone UMD module mounted inside #audit-modal (Entry Maker).
 * Compresses photos client-side before upload to stay well within Cloudinary's free tier.
 */
(function (root, factory) {
    if (typeof define === 'function' && define.amd) {
        define([], factory);
    } else if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ClaimPhotosModule = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const DEFAULT_CONFIG = {
        cloudName: 'sbrb4ukw',
        uploadPreset: 'warranty-auditor',
        folder: 'warranty-auditor',
        deleteEndpoint: '', // Optional Cloudflare Worker URL (e.g. https://xxx.workers.dev/delete)
        maxDimension: 1280,
        jpegQuality: 0.68,
        maxPhotos: 10
    };

    let config = { ...DEFAULT_CONFIG };
    let currentClaimNo = '';
    let photos = []; // [{ url, publicId, name, bytes, uploadedAt }]
    let initialized = false;
    let isUploading = false;

    function injectStyles() {
        if (document.getElementById('claim-photos-styles')) return;
        const style = document.createElement('style');
        style.id = 'claim-photos-styles';
        style.textContent = `
        .cp-box {
            margin-top: 14px;
            padding: 14px;
            background: rgba(59, 130, 246, 0.04);
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 18px;
        }
        .cp-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            margin-bottom: 10px;
        }
        .cp-title {
            font-size: 0.78rem;
            font-weight: 700;
            color: var(--primary, #1a73e8);
            margin: 0;
            display: flex;
            align-items: center;
            gap: 6px;
        }
        .cp-count {
            font-size: 0.68rem;
            font-weight: 700;
            color: var(--text-muted, #64748b);
            background: var(--surface, #ffffff);
            border: 1px solid var(--border, #e2e8f0);
            padding: 2px 8px;
            border-radius: 9999px;
        }
        .cp-actions {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 8px;
        }
        .cp-actions.cp-pc-only {
            grid-template-columns: 1fr;
        }
        .cp-table-badge {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            margin-left: 6px;
            padding: 2px 8px;
            border-radius: 9999px;
            border: 1px solid color-mix(in srgb, var(--primary, #1a73e8) 38%, transparent);
            background: color-mix(in srgb, var(--primary, #1a73e8) 12%, transparent);
            color: var(--primary, #1a73e8);
            font-size: 0.7rem;
            font-weight: 700;
            line-height: 1.4;
            cursor: pointer;
            vertical-align: middle;
            white-space: nowrap;
        }
        .cp-table-badge:hover {
            background: color-mix(in srgb, var(--primary, #1a73e8) 22%, transparent);
        }
        .cp-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            min-height: 40px;
            padding: 8px 14px;
            font-size: 0.8rem;
            font-weight: 600;
            border-radius: 9999px !important;
            border: 1px solid var(--border, #cbd5e1);
            background: var(--surface, #ffffff);
            color: var(--text-main, #0f172a);
            cursor: pointer;
            transition: transform 0.12s ease, border-color 0.15s ease, background 0.15s ease;
        }
        .cp-btn:hover:not(:disabled) {
            border-color: var(--primary, #1a73e8);
            background: color-mix(in srgb, var(--primary, #1a73e8) 8%, var(--surface, #ffffff));
        }
        .cp-btn:active:not(:disabled) {
            transform: scale(0.97);
        }
        .cp-btn:disabled {
            opacity: 0.6;
            cursor: wait;
        }
        .cp-status {
            margin-top: 8px;
            font-size: 0.74rem;
            color: var(--text-muted, #64748b);
            min-height: 16px;
        }
        .cp-status.error {
            color: var(--danger, #ef4444);
            font-weight: 600;
        }
        .cp-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
            gap: 8px;
            margin-top: 10px;
        }
        .cp-thumb {
            position: relative;
            aspect-ratio: 1 / 1;
            border-radius: 14px;
            overflow: hidden;
            border: 1px solid var(--border, #cbd5e1);
            background: var(--bg-base, #f1f5f9);
        }
        .cp-thumb img {
            width: 100%;
            height: 100%;
            object-fit: cover;
            display: block;
            cursor: pointer;
        }
        .cp-thumb-bar {
            position: absolute;
            left: 0;
            right: 0;
            bottom: 0;
            display: flex;
            justify-content: space-between;
            padding: 3px;
            background: linear-gradient(transparent, rgba(0, 0, 0, 0.68));
        }
        .cp-icon-btn {
            width: 24px;
            height: 24px;
            border: none;
            border-radius: 9999px;
            background: rgba(255, 255, 255, 0.92);
            color: #0f172a;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            padding: 0;
            text-decoration: none;
        }
        .cp-icon-btn.del {
            background: rgba(239, 68, 68, 0.92);
            color: #ffffff;
        }
        .cp-lightbox {
            position: fixed;
            inset: 0;
            z-index: 99999;
            background: rgba(0, 0, 0, 0.88);
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            padding: 16px;
            gap: 12px;
        }
        .cp-lightbox img {
            max-width: 100%;
            max-height: 78vh;
            border-radius: 14px;
            box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
        }
        .cp-lightbox-bar {
            display: flex;
            gap: 10px;
        }
        .cp-lb-btn {
            padding: 9px 18px;
            border-radius: 9999px;
            border: 1px solid rgba(255, 255, 255, 0.25);
            background: rgba(255, 255, 255, 0.14);
            color: #ffffff;
            font-size: 0.84rem;
            font-weight: 600;
            cursor: pointer;
            text-decoration: none;
            display: inline-flex;
            align-items: center;
            gap: 6px;
        }
        .cp-lb-btn.primary {
            background: var(--primary, #1a73e8);
            border-color: var(--primary, #1a73e8);
        }
        `;
        document.head.appendChild(style);
    }

    function isMobileDevice() {
        const ua = (navigator.userAgent || '').toLowerCase();
        if (/android|iphone|ipad|ipod|mobile|silk|opera mini|iemobile/.test(ua)) return true;
        if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches && window.innerWidth <= 1024) return true;
        return false;
    }

    function ensureMounted() {
        const remarkBox = document.getElementById('modal-remark-box');
        if (!remarkBox) return null;
        let box = document.getElementById('cp-modal-box');
        const mobile = isMobileDevice();
        if (box) {
            const act = box.querySelector('.cp-actions');
            const cam = box.querySelector('#cp-btn-camera');
            if (act) act.classList.toggle('cp-pc-only', !mobile);
            if (cam) cam.style.display = mobile ? '' : 'none';
            return box;
        }

        box = document.createElement('div');
        box.id = 'cp-modal-box';
        box.className = 'cp-box';
        box.innerHTML = `
            <div class="cp-header">
                <label class="cp-title" style="margin:0;">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
                        <circle cx="12" cy="13" r="4"></circle>
                    </svg>
                    Claim Photos
                </label>
                <span class="cp-count" id="cp-count">0</span>
            </div>
            <div class="cp-actions${mobile ? '' : ' cp-pc-only'}">
                <button type="button" class="cp-btn" id="cp-btn-camera" style="${mobile ? '' : 'display:none;'}">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
                        <circle cx="12" cy="13" r="4"></circle>
                    </svg>
                    Take Photo
                </button>
                <button type="button" class="cp-btn" id="cp-btn-upload">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                        <polyline points="17 8 12 3 7 8"></polyline>
                        <line x1="12" y1="3" x2="12" y2="15"></line>
                    </svg>
                    Upload Image
                </button>
            </div>
            <input type="file" id="cp-input-camera" accept="image/*" capture="environment" style="display:none;">
            <input type="file" id="cp-input-upload" accept="image/*" multiple style="display:none;">
            <div class="cp-status" id="cp-status"></div>
            <div class="cp-grid" id="cp-grid"></div>
        `;
        remarkBox.parentNode.insertBefore(box, remarkBox.nextSibling);

        const camBtn = box.querySelector('#cp-btn-camera');
        const uplBtn = box.querySelector('#cp-btn-upload');
        const camInp = box.querySelector('#cp-input-camera');
        const uplInp = box.querySelector('#cp-input-upload');

        camBtn.addEventListener('click', () => { if (!isUploading) camInp.click(); });
        uplBtn.addEventListener('click', () => { if (!isUploading) uplInp.click(); });
        camInp.addEventListener('change', () => handleFiles(camInp.files, camInp));
        uplInp.addEventListener('change', () => handleFiles(uplInp.files, uplInp));

        return box;
    }

    function setStatus(msg, isError) {
        const el = document.getElementById('cp-status');
        if (!el) return;
        el.textContent = msg || '';
        el.className = isError ? 'cp-status error' : 'cp-status';
    }

    function setBusy(busy) {
        isUploading = busy;
        const camBtn = document.getElementById('cp-btn-camera');
        const uplBtn = document.getElementById('cp-btn-upload');
        if (camBtn) camBtn.disabled = busy;
        if (uplBtn) uplBtn.disabled = busy;
    }

    function compressImage(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('Could not read image file.'));
            reader.onload = () => {
                const img = new Image();
                img.onerror = () => reject(new Error('Invalid image file.'));
                img.onload = () => {
                    let w = img.naturalWidth || img.width;
                    let h = img.naturalHeight || img.height;
                    const maxDim = config.maxDimension;
                    if (w > maxDim || h > maxDim) {
                        if (w >= h) {
                            h = Math.round((h * maxDim) / w);
                            w = maxDim;
                        } else {
                            w = Math.round((w * maxDim) / h);
                            h = maxDim;
                        }
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = w;
                    canvas.height = h;
                    const ctx = canvas.getContext('2d');
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, w, h);
                    ctx.drawImage(img, 0, 0, w, h);
                    canvas.toBlob(
                        blob => (blob ? resolve(blob) : reject(new Error('Image compression failed.'))),
                        'image/jpeg',
                        config.jpegQuality
                    );
                };
                img.src = reader.result;
            };
            reader.readAsDataURL(file);
        });
    }

    function buildDownloadUrl(url) {
        if (!url || !url.includes('/upload/')) return url || '';
        return url.replace('/upload/', '/upload/fl_attachment/');
    }

    async function uploadToCloudinary(blob, originalName) {
        const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/upload`;
        const form = new FormData();
        const safeName = (originalName || 'claim-photo.jpg').replace(/\.[^.]+$/, '') + '.jpg';
        form.append('file', blob, safeName);
        form.append('upload_preset', config.uploadPreset);
        if (config.folder) {
            form.append('folder', currentClaimNo ? `${config.folder}/${currentClaimNo}` : config.folder);
        }
        const res = await fetch(endpoint, { method: 'POST', body: form });
        let data = {};
        try { data = await res.json(); } catch (_) {}
        if (!res.ok || !data.secure_url) {
            const detail = (data && data.error && data.error.message) || `Upload failed (${res.status})`;
            throw new Error(detail);
        }
        return {
            url: data.secure_url,
            publicId: data.public_id || '',
            name: safeName,
            bytes: data.bytes || blob.size || 0,
            uploadedAt: new Date().toISOString()
        };
    }

    async function handleFiles(fileList, inputEl) {
        const list = Array.from(fileList || []).filter(f => f && f.type && f.type.startsWith('image/'));
        if (inputEl) inputEl.value = '';
        if (!list.length) return;

        if (photos.length + list.length > config.maxPhotos) {
            setStatus(`Maximum ${config.maxPhotos} photos per claim.`, true);
            return;
        }

        setBusy(true);
        let done = 0;
        try {
            for (let i = 0; i < list.length; i++) {
                setStatus(`Compressing & uploading ${i + 1} / ${list.length}...`, false);
                const blob = await compressImage(list[i]);
                const uploaded = await uploadToCloudinary(blob, list[i].name);
                photos.push(uploaded);
                done++;
                renderGrid();
            }
            setStatus(`Uploaded ${done} photo${done > 1 ? 's' : ''}. Tap Save Audit Entry to link.`, false);
        } catch (err) {
            setStatus(err && err.message ? err.message : 'Upload failed.', true);
        } finally {
            setBusy(false);
        }
    }

    async function remoteDelete(publicId) {
        if (!config.deleteEndpoint || !publicId) return;
        try {
            const fbUser = window._fbUser;
            const idToken = (fbUser && typeof fbUser.getIdToken === 'function') ? await fbUser.getIdToken() : '';
            if (!idToken) return;
            await fetch(config.deleteEndpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${idToken}`
                },
                body: JSON.stringify({ publicId })
            });
        } catch (_) {}
    }

    function openGallery(photoList, startIndex) {
        const list = (Array.isArray(photoList) ? photoList : []).filter(p => p && p.url);
        if (!list.length) return;
        let idx = Math.max(0, Math.min(list.length - 1, Number(startIndex) || 0));

        const existing = document.getElementById('cp-lightbox');
        if (existing) existing.remove();

        const wrap = document.createElement('div');
        wrap.id = 'cp-lightbox';
        wrap.className = 'cp-lightbox';

        const renderLb = () => {
            const p = list[idx];
            const counter = list.length > 1 ? `<span style="color:#fff;font-size:0.8rem;font-weight:700;">${idx + 1} / ${list.length}</span>` : '';
            wrap.innerHTML = `
                <img src="${p.url}" alt="${p.name || 'Claim photo'}">
                ${counter}
                <div class="cp-lightbox-bar">
                    ${list.length > 1 ? `<button type="button" class="cp-lb-btn" id="cp-lb-prev">Prev</button>` : ''}
                    <a class="cp-lb-btn primary" href="${buildDownloadUrl(p.url)}" download="${p.name || 'claim-photo.jpg'}" target="_blank" rel="noopener">
                        Download
                    </a>
                    ${list.length > 1 ? `<button type="button" class="cp-lb-btn" id="cp-lb-next">Next</button>` : ''}
                    <button type="button" class="cp-lb-btn" id="cp-lb-close">Close</button>
                </div>
            `;
            const prevBtn = wrap.querySelector('#cp-lb-prev');
            const nextBtn = wrap.querySelector('#cp-lb-next');
            if (prevBtn) prevBtn.addEventListener('click', (e) => { e.stopPropagation(); idx = (idx - 1 + list.length) % list.length; renderLb(); });
            if (nextBtn) nextBtn.addEventListener('click', (e) => { e.stopPropagation(); idx = (idx + 1) % list.length; renderLb(); });
        };

        renderLb();
        wrap.addEventListener('click', (e) => {
            if (e.target === wrap || e.target.id === 'cp-lb-close') wrap.remove();
        });
        document.body.appendChild(wrap);
    }

    function openLightbox(photo) {
        const i = photos.indexOf(photo);
        openGallery(photos, i >= 0 ? i : 0);
    }

    function appendPhotoBadge(cell, entry) {
        if (!cell || !entry || !Array.isArray(entry.photos)) return;
        const valid = entry.photos.filter(p => p && p.url);
        if (!valid.length) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cp-table-badge';
        btn.title = `View ${valid.length} photo${valid.length > 1 ? 's' : ''}`;
        btn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg> ${valid.length}`;
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            injectStyles();
            openGallery(valid, 0);
        });
        cell.appendChild(btn);
    }

    function renderGrid() {
        const grid = document.getElementById('cp-grid');
        const count = document.getElementById('cp-count');
        if (count) count.textContent = String(photos.length);
        if (!grid) return;

        grid.innerHTML = '';
        photos.forEach((p, idx) => {
            const card = document.createElement('div');
            card.className = 'cp-thumb';
            card.innerHTML = `
                <img src="${p.url}" alt="Photo ${idx + 1}" loading="lazy">
                <div class="cp-thumb-bar">
                    <a class="cp-icon-btn" title="Download" href="${buildDownloadUrl(p.url)}" download="${p.name || 'claim-photo.jpg'}" target="_blank" rel="noopener">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                            <polyline points="7 10 12 15 17 10"></polyline>
                            <line x1="12" y1="15" x2="12" y2="3"></line>
                        </svg>
                    </a>
                    <button type="button" class="cp-icon-btn del" title="Remove">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                </div>
            `;
            card.querySelector('img').addEventListener('click', () => openLightbox(p));
            card.querySelector('.del').addEventListener('click', (e) => {
                e.stopPropagation();
                const removed = photos[idx];
                photos.splice(idx, 1);
                renderGrid();
                if (removed && removed.publicId && config.deleteEndpoint) {
                    remoteDelete(removed.publicId);
                }
                setStatus('Photo removed. Tap Save Audit Entry to save.', false);
            });
            grid.appendChild(card);
        });
    }

    function init() {
        if (initialized) return;
        initialized = true;
        injectStyles();
        ensureMounted();
    }

    function loadEntry(claimNo, entry) {
        init();
        ensureMounted();
        currentClaimNo = String(claimNo || '').trim().toUpperCase();
        photos = (entry && Array.isArray(entry.photos))
            ? entry.photos.filter(p => p && p.url).map(p => ({ ...p }))
            : [];
        setStatus('', false);
        renderGrid();
    }

    function getEntryPhotos() {
        return photos.map(p => ({ ...p }));
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        name: 'ClaimPhotosModule',
        version: '1.1.0',
        config,
        init,
        loadEntry,
        getEntryPhotos,
        openGallery,
        appendPhotoBadge
    };
}));
