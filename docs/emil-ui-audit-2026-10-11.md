# MacroDaddy UI audit — 11 October 2026

Requested scope: audit, prioritize, and implement every confirmed fix. No production data fixtures or dependency migrations.

## Coverage and applicability

Applied Emil Design Engineering, Mobile Native, Break UI, Improve Animations (read-only delegated review), Apple Design, Find Animation Opportunities, and Review Animations. Animate guides implementation of the motion corrections; Playwright provides disposable browser fixtures. No alternative prototypes or library selection were requested. Sonner, Expo, Swift, and animation terminology are not applicable to this React/Tailwind PWA and Android WebView.

Source coverage includes the shared sheets, logging/quantity controls, navigation, dashboard cards, chart/history components, account management, settings, and the app-wide motion inventory. Rendered coverage uses desktop Chromium with 320/390/768px viewports on Dashboard, Food Log, More, Accounts, and Weight, plus logging overlays, failure responses, and enlarged text. This is browser verification, not a physical Android/iOS device test. No phone is connected; OS keyboard, camera startup, safe areas, screen-reader speech, and gesture feel remain hardware checks. RTL and translated layouts are outside the app's supported English layout.

## Prioritized findings

Locations below identify the pre-fix source. The evidence column distinguishes observed failures from source-confirmed gaps.

| Priority | Severity | Evidence and location | Impact and fix |
| --- | --- | --- | --- |
| 1 | High | Source: `frontend/index.html:6` | Zoom is explicitly disabled. Remove the scale limits, retain the safe-area viewport, and keep native text-entry controls at least 16px on coarse pointers. |
| 1 | High | Browser: `TimeBlockGroup.tsx:97`, `FoodItemCard.tsx:152` | At doubled root text size, diary totals/actions overflow and the food name loses its space to the calorie count. Allow the header and food body to wrap without clipping the amount. |
| 1 | High | Browser: `StatTile.tsx:28`, `TrackingModeCard.tsx:13`, `MoreScreen.tsx:136`, `AdminUsersScreen.tsx:69` | At doubled text size, fixed number/description columns and settings/account rows overflow narrow screens. Reflow their content and preserve full reading order. |
| 1 | High | Browser/source: `AdminUsersScreen.tsx:127`, `:160` | Long account names cannot be read in full, emoji initials split a surrogate pair, and failed Block/Allow requests have no feedback. Wrap names, use a grapheme initial, and expose a retryable inline mutation error. |
| 1 | Medium | Source: `CollapsibleCard.tsx:43`, `MonthSection.tsx:61` | A zero-height overflow wrapper still leaves child controls in keyboard/accessibility navigation. Make collapsed content inert and hidden from assistive technology, with an explicit header/content relationship. |
| 1 | Medium | Source: `useSheetFocus.ts:36`, `AddFoodSheet.tsx:1350`, `FoodDetailScreen.tsx:799`, `CheckInFlow.tsx:152` | Shared sheets have Tab trapping but lack Escape handling; custom logging/check-in overlays lack the same dialog/focus contract. Extend the existing focus hook to these surfaces and route Escape through their existing dismissal rules. |
| 1 | Medium | Source/browser: `MacroSummaryBar.tsx:118` | Macro values are visually present but hidden from assistive technology; the parent names only the macro. Expose the amount, unit, consumed/remaining state and target, and hide the inactive pager page. |
| 2 | Medium | Browser/source: `RangeToggle.tsx:21`, `ChartCard.tsx:64`, `AddFoodSheet.tsx:2286`, both macro pager dot rows | High-use controls have 14–28px targets and chart presets do not expose their selected state. Enlarge targets while keeping visual icons/dots small; add pressed/expanded state and press feedback. |
| 2 | Medium | Source: `index.css:187`, `tailwind.config.js:3` | Tap highlight is not suppressed, focus treatment is inconsistent, and v3 hover styles are not capability-gated. Add shared keyboard focus indication, suppress tap flashes, and gate hover to a fine pointer that can hover. |
| 2 | Medium | Source: `GoalWaterfallChart.tsx:108`, `AddFoodSheet.tsx:498`, `MacroSummaryBar.tsx:193`, `DashboardTotalsArcCard.tsx:269` | Explicit Recharts animation, WAAPI keyboard movement, and JS smooth paging bypass the CSS reduced-motion rule. Honor the existing preference in these APIs. Installed Recharts defaults already handle the other charts correctly. |
| 3 | Medium | Source: `FoodDetailScreen.tsx:1114`, `DecimalKeypad.tsx:32`, `TimeBlockGroup.tsx:93`, `BottomNav.tsx:43`, `MoreScreen.tsx:324`, both pager dot rows | `transition-all` can tween height, font size, and width during frequent actions. Specify properties; quantity typography/geometry and indicator widths update immediately. |
| 3 | Medium | Source: `TargetProgressBar.tsx:16`, `MacroSummaryBar.tsx:143`, `DashboardTotalsArcCard.tsx:214`, `DashboardTileSections.tsx:239` | Progress fills tween width and request layout every frame. Translate full-width fills inside rounded, clipped tracks; preserve rounded caps while avoiding layout animation. |

## Before / after review

