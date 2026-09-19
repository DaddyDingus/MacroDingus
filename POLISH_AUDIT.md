# MacroDaddy polish audit — 12 September 2026

## Scope and approach

Reviewed the shared interaction foundations, daily logging and AI flows, all routed screens, loading and failure states, and related backend account/data paths. Three parallel reviews were integrated by one orchestrator, with browser walkthroughs against synthetic accounts and 100 days of generated history. Production household data was not used for test mutations.

The existing typography, palettes, macro visuals, scanner handoff, check-in personality and pacing, custom decimal keypads, and native compatibility boundaries were retained.

## Improvements

| Area | Result |
| --- | --- |
| AI completion | “Added to plate” confirmation reduced from 2,800 ms to 1,900 ms, retaining its checkmark/ring animation. |
| Late AI/import responses | Closing and reopening Add Food starts a distinct session. Old lookup/import/save results cannot populate, dismiss or navigate the new plate; cached recipe actions use the same guard. |
| Loading | Shared concentric-arc animation fills initial authentication, route, library, history, plan, and settings loading gaps. Its entrance avoids a flash on fast reads; ready content is never deliberately held. |
| Failed reads | Clear retry states replace misleading empty histories, missing-profile setup, and blank screens. Existing cached data remains visible when a background refresh fails. |
| Reduced motion | Shared CSS transitions, sheet dismissal, chart presets, and decorative motion respect the preference. JavaScript-driven motion also settles promptly. |
| Sheets and gestures | Repeated close callbacks, callbacks after unmount, cancelled drags, extra-finger swipes, and third-finger chart pinch freezes are fixed. Sheet focus stays within the active dialog and restores without reopening the native keyboard. |
| Food and recipe saves | Editors retain drafts until success and show failures. Pending controls prevent duplicate submissions. Cached recipes can be reopened for editing repeatedly. |
| Quick Add | Manual calories survive kcal/kJ switches; failed logging can retry without creating another custom food. Enter handling and keyboard handoffs are consistent. |
| Diary updates | Failed copy, move, timestamp, quantity and deletion actions retain useful context and report errors. Changing the viewed day clears the prior day's selection. |
| Optimistic data | Failed additions remove only their own temporary rows, preserving other successful additions. Saved serving-unit metadata and last-quantity lookups update correctly. |
| Local time | Copy-a-day now sends a local wall-clock timestamp and retains serving metadata. Bulk logging has the same default safeguard; ordinary Add Food already supplied its timestamp explicitly. |
| Photos | Comparison remembers each pose's selected dates, handles single-photo poses, and refuses empty/failed exports. Collapsed measurement fields are not keyboard targets. |
| Plans and check-ins | Failed onboarding and weight saves can recover. Check-in retries clean up old timers and the overlay locks background scrolling. |
| Integrations/settings | Clipboard, sharing, token, cookware and save failures provide visible feedback and retry where appropriate. |
| Account safety | Blocking an account also blocks its recipe/steps bearer credentials. Purge includes revoked integration tokens. Administrative user deletion shares the purge transaction so a foreign-key failure rolls everything back. |
| Food suggestions | Hidden/deleted foods are excluded from both smart-history suggestion branches while remaining resolvable by existing diary entries. |

## Verification

| Check | Evidence/result |
| --- | --- |
| Route/layout sweep | 29 routes at 360, 412 and 480 pixels: 87 combinations passed on the built container, with no uncaught page errors, horizontal overflow or persistent loading. |
| Shared interactions | 12 focused Chromium checks passed, including real touch-event reproduction of the chart pinch bug and nested dialog focus/cancellation. |
| Screen states | 11 targeted cases passed: photo pairs/export, measurement focus, failed weight save, onboarding retry, history recovery, clipboard/revocation, and reduced-motion check-in. |
| Loading/recovery | Six orchestrator scenarios passed for loading completion, authentication retry, diary failure/retry, reduced motion, empty onboarded accounts, and all seven themes. |
| Logging/forms | Browser scenarios covered pending submissions, retained drafts, manual energy conversion, cached recipe editing, AI completion timing, failed timestamp edits, optimistic-cache races, late-AI close/reopen and create-success/log-failure retry. The original late-AI regression and cached recipe edit both passed on the final production preview. |
| Backend | Seven isolated checks passed for token blocking/unblocking, hidden-food suggestions, purge ownership, revoked-token deletion and forced-FK rollback. |
| Copy-day integration | Actual built-container endpoint preserved supplied wall-clock time, quantity and serving metadata. |
| Production navigation | Quick Add Back and nested keypad dismissal preserved routes and restored page scrolling. |
| Scroll sample | 109 frame samples under headless Chromium at 4× CPU throttling; p95/max approximately 16.8 ms, with no gaps over 50 ms. This measures the scripted desktop run, not a phone's frame rate. |
| Builds | Frontend TypeScript/Vite/PWA build and Docker frontend/backend builds passed. Final publication verification is recorded below. |

