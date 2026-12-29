/**
 * WarrantyAuditor — Vercel Serverless Function: Server-Verified Password Reset
 * Endpoint: POST /api/password-reset
 *
 * Actions:
 *   - request   (public):      User submits forgot-password request. Encrypted with
 *                              AES-256-GCM in server-only `passwordResetRequests/{UID}`.
 *                              Plaintext passwords are NEVER written to Firestore.
 *   - approve   (master only): Admin approves pending request. Server decrypts in memory
 *                              and updates the real Firebase Auth password via Identity
 *                              Toolkit Admin API, then deletes the request doc.
 *   - reject    (master only): Admin rejects/clears a pending request.
 *   - admin-set      (master only): Admin immediately updates a user's real Firebase Auth
 *                                   password via Identity Toolkit Admin API.
 *   - master-recover (recovery key): Self-service Master ID recovery verified against the
 *                                   offline Master Recovery Key (SHA-256 hash stored in
 *                                   MASTER_RECOVERY_KEY_HASH). Rate-limited server-side.
 *
 * Required Vercel Environment Variables (Settings → Environment Variables):
 *   - FIREBASE_SERVICE_ACCOUNT_JSON  (JSON string of Firebase Service Account key)
 *     OR the pair:
 *   - FIREBASE_CLIENT_EMAIL          (service account email)
 *   - FIREBASE_PRIVATE_KEY           (PEM private key, \n escaped OK)
 *   - PASSWORD_RESET_ENC_KEY         (strong random server secret for AES-256-GCM)
 *   - MASTER_RECOVERY_KEY_HASH       (SHA-256 hex hash of offline Master Recovery Key)
 *   - FIREBASE_PROJECT_ID            (optional, defaults to warranty-auditor)
 *   - ALLOWED_ORIGIN                 (optional, extra CORS origin)
 *
 * Security notes:
 *   - Zero npm dependencies (uses Node built-in `crypto` and `fetch`).
 *   - Never exposes plaintext passwords to Firestore or client responses.
 *   - Verifies Firebase Auth ID Token RS256 signature against Google JWKS AND checks
 *     caller's Firestore profile (`status !== 'blocked'` and `role === 'master'` or
 *     `screen-users` permission) on every admin action.
 *   - Rate-limits unauthenticated reset requests per account (max 3 / hour).
 *   - Always returns generic responses for missing/blocked/master accounts on `request`
 *     to prevent user enumeration.
 */

const crypto = require('crypto');

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DEFAULT_PROJECT_ID = 'warranty-auditor';
const DEFAULT_ORIGINS = [
    'https://warranty-auditor.vercel.app',
    'https://officehyundaiaashish.github.io'
];

const COMMON_PASSWORDS = new Set([
    'password', 'password1', 'password123', '123456', '12345678', '1234567890',
    'qwerty', 'abc123', 'letmein', 'welcome', 'admin', 'admin123', 'iloveyou',
    'sunshine', 'monkey', 'shadow', 'master', 'dragon', 'passw0rd', '111111', '000000'
]);

const RATE_LIMIT_MAX = 3;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour

const MASTER_MAX_FAILS = 5;
const MASTER_LOCK_MS = 60 * 60 * 1000; // 1 hour lockout after 5 failed attempts

// ── Recovery Key helper (zero dependencies) ──
function timingSafeEqualStr(a, b) {
    const ba = Buffer.from(String(a || ''), 'utf8');
    const bb = Buffer.from(String(b || ''), 'utf8');
    if (ba.length !== bb.length) return false;
    return crypto.timingSafeEqual(ba, bb);
}

function createRecoveryToken(dealerID, secret, ttlMs = 5 * 60 * 1000) {
    const exp = Date.now() + ttlMs;
    const payload = b64UrlEncode(JSON.stringify({ dealerID, exp, purpose: 'master-recover' }));
    const sig = crypto.createHmac('sha256', String(secret)).update(payload).digest('base64')
        .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    return `${payload}.${sig}`;
}

