/**
 * WarrantyAuditor — Claim Photos Module (Cloudinary Unsigned Upload + Vercel Delete)
 * Standalone UMD module mounted inside #audit-modal (Entry Maker).
 * Compresses photos aggressively like WhatsApp (~45–95 KB JPEG) while keeping tags crisp.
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
        deleteEndpoint: 'https://warranty-auditor.vercel.app/api/cloudinary-delete',
        maxDimension: 1024,
        jpegQuality: 0.58,
        maxPhotos: 10
    };

    let config = { ...DEFAULT_CONFIG };
    let currentClaimNo = '';
    let onChangedCallback = null;
    let photos = []; // [{ url, publicId, name, bytes, uploadedAt }] — RAM only
    let initialized = false;
    let isUploading = false;
    let sessionActivity = { reads: 0, writes: 0, deletes: 0 }; // RAM only (resets on refresh/logout)
    try { localStorage.removeItem('wa_photo_storage_activity_v1'); } catch (_) {}

    function getActivity() {
        return { ...sessionActivity };
    }
    function recordActivity(kind, count) {
        const inc = Math.max(1, Number(count) || 1);
        if (kind === 'read') sessionActivity.reads += inc;
        else if (kind === 'write') sessionActivity.writes += inc;
        else if (kind === 'delete') sessionActivity.deletes += inc;
    }
    function resetSessionCache() {
        currentClaimNo = '';
        photos = [];
        sessionActivity = { reads: 0, writes: 0, deletes: 0 };
        setStatus('', false);
        renderGrid();
    }

    function escHtml(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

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
        .cp-find-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            width: 100%;
        }
        .cp-find-text {
            flex: 1 1 auto;
            min-width: 0;
        }
        .cp-table-badge {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            margin-left: auto;
            height: 24px;
            min-width: 44px;
            padding: 0 9px;
            border-radius: 9999px;
            border: 1px solid color-mix(in srgb, var(--primary, #1a73e8) 32%, transparent);
            background: color-mix(in srgb, var(--primary, #1a73e8) 10%, var(--surface, #ffffff));
            color: var(--primary, #1a73e8);
            font-size: 0.7rem;
            font-weight: 700;
            font-variant-numeric: tabular-nums;
            line-height: 1;
            cursor: pointer;
            vertical-align: middle;
            white-space: nowrap;
            flex-shrink: 0;
            box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
            transition: background 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
        }
        .cp-table-badge svg {
            flex-shrink: 0;
        }
        .cp-table-badge:hover {
            background: color-mix(in srgb, var(--primary, #1a73e8) 18%, var(--surface, #ffffff));
            border-color: var(--primary, #1a73e8);
            transform: translateY(-0.5px);
        }
        .cp-table-badge:active {
            transform: scale(0.96);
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
            font-size: 0.76rem;
            color: var(--text-muted, #64748b);
            min-height: 16px;
        }
        .cp-status.error {
            color: var(--danger, #ef4444);
            font-weight: 600;
        }
        .cp-upload-anim {
            display: none;
            margin-top: 10px;
            padding: 12px 14px;
            border-radius: 16px;
            background: var(--surface, #ffffff);
            border: 1px solid var(--border, #e2e8f0);
            align-items: center;
            gap: 12px;
        }
        .cp-upload-anim.active {
            display: flex;
            animation: cpFadeIn 0.2s ease;
        }
        .cp-spinner {
            width: 26px;
            height: 26px;
            border-radius: 9999px;
            border: 3px solid color-mix(in srgb, var(--primary, #1a73e8) 18%, transparent);
            border-top-color: var(--primary, #1a73e8);
            animation: cpSpin 0.75s linear infinite;
            flex-shrink: 0;
        }
        .cp-upload-body {
            flex: 1;
            min-width: 0;
        }
        .cp-upload-label {
            font-size: 0.8rem;
            font-weight: 700;
            color: var(--text-main, #0f172a);
            margin-bottom: 6px;
        }
        .cp-prog-track {
            width: 100%;
            height: 6px;
            border-radius: 9999px;
            background: color-mix(in srgb, var(--primary, #1a73e8) 14%, transparent);
            overflow: hidden;
        }
        .cp-prog-fill {
            height: 100%;
            width: 12%;
            border-radius: 9999px;
            background: linear-gradient(90deg, var(--primary, #1a73e8), var(--accent, #10b981), var(--primary, #1a73e8));
            background-size: 200% 100%;
            animation: cpShimmer 1.4s ease infinite;
            transition: width 0.28s ease;
        }
        @keyframes cpSpin { to { transform: rotate(360deg); } }
        @keyframes cpShimmer { 0% { background-position: 100% 0; } 100% { background-position: -100% 0; } }
        @keyframes cpFadeIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
        .cp-confirm-backdrop {
            position: fixed;
            inset: 0;
            z-index: 100000;
            background: rgba(15, 23, 42, 0.78);
            backdrop-filter: blur(6px);
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 14px;
            animation: cpFadeIn 0.18s ease;
        }
        .cp-confirm-card {
            width: min(94vw, 480px);
            background: var(--surface, #ffffff);
            color: var(--text-main, #0f172a);
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 22px;
            overflow: hidden;
            box-shadow: 0 24px 64px rgba(0, 0, 0, 0.42);
            display: flex;
            flex-direction: column;
        }
        .cp-confirm-head {
            padding: 14px 16px;
            font-size: 0.95rem;
            font-weight: 800;
            border-bottom: 1px solid var(--border, #e2e8f0);
        }
        .cp-confirm-preview {
            padding: 12px;
            background: #0b1220;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            flex-wrap: wrap;
            max-height: 54vh;
            overflow-y: auto;
        }
        .cp-confirm-preview img {
            max-width: 100%;
            max-height: 46vh;
            border-radius: 14px;
            object-fit: contain;
        }
        .cp-confirm-preview.multi img {
            width: calc(50% - 4px);
            aspect-ratio: 1 / 1;
            max-height: 180px;
            object-fit: cover;
        }
        .cp-confirm-actions {
            display: grid;
            grid-template-columns: 1fr 1.35fr;
            gap: 10px;
            padding: 12px 14px;
            background: var(--surface, #ffffff);
            border-top: 1px solid var(--border, #e2e8f0);
        }
        .cp-confirm-btn {
            min-height: 42px;
            border-radius: 9999px;
            border: 1px solid var(--border, #cbd5e1);
            background: var(--bg-base, #f1f5f9);
            color: var(--text-main, #0f172a);
            font-size: 0.85rem;
            font-weight: 700;
            cursor: pointer;
        }
        .cp-confirm-btn.primary {
            background: var(--primary, #1a73e8);
            border-color: var(--primary, #1a73e8);
            color: #ffffff;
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

        /* ── Card Lightbox with Zoom & Claim Details ── */
        .cp-lightbox {
            position: fixed;
            inset: 0;
            z-index: 99999;
            background: rgba(15, 23, 42, 0.82);
            backdrop-filter: blur(6px);
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 14px;
        }
        .cp-card {
            width: 100%;
            max-width: 980px;
            max-height: 92vh;
            background: var(--surface, #ffffff);
            color: var(--text-main, #0f172a);
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 22px;
            overflow: hidden;
            display: grid;
            grid-template-columns: minmax(0, 1.45fr) minmax(260px, 0.85fr);
            box-shadow: 0 24px 70px rgba(0, 0, 0, 0.45);
        }
        .cp-card.cp-no-details {
            grid-template-columns: 1fr;
            max-width: 820px;
        }
        .cp-stage-col {
            display: flex;
            flex-direction: column;
            min-width: 0;
            min-height: 0;
            background: #0b1220;
        }
        .cp-stage {
            position: relative;
            flex: 1 1 auto;
            min-height: 300px;
            max-height: 76vh;
            overflow: hidden;
            display: flex;
            align-items: center;
            justify-content: center;
            touch-action: none;
            user-select: none;
        }
        .cp-stage img {
            max-width: 100%;
            max-height: 100%;
            object-fit: contain;
            transform-origin: center center;
            transition: transform 0.14s ease-out, opacity 0.25s ease;
            cursor: zoom-in;
            will-change: transform, opacity;
        }
        .cp-stage img.loading {
            opacity: 0;
        }
        .cp-stage-loader {
            position: absolute;
            inset: 0;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 10px;
            background: radial-gradient(circle at center, rgba(30, 41, 59, 0.9), rgba(11, 18, 32, 0.98));
            color: #e2e8f0;
            font-size: 0.78rem;
            font-weight: 600;
            z-index: 2;
            transition: opacity 0.22s ease;
        }
        .cp-stage-loader.hidden {
            opacity: 0;
            pointer-events: none;
        }
        .cp-stage-ring {
            width: 34px;
            height: 34px;
            border-radius: 9999px;
            border: 3px solid rgba(255, 255, 255, 0.18);
            border-top-color: var(--primary, #38bdf8);
            animation: cpSpin 0.72s linear infinite;
        }
        .cp-lb-btn.deleting {
            pointer-events: none;
            opacity: 0.9;
        }
        .cp-thumb.removing {
            opacity: 0;
            transform: scale(0.72);
            transition: opacity 0.24s ease, transform 0.24s ease;
        }
        .cp-toast {
            position: fixed;
            bottom: 22px;
            left: 50%;
            transform: translate(-50%, 10px);
            z-index: 100010;
            display: inline-flex;
            align-items: center;
            gap: 7px;
            padding: 9px 16px;
            border-radius: 9999px;
            background: #0f172a;
            color: #ffffff;
            font-size: 0.8rem;
            font-weight: 700;
            box-shadow: 0 12px 32px rgba(15, 23, 42, 0.35);
            border: 1px solid rgba(255, 255, 255, 0.16);
            opacity: 0;
            transition: opacity 0.2s ease, transform 0.2s ease;
            pointer-events: none;
        }
        .cp-toast.show {
            opacity: 1;
            transform: translate(-50%, 0);
        }
        .cp-toast.error {
            background: #7f1d1d;
            border-color: rgba(248, 113, 113, 0.45);
        }
        .cp-stage img.zoomed {
            cursor: grab;
        }
        .cp-stage img.dragging {
            cursor: grabbing;
            transition: none;
        }
        .cp-counter-pill {
            position: absolute;
            top: 12px;
            left: 12px;
            padding: 4px 10px;
            border-radius: 9999px;
            background: rgba(15, 23, 42, 0.72);
            color: #fff;
            font-size: 0.72rem;
            font-weight: 700;
            backdrop-filter: blur(4px);
        }
        .cp-zoom-bar {
            position: absolute;
            bottom: 12px;
            left: 50%;
            transform: translateX(-50%);
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 4px 6px;
            border-radius: 9999px;
            background: rgba(15, 23, 42, 0.78);
            border: 1px solid rgba(255, 255, 255, 0.16);
            backdrop-filter: blur(6px);
        }
        .cp-z-btn {
            min-width: 32px;
            height: 30px;
            padding: 0 9px;
            border: none;
            border-radius: 9999px;
            background: transparent;
            color: #ffffff;
            font-size: 0.85rem;
            font-weight: 700;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }
        .cp-z-btn:hover {
            background: rgba(255, 255, 255, 0.18);
        }
        .cp-z-val {
            color: #e2e8f0;
            font-size: 0.72rem;
            font-weight: 700;
            min-width: 40px;
            text-align: center;
        }
        .cp-stage-footer {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: center;
            gap: 8px;
            padding: 10px 12px;
            background: #111827;
            border-top: 1px solid rgba(255, 255, 255, 0.08);
        }
        .cp-lb-btn {
            padding: 8px 15px;
            border-radius: 9999px;
            border: 1px solid rgba(255, 255, 255, 0.22);
            background: rgba(255, 255, 255, 0.12);
            color: #ffffff;
            font-size: 0.8rem;
            font-weight: 600;
            cursor: pointer;
            text-decoration: none;
            display: inline-flex;
            align-items: center;
            gap: 5px;
        }
        .cp-lb-btn:hover { background: rgba(255, 255, 255, 0.2); }
        .cp-lb-btn.primary {
            background: var(--primary, #1a73e8);
            border-color: var(--primary, #1a73e8);
        }
        .cp-lb-btn.downloading {
            pointer-events: none;
            opacity: 0.9;
        }
        .cp-mini-spin {
            width: 13px;
            height: 13px;
            border-radius: 9999px;
            border: 2px solid rgba(255, 255, 255, 0.35);
            border-top-color: #ffffff;
            animation: cpSpin 0.65s linear infinite;
            display: inline-block;
            flex-shrink: 0;
        }
        .cp-mini-spin.dark {
            border-color: rgba(15, 23, 42, 0.22);
            border-top-color: var(--primary, #1a73e8);
        }
        .cp-icon-btn.downloading {
            pointer-events: none;
        }
        .cp-lb-btn.danger {
            background: #dc2626;
            border-color: #dc2626;
        }
        .cp-details-col {
            display: flex;
            flex-direction: column;
            min-height: 0;
            overflow-y: auto;
            padding: 16px;
            background: var(--surface, #ffffff);
            border-left: 1px solid var(--border, #e2e8f0);
        }
        .cp-details-head {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 10px;
            margin-bottom: 12px;
            padding-bottom: 10px;
            border-bottom: 1px solid var(--border, #e2e8f0);
        }
        .cp-details-claim {
            font-size: 1rem;
            font-weight: 800;
            color: var(--text-main, #0f172a);
            margin: 0;
            word-break: break-all;
        }
        .cp-details-sub {
            font-size: 0.75rem;
            color: var(--text-muted, #64748b);
            margin: 2px 0 0 0;
        }
        .cp-close-x {
            width: 32px;
            height: 32px;
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 9999px;
            background: var(--bg-base, #f1f5f9);
            color: var(--text-main, #0f172a);
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
            font-weight: 700;
        }
        .cp-detail-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 8px;
        }
        .cp-detail-item {
            padding: 8px 10px;
            border-radius: 12px;
            background: var(--bg-base, #f8fafc);
            border: 1px solid var(--border, #e2e8f0);
        }
        .cp-detail-item.full {
            grid-column: 1 / -1;
        }
        .cp-d-lbl {
            display: block;
            font-size: 0.64rem;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.03em;
            color: var(--text-muted, #64748b);
            margin-bottom: 2px;
        }
        .cp-d-val {
            display: block;
            font-size: 0.79rem;
            font-weight: 600;
            color: var(--text-main, #0f172a);
            word-break: break-word;
        }
        @media (max-width: 768px) {
            .cp-lightbox,
            .cp-confirm-backdrop {
                backdrop-filter: none !important;
                -webkit-backdrop-filter: none !important;
                background: rgba(15, 23, 42, 0.92) !important;
            }
            .cp-lightbox { padding: 8px; }
            .cp-card {
                grid-template-columns: 1fr;
                max-height: 94vh;
                overflow-y: auto;
                border-radius: 20px;
            }
            .cp-stage {
                min-height: 260px;
                height: 46vh;
            }
            .cp-details-col {
                border-left: none;
                border-top: 1px solid var(--border, #e2e8f0);
                padding: 14px;
            }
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
            <div class="cp-upload-anim" id="cp-upload-anim">
                <div class="cp-spinner"></div>
                <div class="cp-upload-body">
                    <div class="cp-upload-label" id="cp-upload-label">Saving photo...</div>
                    <div class="cp-prog-track"><div class="cp-prog-fill" id="cp-prog-fill"></div></div>
                </div>
            </div>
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

    function showPhotoToast(msg, isError) {
        const old = document.getElementById('cp-toast-pill');
        if (old) old.remove();
        const t = document.createElement('div');
        t.id = 'cp-toast-pill';
        t.className = 'cp-toast' + (isError ? ' error' : '');
        const icon = isError
            ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fca5a5" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`
            : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
        t.innerHTML = `${icon}<span>${escHtml(msg)}</span>`;
        document.body.appendChild(t);
        requestAnimationFrame(() => t.classList.add('show'));
        setTimeout(() => {
            t.classList.remove('show');
            setTimeout(() => t.remove(), 220);
        }, isError ? 2900 : 2100);
    }

    async function fetchWithTimeout(url, options, timeoutMs) {
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 15000) : null;
        try {
            return await fetch(url, ctrl ? { ...options, signal: ctrl.signal } : options);
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    function setBusy(busy, label, pct) {
        isUploading = busy;
        const camBtn = document.getElementById('cp-btn-camera');
        const uplBtn = document.getElementById('cp-btn-upload');
        const anim = document.getElementById('cp-upload-anim');
        const lbl = document.getElementById('cp-upload-label');
        const fill = document.getElementById('cp-prog-fill');
        if (camBtn) camBtn.disabled = busy;
        if (uplBtn) uplBtn.disabled = busy;
        if (anim) anim.classList.toggle('active', Boolean(busy));
        if (lbl && label) lbl.textContent = label;
        if (fill && typeof pct === 'number') fill.style.width = `${Math.max(10, Math.min(100, pct))}%`;
    }

    function decodeToBlob(file, maxDim, quality) {
        const drawAndEncode = (src, w0, h0) => new Promise((resolve, reject) => {
            let w = w0;
            let h = h0;
            if (w > maxDim || h > maxDim) {
                if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
                else { w = Math.round((w * maxDim) / h); h = maxDim; }
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(src, 0, 0, w, h);
            if (src && typeof src.close === 'function') { try { src.close(); } catch (_) {} }
            canvas.toBlob(
                blob => {
                    canvas.width = 0; canvas.height = 0;
                    blob ? resolve(blob) : reject(new Error('encode_failed'));
                },
                'image/jpeg',
                quality
            );
        });

        // Fast native off-main-thread decode on modern mobile/desktop browsers (zero base64 lag!)
        if (typeof createImageBitmap === 'function') {
            return createImageBitmap(file, { resizeWidth: maxDim, resizeQuality: 'high' })
                .then(bmp => drawAndEncode(bmp, bmp.width, bmp.height))
                .catch(() => createImageBitmap(file).then(bmp => drawAndEncode(bmp, bmp.width, bmp.height)));
        }

        // Zero-copy ObjectURL fallback (avoids huge base64 FileReader memory spikes)
        return new Promise((resolve, reject) => {
            const objUrl = URL.createObjectURL(file);
            const img = new Image();
            img.decoding = 'async';
            img.onload = () => {
                drawAndEncode(img, img.naturalWidth || img.width, img.naturalHeight || img.height)
                    .then(resolve, reject)
                    .finally(() => { try { URL.revokeObjectURL(objUrl); } catch (_) {} });
            };
            img.onerror = () => {
                try { URL.revokeObjectURL(objUrl); } catch (_) {}
                reject(new Error('invalid_image'));
            };
            img.src = objUrl;
        });
    }

    function compressImage(file) {
        return decodeToBlob(file, config.maxDimension, config.jpegQuality);
    }

    function buildDownloadUrl(url) {
        if (!url || !url.includes('/upload/')) return url || '';
        return url.replace('/upload/', '/upload/fl_attachment/');
    }

    async function triggerAnimatedDownload(photo, triggerEl, isDarkSpin) {
        if (!photo || !photo.url || !triggerEl) return;
        const origHtml = triggerEl.innerHTML;
        triggerEl.classList.add('downloading');
        if (triggerEl.classList.contains('cp-icon-btn')) {
            triggerEl.innerHTML = `<span class="cp-mini-spin dark"></span>`;
        } else {
            triggerEl.innerHTML = `<span class="cp-mini-spin${isDarkSpin ? ' dark' : ''}"></span><span>Downloading...</span>`;
        }
        if (!navigator.onLine) {
            triggerEl.innerHTML = origHtml;
            triggerEl.classList.remove('downloading');
            showPhotoToast('No internet connection.', true);
            return;
        }
        try {
            const res = await fetchWithTimeout(photo.url, {}, 20000);
            if (!res.ok) throw new Error('download failed');
            const blob = await res.blob();
            const objUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = objUrl;
            a.download = photo.name || 'claim-photo.jpg';
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => { try { URL.revokeObjectURL(objUrl); } catch (_) {} }, 2500);
            if (triggerEl.classList.contains('cp-icon-btn')) {
                triggerEl.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#059669" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
            } else {
                triggerEl.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg><span>Saved</span>`;
            }
            setTimeout(() => {
                triggerEl.innerHTML = origHtml;
                triggerEl.classList.remove('downloading');
            }, 1100);
        } catch (_) {
            triggerEl.innerHTML = origHtml;
            triggerEl.classList.remove('downloading');
            showPhotoToast('Couldn\'t download photo. Opening directly...', true);
            try { window.open(buildDownloadUrl(photo.url), '_blank', 'noopener'); } catch (_) {}
        }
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
        const res = await fetchWithTimeout(endpoint, { method: 'POST', body: form }, 25000);
        let data = {};
        try { data = await res.json(); } catch (_) {}
        if (!res.ok || !data.secure_url) {
            throw new Error('upload_failed');
        }
        return {
            url: data.secure_url,
            publicId: data.public_id || '',
            name: safeName,
            bytes: data.bytes || blob.size || 0,
            uploadedAt: new Date().toISOString()
        };
    }

    async function showPreUploadPreview(files) {
        // Compress once upfront (off main thread!) so preview is lightweight & smooth AND Save is instant!
        const preparedBlobs = [];
        for (let i = 0; i < files.length; i++) {
            try {
                preparedBlobs.push(await compressImage(files[i]));
            } catch (_) {
                preparedBlobs.push(files[i]);
            }
        }
        return new Promise((resolve) => {
            const urls = preparedBlobs.map(b => URL.createObjectURL(b));
            const existing = document.getElementById('cp-confirm-backdrop');
            if (existing) existing.remove();

            const bd = document.createElement('div');
            bd.id = 'cp-confirm-backdrop';
            bd.className = 'cp-confirm-backdrop';
            bd.innerHTML = `
                <div class="cp-confirm-card">
                    <div class="cp-confirm-head">${files.length > 1 ? `Preview ${files.length} Photos` : 'Preview Photo'}</div>
                    <div class="cp-confirm-preview${files.length > 1 ? ' multi' : ''}">
                        ${urls.map(u => `<img src="${u}" alt="Preview" decoding="async">`).join('')}
                    </div>
                    <div class="cp-confirm-actions">
                        <button type="button" class="cp-confirm-btn" id="cp-confirm-cancel">Cancel</button>
                        <button type="button" class="cp-confirm-btn primary" id="cp-confirm-save">${files.length > 1 ? `Save ${files.length} Photos` : 'Save Photo'}</button>
                    </div>
                </div>
            `;
            const finish = (accepted) => {
                urls.forEach(u => { try { URL.revokeObjectURL(u); } catch (_) {} });
                bd.remove();
                resolve(accepted ? preparedBlobs : null);
            };
            bd.querySelector('#cp-confirm-cancel').addEventListener('click', () => finish(false));
            bd.querySelector('#cp-confirm-save').addEventListener('click', () => finish(true));
            bd.addEventListener('click', (e) => { if (e.target === bd) finish(false); });
            document.body.appendChild(bd);
        });
    }

    async function handleFiles(fileList, inputEl) {
        const list = Array.from(fileList || []).filter(f => f && f.type && f.type.startsWith('image/'));
        if (inputEl) inputEl.value = '';
        if (!list.length) {
            showPhotoToast('Please select a valid image file.', true);
            return;
        }

        if (list.some(f => f.size > 15 * 1024 * 1024)) {
            setStatus('Image is too large. Please pick one under 15 MB.', true);
            showPhotoToast('Image is too large (max 15 MB).', true);
            return;
        }

        if (photos.length + list.length > config.maxPhotos) {
            setStatus(`Maximum ${config.maxPhotos} photos per claim.`, true);
            showPhotoToast(`Maximum ${config.maxPhotos} photos per claim.`, true);
            return;
        }

        const prepared = await showPreUploadPreview(list);
        if (!prepared || !prepared.length) return;

        if (!navigator.onLine) {
            setStatus('No internet connection. Please try again online.', true);
            showPhotoToast('No internet connection.', true);
            return;
        }

        setStatus('', false);
        setBusy(true, prepared.length > 1 ? `Saving 1 of ${prepared.length}...` : 'Saving photo...', 15);
        await new Promise(r => requestAnimationFrame(() => setTimeout(r, 20)));
        let done = 0;
        try {
            for (let i = 0; i < prepared.length; i++) {
                const startPct = Math.round((i / prepared.length) * 100) + 18;
                setBusy(true, prepared.length > 1 ? `Saving ${i + 1} of ${prepared.length}...` : 'Saving photo...', startPct);
                const uploaded = await uploadToCloudinary(prepared[i], list[i].name);
                photos.push(uploaded);
                recordActivity('write', 1);
                done++;
                renderGrid();
            }
            setBusy(true, 'Saved!', 100);
            await new Promise(r => setTimeout(r, 380));
            setStatus(done > 1 ? `${done} photos saved.` : 'Photo saved.', false);
            showPhotoToast(done > 1 ? `${done} photos saved` : 'Photo saved');
        } catch (err) {
            const msg = (err && err.name === 'AbortError')
                ? 'Upload timed out. Please try again.'
                : 'Couldn\'t save photo. Please try again.';
            setStatus(msg, true);
            showPhotoToast(msg, true);
        } finally {
            setBusy(false);
        }
    }

    function getDealerIdLocal() {
        try {
            if (window._fbUser && window._fbUser.email) {
                return window._fbUser.email.split('@')[0].toUpperCase();
            }
        } catch (_) {}
        return '';
    }

    async function removePhotoLinkFromFirestore(claimNo, targetId, preferredAuditKey) {
        const cn = String(claimNo || '').trim().toUpperCase();
        if (!cn || !targetId) return false;
        const dealerId = getDealerIdLocal();
        let cleanedAny = false;

        const candidateKeys = [];
        if (preferredAuditKey) candidateKeys.push(preferredAuditKey);
        if (typeof window.getActiveAuditSnapshot === 'function') {
            try {
                const snap = window.getActiveAuditSnapshot();
                if (snap && snap.key && !candidateKeys.includes(snap.key)) candidateKeys.push(snap.key);
            } catch (_) {}
        }
        // Only scan other audit doc IDs if no preferred key was given
        if (!preferredAuditKey && window.dbIndex) {
            Object.keys(window.dbIndex).forEach(k => {
                if (String(k).startsWith('audit_') && !candidateKeys.includes(k)) candidateKeys.push(k);
            });
        }

        // 1. Clean Firestore entry doc directly (so refresh never brings back dead link)
        if (dealerId && window._fbDb && typeof window._fbDoc === 'function' && typeof window._fbGetDoc === 'function' && typeof window._fbSetDoc === 'function') {
            for (const auditId of candidateKeys) {
                try {
                    const ref = window._fbDoc(window._fbDb, 'users', dealerId, 'audits', auditId, 'entries', cn);
                    const snap = await window._fbGetDoc(ref);
                    if (!snap || !snap.exists()) continue;
                    const docData = snap.data() || {};
                    const entry = docData.entry || {};
                    if (!Array.isArray(entry.photos)) continue;
                    const updated = entry.photos.filter(p => (p && (p.publicId || p.url)) !== targetId);
                    if (updated.length === entry.photos.length) continue;
                    if (updated.length) entry.photos = updated;
                    else delete entry.photos;
                    const nowMs = Date.now();
                    await window._fbSetDoc(ref, {
                        ...docData,
                        entry,
                        updatedAt: new Date(nowMs).toISOString(),
                        updatedAtMs: nowMs
                    }, { merge: false });
                    // Bump parent audit version timestamp so version-gated fetchFreshAuditSession detects the deleted photo
                    if (typeof window._fbUpdateDoc === 'function') {
                        const parentRef = window._fbDoc(window._fbDb, 'users', dealerId, 'audits', auditId);
                        const parentFinalized = !!(
                            (window.dbIndex && window.dbIndex[auditId] && window.dbIndex[auditId].finalized)
                            || (window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[auditId] && window._sessionRamCache.audits[auditId].finalized)
                        );
                        window._fbUpdateDoc(parentRef, {
                            finalized: parentFinalized,
                            updatedAt: new Date(nowMs).toISOString(),
                            updatedAtMs: nowMs
                        }).then(() => {
                            if (window._sessionRamCache && window._sessionRamCache.audits && window._sessionRamCache.audits[auditId]) {
                                window._sessionRamCache.audits[auditId]._syncedUpdatedAtMs = nowMs;
                            }
                            if (window.dbIndex && window.dbIndex[auditId]) {
                                window.dbIndex[auditId]._remoteUpdatedAtMs = nowMs;
                            }
                        }).catch(() => {});
                    }
                    cleanedAny = true;
                    if (preferredAuditKey) break;
                } catch (_) {}
            }
        }

        // 2. Clean localforage cache if present (prevents stale ghost badge on table)
        if (window.localforage) {
            const lfKeys = candidateKeys.length ? candidateKeys : [];
            for (const k of lfKeys) {
                try {
                    const sess = await window.localforage.getItem(k);
                    const auditMap = sess && (sess.audit_data || sess.auditData);
                    if (!auditMap || !auditMap[cn] || !Array.isArray(auditMap[cn].photos)) continue;
                    const updated = auditMap[cn].photos.filter(p => (p && (p.publicId || p.url)) !== targetId);
                    if (updated.length === auditMap[cn].photos.length) continue;
                    if (updated.length) auditMap[cn].photos = updated;
                    else delete auditMap[cn].photos;
                    await window.localforage.setItem(k, sess);
                    if (typeof window.syncActiveWorkspaceFromDB === 'function') {
                        window.syncActiveWorkspaceFromDB(k, sess);
                    }
                    cleanedAny = true;
                } catch (_) {}
            }
        }

        return cleanedAny;
    }

    async function remoteDelete(publicId) {
        if (!config.deleteEndpoint || !publicId) return { ok: true };
        if (!navigator.onLine) return { ok: false, error: 'No internet connection.' };
        try {
            const fbUser = window._fbUser;
            const idToken = (fbUser && typeof fbUser.getIdToken === 'function') ? await fbUser.getIdToken() : '';
            if (!idToken) return { ok: false, error: 'Please sign in again.' };
            const res = await fetchWithTimeout(config.deleteEndpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${idToken}`
                },
                body: JSON.stringify({ publicId })
            }, 15000);
            if (!res.ok) return { ok: false, error: 'Couldn\'t delete photo. Please try again.' };
            recordActivity('delete', 1);
            return { ok: true };
        } catch (err) {
            return {
                ok: false,
                error: (err && err.name === 'AbortError') ? 'Request timed out. Please try again.' : 'Couldn\'t delete photo. Please try again.'
            };
        }
    }

    function openGallery(photoList, startIndex, options) {
        injectStyles();
        const opts = options || {};
        const list = (Array.isArray(photoList) ? photoList : []).filter(p => p && p.url).slice();
        if (!list.length) return;
        recordActivity('read', 1);

        const details = opts.details || null;
        const allowDelete = Boolean(opts.allowDelete);
        const onDelete = typeof opts.onDelete === 'function' ? opts.onDelete : null;

        let idx = Math.max(0, Math.min(list.length - 1, Number(startIndex) || 0));
        let zoom = 1;
        let panX = 0;
        let panY = 0;
        let dragging = false;
        let dragStartX = 0;
        let dragStartY = 0;
        let pinchStartDist = 0;
        let pinchStartZoom = 1;
        let lastTapTime = 0;

        const existing = document.getElementById('cp-lightbox');
        if (existing) existing.remove();

        const wrap = document.createElement('div');
        wrap.id = 'cp-lightbox';
        wrap.className = 'cp-lightbox';

        const detailItemsHtml = details ? [
            { lbl: 'Reg No', val: details.regNo, full: false },
            { lbl: 'R/O No', val: details.roNo, full: false },
            { lbl: 'Claim Type', val: details.claimType, full: false },
            { lbl: 'Amount', val: details.amount, full: false },
            { lbl: 'Causal Part', val: details.causalPart, full: false },
            { lbl: 'Prod Date', val: details.prodDate, full: false },
            { lbl: 'Part Desc', val: details.partDesc, full: true },
            { lbl: 'Findings', val: details.findings, full: true },
            { lbl: 'Optional Remark', val: details.remark, full: true }
        ].filter(x => x.val && x.val !== '-').map(x =>
            `<div class="cp-detail-item${x.full ? ' full' : ''}"><span class="cp-d-lbl">${escHtml(x.lbl)}</span><span class="cp-d-val">${escHtml(x.val)}</span></div>`
        ).join('') : '';

        function renderCard() {
            const p = list[idx];
            if (!p) { wrap.remove(); return; }
            zoom = 1; panX = 0; panY = 0;

            wrap.innerHTML = `
                <div class="cp-card${details ? '' : ' cp-no-details'}">
                    <div class="cp-stage-col">
                        <div class="cp-stage" id="cp-stage">
                            <span class="cp-counter-pill">${idx + 1} / ${list.length}</span>
                            <div class="cp-stage-loader" id="cp-stage-loader">
                                <div class="cp-stage-ring"></div>
                                <span>Loading photo...</span>
                            </div>
                            <img id="cp-stage-img" class="loading" src="${escHtml(p.url)}" alt="${escHtml(p.name || 'Claim photo')}" draggable="false">
                            <div class="cp-zoom-bar">
                                <button type="button" class="cp-z-btn" id="cp-z-out" title="Zoom out">−</button>
                                <span class="cp-z-val" id="cp-z-val">100%</span>
                                <button type="button" class="cp-z-btn" id="cp-z-in" title="Zoom in">+</button>
                                <button type="button" class="cp-z-btn" id="cp-z-reset" title="Reset zoom">↺</button>
                            </div>
                        </div>
                        <div class="cp-stage-footer">
                            ${list.length > 1 ? `<button type="button" class="cp-lb-btn" id="cp-lb-prev">← Prev</button>` : ''}
                            <button type="button" class="cp-lb-btn primary" id="cp-lb-dl">Download</button>
                            ${allowDelete ? `<button type="button" class="cp-lb-btn danger" id="cp-lb-del">Delete</button>` : ''}
                            ${list.length > 1 ? `<button type="button" class="cp-lb-btn" id="cp-lb-next">Next →</button>` : ''}
                            ${!details ? `<button type="button" class="cp-lb-btn" id="cp-lb-close">Close</button>` : ''}
                        </div>
                    </div>
                    ${details ? `
                    <div class="cp-details-col">
                        <div class="cp-details-head">
                            <div>
                                <h3 class="cp-details-claim">${escHtml(details.claimNo || 'Claim Details')}</h3>
                                ${details.statusLabel ? `<p class="cp-details-sub">${escHtml(details.statusLabel)}</p>` : ''}
                            </div>
                            <button type="button" class="cp-close-x" id="cp-lb-close" title="Close">✕</button>
                        </div>
                        <div class="cp-detail-grid">${detailItemsHtml || '<div class="cp-detail-item full"><span class="cp-d-val">No details available.</span></div>'}</div>
                    </div>` : ''}
                </div>
            `;

            const img = wrap.querySelector('#cp-stage-img');
            const stageLoader = wrap.querySelector('#cp-stage-loader');
            const stage = wrap.querySelector('#cp-stage');
            const zVal = wrap.querySelector('#cp-z-val');

            const hideStageLoader = () => {
                img.classList.remove('loading');
                if (stageLoader) stageLoader.classList.add('hidden');
            };
            if (img.complete && img.naturalWidth > 0) hideStageLoader();
            else {
                img.addEventListener('load', hideStageLoader, { once: true });
                img.addEventListener('error', () => {
                    if (stageLoader) {
                        stageLoader.innerHTML = `<span style="color:#f87171;">Unable to load photo</span>`;
                    }
                }, { once: true });
            }

            const applyZoom = () => {
                if (zoom <= 1) { zoom = 1; panX = 0; panY = 0; }
                if (zoom > 4) zoom = 4;
                img.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
                img.classList.toggle('zoomed', zoom > 1);
                zVal.textContent = `${Math.round(zoom * 100)}%`;
            };

            wrap.querySelector('#cp-z-in').addEventListener('click', (e) => { e.stopPropagation(); zoom = Math.min(4, zoom + 0.5); applyZoom(); });
            wrap.querySelector('#cp-z-out').addEventListener('click', (e) => { e.stopPropagation(); zoom = Math.max(1, zoom - 0.5); applyZoom(); });
            wrap.querySelector('#cp-z-reset').addEventListener('click', (e) => { e.stopPropagation(); zoom = 1; panX = 0; panY = 0; applyZoom(); });

            // PC wheel zoom
            stage.addEventListener('wheel', (e) => {
                e.preventDefault();
                zoom = e.deltaY < 0 ? Math.min(4, zoom + 0.25) : Math.max(1, zoom - 0.25);
                applyZoom();
            }, { passive: false });

            // Double click zoom (PC)
            img.addEventListener('dblclick', (e) => {
                e.stopPropagation();
                zoom = zoom > 1 ? 1 : 2.2;
                panX = 0; panY = 0;
                applyZoom();
            });

            // PC drag to pan
            img.addEventListener('mousedown', (e) => {
                if (zoom <= 1) return;
                e.preventDefault();
                dragging = true;
                dragStartX = e.clientX - panX;
                dragStartY = e.clientY - panY;
                img.classList.add('dragging');
            });
            window.addEventListener('mousemove', onMouseMove);
            window.addEventListener('mouseup', onMouseUp);

            // Mobile pinch & double-tap zoom + drag pan
            stage.addEventListener('touchstart', (e) => {
                if (e.touches.length === 2) {
                    const dx = e.touches[0].clientX - e.touches[1].clientX;
                    const dy = e.touches[0].clientY - e.touches[1].clientY;
                    pinchStartDist = Math.hypot(dx, dy);
                    pinchStartZoom = zoom;
                } else if (e.touches.length === 1) {
                    const now = Date.now();
                    if (now - lastTapTime < 280) {
                        zoom = zoom > 1 ? 1 : 2.2;
                        panX = 0; panY = 0;
                        applyZoom();
                        lastTapTime = 0;
                        return;
                    }
                    lastTapTime = now;
                    if (zoom > 1) {
                        dragging = true;
                        dragStartX = e.touches[0].clientX - panX;
                        dragStartY = e.touches[0].clientY - panY;
                        img.classList.add('dragging');
                    }
                }
            }, { passive: true });
            stage.addEventListener('touchmove', (e) => {
                if (e.touches.length === 2 && pinchStartDist > 0) {
                    e.preventDefault();
                    const dx = e.touches[0].clientX - e.touches[1].clientX;
                    const dy = e.touches[0].clientY - e.touches[1].clientY;
                    const dist = Math.hypot(dx, dy);
                    zoom = Math.max(1, Math.min(4, pinchStartZoom * (dist / pinchStartDist)));
                    applyZoom();
                } else if (e.touches.length === 1 && dragging && zoom > 1) {
                    e.preventDefault();
                    panX = e.touches[0].clientX - dragStartX;
                    panY = e.touches[0].clientY - dragStartY;
                    applyZoom();
                }
            }, { passive: false });
            stage.addEventListener('touchend', () => {
                dragging = false;
                pinchStartDist = 0;
                img.classList.remove('dragging');
            });

            const prevBtn = wrap.querySelector('#cp-lb-prev');
            const nextBtn = wrap.querySelector('#cp-lb-next');
            const dlBtn = wrap.querySelector('#cp-lb-dl');
            const delBtn = wrap.querySelector('#cp-lb-del');
            const closeBtn = wrap.querySelector('#cp-lb-close');

            if (dlBtn) dlBtn.addEventListener('click', (e) => { e.stopPropagation(); triggerAnimatedDownload(p, dlBtn, false); });

            if (prevBtn) prevBtn.addEventListener('click', (e) => { e.stopPropagation(); cleanupListeners(); idx = (idx - 1 + list.length) % list.length; renderCard(); });
            if (nextBtn) nextBtn.addEventListener('click', (e) => { e.stopPropagation(); cleanupListeners(); idx = (idx + 1) % list.length; renderCard(); });
            if (closeBtn) closeBtn.addEventListener('click', (e) => { e.stopPropagation(); cleanupListeners(); wrap.remove(); });

            if (delBtn) {
                delBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const removed = list[idx];
                    if (!removed) return;
                    const doDelete = async () => {
                        delBtn.classList.add('deleting');
                        delBtn.innerHTML = `<span class="cp-mini-spin"></span><span>Deleting...</span>`;
                        img.style.transition = 'opacity 0.24s ease, transform 0.24s ease';
                        img.style.opacity = '0';
                        img.style.transform = 'scale(0.86)';
                        const targetId = removed.publicId || removed.url;
                        if (removed.publicId && config.deleteEndpoint) {
                            const delRes = await remoteDelete(removed.publicId);
                            if (!delRes || !delRes.ok) {
                                img.style.opacity = '1';
                                img.style.transform = '';
                                delBtn.classList.remove('deleting');
                                delBtn.textContent = 'Delete';
                                showPhotoToast((delRes && delRes.error) || 'Couldn\'t delete photo.', true);
                                return;
                            }
                        }
                        // Always strip the link from Firestore & local cache too
                        await removePhotoLinkFromFirestore(
                            (details && details.claimNo) || currentClaimNo,
                            targetId,
                            (opts && opts.auditKey) || ''
                        );
                        await new Promise(r => setTimeout(r, 220));
                        list.splice(idx, 1);
                        if (onDelete) onDelete(removed, list.slice());
                        cleanupListeners();
                        wrap.remove();
                        if (typeof window.showAppAlert === 'function') {
                            window.showAppAlert('Photo deleted successfully.');
                        } else {
                            showPhotoToast('Photo deleted successfully');
                        }
                    };
                    if (typeof window.showAppConfirm === 'function') {
                        window.showAppConfirm('Delete this photo from the claim?', doDelete);
                    } else if (confirm('Delete this photo from the claim?')) {
                        doDelete();
                    }
                });
            }

            function onMouseMove(e) {
                if (!dragging || zoom <= 1) return;
                panX = e.clientX - dragStartX;
                panY = e.clientY - dragStartY;
                applyZoom();
            }
            function onMouseUp() {
                if (!dragging) return;
                dragging = false;
                img.classList.remove('dragging');
            }
            function cleanupListeners() {
                window.removeEventListener('mousemove', onMouseMove);
                window.removeEventListener('mouseup', onMouseUp);
            }
            wrap._cleanup = cleanupListeners;
        }

        wrap.addEventListener('click', (e) => {
            if (e.target === wrap) {
                if (wrap._cleanup) wrap._cleanup();
                wrap.remove();
            }
        });

        renderCard();
        document.body.appendChild(wrap);
    }

    function openLightbox(photo) {
        const i = photos.indexOf(photo);
        openGallery(photos, i >= 0 ? i : 0, {
            allowDelete: true,
            details: { claimNo: currentClaimNo },
            onDelete: (removed, remaining) => {
                photos = remaining;
                renderGrid();
                if (typeof onChangedCallback === 'function') onChangedCallback(currentClaimNo, photos.slice());
                setStatus('Photo deleted. Tap Save Audit Entry to update claim.', false);
            }
        });
    }

    function appendPhotoBadge(cell, entry, options) {
        if (!cell || !entry || !Array.isArray(entry.photos)) return;
        const valid = entry.photos.filter(p => p && p.url);
        if (!valid.length) return;
        const existingText = cell.textContent || '';
        const rowWrap = document.createElement('div');
        rowWrap.className = 'cp-find-row';
        const textSpan = document.createElement('span');
        textSpan.className = 'cp-find-text';
        textSpan.textContent = existingText;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cp-table-badge';
        btn.title = `View ${valid.length} photo${valid.length > 1 ? 's' : ''}`;
        btn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg> ${valid.length}`;
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            injectStyles();
            openGallery(valid, 0, options || { allowDelete: false });
        });
        rowWrap.appendChild(textSpan);
        rowWrap.appendChild(btn);
        cell.textContent = '';
        cell.appendChild(rowWrap);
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
                <img src="${escHtml(p.url)}" alt="Photo ${idx + 1}" loading="lazy">
                <div class="cp-thumb-bar">
                    <button type="button" class="cp-icon-btn dl" title="Download">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                            <polyline points="7 10 12 15 17 10"></polyline>
                            <line x1="12" y1="15" x2="12" y2="3"></line>
                        </svg>
                    </button>
                    <button type="button" class="cp-icon-btn del" title="Remove">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                </div>
            `;
            card.querySelector('img').addEventListener('click', () => openLightbox(p));
            card.querySelector('.dl').addEventListener('click', (e) => {
                e.stopPropagation();
                triggerAnimatedDownload(p, e.currentTarget, true);
            });
            card.querySelector('.del').addEventListener('click', async (e) => {
                e.stopPropagation();
                const delEl = e.currentTarget;
                const origDelHtml = delEl.innerHTML;
                const removed = photos[idx];
                delEl.innerHTML = `<span class="cp-mini-spin"></span>`;
                const targetId = removed && (removed.publicId || removed.url);
                if (removed && removed.publicId && config.deleteEndpoint) {
                    const delRes = await remoteDelete(removed.publicId);
                    if (!delRes || !delRes.ok) {
                        delEl.innerHTML = origDelHtml;
                        const errMsg = (delRes && delRes.error) || 'Couldn\'t delete photo.';
                        setStatus(errMsg, true);
                        showPhotoToast(errMsg, true);
                        return;
                    }
                }
                await removePhotoLinkFromFirestore(currentClaimNo, targetId, '');
                card.classList.add('removing');
                await new Promise(r => setTimeout(r, 240));
                photos.splice(idx, 1);
                renderGrid();
                if (typeof onChangedCallback === 'function') onChangedCallback(currentClaimNo, photos.slice());
                showPhotoToast('Photo deleted');
                setStatus('Photo deleted.', false);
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

    function loadEntry(claimNo, entry, options) {
        init();
        ensureMounted();
        currentClaimNo = String(claimNo || '').trim().toUpperCase();
        onChangedCallback = (options && typeof options.onChanged === 'function') ? options.onChanged : null;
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
        version: '1.8.0',
        config,
        init,
        loadEntry,
        getEntryPhotos,
        openGallery,
        appendPhotoBadge,
        getActivity,
        recordActivity,
        remoteDelete,
        removePhotoLinkFromFirestore,
        resetSessionCache,
        triggerAnimatedDownload,
        showPhotoToast
    };
}));
