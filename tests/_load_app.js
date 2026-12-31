/**
 * Shared test helper: loads audit-it.html together with its linked local
 * core/css/* and core/js/* files so regression tests automatically verify
 * both the HTML shell and every extracted module.
 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '..');

function stripQueryHash(p) {
    return String(p || '').split(/[?#]/)[0].replace(/^\.\//, '');
}

function isLocalUrl(u) {
    return !!u && !/^(https?:|data:|mailto:|tel:|blob:|#)/i.test(u.trim());
}

function loadApp() {
    const htmlPath = path.join(ROOT, 'audit-it.html');
    const html = fs.readFileSync(htmlPath, 'utf8');

    const localCssLinks = [...html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi)]
        .map(m => stripQueryHash(m[1]))
        .filter(isLocalUrl);

    const localScriptTags = [...html.matchAll(/<script\b([^>]*)src=["']([^"']+)["'][^>]*><\/script>/gi)]
        .map(m => ({
            attrs: m[1],
            rawSrc: m[2],
            src: stripQueryHash(m[2]),
            isModule: /type\s*=\s*["']module["']/i.test(m[1])
        }))
        .filter(s => isLocalUrl(s.rawSrc));

    const cssParts = [];
    for (const rel of localCssLinks) {
        const abs = path.join(ROOT, rel);
        assert.ok(fs.existsSync(abs), `Missing linked stylesheet: ${rel}`);
        cssParts.push(fs.readFileSync(abs, 'utf8'));
    }

    const coreScripts = [];
    const classicCoreScripts = [];
    for (const s of localScriptTags) {
        if (!s.src.startsWith('core/js/')) continue;
        const abs = path.join(ROOT, s.src);
        assert.ok(fs.existsSync(abs), `Missing linked core script: ${s.src}`);
        const code = fs.readFileSync(abs, 'utf8');
        coreScripts.push({ ...s, code });
        if (!s.isModule) classicCoreScripts.push({ ...s, code });
    }

    // Inline non-src scripts inside audit-it.html
    const inlineScripts = [...html.matchAll(/<script\b(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi)]
        .map(m => ({
            attrs: m[1],
            isModule: /type\s*=\s*["']module["']/i.test(m[1]),
            code: m[2]
        }));

    // Combined app source (HTML + core CSS + core JS) for static security/hook assertions
    const fullApp = [
        html,
        ...cssParts,
        ...coreScripts.map(s => s.code)
    ].join('\n');

    // Combined core JS + inline JS (non-module) for runtime slicing
    const allClassicJs = [
        ...inlineScripts.filter(s => !s.isModule).map(s => s.code),
        ...classicCoreScripts.map(s => s.code)
    ];

    function readCoreJs(filename) {
        return fs.readFileSync(path.join(ROOT, 'core', 'js', filename), 'utf8');
    }

    return {
        ROOT,
        html,
        cssParts,
        localCssLinks,
        localScriptTags,
        coreScripts,
        classicCoreScripts,
        inlineScripts,
        fullApp,
        allClassicJs,
        readCoreJs
    };
}

module.exports = { loadApp, stripQueryHash, isLocalUrl, ROOT };
