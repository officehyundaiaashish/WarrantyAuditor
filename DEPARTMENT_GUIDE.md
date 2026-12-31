# WarrantyAuditor — Code Department Guide

This document defines the **14-Department Architecture** inside [`audit-it.html`](audit-it.html) and how new features, UI elements, and styles MUST be added so everything stays organized and automatically inherits shared styling, animations, layout, and mobile ergonomics.

> **Golden Rule:** Never append random CSS overrides at the bottom of `<style>`. Always find the matching **Department**, reuse its canonical classes/tokens/helpers, and place any new CSS strictly inside that department.

---

## CSS Departments (in exact cascade order inside `audit-it.html`)

| # | Department | Rules | Scope & Auto-Inheritance Purpose | Canonical Classes / Selectors |
|---|---|---|---|---|
| **01** | **Theme Tokens & Variables** | 16 | Light/dark palettes, accent modes, shimmer vars | `:root`, `[data-theme="dark"]`, `html[data-accent-mode="solid\|gradient"]`, `--primary`, `--surface`, `--border`, `--warning`, `--danger`, `--notif-shimmer-bg` |
| **02** | **Base, Reset, Typography & Scrollbars** | 88 | Global reset, fonts, subtle scrollbars, focus rings | `*`, `html`, `body`, `::-webkit-scrollbar`, `:focus-visible` |
| **03** | **Animations, Keyframes & Shimmer** | 65 | **Single home for ALL motion** (do NOT modify `.notif-shimmer` or `smoothShimmer` without explicit request) | `@keyframes`, `.notif-shimmer`, `.shimmer-critical`, `.shimmer-general`, `::view-transition-*`, spring tokens |
| **04** | **Layout, Screens & Containers** | 20 | Screen visibility, outer card containers, page headers, footer | `.screen`, `.screen.active`, `.card`, `.page-header`, `.app-footer` |
| **05** | **App Header & Navigation** | 70 | Top frosted glass header, brand badge, action pills, nav bars | `.app-header`, `.app-title`, `.app-title-badge`, `#header-*`, `.header-action-btn` |
| **06** | **Tables & Data Grids** | 38 | Data tables, sticky headers, tooltips, horizontal scroll boxes | `table`, `thead`, `tbody`, `th`, `td`, `.table-wrap`, `.wa-table*`, `.row-tooltip` *(plus `#global-mobile-table-fit`)* |
| **07** | **Cards, Stats, Charts & Filters** | 86 | Menu grid/cards, stat/claim cards, active-filter glow, charts, filter bars | `.menu-grid`, `.menu-card`, `.stat-card`, `.claim-card`, `.active-filter`, `.filter-card`, `.filter-collap*`, `.chart-*` |
| **08** | **Screen-Specific Styles** | 94 | Scoped styles tied to one screen only | `#screen-*`, `.ws-*`, `.archive-*`, `.dash-*`, `.backup-*`, `.code-row`, `#gdrive-*` *(plus `#pc-compact-screens`)* |
| **09** | **Forms, Inputs, Dropdowns & Pickers** | 158 | Inputs, textareas, custom dropdowns, month/date pickers, floating numpad, uploads, checkboxes | `.input`, `.custom-select*`, `.mp-*`, `.wa-cal-*`, `#floating-numpad`, `.kb-toggle`, `.upload-*` |
| **10** | **Buttons & Interactive Controls** | 74 | Material 3 pill buttons, semantic button colors, toggles, segmented controls | `.btn`, `.btn.primary`, `.btn.danger`, `.back-btn` (calm slate), `.clear-btn` (dull red), `.theme-toggle`, `.close-btn` |
| **11** | **Dialogs, Modals, Sheets & Overlays** | 154 | Confirm/alert/prompt dialogs, entry modal, backup modal, user sheet, backdrops | `#app-dialog`, `#dialog-btn-no`, `#dialog-btn-yes`, `.modal*`, `.audit-modal*`, `.fb-*`, `#user-sheet`, `.dp-*` |
| **12** | **Notifications, Banners & Toasts** | 30 | Dashboard warning banners, bottom-center spring toasts, status badges/pills, empty/loading states | `.notification-banner`, `.notif-close-btn`, `#wa-toast-stack`, `.wa-toast*`, `.badge`, `.status-pill`, `.wa-table-loading`, `.wa-table-empty` |
| **13** | **UI Density System** | 81 | Unified 4-level scaling (Normal / Compact / Dense / Ultra) | `html[data-compact="1"]` through `html[data-compact="4"]` |
| **14** | **Responsive & Mobile Safeguards** | 40 | All `@media` & `@supports` queries (preserved in original cascade order, incl. `prefers-reduced-motion`) | `@media (max-width: ...)`, `@media (min-width: ...)`, `@media (prefers-reduced-motion: reduce)` |