function verifyRecoveryToken(token, dealerID, secret, nowMs = Date.now()) {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return false;
    const [payload, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', String(secret)).update(payload).digest('base64')
        .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    if (!timingSafeEqualStr(sig, expectedSig)) return false;
    try {
        const data = JSON.parse(b64UrlToBuffer(payload).toString('utf8'));
        return data.purpose === 'master-recover'
            && data.dealerID === dealerID
            && Number(data.exp) > nowMs;
    } catch (_) {
        return false;
    }
}

function verifyRecoveryKeyHash(rawKey, expectedHexHash) {
    const normalized = String(rawKey || '').trim().toUpperCase();
    const expected = String(expectedHexHash || '').trim().toLowerCase();
    if (!normalized || !/^[a-f0-9]{64}$/.test(expected)) return false;
    const actual = crypto.createHash('sha256').update(normalized).digest('hex');
    return timingSafeEqualStr(actual, expected);
}

let cachedKeys = null;
let cachedKeysExp = 0;
let cachedSaToken = null;
let cachedSaTokenExp = 0;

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

function b64UrlEncode(input) {
    return Buffer.from(input).toString('base64')
        .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function b64UrlToBuffer(str) {
    const pad = '='.repeat((4 - (str.length % 4)) % 4);
    return Buffer.from((str + pad).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function validateDealerId(raw) {
    const id = String(raw || '').trim().toUpperCase();
    if (!id || id.length > 50 || !/^[A-Z0-9._-]+$/.test(id)) return null;
    return id;
}

function validatePasswordPolicy(pwd) {
    const s = String(pwd || '');
    if (s.length < 8) return 'Password must be at least 8 characters.';
    if (s.length > 128) return 'Password must be 128 characters or fewer.';
    if (!/[a-zA-Z]/.test(s)) return 'Password must contain at least one letter (A-Z).';
    if (!/[0-9]/.test(s)) return 'Password must contain at least one number (0-9).';
    if (COMMON_PASSWORDS.has(s.toLowerCase())) {
        return 'This password is too common. Choose a more unique password.';
    }
    return null;
}

function deriveEncryptionKey(secret) {
    return crypto.createHash('sha256').update(String(secret)).digest();
}

function encryptPassword(plaintext, secret) {
    const key = deriveEncryptionKey(secret);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
        ciphertext: ct.toString('base64'),
        iv: iv.toString('base64'),
        tag: tag.toString('base64')
    };
}

function decryptPassword(enc, secret) {
    const key = deriveEncryptionKey(secret);
    const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(enc.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(enc.tag, 'base64'));
    const pt = Buffer.concat([
        decipher.update(Buffer.from(enc.ciphertext, 'base64')),
        decipher.final()
    ]);
    return pt.toString('utf8');
}

function loadServiceAccount() {
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        const parsed = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
        if (!parsed.client_email || !parsed.private_key) {
            throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON missing client_email or private_key');
        }
        return {
            clientEmail: parsed.client_email,
            privateKey: String(parsed.private_key).replace(/\\n/g, '\n'),
            projectId: parsed.project_id || process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID
        };
    }
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY
        ? String(process.env.FIREBASE_PRIVATE_KEY).replace(/\\n/g, '\n')
        : '';
    if (!clientEmail || !privateKey) {
        throw new Error('Server missing Firebase Service Account env vars');
    }
    return {
        clientEmail,
        privateKey,
        projectId: process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID
    };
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
    if (!verifier.verify(pubKey, b64UrlToBuffer(parts[2]))) {
        throw new Error('Invalid token signature');
    }
    return payload;
}

async function getServiceAccountAccessToken(sa) {
    const now = Date.now();
    if (cachedSaToken && now < cachedSaTokenExp) return cachedSaToken;

    const iat = Math.floor(now / 1000);
    const exp = iat + 3600;
    const header = b64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = b64UrlEncode(JSON.stringify({
        iss: sa.clientEmail,
        scope: [
            'https://www.googleapis.com/auth/datastore',
            'https://www.googleapis.com/auth/identitytoolkit'
        ].join(' '),
        aud: OAUTH_TOKEN_URL,
        iat,
        exp
    }));

    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${claims}`);
    signer.end();
    const signature = signer.sign(sa.privateKey);
    const assertion = `${header}.${claims}.${b64UrlEncode(signature)}`;

    const res = await fetch(OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion
        }).toString()
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
        throw new Error(data.error_description || data.error || 'Failed to get service account token');
    }
    cachedSaToken = data.access_token;
    cachedSaTokenExp = now + (Math.max(60, (data.expires_in || 3600) - 120)) * 1000;
    return cachedSaToken;
}

// ── Minimal Firestore REST helpers ──
function fromFsValue(v) {
    if (!v || typeof v !== 'object') return undefined;
    if ('stringValue' in v) return v.stringValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('nullValue' in v) return null;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFsValue);
    if ('mapValue' in v) {
        const out = {};
        const fields = v.mapValue.fields || {};
        for (const k of Object.keys(fields)) out[k] = fromFsValue(fields[k]);
        return out;
    }
    return undefined;
}

function toFsValue(val) {
    if (val === null || val === undefined) return { nullValue: null };
    if (typeof val === 'boolean') return { booleanValue: val };
    if (typeof val === 'number') {
        return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
    }
    if (typeof val === 'string') return { stringValue: val };
    if (Array.isArray(val)) return { arrayValue: { values: val.map(toFsValue) } };
    if (typeof val === 'object') {
        const fields = {};
        for (const k of Object.keys(val)) fields[k] = toFsValue(val[k]);
        return { mapValue: { fields } };
    }
    return { stringValue: String(val) };
}

function fsDocUrl(projectId, docPath) {
    return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${docPath}`;
}

async function fsGet(projectId, accessToken, docPath) {
    const res = await fetch(fsDocUrl(projectId, docPath), {
        headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Firestore GET failed (${res.status})`);
    const raw = await res.json();
    const out = {};
    const fields = raw.fields || {};
    for (const k of Object.keys(fields)) out[k] = fromFsValue(fields[k]);
    return out;
}

async function fsPatch(projectId, accessToken, docPath, setFields, deleteFields = []) {
    const mask = [
        ...Object.keys(setFields),
        ...deleteFields
    ];
    const qs = mask.map(f => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&');
    const fields = {};
    for (const k of Object.keys(setFields)) fields[k] = toFsValue(setFields[k]);
    const res = await fetch(`${fsDocUrl(projectId, docPath)}?${qs}`, {
        method: 'PATCH',
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ fields })
    });
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err.error && err.error.message) || `Firestore PATCH failed (${res.status})`);
    }
}

async function fsDelete(projectId, accessToken, docPath) {
    const res = await fetch(fsDocUrl(projectId, docPath), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (!res.ok && res.status !== 404) {
        throw new Error(`Firestore DELETE failed (${res.status})`);
    }
}

function hasMasterPrivilege(userData) {
    if (!userData || userData.status === 'blocked') return false;
    if (userData.role === 'master') return true;
    const perms = userData.permissions;
    if (Array.isArray(perms) && perms.includes('screen-users')) return true;
    if (perms && typeof perms === 'object' && Object.values(perms).includes('screen-users')) return true;
    return false;
}

async function updateFirebaseAuthPassword(projectId, accessToken, dealerID, newPassword) {
    const email = `${dealerID.toLowerCase()}@warrantyauditor.app`;
    const lookupRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:lookup`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ email: [email] })
        }
    );
    const lookupData = await lookupRes.json().catch(() => ({}));
    if (!lookupRes.ok) {
        throw new Error((lookupData.error && lookupData.error.message) || 'Auth user lookup failed');
    }
    const authUser = (lookupData.users || [])[0];
    if (!authUser || !authUser.localId) {
        const notFound = new Error(`Firebase Auth account not found for ${dealerID}`);
        notFound.statusCode = 404;
        throw notFound;
    }

    const updateRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:update`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                localId: authUser.localId,
                password: newPassword
            })
        }
    );
    const updateData = await updateRes.json().catch(() => ({}));
    if (!updateRes.ok) {
        throw new Error((updateData.error && updateData.error.message) || 'Failed to update Auth password');
    }
}

async function requireMasterAdmin(req, sa, accessToken) {
    const auth = req.headers.authorization || '';
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (!match) {
        const e = new Error('Missing Authorization Bearer token');
        e.statusCode = 401;
        throw e;
    }
    let payload;
    try {
        payload = await verifyFirebaseIdToken(match[1], sa.projectId);
    } catch (err) {
        const e = new Error('Unauthorized: ' + (err.message || 'invalid token'));
        e.statusCode = 401;
        throw e;
    }
    const callerEmail = String(payload.email || '').toLowerCase();
    if (!callerEmail.endsWith('@warrantyauditor.app')) {
        const e = new Error('Forbidden: invalid caller account');
        e.statusCode = 403;
        throw e;
    }
    const callerDealerId = callerEmail.split('@')[0].toUpperCase();
    const callerDoc = await fsGet(sa.projectId, accessToken, `users/${encodeURIComponent(callerDealerId)}`);
    if (!hasMasterPrivilege(callerDoc)) {
        const e = new Error('Forbidden: master admin permission required');
        e.statusCode = 403;
        throw e;
    }
    return callerDealerId;
}

const GENERIC_REQUEST_MSG = 'If this account is eligible, your request has been submitted.';

async function handler(req, res) {
    const reqOrigin = req.headers.origin || '';
    setCorsHeaders(res, reqOrigin);

    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    let body = req.body || {};
    if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch (_) { body = {}; }
    }
    const action = String(body.action || '').trim().toLowerCase();
    if (!['request', 'approve', 'reject', 'admin-set', 'master-verify', 'master-recover'].includes(action)) {
        return res.status(400).json({ error: 'Invalid action' });
    }

    const encKey = process.env.PASSWORD_RESET_ENC_KEY;
    if ((action === 'request' || action === 'approve' || action === 'master-verify' || action === 'master-recover') && (!encKey || encKey.length < 16)) {
        return res.status(500).json({ error: 'Server missing PASSWORD_RESET_ENC_KEY' });
    }
    const masterKeyHash = process.env.MASTER_RECOVERY_KEY_HASH;
    if ((action === 'master-verify' || action === 'master-recover') && (!masterKeyHash || !/^[a-f0-9]{64}$/i.test(masterKeyHash.trim()))) {
        return res.status(500).json({ error: 'Server missing MASTER_RECOVERY_KEY_HASH' });
    }

    let sa;
    try {
        sa = loadServiceAccount();
    } catch (err) {
        return res.status(500).json({ error: err.message });
    }

    let accessToken;
    try {
        accessToken = await getServiceAccountAccessToken(sa);
    } catch (err) {
        return res.status(500).json({ error: 'Server auth failed: ' + err.message });
    }

    try {
        const dealerID = validateDealerId(body.dealerID);
        if (!dealerID) return res.status(400).json({ error: 'Invalid User ID' });

        // ── ACTION: request (public forgot-password submission) ──
        if (action === 'request') {
            const pwdErr = validatePasswordPolicy(body.newPassword);
            if (pwdErr) return res.status(400).json({ error: pwdErr });

            const userDoc = await fsGet(sa.projectId, accessToken, `users/${encodeURIComponent(dealerID)}`);
            if (!userDoc || userDoc.status === 'blocked' || hasMasterPrivilege(userDoc)) {
                return res.status(200).json({ ok: true, message: GENERIC_REQUEST_MSG });
            }

            const existingReq = await fsGet(
                sa.projectId,
                accessToken,
                `passwordResetRequests/${encodeURIComponent(dealerID)}`
            );
            const nowMs = Date.now();
            if (existingReq && existingReq.status === 'pending' && userDoc.pendingPasswordReset === true) {
                return res.status(200).json({
                    ok: true,
                    alreadyPending: true,
                    message: 'A reset request is already pending approval.'
                });
            }

            let windowStart = existingReq ? Number(existingReq.windowStart || 0) : 0;
            let requestCount = existingReq ? Number(existingReq.requestCount || 0) : 0;
            if (!windowStart || nowMs - windowStart > RATE_LIMIT_WINDOW_MS) {
                windowStart = nowMs;
                requestCount = 0;
            }
            if (requestCount >= RATE_LIMIT_MAX) {
                return res.status(429).json({
                    error: 'Too many reset requests. Please try again later.'
                });
            }

            const encrypted = encryptPassword(String(body.newPassword), encKey);
            const nowIso = new Date(nowMs).toISOString();

            await fsPatch(
                sa.projectId,
                accessToken,
                `passwordResetRequests/${encodeURIComponent(dealerID)}`,
                {
                    dealerID,
                    status: 'pending',
                    ciphertext: encrypted.ciphertext,
                    iv: encrypted.iv,
                    tag: encrypted.tag,
                    requestedAt: nowIso,
                    windowStart,
                    requestCount: requestCount + 1
                }
            );

            // Flag user doc so Admin UI shows the Approve/Reject banner (NO password stored here)
            await fsPatch(
                sa.projectId,
                accessToken,
                `users/${encodeURIComponent(dealerID)}`,
                {
                    pendingPasswordReset: true,
                    pendingPasswordRequestedAt: nowIso
                },
                ['pendingNewPassword', 'pendingPasswordApproved']
            );

            return res.status(200).json({
                ok: true,
                message: 'Request sent! Awaiting administrator approval.'
            });
        }

        // ── ACTION: master-verify (Step 1: verify Master ID + offline Recovery Key) ──
        if (action === 'master-verify') {
            const recoveryKey = String(body.recoveryKey || '').trim();
            if (!recoveryKey) {
                return res.status(400).json({ error: 'Master Recovery Key is required.' });
            }

            const nowMs = Date.now();
            const guardPath = `masterResetGuards/${encodeURIComponent(dealerID)}`;
            const guard = (await fsGet(sa.projectId, accessToken, guardPath)) || {};
            if (Number(guard.lockedUntil || 0) > nowMs) {
                return res.status(429).json({
                    error: 'Too many failed recovery attempts. Master recovery is temporarily locked for 1 hour.'
                });
            }

            const keyOk = verifyRecoveryKeyHash(recoveryKey, masterKeyHash);
            const userDoc = await fsGet(sa.projectId, accessToken, `users/${encodeURIComponent(dealerID)}`);
            const isEligibleMaster = !!(
                userDoc &&
                userDoc.status !== 'blocked' &&
                hasMasterPrivilege(userDoc)
            );

            if (!keyOk || !isEligibleMaster) {
                const prevFails = Number(guard.windowStart || 0) && (nowMs - Number(guard.windowStart) <= MASTER_LOCK_MS)
                    ? Number(guard.failedAttempts || 0)
                    : 0;
                const nextFails = prevFails + 1;
                await fsPatch(sa.projectId, accessToken, guardPath, {
                    failedAttempts: nextFails,
                    windowStart: prevFails === 0 ? nowMs : Number(guard.windowStart),
                    lockedUntil: nextFails >= MASTER_MAX_FAILS ? (nowMs + MASTER_LOCK_MS) : 0,
                    lastFailedAt: new Date(nowMs).toISOString()
                });
                return res.status(403).json({ error: 'Master recovery verification failed.' });
            }

            await fsPatch(sa.projectId, accessToken, guardPath, {
                failedAttempts: 0,
                lockedUntil: 0,
                windowStart: 0
            });

            return res.status(200).json({
                ok: true,
                recoveryToken: createRecoveryToken(dealerID, encKey),
                message: 'Key verified. Set your new password.'
            });
        }

        // ── ACTION: master-recover (Step 2: reset using verified token or Recovery Key) ──
        if (action === 'master-recover') {
            const pwdErr = validatePasswordPolicy(body.newPassword);
            if (pwdErr) return res.status(400).json({ error: pwdErr });

            const recoveryToken = String(body.recoveryToken || '').trim();
            const recoveryKey = String(body.recoveryKey || '').trim();
            if (!recoveryToken && !recoveryKey) {
                return res.status(400).json({ error: 'Master verification is required.' });
            }

            const nowMs = Date.now();
            const guardPath = `masterResetGuards/${encodeURIComponent(dealerID)}`;
            const guard = (await fsGet(sa.projectId, accessToken, guardPath)) || {};
            const lockedUntil = Number(guard.lockedUntil || 0);
            if (lockedUntil > nowMs) {
                return res.status(429).json({
                    error: 'Too many failed recovery attempts. Master recovery is temporarily locked for 1 hour.'
                });
            }

            const recordFailure = async () => {
                const prevFails = Number(guard.windowStart || 0) && (nowMs - Number(guard.windowStart) <= MASTER_LOCK_MS)
                    ? Number(guard.failedAttempts || 0)
                    : 0;
                const nextFails = prevFails + 1;
                const nextWindow = prevFails === 0 ? nowMs : Number(guard.windowStart);
                await fsPatch(sa.projectId, accessToken, guardPath, {
                    failedAttempts: nextFails,
                    windowStart: nextWindow,
                    lockedUntil: nextFails >= MASTER_MAX_FAILS ? (nowMs + MASTER_LOCK_MS) : 0,
                    lastFailedAt: new Date(nowMs).toISOString()
                });
            };

            const authOk = recoveryToken
                ? verifyRecoveryToken(recoveryToken, dealerID, encKey, nowMs)
                : verifyRecoveryKeyHash(recoveryKey, masterKeyHash);
            const userDoc = await fsGet(sa.projectId, accessToken, `users/${encodeURIComponent(dealerID)}`);
            const isEligibleMaster = !!(
                userDoc &&
                userDoc.status !== 'blocked' &&
                hasMasterPrivilege(userDoc)
            );

            if (!authOk || !isEligibleMaster) {
                await recordFailure();
                return res.status(403).json({ error: 'Master recovery verification failed.' });
            }

            await updateFirebaseAuthPassword(sa.projectId, accessToken, dealerID, String(body.newPassword));

            const nowIso = new Date(nowMs).toISOString();
            await fsDelete(sa.projectId, accessToken, `passwordResetRequests/${encodeURIComponent(dealerID)}`).catch(() => {});
            await fsPatch(sa.projectId, accessToken, guardPath, {
                failedAttempts: 0,
                lockedUntil: 0,
                windowStart: 0,
                lastRecoveredAt: nowIso
            });
            await fsPatch(
                sa.projectId,
                accessToken,
                `users/${encodeURIComponent(dealerID)}`,
                { passwordLastChanged: nowIso },
                ['pendingPasswordReset', 'pendingPasswordRequestedAt', 'pendingNewPassword', 'pendingPasswordApproved']
            );

            return res.status(200).json({
                ok: true,
                dealerID,
                message: 'Master password updated! You can now log in with your new password.'
            });
        }

        // All remaining actions require a verified Master Admin
        const adminDealerId = await requireMasterAdmin(req, sa, accessToken);

        // ── ACTION: approve ──
        if (action === 'approve') {
            const reqDoc = await fsGet(
                sa.projectId,
                accessToken,
                `passwordResetRequests/${encodeURIComponent(dealerID)}`
            );
            if (!reqDoc || reqDoc.status !== 'pending' || !reqDoc.ciphertext || !reqDoc.iv || !reqDoc.tag) {
                // Clean up stale flag on user doc if present
                await fsPatch(
                    sa.projectId,
                    accessToken,
                    `users/${encodeURIComponent(dealerID)}`,
                    {},
                    ['pendingPasswordReset', 'pendingPasswordRequestedAt', 'pendingNewPassword', 'pendingPasswordApproved']
                ).catch(() => {});
                return res.status(404).json({ error: 'No valid pending password reset request found for this user.' });
            }

            let newPassword;
            try {
                newPassword = decryptPassword(reqDoc, encKey);
            } catch (_) {
                return res.status(500).json({ error: 'Failed to decrypt pending password request.' });
            }

            await updateFirebaseAuthPassword(sa.projectId, accessToken, dealerID, newPassword);

            const nowIso = new Date().toISOString();
            await fsDelete(sa.projectId, accessToken, `passwordResetRequests/${encodeURIComponent(dealerID)}`);
            await fsPatch(
                sa.projectId,
                accessToken,
                `users/${encodeURIComponent(dealerID)}`,
                {
                    passwordLastChanged: nowIso
                },
                ['pendingPasswordReset', 'pendingPasswordRequestedAt', 'pendingNewPassword', 'pendingPasswordApproved']
            );

            return res.status(200).json({
                ok: true,
                approvedBy: adminDealerId,
                dealerID,
                message: `Password updated for ${dealerID}. They can now log in with their new password.`
            });
        }

        // ── ACTION: reject ──
        if (action === 'reject') {
            await fsDelete(sa.projectId, accessToken, `passwordResetRequests/${encodeURIComponent(dealerID)}`);
            await fsPatch(
                sa.projectId,
                accessToken,
                `users/${encodeURIComponent(dealerID)}`,
                {},
                ['pendingPasswordReset', 'pendingPasswordRequestedAt', 'pendingNewPassword', 'pendingPasswordApproved']
            );
            return res.status(200).json({
                ok: true,
                rejectedBy: adminDealerId,
                dealerID,
                message: `Password reset request rejected for ${dealerID}.`
            });
        }

        // ── ACTION: admin-set (immediate server-side password change) ──
        if (action === 'admin-set') {
            const pwdErr = validatePasswordPolicy(body.newPassword);
            if (pwdErr) return res.status(400).json({ error: pwdErr });

            await updateFirebaseAuthPassword(sa.projectId, accessToken, dealerID, String(body.newPassword));

            const nowIso = new Date().toISOString();
            await fsDelete(sa.projectId, accessToken, `passwordResetRequests/${encodeURIComponent(dealerID)}`).catch(() => {});
            await fsPatch(
                sa.projectId,
                accessToken,
                `users/${encodeURIComponent(dealerID)}`,
                {
                    passwordLastChanged: nowIso
                },
                ['pendingPasswordReset', 'pendingPasswordRequestedAt', 'pendingNewPassword', 'pendingPasswordApproved']
            );

            return res.status(200).json({
                ok: true,
                updatedBy: adminDealerId,
                dealerID,
                message: `Password updated immediately for ${dealerID}.`
            });
        }
    } catch (err) {
        const status = err.statusCode || 500;
        return res.status(status).json({ error: err.message || 'Internal server error' });
    }
}

module.exports = handler;
module.exports._internals = {
    validateDealerId,
    validatePasswordPolicy,
    encryptPassword,
    decryptPassword,
    hasMasterPrivilege,
    verifyRecoveryKeyHash,
    createRecoveryToken,
    verifyRecoveryToken
};
