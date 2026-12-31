# WarrantyAuditor — Modular Architecture & Department Guide

`audit-it.html` has been split into an **Android-style modular folder structure** (`assets/`, `core/css/`, `core/js/`, `modules/`) to keep edits isolated, save AI agent tokens, and make every UI element automatically inherit its department's styles, animations, layout, and mobile ergonomics.

> **Instant Full Revert Backup:** Both git branch `backup/before-modularize` and annotated tag `backup-before-modularize` point to the exact pre-modularization commit (`125add1`) on GitHub.
> Revert anytime with: `git checkout backup/before-modularize` or `git reset --hard backup-before-modularize`.

---

## Project Folder Structure

```text
WarrantyAuditor/
├── audit-it.html               ← App shell & DOM screens (~2,813 lines / ~196 KB, down 91.8% from 2.43 MB!)
├── assets/                     ← Extracted PNG icons (zero inline base64 blobs in HTML)
│   ├── app-favicon.png
│   ├── app-loader-logo.png
│   └── app-logo.png            (shared by header & footer)
├── core/
│   ├── css/                    ← 17 standalone stylesheets (exact cascade order preserved)
│   └── js/                     ← 26 standalone scripts (1 ES module + 25 classic sync scripts, exact load order)
├── modules/                    ← Feature modules (self-contained)
├── api/                        ← Vercel serverless API routes
├── sw.js                       ← Service worker (CORE_ASSETS includes all assets/ + core/css/ + core/js/)
└── tests/
    ├── _load_app.js            ← Shared connector loading audit-it.html + core/css + core/js
    └── architecture_integrity.test.js  ← Verifies zero broken links, zero orphans, valid CSS/JS, SW coverage
```

---

## CSS Departments (`core/css/`) — Loaded in Exact Order by `audit-it.html`

> **Golden Rule:** Edit ONLY the matching department file. Do NOT dump unrelated overrides into `14-responsive.css` or `audit-it.html`.

| File | Lines | Scope & Auto-Inheritance Purpose | Canonical Classes / Selectors |
|---|---:|---|---|
| `core/css/01-tokens.css` | 140 | Light/dark palettes, accent modes, shimmer vars | `:root`, `[data-theme="dark"]`, `--primary`, `--surface`, `--border`, `--warning`, `--danger`, `--notif-shimmer-bg` |
| `core/css/02-base.css` | 604 | Global reset, fonts, subtle scrollbars, focus rings | `*`, `html`, `body`, `::-webkit-scrollbar`, `:focus-visible` |
| `core/css/03-motion.css` | 414 | **ALL animations & shimmer** (do NOT alter `.notif-shimmer` or `smoothShimmer` unless requested) | `@keyframes`, `.notif-shimmer`, `.shimmer-critical`, `.shimmer-general`, `::view-transition-*` |
| `core/css/04-layout.css` | 126 | Screen visibility, outer cards, page headers, footer | `.screen`, `.screen.active`, `.card`, `.page-header`, `.app-footer` |
| `core/css/05-header-nav.css` | 378 | Top frosted glass header, brand badge, action pills, nav | `.app-header`, `.app-title`, `#header-*`, `.header-action-btn` |
| `core/css/06-tables.css` | 240 | Data tables, sticky headers, tooltips, horizontal scroll | `table`, `thead`, `tbody`, `th`, `td`, `.table-wrap`, `.wa-table*`, `.row-tooltip` |
| `core/css/07-cards-stats.css` | 536 | Menu grid/cards, stat/claim cards, active-filter state, charts | `.menu-grid`, `.menu-card`, `.stat-card`, `.claim-card`, `.active-filter`, `.filter-collap*`, `.chart-*` |
| `core/css/08-screens.css` | 579 | Screen-scoped styles | `#screen-*`, `.ws-*`, `.archive-*`, `.dash-*`, `.backup-*`, `.code-row`, `#gdrive-*` |
| `core/css/09-forms.css` | 1,074 | Inputs, textareas, custom selects, month/date pickers, numpad, uploads | `.input`, `.custom-select*`, `.mp-*`, `.wa-cal-*`, `#floating-numpad`, `.kb-toggle`, `.upload-*` |
| `core/css/10-buttons.css` | 523 | Material 3 pill buttons, Back/Clear/Close/Toggle controls | `.btn`, `.btn.primary`, `.btn.danger`, `.back-btn`, `.clear-btn`, `.theme-toggle`, `.close-btn` |
| `core/css/11-dialogs.css` | 914 | Confirm/alert/prompt dialogs, entry modal, backup modal, user sheet | `#app-dialog`, `#dialog-btn-no`, `#dialog-btn-yes`, `.modal*`, `.audit-modal*`, `.fb-*`, `#user-sheet`, `.dp-*` |
| `core/css/12-notifications.css` | 316 | Dashboard warning banners, spring toasts, badges/pills, empty/loading | `.notification-banner`, `.notif-close-btn`, `#wa-toast-stack`, `.wa-toast*`, `.badge`, `.status-pill` |
| `core/css/13-density.css` | 223 | Unified 4-level UI density scaling | `html[data-compact="1"]` .. `html[data-compact="4"]` |
| `core/css/14-responsive.css` | 1,141 | All `@media` & `@supports` rules in exact cascade order | `@media (max-width: ...)`, `@media (min-width: ...)`, `@media (prefers-reduced-motion: reduce)` |
| `core/css/15-mobile-table-fit.css` | 134 | Global full-width mobile table fit overrides | `#screen-dashboard .table-wrap`, module table wrappers |
| `core/css/16-pc-compact-screens.css` | 868 | PC compact layout overrides for embedded screens | FAQ / MRS / embedded module rules |
| `core/css/17-side-tabs-panel.css` | 259 | Collapsible active side tabs panel styles | `#wa-side-tabs-panel*` |

