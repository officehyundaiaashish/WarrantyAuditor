/**
 * WarrantyAuditor — Vercel Serverless Function: Real-Time Uploaded Photos List
 * Endpoint: GET /api/cloudinary-list
 *
 * Verifies the caller's Firebase Auth ID Token, lists the ACTUAL currently
 * existing images inside the "warranty-auditor/" folder in 1 single API call
 * (0 database reads!), and returns sanitized generic JSON with no provider names.
 */

const crypto = require('crypto');

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const DEFAULT_PROJECT_ID = 'warranty-auditor';
const ALLOWED_PREFIX = 'warranty-auditor/';
const DEFAULT_ORIGINS = [
    'https://warranty-auditor.vercel.app',
    'https://officehyundaiaashish.github.io'
];

let cachedKeys = null;
let cachedKeysExp = 0;

function setCorsHeaders(res, reqOrigin) {
    const extra = process.env.ALLOWED_ORIGIN ? [process.env.ALLOWED_ORIGIN] : [];
    const allowedList = [...DEFAULT_ORIGINS, ...extra];
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(reqOrigin || '');
    const origin = (allowedList.includes(reqOrigin) || isLocal) ? reqOrigin : allowedList[0];
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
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
    if (!r.ok) throw new Error('Failed to load verification keys');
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
    if (!verifier.verify(pubKey, b64UrlToBuffer(parts[2]))) {
        throw new Error('Invalid token signature');
    }
    return payload;
}

module.exports = async function handler(req, res) {
    setCorsHeaders(res, req.headers.origin || '');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    if (!cloudName || !apiKey || !apiSecret) {
        return res.status(500).json({ error: 'Media list service not configured' });
    }

    const auth = req.headers.authorization || '';
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (!match) return res.status(401).json({ error: 'Unauthorized' });

    try {
        await verifyFirebaseIdToken(match[1], process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID);
    } catch (_) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    try {
        const basic = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
        const listRes = await fetch(
            `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/resources/image/upload?prefix=${encodeURIComponent(ALLOWED_PREFIX)}&max_results=500`,
            { headers: { Authorization: `Basic ${basic}` } }
        );
        if (!listRes.ok) {
            return res.status(502).json({ error: 'Unable to retrieve media list' });
        }
        const data = await listRes.json();
        const resources = Array.isArray(data.resources) ? data.resources : [];

        const items = resources
            .filter(r => r && r.public_id && r.secure_url && r.public_id.startsWith(ALLOWED_PREFIX))
            .map(r => {
                // Extract claimNo from folder structure: warranty-auditor/{CLAIM_NO}/{file}
                const rel = r.public_id.slice(ALLOWED_PREFIX.length);
                const segs = rel.split('/');
                const claimNo = segs.length > 1 ? segs[0] : 'Unassigned';
                const baseName = segs[segs.length - 1] || 'photo';
                const ext = r.format ? `.${r.format}` : '.jpg';
                return {
                    publicId: r.public_id,
                    claimNo,
                    url: r.secure_url,
                    bytes: Number(r.bytes || 0),
                    name: `${baseName}${ext}`,
                    uploadedAt: r.created_at || ''
                };
            });

        return res.status(200).json({
            ok: true,
            fetchedAt: new Date().toISOString(),
            items
        });
    } catch (_) {
        return res.status(500).json({ error: 'Unable to retrieve media list' });
    }
};