| Before | After | Why |
| --- | --- | --- |
| Locked viewport; small native text fields | Zoom enabled; coarse-pointer native text fields at least 16px | Support magnification without focus-triggered iOS zoom. |
| Unwrappable diary/settings rows and fixed insight columns | Wrapping controls, identities and insight descriptions | Keep reading and actions reachable at enlarged type. |
| Truncated identity; silent access failure | Full wrapped identity; grapheme initial; inline error | Account actions must identify their subject and disclose failures. |
| Collapsed but focusable content | Inert, aria-hidden collapsed sections | Visual and keyboard availability agree. |
| Different modal contracts | Shared focus, naming, Tab trapping and Escape handling | Keyboard users can enter and leave the same workflows. |
| Macro name without its numeric value | Complete amount/unit/state labels on the active page | Announce the same information that is shown visually. |
| Tiny chart/food/pager controls | Larger hit regions and announced selected state | Reduce missed taps and communicate the current view. |
| Ungated hover; inconsistent focus | Fine-pointer hover and visible keyboard focus | Avoid sticky touch feedback and lost keyboard position. |
| JS animation ignores reduced motion | Preference-aware chart, footer and paging | The app's motion setting applies to every animation mechanism. |
| `transition-all`; moving fill width | Explicit transitions; transform-based fills | Keep frequent feedback bounded and avoid avoidable layout work. |

## Stress cases and existing strengths

Fixtures include a long food name/brand, long hyphenated account name, an emoji-leading name, a one-letter name, missing activity timestamps, 1,284 log entries as an activity count, singular counts, no goal/program/check-in, empty histories, and rejected account mutations. All API mutations are intercepted; household data is untouched. Enlarged text is tested by doubling the root font size, not merely enlarging a screenshot. Search/food details retain the full food name; long diary previews already truncate safely at ordinary text size. Missing goals have a working creation path, account singular/plural labels are already correct, and empty history charts do not invent data.

The headless Linux browser lacks a complete emoji font, so joined emoji show fallback glyphs in its screenshots. DOM verification checks that the full grapheme stays intact; Android emoji rendering was not claimed as tested.

Existing strengths: shared decimal keypad, nested-sheet portals and body scroll locks, focus restoration without summoning the IME, deliberate scanner/live-camera handoff, check-in pacing, stable bottom navigation/shortcuts, disabled gesture-chart tweening, CSS reduced-motion overrides, and Recharts 3.10's automatic preference support. Preserve the chosen palette, native-style selection policy, and intentional accordion layout animations.

Stress omissions: an unpaginated 1,000-item rendered list, physical phones, real screen-reader speech, corrupted photo files, and production account state. These were not claimed as tested.

## Motion opportunity gate

| Candidate | Purpose / frequency | Decision |
| --- | --- | --- |
| Chart preset and expand press feedback | Feedback; several times per session | Accepted: immediate opacity feedback, no new entrance sequence. |
| Short flick on swipe-to-reveal | Direct manipulation; frequent | Measurement opportunity only: current distance threshold is source-confirmed, but no physical-device failure was observed. Retain the existing gesture pending hardware comparison. |
| Extra route slides | Core navigation; frequent | Rejected: repeated movement slows navigation and risks fixed descendants. |
| Staggered food results or moving keypad digits | Functional data entry; frequent | Rejected: motion delays reading and typing. |
| Extra scanner/check-in effects | Already coordinated, occasional | Rejected: no missing feedback; preserve documented choreography. |

## Implementation order

1. Reading and action reliability: viewport, enlarged diary layout, account identity/errors.
2. Shared accessibility: modal focus/dismissal, collapsed content, target sizing and selected states.
3. Motion/platform consistency: JS reduced motion, bounded transitions, compositor progress fills, hover/focus/tap behavior.
4. Re-run representative fixtures and interaction checks, build, and publish through the Foundation workflow.

## Implementation and validation

Every confirmed finding above is implemented. Browser fixtures stay outside production and are not a permanent demo mode.

- Twenty layout cases pass without document-level horizontal overflow: five representative screens at 320, 390 and 768px, plus doubled root text at 320px. Account names remain available in full; long diary previews retain their existing detail-opening behavior.
- Keyboard verification passes for delayed search autofocus, Tab containment, Escape dismissal of shared sheets and logging details, collapsed/open Appearance interactivity, and visible keyboard focus. Escape closes the custom quantity keypad first, then Food Detail, preserving the existing Back hierarchy. No JavaScript page errors were observed in that sequence.
- Reduced-motion paging uses instant scrolling; macro amounts and units are exposed on only the active page. Populated month/history sections become inert when collapsed and interactive when reopened. All six preference/history checks pass.
- Frontend and backend production builds pass. The existing bundle-size warning remains; no dependency migration or chunk redesign was required by a measured interaction failure.
- `npm run publish` completed the Foundation workflow, verified a SQLite backup, recreated the app container and passed live health/security checks. Live health was independently rechecked as HTTP 200 with `ok: true`.
- The current signed APK remains v1.17 (18). The live download matches the local release SHA-256 and permanent signing identity. These web changes appear in the existing APK without reinstalling.

Evidence: `output/playwright/verification.json`, `accounts-before.png`, `accounts-after.png`, and `log-enlarged-before.png` / `log-enlarged-after.png` in the same output directory. The release log is `/tmp/macrodaddy-ui-publish.log`. Physical-device keyboard, camera, safe-area, screen-reader and gesture comparison remain unverified platform coverage, not additional confirmed defects.