---

## JS Modules (`core/js/`) — Loaded in Exact Order by `audit-it.html`

> **Connector Rule:** All `core/js/*.js` files except `00-firebase-init.js` (`type="module"`) are classic synchronous `<script src="...">` tags sharing the exact global scope in load order. Do NOT add `defer` or `async`, and do NOT reorder them.

| File | Lines | Responsibility / Key Functions |
|---|---:|---|
| `core/js/00-firebase-init.js` *(ES module)* | 731 | Firebase init, session expiry guard (`FOUR_HOURS_MS`), Firestore wrappers (`_fbSetDoc`, `_fbGetDoc`, etc.) |
| `core/js/00b-batch-decoder-glue.js` | 69 | Inline Entry Maker batch code decoder iframe bridge |
| `core/js/01-theme-ui.js` | 852 | Theme, accent picker, `applyCompactLevel()`, keypad mode toggle, custom dropdown engine |
| `core/js/02-dialogs.js` | 181 | `showAppAlert()`, `showAppConfirm()`, `showAppPrompt()`, `closeDialog()` |
| `core/js/03-security.js` | 202 | SHA-256, password policy, app lock |
| `core/js/04-local-backup.js` | 409 | Local backup & safe merge `restoreDatabase()` |
| `core/js/05-core-nav.js` | 256 | `showLoader()`, base `showScreen()` |
| `core/js/06-dashboard.js` | 1,338 | Dashboard stats, period filters, banners |
| `core/js/07-workspace.js` | 2,582 | Audit workspace table, entry maker modal, TMA auto-marking |
| `core/js/08-archive-reports.js` | 656 | Archive, PDF/Excel reports & exports |
| `core/js/09-custom-codes.js` | 151 | Custom discrepancy codes & settings |
| `core/js/10-encryption.js` | 27 | AES-256 encryption helpers |
| `core/js/11-notifications.js` | 80 | `showToast(msg, type, dur)` → `_showSpringToast()` |
| `core/js/12-gist-backup.js` | 293 | GitHub Gist sync/backup |
| `core/js/13-shortcuts.js` | 18 | Keyboard shortcuts |
| `core/js/14-month-picker.js` | 379 | Month/Year picker component |
| `core/js/15-charts.js` | 139 | Dashboard Chart.js charts |
| `core/js/16-firebase-drive.js` | 740 | Firebase / Google Drive backup & restore modals |
| `core/js/17-rbac-router.js` | 108 | RBAC permissions & unified `showScreen()` |
| `core/js/17b-auditor-profiles.js` | 1,036 | User management (`JS § 18`) & tamper-proof auditor profiles (`JS § 17B`) |
| `core/js/19-auth-menu.js` | 646 | Logout, `#user-sheet`, inactivity, `refreshCurrentScreenLive()`, `confirmFullPageReload()` |
| `core/js/20-shell-guards.js` | 15 | `postMessage` menu hook + header/footer copy/drag guards |
| `core/js/21-nav-history.js` | 110 | `screenStack` & `popstate` back-navigation handler |
| `core/js/22-autofill-shield.js` | 54 | Anti-Google-Password-Manager & payment-manager mobile shield |
| `core/js/23-calendar-popover.js` | 222 | Global `waOpenCalFor()` calendar popover controller |
| `core/js/24-session-ops-ui.js` | 105 | Session R/W/D usage pill & quota modal UI |

Inline scripts intentionally kept inside `audit-it.html` `<head>`:
- Pre-paint theme-color & accent variable injector (prevents flash of wrong theme)
- Synchronous session-token auth gate (blocks dashboard flash if logged out)
- Static `manifest.json` setup note

---

## Mandatory UX & Mobile Ergonomics Conventions

1. **Dialogs (`core/css/11-dialogs.css`, `core/js/02-dialogs.js`):** **Cancel / Close / No** is ALWAYS on the **left**; **Confirm / Save / Yes** is ALWAYS on the **right** (mobile & PC).
2. **Reuse Global Dialogs & Toasts:** Always call `showAppConfirm()`, `showAppPrompt()`, and `showToast(msg, type, dur)`.
3. **No Timer Bar on Toasts (`core/css/12-notifications.css`):** Glassmorphic card, icon badge, close button, hover-pause — no countdown progress bar.
4. **Shimmer Protection (`core/css/03-motion.css` & `01-tokens.css`):** Never touch `.notif-shimmer`, `--notif-shimmer-bg`, `--notif-shimmer-crit-bg`, or `@keyframes smoothShimmer` unless explicitly asked.
5. **Mobile Keyboard Hygiene:** Skip auto-focusing text inputs on mobile (`max-width: 760px`) when opening a screen or clearing an input.
6. **PWA Refresh Separation:**
   - Pull-to-refresh disabled (`overscroll-behavior-y: none`).
   - `#header-refresh-btn` is mobile-only (`<= 760px`) data refresh with confirmation.
   - Full page reload (`#sheet-reload-btn` → `confirmFullPageReload()` → `refreshInstalledApp()`) sits in `#user-sheet`.
7. **Session State Across Screen Switches:** Preserve in-memory fetched query/table state across screen switches (clear only on refresh or logout).

---

## Adding a New File / Connector Checklist

Whenever you add a new file in `assets/`, `core/css/`, or `core/js/`:
1. Link it in `audit-it.html` in its exact cascade/execution position.
2. Add it to `CORE_ASSETS` in `sw.js` (so offline PWA caches it).
3. Document it in this `DEPARTMENT_GUIDE.md`.
4. Run `node tests/architecture_integrity.test.js` — it automatically blocks broken links, orphaned files, missing SW entries, syntax errors, and UX regressions.