Route coverage: Dashboard, Food Log, Strategy, new/edit goal, new/review/edit program, Weight Trend, Scale Weight, Macros and day detail, Expenditure, Energy Balance, Goal Progress, Check-in Journal, both habit histories, Nutrient and day detail, Dashboard Customisation, Photos and Compare, Tracking, More, Health Connect, Integrations, Accounts, and Steps.

Failures and AI responses were intercepted where needed to exercise recovery without paid provider calls. Backend deletion/block tests used disposable databases and accounts. Some development-mode sheet tests initially hit React StrictMode history-effect replay; final Back and keypad checks used the production build's actual effect behavior.

## Device verification

No Android phone was attached during this audit. Physical camera/lens startup, haptics, actual system-keyboard transitions, status/navigation insets and subjective touch feel still require a phone pass. Browser touch emulation and source review cover part of those behaviors, but do not establish native-device performance.

No Android source or native capabilities changed, so these changes ship through the live web app and do not require reinstalling the APK.

## Publication

Published successfully through `npm run publish` on 12 September 2026 at approximately 13:22 Brisbane time.

- Frontend TypeScript/Vite/PWA and Docker frontend/backend builds passed.
- SQLite integrity passed; verified snapshots were created before and after container recreation at 03:21:30 and 03:21:44 UTC.
- Live health returned HTTP 200 with `ok: true`; required security headers passed.
- Existing Android release 1.17 (18), permanent signing identity, source freshness, download headers and exact live APK hash passed verification. No native rebuild/reinstall was needed.
- The live frontend module `/assets/index-B3tcF3qQ.js` matches the final local production build.
- Temporary test containers and servers were stopped; synthetic test evidence was retained outside the repository.

## Functional follow-up — 12 September 2026

The original polish audit did not establish search usefulness or consistent nutrition results across workflows. A targeted follow-up reproduced and fixed these gaps:

- Search ranks food identity above incidental ingredient mentions; white flour moved from rank 32 to rank 1. Explicit everyday word forms now cover plurals and "minced", with aliases applied to canonical forms too.
- Recipe create/edit retains available fat subtypes and vitamin/mineral, amino-acid and carbohydrate panels, scaled to finished yield without losing small quantities to macro rounding. Missing data remains absent and measured zero stays zero.
- Incomplete days retain their daily nutrient totals and macro composition, while weekly/monthly averages and composition exclude them consistently.
- Selected-food copies preserve their unit type and named measure as well as gram quantity, matching copy-a-day.

Verification included the actual built HTTP handlers with a disposable database, local-catalogue search checks, nutrient precision/zero/missing-data checks, nested recipes, and backfill dry-run/idempotence/value-preservation checks. Chromium on the production build exercised Select food → Copy → To now and verified the submitted and saved measure; rendered daily nutrient and weekly macro screens also passed with controlled incomplete-day data. Existing exact-match, personal-history, learned-selection and hidden-food search checks passed.

Published with `npm run publish`; live health, database integrity, permanent signing identity and exact served APK passed. All four existing recipes received missing nutrient details from saved ingredients using the verified-backup repair. A second dry run found no remaining repairs. A before/after checksum confirmed all food identities, serving sizes and calorie/macro values were unchanged. A verified post-repair snapshot was created at 2026-09-12T07:06:15.524Z. No Android reinstall is needed. This follow-up covers the named workflows, not a complete functional audit of the app.
