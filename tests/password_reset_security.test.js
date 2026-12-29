const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const api = require(path.join(root, 'api', 'password-reset.js'));
const {
    validateDealerId,
    validatePasswordPolicy,
    encryptPassword,
    decryptPassword,
    hasMasterPrivilege,
    generateTotpCodeForStep,
    verifyTotpCode,
    verifyRecoveryKeyHash
} = api._internals;
const crypto = require('crypto');

// 1. Dealer ID validation
assert.strictEqual(validateDealerId('  dlr001 '), 'DLR001');
assert.strictEqual(validateDealerId('USER_1.A-2'), 'USER_1.A-2');
assert.strictEqual(validateDealerId('bad/id'), null);
assert.strictEqual(validateDealerId(''), null);
assert.strictEqual(validateDealerId('A'.repeat(51)), null);

// 2. Password policy validation
assert.ok(validatePasswordPolicy('short1'));
assert.ok(validatePasswordPolicy('alllettersonly'));
assert.ok(validatePasswordPolicy('1234567890'));
assert.ok(validatePasswordPolicy('Password123'));
assert.strictEqual(validatePasswordPolicy('Audit@2026'), null);

// 3. AES-256-GCM encrypt/decrypt roundtrip + tamper detection
const secret = 'test-server-secret-key-min-16-chars';
const enc = encryptPassword('StrongPass!99', secret);
assert.notStrictEqual(enc.ciphertext, 'StrongPass!99');
assert.strictEqual(decryptPassword(enc, secret), 'StrongPass!99');
assert.throws(() => decryptPassword(enc, 'wrong-server-secret-key-1234'));
assert.throws(() => decryptPassword({ ...enc, tag: Buffer.alloc(16, 0).toString('base64') }, secret));

// 4. Master privilege checks
assert.strictEqual(hasMasterPrivilege({ status: 'active', role: 'master' }), true);
assert.strictEqual(hasMasterPrivilege({ status: 'blocked', role: 'master' }), false);
assert.strictEqual(hasMasterPrivilege({ status: 'active', permissions: ['screen-users'] }), true);
assert.strictEqual(hasMasterPrivilege({ status: 'active', permissions: { a: 'screen-users' } }), true);
assert.strictEqual(hasMasterPrivilege({ status: 'active', role: 'user', permissions: ['screen-dashboard'] }), false);

// 5. Static security assertions on firestore.rules, login.html, audit-it.html
const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
assert.ok(!rules.includes('isValidForgotPasswordUpdate'), 'Unauthenticated forgot-password rule must be removed');
assert.ok(/match \/passwordResetRequests\/\{userId\}[\s\S]*?allow read, write: if false;/.test(rules),
    'passwordResetRequests must be locked down to server-only');
assert.ok(/match \/masterResetGuards\/\{userId\}[\s\S]*?allow read, write: if false;/.test(rules),
    'masterResetGuards must be locked down to server-only');

// 5b. RFC 6238 TOTP & Master Recovery Key hash checks
const testSecret = 'JBSWY3DPEHPK3PXP';
const fixedNow = 1798558700000;
const fixedStep = Math.floor(fixedNow / 1000 / 30);
const validCode = generateTotpCodeForStep(testSecret, fixedStep);
assert.strictEqual(verifyTotpCode(testSecret, validCode, fixedNow).valid, true);
assert.strictEqual(verifyTotpCode(testSecret, validCode, fixedNow, fixedStep).valid, false, 'replay must be rejected');
assert.strictEqual(verifyTotpCode(testSecret, '000000', fixedNow).valid, false);
const testKey = 'WA-AAAA-BBBB-CCCC-DDDD-EEEE-FFFF';
const testHash = crypto.createHash('sha256').update(testKey).digest('hex');
assert.strictEqual(verifyRecoveryKeyHash(testKey, testHash), true);
assert.strictEqual(verifyRecoveryKeyHash('wa-aaaa-bbbb-cccc-dddd-eeee-ffff', testHash), true);
assert.strictEqual(verifyRecoveryKeyHash('WA-WRONG-KEY', testHash), false);

const loginHtml = fs.readFileSync(path.join(root, 'login.html'), 'utf8');
assert.ok(loginHtml.includes('/api/password-reset'), 'login.html must call /api/password-reset');
assert.ok(!loginHtml.includes('pendingNewPassword'), 'login.html must not write pendingNewPassword');

const auditHtml = fs.readFileSync(path.join(root, 'audit-it.html'), 'utf8');
assert.ok(auditHtml.includes('/api/password-reset'), 'audit-it.html must call /api/password-reset');
assert.ok(!auditHtml.includes('TempApprove_'), 'TempApprove_ client hack must be removed');
assert.ok(!auditHtml.includes('pendingNewPassword: newPwd'), 'audit-it.html must not store plaintext pendingNewPassword');
assert.ok(auditHtml.includes('function rejectPasswordReset'), 'audit-it.html must include rejectPasswordReset');

// 6. Handler basic method/validation check (no network)
function makeRes() {
    const headers = {};
    return {
        statusCode: 0,
        body: null,
        headers,
        setHeader(k, v) { headers[k] = v; },
        status(c) { this.statusCode = c; return this; },
        json(b) { this.body = b; return this; },
        end() { return this; }
    };
}

(async () => {
    const rOpt = makeRes();
    await api({ method: 'OPTIONS', headers: { origin: 'https://warranty-auditor.vercel.app' } }, rOpt);
    assert.strictEqual(rOpt.statusCode, 204);

    const rGet = makeRes();
    await api({ method: 'GET', headers: {} }, rGet);
    assert.strictEqual(rGet.statusCode, 405);

    const rBad = makeRes();
    await api({ method: 'POST', headers: {}, body: { action: 'hack' } }, rBad);
    assert.strictEqual(rBad.statusCode, 400);

    console.log('ALL password_reset_security tests PASSED');
})().catch((err) => {
    console.error(err);
    process.exit(1);
});
