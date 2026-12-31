/**
 * Architecture & Connector Integrity Test Suite
 * Verifies zero broken links, zero orphaned files, balanced CSS, valid JS syntax,
 * sw.js offline asset coverage, and preserved UX invariants (shimmer + dialog order).
 * Run with: node tests/architecture_integrity.test.js
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { loadApp, stripQueryHash, isLocalUrl, ROOT } = require('./_load_app');

function walkFiles(dirRel) {
    const abs = path.join(ROOT, dirRel);
    if (!fs.existsSync(abs)) return [];
    return fs.readdirSync(abs, { withFileTypes: true })
        .filter(d => d.isFile())
        .map(d => path.posix.join(dirRel, d.name));
}

function checkBalancedCss(css, fileLabel) {
    let depth = 0, inComment = false, inStr = null;
    for (let i = 0; i < css.length; i++) {
        const ch = css[i], nx = css[i + 1];
        if (inComment) { if (ch === '*' && nx === '/') { inComment = false; i++; } continue; }
        if (inStr) { if (ch === '\\') { i++; continue; } if (ch === inStr) inStr = null; continue; }
        if (ch === '/' && nx === '*') { inComment = true; i++; continue; }
        if (ch === '"' || ch === "'") { inStr = ch; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') {
            depth--;
            assert.ok(depth >= 0, `Extra closing brace '}' in ${fileLabel} at offset ${i}`);
        }
    }
    assert.equal(depth, 0, `Unclosed brace '{' in ${fileLabel} (depth=${depth})`);
}

function run() {
    const app = loadApp();
    const { html, localCssLinks, localScriptTags, coreScripts, classicCoreScripts, inlineScripts } = app;

    // 1. Every local href/src in audit-it.html (links, scripts, images, iframes) MUST exist on disk
    const refPatterns = [
        /<link\b[^>]*\bhref=["']([^"']+)["']/gi,
        /<script\b[^>]*\bsrc=["']([^"']+)["']/gi,
        /<img\b[^>]*\bsrc=["']([^"']+)["']/gi,
        /<iframe\b[^>]*\bsrc=["']([^"']+)["']/gi
    ];
    const linkedFiles = new Set();
    for (const re of refPatterns) {
        for (const m of html.matchAll(re)) {
            const raw = m[1];
            if (!isLocalUrl(raw)) continue;
            const rel = stripQueryHash(raw);
            linkedFiles.add(rel);
            assert.ok(fs.existsSync(path.join(ROOT, rel)), `Broken local reference in audit-it.html: ${raw}`);
        }
    }

    // 2. Zero orphaned files in assets/, core/css/, core/js/
    for (const folder of ['assets', 'core/css', 'core/js']) {
        const files = walkFiles(folder);
        assert.ok(files.length > 0, `Expected files in ${folder}/`);
        for (const f of files) {
            assert.ok(linkedFiles.has(f), `Orphaned file not linked from audit-it.html: ${f}`);
        }
    }

    // 3. Every local CSS file has balanced braces
    for (const rel of localCssLinks) {
        const css = fs.readFileSync(path.join(ROOT, rel), 'utf8');
        checkBalancedCss(css, rel);
    }

    // 4. Every inline non-module script and every classic core/js file parses cleanly
    for (const s of inlineScripts) {
        if (!s.isModule && s.code.trim()) new Function(s.code);
    }
    for (const s of classicCoreScripts) {
        new Function(s.code);
        execFileSync(process.execPath, ['--check', path.join(ROOT, s.src)]);
    }

    // 5. Verify ES module Firebase script exists and has expected exports/hooks
    const fbMod = coreScripts.find(s => s.src === 'core/js/00-firebase-init.js');
    assert.ok(fbMod && fbMod.isModule, 'core/js/00-firebase-init.js must be loaded with type="module"');
    assert.ok(fbMod.code.includes('initializeApp'), 'Firebase init must import initializeApp');

    // 6. Verify sw.js CORE_ASSETS entries ALL exist and include every assets/, core/css/, core/js/ file
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const coreMatch = sw.match(/const CORE_ASSETS = \[([\s\S]*?)\];/);
    assert.ok(coreMatch, 'sw.js must define CORE_ASSETS');
    const swAssets = [...coreMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map(m => stripQueryHash(m[1]));
    const swSet = new Set(swAssets);
    for (const rel of swAssets) {
        assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing sw.js CORE_ASSETS file: ${rel}`);
    }
    for (const folder of ['assets', 'core/css', 'core/js']) {
        for (const f of walkFiles(folder)) {
            assert.ok(swSet.has(f), `File missing from sw.js CORE_ASSETS (offline PWA): ${f}`);
        }
    }

    // 7. Key UX invariants stay intact across modularization
    const dialogsHtml = html.slice(html.indexOf('id="app-dialog"'), html.indexOf('id="app-dialog"') + 6000);
    const noIdx = dialogsHtml.indexOf('id="dialog-btn-no"');
    const yesIdx = dialogsHtml.indexOf('id="dialog-btn-yes"');
    assert.ok(noIdx !== -1 && yesIdx !== -1 && noIdx < yesIdx, 'Global #app-dialog must keep Cancel (left) before Confirm (right)');

    const motionCss = fs.readFileSync(path.join(ROOT, 'core/css/03-motion.css'), 'utf8');
    assert.ok(motionCss.includes('@keyframes smoothShimmer'), '03-motion.css must preserve smoothShimmer');
    assert.ok(motionCss.includes('.notif-shimmer::after'), '03-motion.css must preserve .notif-shimmer::after');

    const notifCss = fs.readFileSync(path.join(ROOT, 'core/css/12-notifications.css'), 'utf8');
    assert.ok(!notifCss.includes('waToastProgress'), 'Toast countdown timer bar must remain removed');

    const tokensCss = fs.readFileSync(path.join(ROOT, 'core/css/01-tokens.css'), 'utf8');
    assert.ok(tokensCss.includes('--notif-shimmer-bg'), '01-tokens.css must preserve --notif-shimmer-bg');

    // 8. Check no duplicate script loading
    const seenScripts = new Set();
    for (const s of localScriptTags) {
        assert.ok(!seenScripts.has(s.src), `Duplicate script tag detected: ${s.src}`);
        seenScripts.add(s.src);
    }

    console.log(
        `ALL ARCHITECTURE INTEGRITY TESTS PASSED ` +
        `(${linkedFiles.size} links verified, ${localCssLinks.length} CSS, ${coreScripts.length} core JS, ${swAssets.length} SW assets)`
    );
}

run();