---

## JS Department Directory (inside `audit-it.html` main `<script>`)

Do **NOT** reorder existing `JS §` sections (init order and regression test slices depend on their positions).

| Department | Section(s) | Key Functions / Responsibility |
|---|---|---|
| Theme, Accent, Density & Dropdowns | `JS § 1` | Theme switching, accent picker, `applyCompactLevel()`, custom dropdown engine, keyboard mode toggle |
| **Dialogs / Alert / Confirm / Prompt** | `JS § 2` | `showAppAlert()`, `showAppConfirm()`, `showAppPrompt()`, `closeDialog()` |
| **Notifications / Toasts** | `JS § 11` | `showToast(msg, type, dur)` → `_showSpringToast()` |
| Core Screen Routing & RBAC | `JS § 5`, `JS § 17` | `showLoader()`, `showScreen()`, screen stack & history, RBAC gating |
| Forms & Pickers | `JS § 14` | Month picker & date picker components |
| Security & Auth | `JS § 3`, `JS § 10`, `JS § 19` | SHA-256, password/app lock, AES-256, logout, user sheet, inactivity |
| Feature Screens | `JS § 4`, `§ 6–9`, `§ 12–13`, `§ 15–16`, `§ 17B`, `§ 18` | Backup/Restore, Dashboard, Workspace, Archive/Export, Custom Codes, Gist, Shortcuts, Charts, Firebase/Drive, Profiles, Users |
| External Modules | `modules/<name>/<name>.js` | Self-contained feature modules (see `audit-it.html` script loader near bottom) |

---

## Mandatory UX & Mobile Ergonomics Conventions (Enforced Across All Departments)

1. **Dialogs (`DEPT 11`):** **Cancel / Close / No** is ALWAYS on the **left**; **Confirm / Save / Yes** is ALWAYS on the **right** (both mobile & PC, right-hand thumb ergonomics).
2. **Reuse Global Dialogs & Toasts:** Use `showAppConfirm(msg, onYes)`, `showAppPrompt(...)`, and `showToast(msg, type, dur)` instead of inventing one-off alert/toast markup.
3. **No Timer Bar on Toasts (`DEPT 12`):** Keep `.wa-toast` clean with glassmorphic styling, icon badge, close button, and hover-pause — no countdown progress bar.
4. **Shimmer Protection (`DEPT 03`):** Never modify `.notif-shimmer`, `--notif-shimmer-bg`, `--notif-shimmer-crit-bg`, or `@keyframes smoothShimmer` unless explicitly asked.
5. **Mobile Keyboard Hygiene (`DEPT 09`):** Do not auto-focus text inputs on mobile viewports (`max-width: 760px`) when opening a screen or clearing a field.
6. **PWA Refresh Separation (`DEPT 05`):**
   - Pull-to-refresh is disabled (`overscroll-behavior-y: none`).
   - `#header-refresh-btn` (data refresh via `refreshCurrentScreenLive()`) is mobile-only (`<= 760px`) and always asks confirmation.
   - Full page reload (`#sheet-reload-btn` → `confirmFullPageReload()` → `refreshInstalledApp()`) lives inside the three-dots `#user-sheet` menu.
7. **Session State Across Screen Switches:** Preserve fetched in-memory search/table state across screen switches (only reset on refresh or logout).
8. **Cascade & Line Endings:** Preserve `audit-it.html` CRLF (`\r\n`) line endings and run the regression tests in `tests/` after edits.
