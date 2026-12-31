/**
 * Regression test suite for 4-hour Firebase session expiration enforcement.
 * Run with: node tests/session_expiry_regression.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function runTests() {
    // 1. login.html uses 4-hour session expiration (no 5-hour left)
    const loginHtml = fs.readFileSync(path.join(ROOT, 'login.html'), 'utf8');
    assert.ok(!loginHtml.includes('5 * 60 * 60 * 1000'), 'login.html must not contain 5-hour session timeout');
    const fourHourMatches = loginHtml.match(/4 \* 60 \* 60 \* 1000/g) || [];
    assert.ok(fourHourMatches.length >= 2, 'login.html must set 4-hour expiry for both TOTP-disabled and TOTP login flows');
    assert.ok(loginHtml.includes('expireAt: window._fbTimestamp.fromMillis(sessionExpiresAt)'), 'login.html must store expireAt Timestamp for Firestore TTL');
    assert.ok(loginHtml.includes("window._getSessionDeviceId()"), 'login.html must store sessions under fixed per-device ID');

    // 2. firestore.rules enforces 4-hour auth_time server-side with zero extra reads
    const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    assert.ok(!rules.includes('5 * 60 * 60 * 1000'), 'firestore.rules must not contain 5-hour session limit');
    assert.ok(rules.includes('function isSessionFresh()'), 'firestore.rules must define isSessionFresh()');
    assert.ok(rules.includes('request.auth.token.auth_time'), 'isSessionFresh() must verify signed Firebase auth_time claim');
    assert.ok(rules.includes('4 * 60 * 60 * 1000'), 'firestore.rules must enforce 4-hour session TTL');
    assert.ok(/function isActiveCaller\(\)[\s\S]{0,200}isSessionFresh\(\)/.test(rules), 'isActiveCaller() must require isSessionFresh()');
    assert.ok(rules.includes("allow get: if isMasterAdmin() || (isOwner(userId) && isSessionFresh())"), '/users/{userId} get must require isSessionFresh()');
    assert.ok(rules.includes("'expireAt'"), 'firestore.rules must allow expireAt TTL Timestamp in sessions');
    assert.ok(rules.includes("'deviceId'"), 'firestore.rules must allow deviceId field for per-device sessions');
    assert.ok(!rules.includes('data.tokenHash == sessionId'), 'firestore.rules must allow per-device sessionId instead of requiring tokenHash == sessionId');

    // 3. audit-it.html enforces 4-hour expiry, intercepts all ops, and shows non-dismissible dialog
    const auditHtml = fs.readFileSync(path.join(ROOT, 'audit-it.html'), 'utf8');
    assert.ok(!auditHtml.includes('FIVE_HOURS_MS'), 'audit-it.html must not contain FIVE_HOURS_MS');
    assert.ok(auditHtml.includes('const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;'), 'audit-it.html must define FOUR_HOURS_MS');
    assert.ok(auditHtml.includes('user.getIdTokenResult()'), 'audit-it.html must read signed auth_time from Firebase ID token');
    assert.ok(auditHtml.includes('Your session has expired. Please login again.'), 'Dialog must show exact required message');
    assert.ok(auditHtml.includes('wa-session-expired-login-btn'), 'Dialog must contain Login button');
    assert.ok(auditHtml.includes('MutationObserver'), 'Dialog must be protected against DOM removal');
    assert.ok(auditHtml.includes("e.key === 'Escape'"), 'Dialog must block Escape key dismissal');
    assert.ok(auditHtml.includes('_unsubscribeAllSnapshots()'), 'Expiry must unsubscribe all active onSnapshot listeners');
    for (const fn of ['_fbSetDoc', '_fbGetDoc', '_fbGetDocs', '_fbUpdateDoc', '_fbDeleteDoc', '_fbRunTransaction', '_fbOnSnapshot']) {
        const idx = auditHtml.indexOf(`window.${fn} = function`);
        assert.ok(idx !== -1, `window.${fn} must be defined`);
        const snippet = auditHtml.slice(idx, idx + 220);
        assert.ok(snippet.includes('_guardExpiredOp'), `window.${fn} must guard against expired sessions`);
    }

    // 4. Non-ES-module inline scripts in audit-it.html parse cleanly
    const scripts = [...auditHtml.matchAll(/<script\b(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.ok(scripts.length > 0, 'Expected inline scripts in audit-it.html');
    scripts.forEach((m, i) => {
        if (/type\s*=\s*["']module["']/i.test(m[1])) return;
        new Function(m[2]);
    });

    console.log('ALL SESSION EXPIRY REGRESSION TESTS PASSED');
}

runTests();
