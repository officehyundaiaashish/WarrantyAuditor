/**
 * WarrantyAuditor — Vercel Serverless Function: Real-Time Storage & API Usage Fetcher
 * Endpoint: GET /api/cloudinary-usage
 *
 * Verifies the caller's Firebase Auth ID Token, reads real-time quota metrics
 * server-side using encrypted Vercel environment variables, and returns ONLY
 * sanitized generic percentages & byte counts (never exposing provider names,
 * keys, secrets, or internal URLs).
 */

const crypto = require('crypto');

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const DEFAULT_PROJECT_ID = 'warranty-auditor';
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
        return res.status(500).json({ error: 'Usage service not configured' });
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
        const usageRes = await fetch(
            `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/usage`,
            { headers: { Authorization: `Basic ${basic}` } }
        );
        if (!usageRes.ok) {
            return res.status(502).json({ error: 'Unable to retrieve usage metrics' });
        }
        const d = await usageRes.json();

        const creditUsed = Number((d.credits && d.credits.usage) || 0);
        const creditLimit = Number((d.credits && d.credits.limit) || 25);
        const creditPct = creditLimit > 0 ? Math.min(100, Number(((creditUsed / creditLimit) * 100).toFixed(2))) : 0;

        // Admin API rate limit / request usage + exact server reset timestamp
        const rateRemaining = Number(usageRes.headers.get('x-featureratelimit-remaining') || 500);
        const rateLimit = Number(usageRes.headers.get('x-featureratelimit-limit') || 500);
        const resetHeader = usageRes.headers.get('x-featureratelimit-reset') || '';
        const parsedResetMs = resetHeader ? Date.parse(resetHeader) : NaN;
        const resetAtMs = !isNaN(parsedResetMs)
            ? parsedResetMs
            : (Math.ceil(Date.now() / (60 * 60 * 1000)) * (60 * 60 * 1000));
        const resetAt = new Date(resetAtMs).toISOString();
        const remainingSec = Math.max(0, Math.ceil((resetAtMs - Date.now()) / 1000));
        const apiUsed = Math.max(0, rateLimit - rateRemaining);
        const apiPct = rateLimit > 0 ? Math.min(100, Number(((apiUsed / rateLimit) * 100).toFixed(2))) : 0;

        const storageBytes = Number((d.storage && d.storage.usage) || 0);
        const bandwidthBytes = Number((d.bandwidth && d.bandwidth.usage) || 0);
        const objects = Number((d.objects && d.objects.usage) || 0);

        return res.status(200).json({
            ok: true,
            fetchedAt: new Date().toISOString(),
            credits: {
                used: Number(creditUsed.toFixed(2)),
                limit: creditLimit,
                pct: creditPct
            },
            api: {
                used: apiUsed,
                limit: rateLimit,
                pct: apiPct,
                resetAt,
                remainingSec
            },
            storage: {
                usedBytes: storageBytes,
                limitBytes: creditLimit * 1024 * 1024 * 1024
            },
            bandwidth: {
                usedBytes: bandwidthBytes
            },
            objects
        });
    } catch (_) {
        return res.status(500).json({ error: 'Unable to retrieve usage metrics' });
    }
};
