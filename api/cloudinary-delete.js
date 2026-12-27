/**
 * WarrantyAuditor — Vercel Serverless Function: Secure Cloudinary Photo Deleter
 * Endpoint: POST /api/cloudinary-delete
 *
 * Keeps your Cloudinary API Secret OFF the browser and OFF Firestore.
 * Verifies the caller's Firebase ID Token for project "warranty-auditor" before
 * deleting any image inside the "warranty-auditor/" folder.
 *
 * Required Vercel Environment Variables (Settings → Environment Variables):
 *   - CLOUDINARY_CLOUD_NAME   (e.g. sbrb4ukw)
 *   - CLOUDINARY_API_KEY      (e.g. 375749929527851)
 *   - CLOUDINARY_API_SECRET   (your freshly rotated API Secret)
 *   - ALLOWED_ORIGIN          (optional, defaults to https://officehyundaiaashish.github.io)
 *   - FIREBASE_PROJECT_ID     (optional, defaults to warranty-auditor)
 */

const crypto = require('crypto');

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const DEFAULT_PROJECT_ID = 'warranty-auditor';
const DEFAULT_ORIGINS = [
    'https://warranty-auditor.vercel.app',
    'https://officehyundaiaashish.github.io'
];
const ALLOWED_PREFIX = 'warranty-auditor/';

let cachedKeys = null;
let cachedKeysExp = 0;

function setCorsHeaders(res, reqOrigin) {
    const extra = process.env.ALLOWED_ORIGIN ? [process.env.ALLOWED_ORIGIN] : [];
    const allowedList = [...DEFAULT_ORIGINS, ...extra];
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(reqOrigin || '');
    const origin = (allowedList.includes(reqOrigin) || isLocal) ? reqOrigin : allowedList[0];
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Vary', 'Origin');
}

function b64UrlToBuffer(str) {
    const pad = '='.repeat((4 - (str.length % 4)) % 4);
    return Buffer.from((str + pad).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

async function getGoogleJwks() {
    const now = Date.now();
    if (cachedKeys && now < cachedKeysExp) return cachedKeys;
    const r = await fetch(GOOGLE_JWKS_URL);
    if (!r.ok) throw new Error('Failed to load Firebase public keys');
    const data = await r.json();
    cachedKeys = data.keys || [];
    cachedKeysExp = now + 55 * 60 * 1000;
    return cachedKeys;
}

async function verifyFirebaseIdToken(token, projectId) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) throw new Error('Invalid token format');

    const header = JSON.parse(b64UrlToBuffer(parts[0]).toString('utf8'));
    const payload = JSON.parse(b64UrlToBuffer(parts[1]).toString('utf8'));
    const nowSec = Math.floor(Date.now() / 1000);

    if (header.alg !== 'RS256' || !header.kid) throw new Error('Unsupported token algorithm');
    if (payload.aud !== projectId) throw new Error('Invalid token audience');
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('Invalid token issuer');
    if (!payload.sub || typeof payload.sub !== 'string') throw new Error('Missing token subject');
    if (!payload.exp || payload.exp < nowSec) throw new Error('Token expired');

    const keys = await getGoogleJwks();
    const jwk = keys.find(k => k.kid === header.kid);
    if (!jwk) throw new Error('Signing key not found');

    const pubKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const valid = verifier.verify(pubKey, b64UrlToBuffer(parts[2]));
    if (!valid) throw new Error('Invalid token signature');
    return payload;
}

module.exports = async function handler(req, res) {
    const reqOrigin = req.headers.origin || '';
    setCorsHeaders(res, reqOrigin);

    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    if (!cloudName || !apiKey || !apiSecret) {
        return res.status(500).json({ error: 'Server missing Cloudinary env vars' });
    }

    // 1. Verify Firebase Auth ID Token
    const auth = req.headers.authorization || '';
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (!match) return res.status(401).json({ error: 'Missing Authorization Bearer token' });

    try {
        await verifyFirebaseIdToken(match[1], process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID);
    } catch (err) {
        return res.status(401).json({ error: 'Unauthorized: ' + (err.message || 'invalid token') });
    }

    // 2. Validate publicId (strictly restricted to warranty-auditor/ folder)
    let body = req.body || {};
    if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch (_) { body = {}; }
    }
    const publicId = String(body.publicId || '').trim();
    if (!publicId || !publicId.startsWith(ALLOWED_PREFIX)) {
        return res.status(400).json({ error: 'Invalid publicId' });
    }

    // 3. Sign & call Cloudinary destroy API
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = crypto
        .createHash('sha1')
        .update(`public_id=${publicId}&timestamp=${timestamp}${apiSecret}`)
        .digest('hex');

    const form = new URLSearchParams({
        public_id: publicId,
        timestamp: String(timestamp),
        api_key: apiKey,
        signature
    });

    const cldRes = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/destroy`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form.toString()
        }
    );
    const cldData = await cldRes.json().catch(() => ({}));
    if (!cldRes.ok) {
        return res.status(502).json({ error: (cldData.error && cldData.error.message) || 'Cloudinary destroy failed' });
    }

    // 4. Best-effort cleanup of now-empty claim subfolder (never deletes root folder)
    let folderDeleted = false;
    const lastSlash = publicId.lastIndexOf('/');
    const folderPath = lastSlash > 0 ? publicId.slice(0, lastSlash) : '';
    if (folderPath && folderPath.startsWith(ALLOWED_PREFIX) && folderPath !== ALLOWED_PREFIX.slice(0, -1)) {
        try {
            const basic = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
            const encodedFolder = folderPath.split('/').map(encodeURIComponent).join('/');
            const fRes = await fetch(
                `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/folders/${encodedFolder}`,
                { method: 'DELETE', headers: { Authorization: `Basic ${basic}` } }
            );
            folderDeleted = fRes.ok;
        } catch (_) {}
    }

    return res.status(200).json({ ok: true, result: cldData.result || 'unknown', folderDeleted });
};
