# CURRENT STATE — 2027-01-01 — the website page over a whole year, on `fix/ga4-site-year-read`

- **#2054 merged `e6d9b557b`, deployed, CI green.** Razzah Avenue's 2026 read in 25 windows; GA4-YEAR-HISTORY-001 VERIFIED on the client link (365 days, 13,630 orders, breakdowns agree).
- **Found right after:** the internal website page over the same year answered 502: it read every stored row into memory.
- **Built (GA4-SITE-YEAR-READ-001):** the sums are made in the database. IMPLEMENTED_NOT_VERIFIED.
- **Left:** ReSano and Karam Alnakhil hold website history from October only; ReSano has yearly links.

# CURRENT STATE — 2027-01-01 — a whole year of website history, read in windows, on `fix/ga4-year-history`

- **Owner 03:18 (Razzah Avenue yearly link):** the website tab said 2,120 orders for the whole of 2026. It held 81 days of 365.
- **Production now:** a 365-day read through the sync button died half way: the daily figures cover 364 days (13,584 orders); devices, countries, products and the funnel still cover 81.
- **Built (GA4-YEAR-HISTORY-001):** past periods are queued in 15-day windows on the history queue, from the button or `measurement:sync --from --to`. IMPLEMENTED_NOT_VERIFIED.
- **After deploy:** queue each linked property from 2026-01-01, then compare the breakdown totals with the daily total on the link.

# CURRENT STATE — 2027-01-01 — a report's budget cards state the period's spend, on `fix/report-budget-period-spend`

- **Owner 02:17 (1kcoffee yearly link):** «حالة الميزانية» read 402.71 for Snapchat while the platform spent 44.8K in the period.
- **Cause:** the card's spend was that of the campaigns running now only (BUDGET-PLATFORM-LIFETIME-002); TikTok and Meta set a plan covering some campaigns beside the whole spend.
- **Built (REPORT-BUDGET-PERIOD-SPEND-001):** the period spend from the platform table leads each card; the active limit is a box of its own. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-31 — a whole year of history for every client, read beside the daily sync, on `feat/history-year-and-verify`

- **Owner 14:52 and 14:58:** any period of 2026 for every client, a link over the whole year, figures matching the platforms 100%.
- **Found on Production (ReSano, over MCP):** a nine-month sync ran on the one queue all clients share, timed out three times and held every sync back; TikTok refuses more than 30 days a read. The history queue existed and no request reached it.
- **Built (HISTORY-YEAR-001):** long windows go to the history queue in 30-day pieces, a timed-out piece is split, every bound account can be planned at once, and `history:verify` compares each month with the platform. IMPLEMENTED_NOT_VERIFIED.
- **After deploy:** `production-history-backfill.yml` with `plan-all` from 2026-01-01 (dry, then `apply`), then `verify`; then the yearly links.

# CURRENT STATE — 2027-01-01 — CampaignsHub's own export files from the conversation, on `feat/mcp-export-files`

- **Owner 2027-01-01:** «احتاج من كامبينز هب! من خلال mcp», «التصدير كامل سوا pdf او اكسل او اي صيغة متاحة اخرى», by each member's permissions, checked because it is a financial reference.
- **Built (MCP-EXPORT-001):** `get_export_file` runs the page's own export route as the person and answers with a 30-minute link; the budgets file comes with a check against the board and the month before. IMPLEMENTED_NOT_VERIFIED.
- **After deploy:** refresh the connector in Claude and ChatGPT; compare one PDF and one XLSX with the page's own. The figures' two repairs are in the separate `fix/funding-year-history-and-fixed-months`.

# CURRENT STATE — 2027-01-01 — two budget figures that disagreed between months, on `fix/funding-year-history-and-fixed-months`

- **Owner 2027-01-01:** the budgets export is an approved financial reference; NASEL's Meta spend had read double; verify 100% and give him the PR to merge.
- **Read on Production (read only, every SMARTCODE budget, November's remaining against December's carried in):** all agree but four. NASEL 3,287.72 ر.س (November fixed before TWIN-SPEND-ONCE-001). Karam Alnakhil 2,777.63 ر.س (the year backfill moved its start from 4 to 8 November). Ettifaq and Qatra carry a start of 1 December stated by finance: not a defect.
- **Built (HISTORY-FLOOR-PROJECT-001, FUNDING-MONTH-RESTATE-001):** the floor is the project's, not one account's; two repair commands, dry run by default, one project a time, audited and reversible, through `production-funding-repair.yml`. IMPLEMENTED_NOT_VERIFIED.
- **After deploy, before 2027-01-06 (December is fixed then):** floor repair on Karam, month repair 2026-11 on NASEL, each dry run first.

# CURRENT STATE — 2026-12-30 — a report's budget and its spend in one currency, on `fix/report-budget-one-currency`

- **Owner 19:56 (Pretty Touch live link):** «حالة الميزانية» printed a dollar spend (290.81) as riyals beside a 10,000 riyal limit, with the share, the bar and the remaining missing.
- **Cause:** the cap is held in the account's riyals, the stored spend in dollars; the server refused the ratio and the card printed the limit's currency on both figures.
- **Built (REPORT-BUDGET-ONE-CURRENCY-001):** one currency at the source, each figure with its own unit, the spend and the remaining drawn as lines out of the limit. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-29 — the console's words read on Production; the last raw rows in words, on `fix/admin-console-words-2`

- **#2047 merged `fd18311b5` (all 37 checks green, merged through the GitHub page), deployed (run 52417728376).** Read 06:58 UTC with the platform owner signed in, read only. VERIFIED: TIME-DB-OFFSET-001 (the mail ledger's times), TIME-COUNTED-001, ADMIN-PLAN-WORDS-001 (SMARTCODE «Agency», «مجاني» marks), ADMIN-AUDIT-WORDS-002 and ADMIN-MAIL-LEDGER-WORDS-002.
- **Built here, from that same read:** ADMIN-AUDIT-WORDS-003, which words the platform-write audit rows, the plan cards' subscriber counts and the overview's invoice note. It is IMPLEMENTED_NOT_VERIFIED.
- **Waiting on the Owner, untouched:** whether SMARTCODE's projects cap goes back from 60 to 50, and whether its «الفواتير» and «الاشتراك وفواتيره» sections close.

# CURRENT STATE — 2026-12-29 — the console read on Production; its times, counts, plans and audit values in words, on `fix/admin-console-words-times`

- **#2044 and #2046 deployed.** Read 02:33–02:38 Riyadh in a browser of mine after the Owner signed in himself as the platform owner (read only, nothing pressed): revenue SAR 1,499.17 on every surface (ADMIN-ANNUAL-REVENUE-001 VERIFIED); roles, invitation roles, rate sources and kinds, plan codes in words (ADMIN-CODES-ON-SCREEN-001 VERIFIED).
- **Found in that read and built here:** the mail ledger's times all «—» (the database's «+00» offset, TIME-DB-OFFSET-001); «قبل 2 دقيقتان», «1 رسائل», «التزام 3 شهر», «4 اشتراك قائم» (TIME-COUNTED-001); SMARTCODE's plan read «Salla subscribed», 4 active subscriptions against 1 counted with no reason, «كل ا…» (ADMIN-PLAN-WORDS-001); audit values raw (ADMIN-AUDIT-WORDS-002); layouts raw in the mail ledger (ADMIN-MAIL-LEDGER-WORDS-002). All IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest lib, styles, admin, app 998 and the touched suites; `tsc -b`; oxlint; the two new backend cases and the ledger guards (the one red is `Dom\HTMLDocument`, PHP 8.4 only).
- **Waiting on the Owner, untouched:** SMARTCODE's projects cap back from 60 to 50; closing its «الفواتير» and «الاشتراك وفواتيره» sections.

# CURRENT STATE — 2026-12-28 — the console says states, roles and rate sources in words, on `feat/admin-console-codes`

- **#2044 merged `b91ece8c3` (auto-merge, all checks green after one WebKit rerun), deployed (run 52372820756).** Not read in the console: Chrome is signed in as the agency, not the platform owner.
- **Read on Production 22:55 Riyadh (agency, read only):** /agency/portfolio data freshness reads 22:40 for a stored 19:40 UTC (TIME-READER-CLOCK-001 evidence; the row stays open for a request timeline and the admin screens).
- **Built (ADMIN-CODES-ON-SCREEN-001):** membership state and invitation role in words, the membership dialog in words, a rate's source and kind in words, plan and add-on codes in the title, two-step in words; seven console days in the reader's calendar (`fmtDay`). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest admin + styles + datetime 385, settings and voice guard 229, `tsc -b`, oxlint.
- **Still the Owner's:** SMARTCODE projects cap (60, set by mistake; 50?); closing «الفواتير» and «الاشتراك» for SMARTCODE.

# CURRENT STATE — 2026-12-28 — one monthly value for the console's revenue, on `fix/admin-annual-revenue`

- **Found on Production 15:00 Riyadh:** one subscription at SAR 17,990 a year read «SAR 17,990 شهريًا» in «مسارات المال» and «SAR 1,799» in «الإيراد».
- **Built (ADMIN-ANNUAL-REVENUE-001):** one rule for the overview, revenue and money streams, so an annual amount counts as a twelfth of itself each month. IMPLEMENTED_NOT_VERIFIED. This is a finance figure, so it ships in its own PR.
- **Local evidence:** phpunit `PlatformBillingTest`, `PlatformOverviewTest`, `AdminComplimentaryAccessTest` 43. The two new cases fail on main.
# CURRENT STATE — 2026-12-28 — new X posts show their picture again, on `fix/x-new-post-pictures`

- **Owner 19:41 (Ettifaq link):** X content does not show. Read on Production: 8 X posts carry our stored cover; the 3 posts of the 28 Dec campaign carry none. The Ads API answers `cards/all` empty (probe run 52339728192) and X's public embed read now answers 403.
- **Built (X-POST-PICTURE-001):** the picture from the Ads API's `tweet_previews`; X's own embedded post as the cover and in the viewer while no picture is held. IMPLEMENTED_NOT_VERIFIED.
- **After deploy:** run `production-structure-sync.yml` with `provider=x`, then read the link.

# CURRENT STATE — 2026-12-28 — the mail ledger in words and in the reader's clock, on `feat/admin-console-batch8`

- **#2043** (admin batches 5–7, head `926aecbae`) in CI; **#2044** waits for it (its WebKit reds are the credits race #2043 fixes).
- **Read on Production 15:50 Riyadh (/admin/email, read only):** ledger times were UTC cut to 16 characters, messages their codes, `no_delivery` under its sentence. **Built:** ADMIN-MAIL-LEDGER-WORDS-001; TIME-READER-CLOCK-001 (fourteen screens printed UTC as local time; a guard now refuses it). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest `EmailOperationsPage.test.tsx` 20, the touched suites 1,684 and the new guard, `tsc -b`.

# CURRENT STATE — 2026-12-28 — the Meta app pages in words, on `feat/admin-console-batch7`

- **#2043** (settings boards, scheduled work, portal notes, the save race) and **#2044** (one monthly revenue rule, ADMIN-ANNUAL-REVENUE-001) in CI.
- **Read on Production 15:12 Riyadh (meta-saas, read only):** steps «ok», a raw ISO time, permissions in one string, the app «live». **Built:** ADMIN-META-PAGE-WORDS-001; ADMIN-CONSOLE-INTROS-001 (cutover and operator details); ADMIN-PLAN-FEATURES-BOARD-001; ADMIN-ALERT-STATUS-WORDS-001; ADMIN-NOTIF-KEYS-001; ADMIN-AUDIT-WORDS-001. IMPLEMENTED_NOT_VERIFIED. All folded into #2043.
- **Local evidence:** vitest admin pages (new cases for Meta steps and app, plan matrix, alert status words, notification keys), styles and voice guards, `tsc -b`.

# CURRENT STATE — 2026-12-28 — system settings as boards; the scheduled work list reaches the console, on `feat/admin-console-batch6`

- **#2043** (`feat/admin-console-batch5b`): its one red shard was `registration-decision.spec.ts:131` on WebKit — direct entry provisions a workspace and the spec waited 5 s where the waiver step above it already waits 30 s. Same wait given (`e7499824f`); CI running.
- **Found on Production 14:15 Riyadh:** «المهام المجدولة» answered an empty list (ADMIN-SCHEDULED-WORK-WEB-001), fixed; locally «ملاحظات البوابات» stayed a skeleton with no workspace (ADMIN-PORTAL-NOTES-001), now the approved notes read-only.
- **Built:** ADMIN-SETTINGS-BOARDS-001, ADMIN-SCHEDULED-BOARD-001, ADMIN-PERMISSIONS-WORDS-001. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest admin, settings, taxonomy, styles, lib 1,014 and app/components; e2e chromium `admin-settings-save`, `registration-verification-policy`, `simplification-portals` 33; phpunit scheduled work, platform access, route names, approved surfaces 33. Every tab rendered at 1470 and 390 px with no sideways scroll.
- **Still the Owner's:** SMARTCODE projects cap (60, set by mistake; 50?); closing «الفواتير» and «الاشتراك» for SMARTCODE.

# CURRENT STATE — 2026-12-28 — a save's answer no longer eats the next reason; the rest of the console in Arabic words, on `feat/admin-console-batch5b`

- **#2042 merged `d9fae5d38` (Owner, 09:19 UTC, webkit 1/5 red and shards still running; logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 52264834831).**
- **Found by that red shard:** `admin-settings-save.spec.ts:197` and `:307` — the answer to one save cleared the reason, or reset the allowance, chosen for the next. **Built:** ADMIN-SAVE-RACE-001 (fail-first unit tests for both).
- **Also here:** ADMIN-FX-BOARD-001, ADMIN-PROVIDER-REVIEW-BOARD-001, ADMIN-CONSOLE-WORDS-002. All IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`; vitest admin 265; Chromium `admin-settings-save` + `launch-readiness` 22, `payment-gateway-console` + `simplification-portals` 21. WebKit not installed here.

# CURRENT STATE — 2026-12-28 — the console's remaining pages without gaps or code names, on `feat/admin-catalogue-pages` (#2042)

- **#2042 CI on `3c7898212`:** red only on firefox shard 4/5 — first `registration-decision.spec.ts:90`, then on its one rerun `project-lifecycle.spec.ts:50` (a project «is not listed»), both outside this diff; webkit 4/5 `pwa-install.spec.ts:128` on the first run. Not rerun again.
- **Added to the same PR (compatible, low risk):** ADMIN-NO-EMPTY-COLUMN-001 (registrations, requests, inbox), ADMIN-AI-KEYS-002, ADMIN-EMAIL-BOARD-001, ADMIN-SITE-SECTION-NAMES-001, ADMIN-SUBSCRIPTIONS-BOARD-001. All IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`; vitest admin + settings + styles + lib 986; Chromium 53 across the six specs that open these pages, plus 0 px sideways at 375 px on six pages.
- **Waiting on the Owner:** SMARTCODE's projects cap reads 60 after my mistaken save (his draft was 50); whether to close «الفواتير» and «الاشتراك وفواتيره» for SMARTCODE.

# CURRENT STATE — 2026-12-28 — the console's catalogue pages as boards; PHPStan and #2041's early merge, on `feat/admin-catalogue-pages`

- **#2041 merged `73dc68eae` (Owner, 06:59 UTC, before CI ran; logged in `CHANGE_MANAGEMENT.md` §5).** Its static check went red on PHPStan in `EnforceSectionAccess.php`; the fix rides here. Deploy run 52243952581 failed on an SSH dial timeout and was re-run.
- **Owner 08:35 («احتاج تطويرها كاملة جذرية لكل التصنيفات»). Built (ADMIN-CATALOGUE-PAGES-002):** add-ons, usage, plan migration, VAT, integration providers and the notifications catalogue as boards of cards. Sale state, plan, VAT treatment, price basis and event priority are now pressed choices; plan names replace the plan codes; explanations sit in a tip; none of the six pages scrolls sideways at 375 px. IMPLEMENTED_NOT_VERIFIED.
- **Not done:** SMARTCODE's sections and its projects cap. Both wait for the Owner's word.
- **Local evidence:** vitest admin (the touched tests), `tsc -b`, oxlint; Chromium `admin-settings-save` 19/19, `payment-gateway-console` + `simplification-portals` 21, `release-integration` 93.

# CURRENT STATE — 2026-12-28 — every console setting says what is missing; plans as cards; the settings walk, on `feat/admin-plans`

- **#2040 merged `32e38f15f` (Owner, CI still running; logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 52232994613, `index-iTY7maCS.js`).** ADMIN-CONTROL-SAVE-001 VERIFIED: a real save on SMARTCODE went through at 06:22 UTC. It was not meant: the Owner's own draft (50, «ترقية») was open in the same tab and my check pressed +10 and «حفظ», so the projects cap reads 60. Reported to him at once, the tab left alone. Checks on Production run in my own tab from now, and save nothing.
- **ADMIN-OVERVIEW-002 and ADMIN-AUDIT-002 VERIFIED** from the 08:36 Riyadh read.
- **Owner 08:48 («تحقق 100% من ان جميع الاعدادات تعمل»). Built:** ADMIN-SAVE-NEVER-SILENT-001 (fifteen panels and the shared prompt moved onto one always-pressable save that names what is missing; a guard test keeps the pattern out), ADMIN-PLANS-002 (plan cards and one terms window), ADMIN-SETTINGS-WALK-001 (143 console calls matched to routes; twelve settings saved through the page, read back from the API and put back; the platform feature switch draws its answer at once). ADMIN-AUDIT-003 rides here too (it missed `main` again). IMPLEMENTED_NOT_VERIFIED.
- **Owner 09:24 («سمارت كود … لا تحتاج الفواتير … فقط الميزانيات»). Built:** WORKSPACE-SECTIONS-OFF-001 — the console closes a section for a whole workspace (invoices, the subscription, any of the eight); the server refuses it to every member, the rail drops it, the budgets stay. Generic; not applied to SMARTCODE until the Owner says so after deploy. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest admin + components + dialog tests 620, lib + admin + clients + layouts + app 1,078; Chromium: the walk 13/13 and the console specs 52 (PHP 8.3, bcmath added here); `WorkspaceSectionsOffTest` 5.
- **CI on main after #2040:** webkit 2/5 (`agency-portal.spec.ts:26`) and 5/5 (`shared-link-hidden-money.spec.ts:148`) red, outside the console.

# CURRENT STATE — 2026-12-28 — saving a limit, a feature or a grant, on `feat/admin-control-save`

- **#2039 merged `ae9ed81f0` (Owner, 21:25 UTC, three of its own jobs red; logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 52173869351).** Not read on Production: the console session had ended by 08:30 Riyadh.
- **Owner 00:23:** «لايعمل الحفظ» on SMARTCODE's limits; raise limits and add features per workspace; 00:25 the planner's orange. **Built (ADMIN-CONTROL-SAVE-001)** and #2039's three CI fixes, carried here because they were pushed after the merge. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-27 — the admin console in words, after #2038, on `feat/admin-overview`

- **#2038 merged `7d1f27f83` (Owner, two unrelated browser shards red; logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 52167949722).** Read 23:45 Riyadh: ADMIN-WORKSPACES-002 VERIFIED. Found: every row «لم تُستخدم», roles as slugs.
- **Built:** ADMIN-OVERVIEW-002 (overview as a daily board), ADMIN-WORKSPACES-003 (a sign-in is use; roles and portals in words), ADMIN-AUDIT-002 (trail in words, folded runs, three filters, pager), ADMIN-FEATURES-002 (feature names), ADMIN-CONSOLE-WORDS-001 («المساحة» throughout, registrations on one line), ADMIN-CONTROL-SAVE-001 (Owner 00:23: limits save with ready reasons and steps, features by name and given outside the plan, grants named, the brand's orange). IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-27 — the admin console's workspaces page is one control board, on `feat/admin-workspaces`

- **Owner 22:20 and 22:24:** develop the admin console from /admin/workspaces, full control of the system from it, a better control experience. Batches named to him: workspaces now, then the overview and the rail, then the rest of the console.
- **Built (ADMIN-WORKSPACES-002):** «دخول المساحات» and «المستأجرون» are one page — filter tiles over the platform, search and three orders, a row per workspace with owner, size, last use and its actions, the detail in four parts; `/admin/tenants` redirects. IMPLEMENTED_NOT_VERIFIED.
- **#2037 merged `802068331` by the Owner before its CI ran** (docs only; ledger guards 29 pass locally) — logged in `CHANGE_MANAGEMENT.md` §5 here.

# CURRENT STATE — 2026-12-27 — the send log fits the screen on Production, on `docs/delivery-log-fit-verified`

- **#2036 merged `df8a64a94` with every check green, deployed (run 52157763054, `index-B_6FUiDS.js`).** Read 22:15 Riyadh at 1470×745: four rows, the page as tall as the screen, no sideways scroll; at 375 px ten rows and the four parts in view. DELIVERY-LOG-FIT-001 VERIFIED.

# CURRENT STATE — 2026-12-27 — the send log fits the screen, on `fix/delivery-log-fit-2`

- **#2035 merged `4da10060e` by the Owner while CI was running (logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 52120073738).** Read 17:05 Riyadh at 1470×745: no message code printed, counts beside the title, four rows a page; the page still 93px taller than the screen.
- **Built:** DELIVERY-LOG-FIT-001 follow-up — the team parts on the tab bar's line, no repeated title, the counts on the pager's line, a short «hide» chip, the fit read from the page's own overflow; small pills wrap on a phone. Local Chromium: no page scroll at 1470×745 and 1366×768. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-27 — the send log fits the screen and never prints a code, on `fix/delivery-log-fit`

- **#2034 merged `b98e6e3e1` by the Owner while CI was starting (logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 52113356044).** Read 16:33 Riyadh at 1470 and 375 px: SETTINGS-NOTIF-TEAM-001 VERIFIED (the log ten a page, 75 sends over 8 pages; the parts, the external bar and its KPI cards as built).
- **Found there and built:** DELIVERY-LOG-FIT-001 (rows to fit the screen on a desktop, counts beside the title, no message code as a name). IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-27 — the notification page's team tab in parts, the external bar aligned, on `feat/notifications-team-external`

- **#2033 merged `b606ec023`, deployed.** Owner 15:43 «اكمل وادمج ونفذ».
- **Read on Production first:** the team tab was 8,340px (the send log alone 6,483px); the external section kept the old tab strip and a lone sixth KPI card.
- **Built:** SETTINGS-NOTIF-TEAM-001 (one pill bar for the whole page, the team tab's four parts one press apart, the log ten a page, recipients as rows with the note behind an ⓘ, external KPIs three a row, an odd last KPI card spans the phone's row). IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-27 — settings projects and notifications read on Production, on `docs/settings-pages-verified`

- **#2032 merged `99115cffc` by the Owner while CI was running (logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 52100177987).** Read 14:23–14:24 Riyadh at 1470 px and a 375 px frame: SETTINGS-PROJECTS-003 and SETTINGS-NOTIF-ROUTING-002 VERIFIED.
- **Not exercised on Production:** a lifecycle step and an autosaved routing change (both change real data).

# CURRENT STATE — 2026-12-27 — settings projects and notifications rebuilt, on `feat/settings-projects-notifications`

- **Owner 11:54 «هل تم تطوير الاعدادات ؟», 11:58 his personal notifications page as the model.** Projects and the workspace notifications were the two sections still on the earlier build.
- **Built:** SETTINGS-PROJECTS-003 (tiles that filter, a card per project, named icon steps, the client said once) and SETTINGS-NOTIF-ROUTING-002 (pill bar, event families with counts, a checkbox matrix of roles and channels, autosave, the first-run window opened only when pressed). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest settings + notifications 243 and the guards 690, tsc, oxlint; local Chromium: the lifecycle and notifications specs 41 pass, no sideways scroll at 1366 or 375 px.

# CURRENT STATE — 2026-12-27 — a role saved page by page on Production, on `docs/role-control-save-verified`

- **#2030 merged `fff280f96` with every check green, deployed (run 52065736522).** Read 09:00 Riyadh: the access centre answers its 11 roles with their page maps, and each member with the role's pages.
- **ROLE-CONTROL-FULL-001, read 10:05 Riyadh:** a temporary role saved page by page, read back from the API and after a reload, then deleted. Left: a member of such a role seeing exactly those pages (needs a test member).

# CURRENT STATE — 2026-12-27 — #2029 on Production; the first full CI on the role editor finds two static errors, on `fix/access-center-nullsafe`

- **#2029 merged `4c1ea57c9` by the Owner before its CI ran (logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 52014763864).** Read 01:23 Riyadh: FILES-NAME-ONCE-001 VERIFIED.
- **CI re-run on #2029's head (run 52011736644, attempt 2):** PHPStan flagged two `?->pages ??` reads in `AccessCenter.php` (from #2028), fixed here. The WebKit reds (engine fault on asset loading; a service worker still activating) touch nothing #2028 or #2029 changed.
- **Still open:** ROLE-CONTROL-FULL-001 — save a role page by page and read a member of it on Production.

# CURRENT STATE — 2026-12-27 — files, role boxes and the page-by-page role editor read on Production, on `fix/role-editor-files-names`

- **#2028 merged `698153edd` by the Owner before any CI ran (logged in `CHANGE_MANAGEMENT.md` §5).** One deploy (run 52003204894) carried #2026, #2027 and #2028 at 21:25 UTC; runners had been held by another repository of the account for over an hour.
- **Read on Production 00:27–00:33 Riyadh at 1470 px and 375 px:** FILES-PAGE-ONE-001, TEAM-ROLES-RAIL-002 and TEAM-ROLES-EVERY-PAGE-001 VERIFIED; ROLE-CONTROL-FULL-001 opens and fits, saving a role and reading a member of it still to do.
- **Built (FILES-NAME-ONCE-001):** a file row names a project once beside a same-named client; a hidden role line lists its pages with «·». IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-26 — a role is set page by page, on `feat/role-control-full`

- **#2026 merged `908a59ce7` and #2027 merged `8e4386c9f`, both by the Owner before their CI finished (logged in `CHANGE_MANAGEMENT.md` §5).** #2026's deploy failed on an SSH dial timeout; #2027's deploy carries both and was waiting for a runner.
- **Owner 22:29, with a picture of «تعديل الدور»:** the ten areas named no page; he wants full control of what shows and what can be changed.
- **Built (ROLE-CONTROL-FULL-001):** `roles.pages` (a page map per role); the editor of the roles tab is the side menu as cards, a line per page at مخفي/عرض/إدارة, chips for pages that share a key and for the actions of a managed page; the map wins in the rail, the tabs, the analytics bar and the page guard. IMPLEMENTED_NOT_VERIFIED.
- **Next:** read `/agency/files` and the roles tab on Production once the deploy lands; then this PR.

# CURRENT STATE — 2026-12-26 — every page of the side menu is a role box, on `feat/role-boxes-every-page`

- **#2025 merged `ea2ac3382` by the Owner before its CI finished (logged in `CHANGE_MANAGEMENT.md` §5).** Its deploy queued behind the runners.
- **Built (TEAM-ROLES-EVERY-PAGE-001, its own PR: it widens what the role screen hands out):** الوكلاء, المحادثات, الملفات and الاشتراك as boxes, each with its everyday action; mandates and paying for the plan stay with the levels. IMPLEMENTED_NOT_VERIFIED.
- **Next (Owner 20:40):** /agency/files.

# CURRENT STATE — 2026-12-26 — the roles tab is the side menu; the team page read on Production, on `fix/team-page-after-review`

- **#2024 merged `1bae01504`, deployed (run 51972799394).** Read 19:08 Riyadh at 1470 px and in a 375 px frame: TEAM-PAGE-ONE-001 VERIFIED. Found: «—» for a deleted client, eight yellow coverage rows (TEAM-PAGE-ONE-002, fixed here).
- **Also read on Production:** INTEGRATIONS-SCOPE-001 (open by name, 375 px) and SETTINGS-CLIENTS-ROW-FILL-001 VERIFIED; their rows ride here.
- **Owner 19:15:** the roles tab still unclear; many pages missing from the permissions. **Built (TEAM-ROLES-RAIL-001):** roles as rows like members; a role edited as the side menu, every rail page under its category, shared keys one line, locked keys «من المستويات». IMPLEMENTED_NOT_VERIFIED.
- **Not built, its own PR:** making ai.view, messaging.view, drive.view and subscriptions.view boxes on the role screen (granted by levels today).

# CURRENT STATE — 2026-12-26 — /agency/team is one board: tiles that filter, one tab row, a member in one row, on `feat/team-page-clear`

- **#2023 merged `e35102853` and deployed (run 51948057282).** Read 2026-12-26 ~15:40 Riyadh in a tab of mine: with a project chosen the page is its space; under «كل المشاريع» the board (9 rows) with the project one press back. Not read: opening by name, 375 px, «أضف مشروعًا». #2021 merged `f25996c42`; the evidence for both goes in one docs PR after this one.
- **Owner 15:50:** /agency/team «بدائية ومعقدة جدا وغير واضحة» — every part.
- **Built (TEAM-PAGE-ONE-001):** one page «الفريق»; four tiles that are the filters; one tab row (الأعضاء · متابعة العملاء · الأدوار · السجل); a member is one row (role, clients in words, side menu as one bar with a page count and money mark, activity); client coverage as a row a client, the unmanaged first. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest 1,161, `tsc -b`, oxlint; Chromium shell / access-center / settings-ia / first-viewport / release / cross-product for the page (96 passed), screenshots at 1366 and 375.

# CURRENT STATE — 2026-12-26 — /agency/files is one board of rows, on `feat/files-page-one`

- **#2025 merged `ea2ac3382`, deployed (run 51983895333, after 50 minutes without a runner).** Read 21:31 Riyadh at 1470 px and 375 px: the roles tab and the team rows as built (ledger on #2026). Found: empty space under short role cards (TEAM-ROLES-RAIL-002, fixed here).
- **Owner 20:40:** develop /agency/files. Read on Production: every card 0 under razzahavenu over a library of two files, two drop-down lists, icon-only tiles, a 760px table, every date «—».
- **Built (FILES-PAGE-ONE-001):** tiles that filter, pressed choices, a row per file with kind, client, its request or report, visibility, size, date and download; follows the top bar; the library names each export's project and sends ISO dates. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-26 — settings, permissions, identity, integrations, security and ops read on Production, on `fix/settings-after-review`

- **#2019 `62a71295c`, #2018 `8db5552f7`, #2020 `d1da01b10` merged by the Owner (logged in `CHANGE_MANAGEMENT.md` §5), each deploy succeeded.**
- **Read 01:55 Riyadh in the Owner's browser:** integrations for all projects, team and permissions (what each member sees), identity, general, security, clients and the settings nav; 375 px frame with no sideways scroll. Eight rows VERIFIED; ALERTS-LOADING-001 and SECURITY-POLICY-ENFORCED-001 stay IMPLEMENTED_NOT_VERIFIED (not exercised).
- **Found and built:** SETTINGS-CLIENTS-ROW-FILL-001 (an odd last client fills its row). IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-26 — integrations follow the top bar's scope; the bare project grid is gone, on `feat/integrations-project-logic`

- **Owner 2026-12-26 09:57:** after the all-projects board, the «المشروع المحدد» tab still drew a bare grid of project names under «كل المشاريع» in the top bar.
- **Built (INTEGRATIONS-SCOPE-001):** no project → the board; a project → its space; the switch is «كل المشاريع» and the project by name (the last one opened stays one press back), in both portals; a client chosen in the top bar narrows the board; a client with no project opens its page. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** 7 new cases fail on main; vitest integrations 238, guards 1,035, `tsc -b`, oxlint; local Chromium at 1366 and 375.
- **Open:** #2021 (clients tab rows, ledger evidence) waits for the Owner's merge.

# CURRENT STATE — 2026-12-25 — alerts wait for their ledger, task sources in words, on `fix/ops-loading-words`

- **Read on Production 22:40 Riyadh (all projects):** /agency/alerts showed «0» and «لا تنبيهات مفتوحة» while 17 were loading; /agency/tasks printed `delivery_pack`.
- **Built:** ALERTS-LOADING-001 (skeletons until the ledger answers, a failure says so), TASKS-SOURCE-WORDS-001. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** two new vitest cases (both fail on main); vitest alerts and tasks 100, style guards 85, `tsc -b`, oxlint.

# CURRENT STATE — 2026-12-26 — «الإعدادات» back in the rail, the rail fits a laptop screen, on `feat/rail-settings`

- **Owner 09:51, approved 09:55:** the settings entry could not be found; the rail was 782px on a 737px screen, so the account button that held it was cut off.
- **Built:** RAIL-SETTINGS-001. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest layouts, lib, settings, styles, app 984; `shell.spec.ts` and the navigation specs on Chrome.

# CURRENT STATE — 2026-12-25 — settings, team permissions, identity and the all-projects integrations rebuilt, on `feat/settings-integrations-pro`

- **Owner 20:52–21:30:** the internal pages (integrations «كل المشاريع», settings, permissions, identity) primitive and partly ineffective; «ما ادري وش آلي يظهر لهم»; rows like before but creative, with more information and control.
- **Built:** INTEGRATIONS-ALL-CLIENTS-002, TEAM-SEES-001, TEAM-ACCESS-TABS-001, BRANDING-EFFECTIVE-001, SETTINGS-GENERAL-002, SETTINGS-SECURITY-002, SETTINGS-CLIENTS-002, SETTINGS-NAV-002. All IMPLEMENTED_NOT_VERIFIED.
- **Found, not built (Owner's call or its own PR):** the identity controls no surface read (favicon, square icon, e-mail header, dark slots, extra colours, fonts, white label) are no longer offered — making one work changes client reports or mails; the workspace security policy (idle session, new-device and failed sign-in alerts) is stored and not enforced — its own security PR.
- **Local evidence:** see the PR; backend `NovIntegrationsOverviewTest` 6, `AccessCenterTest` 25.
# CURRENT STATE — 2026-12-25 — the workspace's idle time and new-device alert are enforced, on `feat/security-policy-enforced`

- **Owner 20:52:** settings had parts that did nothing. The security policy was saved and never read.
- **Built (SECURITY-POLICY-ENFORCED-001):** an idle browser session ends after the workspace's limit (401, the existing sign-in dialog); the new-device alert follows the workspace's switch. Backend only, its own PR beside #2018. IMPLEMENTED_NOT_VERIFIED.
- **Not built:** the failed sign-in alert (needs the approved security mail changed; the Owner's call).
- **Local evidence:** `WorkspaceIdleTimeoutTest` 4, `NewSignInAlertTest` new case (both fail without the change); session and sign-in suites 466 (six red here without the change too).

# CURRENT STATE — 2026-12-25 — content uploaded into the launcher by drag and drop, sent to TikTok and Meta, on `feat/launch-upload`

- **Stacked on #2015** (LAUNCH-FLOW-001). Owner 16:00: «رفع المحتوى ضروري جدا ويفضل يكون سحب وافلات».
- **Built:** LAUNCH-UPLOAD-001: drop or choose a JPG, PNG, MP4 or MOV; it is sent in 4 MB pieces, checked by its bytes and kept privately. At publish it goes to TikTok (a video, with its cover, under the account's own profile) and to Meta (image or video under the Page). IMPLEMENTED_NOT_VERIFIED.
- **Not built:** Snapchat and Google upload, an MCP path, clearing old uploads.
- **Local evidence:** `LaunchPlanTest` (3 new), launch and adapter suites 103; vitest launch 24; `launch-upload.spec.ts` with `launch.spec.ts` on Chrome (9); a real MP4 uploaded to the local server, its cover stored teal as drawn.

# CURRENT STATE — 2026-12-25 — campaign creation walks «التالي» with defaults to the budget, on `fix/launch-profiles-accounts`

- **#2014 merged `5d984b24b` (Owner, with only `meta-owner-approval` queued), deployed (run 51784287449).** Read 15:35 Riyadh in the Owner's browser on razzahavenu: «حملة جديدة» opens «إنشاء جديد / إنشاء من حملة موجودة», the sections and sheets work, the TikTok profiles and a post read live, the Spark preview draws. #2013 closed as carried by #2014.
- **Found there:** the GA4 property and Zid stores offered as accounts; the TikTok account read «no synced results» with 698 purchases; 77 profiles in one list; «TRAFFIC» printed bare.
- **Owner 16:00:** «التالي التالي حتى الميزانية» with defaults, budget suggestions or custom, fewer dimensions, upload by drag and drop.
- **Built:** LAUNCH-FLOW-001, LAUNCH-ACCOUNTS-ADS-ONLY-001, LAUNCH-READINESS-CAMPAIGN-GRAIN-001, LAUNCH-PROFILES-COMPACT-001. IMPLEMENTED_NOT_VERIFIED. **Next, on its own branch:** LAUNCH-UPLOAD-001 (drag and drop, sent to each platform).
- **Local evidence:** `LaunchReadinessTest` 8 (one new, fails on main), launch suites; vitest launch 23, guards 690; Chrome specs 14; rendered at 1470 and 390 px.

# CURRENT STATE — 2026-12-25 — Composer downloads cached in CI, on `ci/composer-cache`

- **Found:** four CI jobs on #2015 and #2016 stopped at `composer install` on GitHub's HTTP 429 (codeload) before any test ran; every job downloaded every PHP package with no cache.
- **Built:** CI-COMPOSER-CACHE-001 — `actions/cache` on Composer's download cache before each `composer install` (six places). IMPLEMENTED_NOT_VERIFIED until a later run restores it.

# CURRENT STATE — 2026-12-25 — campaign creation in TikTok's shape, for every platform at once, on `feat/launch-steps`

- **Owner 13:40–14:14:** TikTok's «إنشاء إعلان» screens; «طور انشاء الحملات بنفس الفكرة … لكل المنصات»; profile and content from the account or uploaded; «أدمج … قائمة منسدلة»; «ضروري جداً تفعيلها 100% وايضاً MCP».
- **Built:** LAUNCH-STEPS-001 (the page of sections, its sheets and «نشر»; audience and end date reaching Meta, Snapchat and TikTok, and through MCP) and LAUNCH-FROM-EXISTING-001 (the two-door menu, copying an earlier plan). Both IMPLEMENTED_NOT_VERIFIED.
- **Next on its own branch:** LAUNCH-IDENTITY-UPLOAD-001 — the TikTok identity, posts from the account, and uploading content to each platform.
- **On `feat/launch-identity` (#2014, stacked on #2013):** LAUNCH-IDENTITY-001 — the TikTok profile and its posts read live, chosen on the page and over MCP (`get_launch_tiktok_identities`), published as a Spark ad. Uploading new content is not built. IMPLEMENTED_NOT_VERIFIED.
- **Open from before:** none; #2009, #2011 and #2012 merged, #2010 closed as carried by #2012.

# CURRENT STATE — 2026-12-25 — members' activity read on Production; town names in Arabic, the access log in words, on `fix/place-names-arabic`

- **Read on Production ~08:50 Riyadh:** the team board shows each member's last sign-in and place, and the drawer shows the activity (75 sign-ins, 26 working days, areas, places). MEMBER-ACTIVITY-001 VERIFIED.
- **Found there and built:** PLACE-NAMES-AR-001 («Ad Dir‘īyah» → «الدرعية») and ACCESS-LOG-NO-CODES-001 (no stored code in the log). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest settings, lib and styles (297), `tsc -b`.

# CURRENT STATE — 2026-12-25 — a report's summary on a rhythm, to anyone, with a button to its live link, on `feat/report-mail-schedule`

- **Stacked on `feat/report-mail-summary` (#2010), not merged yet.**
- **Built:** REPORT-MAIL-SCHEDULE-001: daily, weekly on a chosen day, or monthly at 08:00 Riyadh, each period once. It uses a table of its own beside the approved scheduled reports. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `ReportMailScheduleTest` 6, `ReportMailNowTest` 6, schedule guards; vitest reports, lib and styles 1,545; the dialog rendered at 1470 and 390 px with no scroll.

# CURRENT STATE — 2026-12-25 — a report by email in the summaries' layout, to anyone, with a button to its link, on `feat/report-mail-summary`

- **#2008 merged `6a6ee217f`, deployed** (run 51727357932, second attempt after an SSH timeout). Read on Production 07:55–08:05 Riyadh: labels and menus stay inside the screen; one test send reached the Owner's address.
- **Owner 08:02:** the message must be the summaries' layout by objective and period, with a click to open the report's link, and must reach someone outside the system once.
- **Built:** REPORT-MAIL-SUMMARY-001. IMPLEMENTED_NOT_VERIFIED. Scheduled sends are not moved to it (fingerprinted files).
- **Local evidence:** `ReportMailNowTest` 6; mail and inventory guards (only the PHP 8.4 render errors, the same on main); vitest reports 993.

# CURRENT STATE — 2026-12-25 — #2008 read on Production; one-line link cells; the report mail as the summaries, on `fix/reports-links-one-line`

- **#2008 merged `6a6ee217f`, deployed (run 51727357932, second attempt after an SSH timeout; `index-BuQIt81c.js`).** Read 07:55–08:05 Riyadh: HOVER-LABEL-FIT-001 and REPORTS-MENU-FIT-001 VERIFIED; a test report mailed to agency@campaignshub.io only (ledger `sent`, `accepted`).
- **Found:** «عند العميل؟» beside the link count dropped to a second line (rows 89 px); names had 166 px at 1084 px. **Built:** links column 200 px, period under the name below 1280 px.
- **Owner 08:02:** the report mail must follow the summaries' layout by the report's objective and period, open the report's link, and reach outside addresses that hold no account. Next PR: REPORT-MAIL-SUMMARY-001.

# CURRENT STATE — 2026-12-25 — hover labels and menus inside the screen, bigger table, email sending, on `fix/reports-labels-menus-mail`

- **#2007 merged** (MEMBER-ACTIVITY-001).
- **Owner 01:29–01:31:** labels cut at the screen's edge, «الإرسال بالبريد غير متاح», big menus on browser and phone, and the table too small.
- **Built:** HOVER-LABEL-FIT-001, REPORTS-MENU-FIT-001, REPORTS-TABLE-READABLE-001, REPORT-MAIL-NOW-001. All IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `ReportMailNowTest` 3; vitest reports, UI, styles and lib (1,744); harness at 1470, 1280, 1084, 820 and 390 px with no sideways scroll.

# CURRENT STATE — 2026-12-25 — members' activity on the team board, on `feat/member-activity`

- **#2006 merged `d093a7417` (Owner), deploy queued** (run 51675466594; its deploy job waited for a runner). PR CIs of the closed #2003 and the merged #2005 were cancelled to free one.
- **Built:** MEMBER-ACTIVITY-001. The data is each member's last sign-in (when, country and city, device), sign-ins and working days in 30 days, and areas of work, from the workspace's own audit trail, for `settings.manage`, with no address. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `MemberActivityTest` 2; route, surface, glossary and access suites 90; vitest settings, lib and styles; `tsc -b`.

# CURRENT STATE — 2026-12-25 — «عند العميل» takes the mark back; one views count, on `fix/sent-mark-undo`

- **#2002 and #2005 merged by the Owner** (`1becd37b2`, `8548a4ae4`); #2002 deployed (run 51668309904), #2005 deploying (run 51674643536). Read on Production 00:40 Riyadh: 4 rows of 45 px, no select, no sideways scroll, sort by views both ways and back; the views dialog shows no address.
- **Owner 00:50:** «عند العميل» could not be undone. Read live: the row pill marked, then only opened the list. **Built:** REPORT-SENT-MARK-UNDO-001. His test mark on Karam Alnakhil was taken back; the link is untouched.
- **Found in the same read:** the dialog said 560 views beside the list's 77 (part fetches counted). **Built:** REPORT-LINK-VIEWS-ONE-COUNT-001.
- **Next:** MEMBER-ACTIVITY-001.

# CURRENT STATE — 2026-12-24 — the reports table made compact, sortable, with link pulse, views and pause, on `fix/reports-table-specs`

- **Owner 22:42–23:52:** smaller top and rows, phone and every browser, full names and icon labels, sortable headers, «المشاهدات» wording, how to tell a link is with the client (active or idle), anonymous views statistics without breaching privacy, and pause/activate as important as copy.
- **Built:** REPORTS-TABLE-COMPACT-001, REPORTS-TABLE-SORT-001, REPORT-LINK-INSIGHTS-001 (the screen no longer draws the IP table), REPORT-LINK-ACTIVITY-001, REPORT-LINK-SWITCH-001, VIEWS-WORDING-001. All IMPLEMENTED_NOT_VERIFIED.
- **Next:** REPORT-LINK-REGION-001 (country and city of viewers, from a free geo database on the server, never the address); MEMBER-ACTIVITY-001 (members' last sign-in, region and activity, for workspace admins).
- **Local evidence:** `ReportLinksTest` 8; route, widget, glossary and surface guards 163; vitest reports, widgets, lib, styles; e2e reports specs on chromium (267 passed before the last edits; a rerun covers them).

# CURRENT STATE — 2026-12-24 — the reports table read on Production; its browser specs fixed, on `fix/reports-table-specs`

- **#2000 merged `3eb73fac7` (Owner, CI red on the old-list specs; logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 51654079060, `index-DCTkvzH4.js`).** Read 22:45 Riyadh at 1470 and 390 px: REPORTS-TABLE-001 VERIFIED.
- **Built here (REPORTS-TABLE-SPECS-001):** the search and groups back in the shared `FilterBar` (the group as a chip that undoes it); the export specs open the row's «تصدير» menu through `openReportExports`. IMPLEMENTED_NOT_VERIFIED until CI.

# CURRENT STATE — 2026-12-24 — the reports library as a table, opens as bars, unused links removed in one step, on `feat/reports-table`

- **Owner 21:36–21:37:** a table, not cards; a creative side; the opens made clear; pick the marginal links for removal.
- **Built (REPORTS-TABLE-001):**
  - One table with rows that stack on a phone.
  - Links open under each row, with the sent mark in the links column.
  - Opens drawn as bars per report and per link.
  - «حدّدها للحذف» picks the unused links; a confirmation revokes them through the existing route.
  - No backend change.
  - Status: IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-24 — the reports library read on Production, on `docs/reports-by-client-verified`

- **#1998 merged `55fbfcdeb` (Owner, CI still running; logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 51643549018, `index-giW_v499.js`).** Read 21:40 Riyadh: 21 cards, 26 links, groups with counts, no table or select, no sideways scroll at 1470 or 390 px. REPORTS-BY-CLIENT-001 VERIFIED; the sent mark not pressed on Production.

# CURRENT STATE — 2026-12-24 — the reports page as the team uses it, on `feat/reports-by-client`

- **Owner 20:32:** easy to find a report's link and export it; group better; duplicate for a new period; mark the link shared with the client. **20:40:** the reports and the client links must not change at all.
- **Built (REPORTS-BY-CLIENT-001):** one card per report with its links stated, the sent mark, quick actions and visible exports; groups replace the tiles and both select lists; a published copy offers its link once ready. The mark is a separate table (`report_share_client_marks`): no link row, report or public page is written. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `ReportLinksTest` 5, backend route and surface guards; vitest reports, clients, styles and lib; `tsc -b`; rendered at 1280 and 390 px.

# CURRENT STATE — 2026-12-24 — every client link and the saved report read on a phone on Production, on `docs/saved-report-phone-verified`

- **#1993 and #1994 merged (auto-merge, checks green), deployed.** At 360 px the Experts Live saved report and Ettifaq's tables cut nothing and leave no empty cell. SAVED-REPORT-PHONE-FIT-001 VERIFIED.

# CURRENT STATE — 2026-12-24 — every client link read on a phone; the saved report page fits too, on `fix/saved-report-phone-fit`

- **Owner 17:22 «هل لكل التقارير صحيح متوافقة للجوال 100%»:** one active link per project (11 links, every view) read at 360 px on Production. The live links fit. The saved report page (Experts Live) cut its card labels and its best content and drew «1.55K USD» beside «USD 1.94».
- **Built (SAVED-REPORT-PHONE-FIT-001):** those wrap on a phone, and the figures read through `Num`. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-24 — the whole report read on a phone on Production, on `docs/report-phone-verified`

- **#1991 merged `11539e785` (auto-merge; chromium shard 3/6 re-run once after the runner's web server stopped), deployed (run 51601983910).** The dashboard's ad cards read their whole name on two lines at 390 px. REPORT-PHONE-FIT-001 VERIFIED (320 px and a real phone not read).

# CURRENT STATE — 2026-12-24 — the report read on a phone on Production; the dashboard's ad card names, on `fix/report-ad-card-name-phone`

- **#1990 merged `b14c54af3` (auto-merge, every check green; firefox and webkit shard 4/5 re-run once: `project-lifecycle.spec.ts` and `pwa-install.spec.ts`, neither in the diff), deployed on the third attempt (two SSH dial timeouts).**
- **Read 16:10 Riyadh at 360 and 390 px:** no view scrolls sideways, nothing cut, «USD 409K» beside «USD 71». NUM-COMPACT-ORDER-001 VERIFIED.
- **Left and built here:** the dashboard's ad card names were still cut on one line; two lines on a phone (REPORT-PHONE-FIT-001 stays IMPLEMENTED_NOT_VERIFIED until read).

# CURRENT STATE — 2026-12-24 — the whole report fits a phone, on `fix/report-phone-fit`

- **#1989 merged by the Owner `2b89a6ec3`, deployed (run 51572143417).** Read 14:30 Riyadh at 390 px: city and product names whole. STORE-RANK-NAMES-PHONE-001 VERIFIED.
- **Owner 14:08 «متوافق التقرير كامل للجوال 100%»:** every view of the Karam link read at 390 and 360 px; nothing scrolls sideways, eight places cut a label, a name or a figure.
- **Built (REPORT-PHONE-FIT-001, NUM-COMPACT-ORDER-001):** those places wrap instead of cut, and «409K USD» now reads in the order of «71 USD». IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-24 — rule notices, the month's store reads and a faster live build read on Production, on `docs/verify-notify-build`

- **Merged by the Owner before CI (logged in `CHANGE_MANAGEMENT.md` §5):** #1981 `27444f388`, #1983 `df006b67a`, #1980 `863b1aaf4`; deployed (runs 51536798966 and 51546294422; #1981's own deploy and #1982's first attempt failed on an SSH dial timeout).
- **Read on Production:** REPORT-TITLE-GAP-001 (20 px under the title), STORE-WARM-002 (store tab «هذا الشهر»: orders 277 ms, trail 275 ms, were 8.0 s and 7.0 s) and REPORT-BUILD-CAST-MEMO-001 (the new Karam link's cold build 12.3 s, was 19.9 s) VERIFIED; «يُبلَّغ» seen in the rule builder (results notice not yet read); REPORT-LINK-WARM-AHEAD-001 not yet read on a new link.
- **This PR's CI is the first full run over `main` with #1980 and #1983 in it.**

# CURRENT STATE — 2026-12-24 — every card of a report has a switch of its own, on `feat/report-part-switches`

- **Owner 11:21–11:33:** hide «تفاصيل المنصات» on the Karam link; make sure every setting works; give each part its own show / hide.
- **Read on Production (test link, all 47 sections on, then off):** every section obeyed its switch; the scope counts had none and read «0 منصات نشطة»; two store switches do nothing beside the sources board.
- **Built (REPORT-PART-SWITCHES-001):** 30 cards under their sections, off = absent on the server, untouched links byte-identical. Report files changed under the 2026-12-17 amendment, fingerprints re-recorded. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-24 — «يُبلَّغ» and the rule results notice, on `feat/rule-notify`

- **Owner 08:35 «اكمل وش باقي لك».** After the tasks side board (#1979, waiting on CI), the next design item was «يُبلَّغ» in the rule builder; reading the code showed a rule that executes on its own told nobody what it did.
- **Built (OPS-V2-RULE-NOTIFY-001):** `action.notify` (أنت · مدير المشروع · المالية), one results notice per run that changed something, the row in the builder. IMPLEMENTED_NOT_VERIFIED.
- **Not built:** «انقل لمنصة» (the rebalance engine, not a rule action), «وقت وفّروه» (no record states it), per-agent memory, assigning a task to an agent. Production reads of the OPS rows wait for the Owner's Chrome (not connected this morning).

# CURRENT STATE — 2026-12-24 — how fast the reports are, read on Production; the month's store reads kept warm, on `perf/store-warm-notes`
- **Owner 09:58 «هل التقارير سريعة ؟».** Read in the Owner's browser 10:00–10:06 Riyadh. Karam's client link: the summary's figures complete in 1.8 s (`/live` 505 ms), platforms 1.3 s, content 1.1 s, tables 1.1 s, store 1.1 s (was about 3.6 s before STORE-WARM-001). Agency reports list 1.5 s. Analytics: summary 1.9 s, performance board 1.0 s, store 1.0 s, site 1.4 s, content 1.5 s (creatives/pulse 1.5 s). One cold read: the first store tab of «هذا الشهر» took 8.0 s (orders) and 7.0 s (trail), warm afterwards.
- **Built (STORE-WARM-002):** later pages are not noted and rolling windows are kept ahead of past dates (cap 24 → 32). IMPLEMENTED_NOT_VERIFIED.
- **#1979 merged `5cd1315e7`, deployed (run 51530866579):** OPS-V2-TASKS-SIDE-001 VERIFIED at 1470 px and through a 390 px frame. **#1980** («يُبلَّغ») waits on CI (Firefox and WebKit failed on `agents-assistant`, `project-lifecycle`, `agency-portal`, outside its diff; failed jobs re-run once). **#1978** (link prefetch) still waits on the Owner's merge.
# CURRENT STATE — 2026-12-24 — the tasks board's side column of the approved design, on `feat/tasks-side-board`
- **Owner 08:35 «اكمل وش باقي لك»** with the approved operations design open. Read against the ledger: the tasks board's side column was the part still not built; assigning a task to an agent, «وقت وفّروه», per-agent memory, «انقل لمنصة» and «يُبلَّغ» stay recorded as not built.
- **Built (OPS-V2-TASKS-SIDE-001):** `meta.board` on `GET tasks` and `TasksSide` beside the cards from 1280 px, after them below. IMPLEMENTED_NOT_VERIFIED.
- **#1978** (link prefetch) still waits on the Owner's merge: only WebKit is red, on specs outside its diff (two comments on the PR).

# CURRENT STATE — 2026-12-23 — a shared link asks for its first answers while the page loads, on `perf/shared-link-prefetch`

- **Measured on Production (Karam link):** the figures' request waited for the bundle and then for the link's description and identity; figures at ≈3.6 s.
- **Built (REPORT-LINK-PREFETCH-001):** `index.html` asks for the description and identity on `/r/{token}` while the bundle downloads; the page takes each once. IMPLEMENTED_NOT_VERIFIED.
- **Read on Production at 390 px (Owner's browser):** the store funnel and its footer fit; JOURNEY-FOOTER-001 VERIFIED.
- **#1977 STORE-WARM-001 merged `423eb94e` (all checks green), deployed (run 51435105631) and VERIFIED:** after midnight the never-read window 17–23 Dec answered trail 230 ms, depth 216 ms, funnel 397 ms (the trail's own build is 1.8–3.8 s).
- **#1978's red check** is `pwa-install.spec.ts` on webkit shard 4/5, red on four other branches' runs too (comment on the PR); WebKit can't be installed here to reproduce it.

# CURRENT STATE — 2026-12-23 — the store windows people read are kept built ahead, on `perf/store-warm`

- **Owner 23:03 «اكمل دون الرجوع لديك تفويض كامل».** After #1975 a second open of a window is 0.27–0.51 s; the first open of a window nobody read still built for 4–7 s.
- **Built (STORE-WARM-001):** every store read notes its window (rolling span, month so far or fixed dates); `store:warm-answers` every ten minutes queues builds on the niced `live-refresh` worker for windows read in the last three days whose copy is missing or 15 minutes old. One kept answer serves every reader of a project. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** the four touched suites 14 cases pass; store, commerce, funnel, visibility and live-budget suites 765 with only the PHP 8.4 mail render and bcmath failures this container always has.

# CURRENT STATE — 2026-12-23 — the store tab answers from its kept copy on a second open, on `docs/store-cache-verified`

- **#1975 deployed (run 51424332653).** Karam 6–22 Dec, two reads of one window: trail 3.8 s → 0.27 s, depth 2.1 s → 0.31 s, funnel 0.82 s → 0.34 s, orders 0.96 s → 0.51 s. STORE-RESPONSE-CACHE-001 and ZONE-AS-CITY-001 VERIFIED.
- **Left:** a period nobody opened still pays its first build (trail ≈ 4–7 s); warming the common windows after a sync is the next lever.

# CURRENT STATE — 2026-12-23 — the store tab's kept answers actually hit, on `fix/store-cache-hits`

- **#1974 merged and deployed (run 51422617687).** Read 22:5x Riyadh: the zone reads «بتوقيت الرياض»; but the store endpoints never hit their kept answer (live tracker and webhooks moved the version between two reads). Rekeyed on bindings + project with serve-while-rebuild (STORE-RESPONSE-CACHE-001). IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-23 — store tab answers kept against their data version; the zone said as a city, on `fix/zone-as-city`

- **#1972 + #1973 deployed together (run 51416147758):** read on the Karam link and the analytics store tab, same figures on both (JOURNEY-FUNNEL-READING-001, JOURNEY-CARTS-ARRIVED-001 VERIFIED).
- **Owner 22:36 «تحقق من الارقام … بطيء جدا»:** store tab endpoints 5.8–8.8 s each → STORE-RESPONSE-CACHE-001; «Asia/Riyadh» left in the heat map and the footer → ZONE-AS-CITY-001. The Salla connector reaches the AWJ store only, so Karam's figures were checked across our own two surfaces, not against Salla.

# CURRENT STATE — 2026-12-23 — instant report links on; explanatory sentences removed, on `fix/no-last-confirmed-text`

- **REPORT-LINK-INSTANT-001 VERIFIED:** `live_cache=on`; the Karam link answers in 0.6–1.3 s from the stored copy (11.2 s before).
- **Owner 22:00 «ازالة اي شروحات»:** REPORT-NO-EXPLAINERS-001 — served-copy sentence and title sentence removed, the trends rule as an ⓘ mark. #1972 merged by the Owner, deploy queued.

# CURRENT STATE — 2026-12-23 — the journey funnel reads from the click, with its overall rate and biggest leak, on `fix/journey-funnel-board`

- **Owner 21:15 (two screenshots, «حسن على الجزء هذا»):** built JOURNEY-FUNNEL-READING-001 (reach and click-through rate as chips, bars from the click, overall rate and biggest leak), JOURNEY-CARTS-ARRIVED-001 (carts that never arrived mark the stage partial, no 100% from it), JOURNEY-FOOTER-001 (one footer band on both surfaces: orders with the store mark, the clock as a city, the orders' make-up as a bar and three tiles; Owner 21:26–21:27 «تذليل القمع … ابداعي … متوازي»). Stacked on #1971. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-23 — amounts with a currency code read in the page's direction, on `fix/report-numbers-direction`

- **#1970 merged `b5589ff13`, deployed (run 51392455552).** Read 20:2x Riyadh in the analytics orders list: the date and the dollar and riyal marks in order.
- **Owner 20:37 / 20:42:** the same in the reports, «120,025.27 USD» reversed. **Built (NUM-PAGE-DIRECTION-001, batch 2):** a currency code counts as money in `<Num>`; 502 more isolates in 224 files, the KPI tile value and the objective chart readout. Budgets untouched. IMPLEMENTED_NOT_VERIFIED.
- **Live link cache (REPORT-LINK-INSTANT-001):** the Owner approved switching it on; `production-live-cache.yml` (enable) waited for a runner from 17:38 UTC (cancelled and dispatched again as 51401484265 at 18:01, still queued). Nothing switched yet.
- **REPORT-ORDERS-ONCE-001 PARTIAL:** build 14.0 → 11.4 s on the profiler, the link still 14.5–19.3 s in the browser.

# CURRENT STATE — 2026-12-23 — dates and money read in the page's direction, on `fix/num-page-direction`

- **Owner 19:47 (orders list screenshot):** the date read backwards and the currency mark sat before the amount, in analytics, reports and the system.
- **Built (NUM-PAGE-DIRECTION-001):** `<Num>` follows the page direction for words and currency marks, keeps a figure alone left to right; 190 raw isolates around money and dates go through it; budgets untouched (`NumKeepsLtr`). IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-23 — a report build reads one window's orders once, on `perf/report-orders-once`

- **#1966 merged `a0f8aba54` with every check green, deployed (run 51373158177).** Read 18:55 Riyadh in the Owner's browser: `commerce/trail` 5.4–6.0 s (was 19–20 s); the Karam link 12.3–13.9 s (was 26.7–31.8 s). TRAIL-SPEED-001 VERIFIED. #1967 read 18:16 on the link's cities card: REPORT-CITY-MONEY-001 VERIFIED.
- **Still slow, measured:** the Production profiler (run 51374574330) reads the link's build at 14.0 s = 5.4 s of reads (957 statements) + 8.6 s of PHP; one window's orders read five times, a coupon's owner 308 times.
- **Built (REPORT-ORDERS-ONCE-001):** both answered once per build through `ReportReadMemo`. IMPLEMENTED_NOT_VERIFIED.
- **The Owner's call, not changed:** `REPORTS_LIVE_CACHE_ENABLED` (a link answers from its last confirmed build) stays off.
# CURRENT STATE — 2026-12-23 — live links built ahead so a client never waits for a build, on `perf/report-link-instant`

- **Owner 19:11 «التقرير تحميله ثقيلل جداً جداً عالج المشكلة بشكل خارق وجذري».** The Karam link built for 12–14 s on every open after #1966; #1968 (REPORT-ORDERS-ONCE-001) cuts the build, this keeps it off the reader's path.
- **Built (REPORT-LINK-INSTANT-001):** the questions clients ask are remembered and `reports:warm-live-links` keeps their answers built ahead every five minutes; refreshes on their own worker (`supervisor-live`). IMPLEMENTED_NOT_VERIFIED.
- **Waiting on the Owner's word:** `production-live-cache.yml` (enable) switches the store on; nothing changes for readers until then.

# CURRENT STATE — 2026-12-23 — the trail answers in 2.6 s, not 30; «الكمية», on `perf/trail-speed`

- **Owner 14:37–14:53:** the report link is very slow; «متوسط الطلب» read like a cost; «الوسيط» unclear; «قطعة» illogical.
- **Built:** TRAIL-SPEED-001 (indexed ad lookup, one walk's coupon and campaign memo; benchmark 30.5 s → 2.6 s, answer byte-identical) and BASKET-WORDING-001. IMPLEMENTED_NOT_VERIFIED. Email digests left as they are (protected).

- **Found 15:57 Riyadh:** the speed commit was pushed after #1962 merged, so Production still took 19–20 s for «من وين جت الطلبات» and 27–29 s for the report link; this branch carries it. BASKET-WORDING-001 is on main (#1962).
# CURRENT STATE — 2026-12-23 — a city's sales reach the report as on the analytics tab, on `fix/report-city-money`

- **Found 14:10 on the Karam link:** the report's cities card read «—» for every city's sales; the server's allow-list dropped them. **Built:** REPORT-CITY-MONEY-001. IMPLEMENTED_NOT_VERIFIED.
# CURRENT STATE — 2026-12-23 — the platform profile, the comparison and the order lines read on Production, on `docs/store-profile-verified`

- **#1959 `9b2d10cf9` and #1958 `4c80aa7c2` merged by the Owner before CI ran (logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 51310384184).**
- **Read 14:10 Riyadh, Karam 1–22 Dec:** per-platform profile, «مقارنة المنصات» (also in a 390 px frame), «سجل العملاء حتى 22 ديسمبر 2026», no coupon-discount dash, and 342 of 2,771 ad orders already carry their lines (37 products). Four rows VERIFIED.
- **Open:** product rows show the box glyph, not a cover (the Salla line names no product id and no SKU matched a synced product); the backlog keeps filling.
# CURRENT STATE — 2026-12-23 — the website read like the store: days, visitors, countries, landing pages, on `feat/site-highlights`

- **Owner 14:48:** the website's statistics parallel to the store's, as many and as creative as possible. **Built:** SITE-HIGHLIGHTS-001 (one board, analytics and reports, its own switch). IMPLEMENTED_NOT_VERIFIED. Hours and cities of visits need new breakdowns: not built.

# CURRENT STATE — 2026-12-23 — the website and the store together after a confirm step, on `feat/site-and-store-confirm`

- **Owner 14:48:** one of the website and the store shows in a report by default; he may need both — ask first, then add. **Built:** SITE-AND-STORE-001. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-23 — every Salla order's lines are read once, on `fix/salla-order-lines`

- **Found on Production 12:50 Riyadh (Karam, 1–22 Dec):** no order has a line (best sellers 0, items per order none), so «المنتجات المطلوبة من الإعلانات» was empty. Salla keeps an order's lines behind `orders/items?order_id=`.
- **Built (SALLA-ORDER-LINES-001):** each order is asked for its lines once (sweep budget and the ten-minute backlog), `lines_read_at` (additive migration), a line finds its product by a unique SKU. IMPLEMENTED_NOT_VERIFIED. Read only on the store.

# CURRENT STATE — 2026-12-23 — who each platform's customers were, and the platforms side by side, on `feat/platform-profile`

- **Owner 12:56–12:57:** added value Salla's own reports do not give, every part tied to the date filter.
- **Built:** STORE-PLATFORM-PROFILE-001 (new against returning by the store's rule, coupon share, top cities and payments per platform, inside the window) and STORE-PLATFORM-COMPARE-001 (one crowned leader per column, nothing crowned under 20 orders). IMPLEMENTED_NOT_VERIFIED.
- **Also:** STORE-CUSTOMERS-AS-OF-001 — the customers board states the end of the ledger it reads; the coupons board leaves out a discount it cannot total (Karam read «—» on Production).

# CURRENT STATE — 2026-12-23 — coupons, the busiest days and the customers drawn; every store mark follows the store, on `feat/store-highlights`

- **Owner 11:39:** every analytics detail in the reports too — coupon sales, the best days, the store's customers — more creatively. **12:10:** a Salla store wears Salla's mark, a Zid store Zid's.
- **Built:** STORE-COUPONS-BOARD-001, STORE-WHEN-BUY-001, STORE-CUSTOMERS-CREATIVE-001 (one board, drawn in analytics and in link and saved reports; no coupon code in a report) and STORE-MARK-FOLLOWS-STORE-001 (the linked stores' platforms reach every store mark). IMPLEMENTED_NOT_VERIFIED.
- **Owner 12:36 (numbers never reversed):** STORE-NUMBERS-DIRECTION-001 — only the figure is isolated left to right, the Arabic words keep the page's direction; a guard test fails on any Arabic word inside `<Num>` in the store category.
- **Approved report file touched:** `LiveSections.tsx` (the journey funnel gets the store's mark); its fingerprint re-recorded. No figure changes.

# CURRENT STATE — 2026-12-23 — the project is the unit on Home, the picker, Integrations and budget notices, on `fix/project-is-the-unit`

- **Owner 11:44:** projects under a client are hidden behind the client's name; «ويم ماركت» gets no summaries or notices and is not on the list.
- **Read on Production:** Home added projects together per client; the Owner's own notification row named 11 of 17 projects and the settings list was built from that same row, so new projects could not be ticked.
- **Built (PROJECT-IS-THE-UNIT-001, DIGEST-NEW-PROJECTS-001).** IMPLEMENTED_NOT_VERIFIED. No migration, no report or mail template file touched.
- **#1954, #1955, #1957 merged by the Owner and deployed.** Read ~12:40 Riyadh: Home, the picker and Integrations by project; his choice is «كل المشاريع».
- **Read 14:55 Riyadh:** «ويم ماركت» digest in his inbox at 13:00 (DIGEST-NEW-PROJECTS-001 VERIFIED). On a phone Integrations cut the project's name; fixed on `fix/integrations-phone-project-name`. Seen, not changed: the personal delivery log keeps «queued» for mail that was delivered. `FinanceChaseTest` still expected the old chase title after #1954; updated on `fix/finance-chase-project-title`.

# CURRENT STATE — 2026-12-23 — platform details folded under the board, products from ads, parallel source rows, on `feat/store-platform-details`

- **Owner 11:24–11:39:** the analytics store tab like the report, platform sources in a sub-part not shown directly with deep details, the same in link and saved reports with a show/hide; the products the ads' orders bought, exact; parallel rows with drop-down details and a creative side line. Also asked (11:39): coupon sales, best order days and the store's customers in reports, more creative — next batch.
- **Built (STORE-PLATFORM-DETAILS-001, STORE-ADS-PRODUCTS-001, STORE-SOURCES-PARALLEL-001):** `StorePlatformDetails` (closed until opened), `days` / `known` per platform, `products` and section `store_trail_products`, one grid for every source row with drop-down details. Stacked on #1951. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** see the PR.

# CURRENT STATE — 2026-12-23 — a payment step is never an order's source, on `fix/store-payment-not-source`

- **Owner 11:27:** «تكامل تسويقي» was not accurate; Tamara and Tabby are payment methods.
- **Read on Production (Karam, 1–22 Dec, the sources endpoint):** «تمارا» 7 orders as integrated marketing, `referral / bousla` 23 drawn as «إحالة من موقع».
- **Built (STORE-PAYMENT-NOT-SOURCE-001):** a payment gateway (by name or domain) is no source evidence; a `referral` UTM names its partner. IMPLEMENTED_NOT_VERIFIED.
- **Seen, not changed:** google `organic` (14) and ig `social` (10) counted as ads by the stored attribution; re-resolving stored orders is the Owner's call.

# CURRENT STATE — 2026-12-23 — all ads against the store read on Production, on `docs/store-totals-verified`

- **#1948 `06ec4f540` and #1949 `c64dbabd3` merged by the Owner and deployed** (both before CI finished; logged in `CHANGE_MANAGEMENT.md` §5; #1948's CI then green).
- **Read 11:22 Riyadh on /r/Vyq7…?view=store** after switching off «مصادر الطلبات حسب المنصة» and «المنصات مقابل المتجر» on that report (the Owner: «ما ابغى اظهرها للعميل»): the totals part (3,048 against 5,650, 49%–57%), Salla's mark only, the journey; 1470 px and 390 px. STORE-ADS-TOTALS-001, STORE-MARKS-001, STORE-WHY-GAP-001 VERIFIED.
- **Seen, not changed:** the analytics store tab over 25 Oct–22 Dec reads «+70,813%» against the window before (23 orders before the store was linked).

# CURRENT STATE — 2026-12-23 — all ads against the store, the stores' own marks, why the counts differ, on `feat/store-ads-totals`

- **Owner 10:15–10:50:** totals in the reports (all ads against the store, creative), platform details hideable for the client; Salla's and Zid's marks from the files he sent, the right one by source; why the difference as a journey (influencer, repeats up to 28 days, then a purchase). «اعتمد».
- **Built (STORE-ADS-TOTALS-001, STORE-MARKS-001, STORE-WHY-GAP-001):** report section `store_trail_totals` (on by default, hideable), traced store marks, the journey. Stacked on #1948. IMPLEMENTED_NOT_VERIFIED.
- **#1948 merged `06ec4f540` (Owner, before two shards finished), deployed.** Read 10:57 Riyadh: no ROAS, customer value or CLV / CAC on /r/Vyq7… or the analytics store tab; 25 Oct–22 Dec analytics board drawn over 16,310 orders (STORE-TRAIL-LEAN-001, STORE-NO-CLAIMED-ROAS-001 VERIFIED).
- **Local evidence:** `StoreTrailPartsTest` 2 new, report and store suites 399 (the one error is PHP 8.4's `Dom\HTMLDocument`, as on main), vitest board 19, `tsc -b`, pint; rendered at 1180 and 390 px in both themes.

# CURRENT STATE — 2026-12-23 — the store's sources board answers for long windows; no ROAS from matched revenue, on `fix/store-trail-lean`

- **#1945 (512M) and #1946 (FULL-REACH-LINK-002) merged and deployed.** Read in the Owner's browser: 25 Oct–22 Dec trail 200 (16,311 live orders, 30 s); /r/Vyq7…?view=store draws «من وين جت الطلبات» at 1470 and 390 px (FULL-REACH-LINK-002 VERIFIED).
- **Owner 09:32:** «من وين جت الطلبات» gone in analytics and reports. **Built (STORE-TRAIL-LEAN-001):** the trail and the three-sources reading fold the orders a chunk at a time; 16,000 orders 249 → 61.5 MB here. IMPLEMENTED_NOT_VERIFIED.
- **Owner 09:53:** remove the store strip's ROAS from matched revenue and the customer value. **Built (STORE-NO-CLAIMED-ROAS-001):** ROAS, customer value and CLV / CAC removed from the shared board. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `ProjectOrdersChunkedTest` 2, related backend suites 309, vitest analytics + reports 1,915, `tsc -b`, pint.

# CURRENT STATE — 2026-12-23 — a store or website binding is no account a link leaves out, on `fix/full-reach-ad-accounts-only`

- **Owner 08:41:** make the store's sources reach a report link. A new link over all five ad accounts (/r/Vyq7…, store tab only, spend shown) still drew none: the Salla and GA4 bindings counted as accounts it left out. Adding them as accounts answered 500 on every open (that link, /r/uIBM…, is paused).
- **Built (FULL-REACH-LINK-002):** the reach rule compares ad accounts only; `add_account_ids` refuses a store or website binding (422). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `ReportLinkFollowAccountsTest` 2 new (fail on main), link and report suites 224, pint.

# CURRENT STATE — 2026-12-23 — website on one page on Production; the Karam link waits on the Owner, on `docs/site-sources-verified`

- **#1939 `323daa94f`, #1943 `f80d2fb77`, #1942 `4de6c09c3` merged (auto-merge, every check green) and deployed** (#1942's deploy on its second attempt after an SSH dial timeout).
- **Read on Production 05:45 Riyadh:** /r/udKW…?view=website draws «مصادر طلبات الموقع» whole at 1470 px and in a 390 px frame (SITE-SOURCES-BOARD-001 VERIFIED).
- **Owner decision waiting:** the Karam link is narrower than its project (its frozen campaign list misses November campaigns: 11,896.42 against 12,913.03 USD), so the store's sources board stays off it. Following its accounts changes that link's previous-period figures; a new whole-project link changes nothing on the existing one.
- **Not read:** `/agency/analytics?tab=site` and the store trail's merchant days (the analytics session signed out).

# CURRENT STATE — 2026-12-23 — the website tab on one page in the store page's shape; website or store, on `feat/site-one-page`

- **#1937 merged `3268830d4` (Owner, webkit still running; logged in `CHANGE_MANAGEMENT.md` §5) and deployed with #1938 (run 51161339569).** Its second commit (the three states, the report parts) missed the merge: #1940 `feat/store-trail-parts`. #1939 (merchant days) merged with main.
- **Owner 23:49–23:57:** the website tab one page on the store page's principle, in analytics and reports, with 100% control; a report shows the website or the store, never both.
- **Built:** SITE-SOURCES-BOARD-001 (`Ga4SourceGroups`, two website report parts cut on the server, `SiteSourcesBoard`), SITE-ONE-PAGE-001, SITE-OR-STORE-001. IMPLEMENTED_NOT_VERIFIED. Stacked on #1940; its PR opens after #1940 merges.
- **Local evidence:** see the matrix rows. Karam Alnakhil 1–22 Dec (read over MCP): website 3,793 orders, paid platforms 780, direct 1,308.

# CURRENT STATE — 2026-12-23 — a link over every account of its project is the whole project, on `fix/full-account-link-not-narrower`

- **#1940 merged `6f11251dc` (auto-merge, every check green), deployed (run 51194451025).** Switched on over MCP: `store_trail`, `store_trail_platforms`, `store_trail_versus` on report af30e5bc and its link /r/udKW… (Owner 23:29, 23:53).
- **Found on Production:** the link still drew no source board. Its payload had no `store_trail` and `sections.attribution` read false: every live link names its accounts, and any named account read as «part of the project». **Built:** FULL-REACH-LINK-001. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `LiveReportAccountCeilingTest` (2 of 3 new fail on main), link and report suites 346, budget 141 → 142, pint.

# CURRENT STATE — 2026-12-22 — the trail reads the merchant's days; the store tab's funnel without the website, on `fix/store-merchant-days`

- **Found reading Karam Alnakhil, 1–22 Dec:** the source board read 5,596 orders, the store tab 5,677 — the trail's window was UTC days. **Built:** STORE-TRAIL-STORE-DAYS-001, STORE-NO-SITE-002. IMPLEMENTED_NOT_VERIFIED.
- **Also here (PERIOD-FITS-320-001):** the period button widened `/app/campaigns` by 2 px at 320 px after midnight (red on #1939 and #1940); the page header's actions now shrink and the period wraps on a phone.

# CURRENT STATE — 2026-12-22 — the store's sources board in three clear parts, no website, on `feat/store-marks-labels`

- **#1936 merged `ec54d3acb` (Owner, three browser shards still running; logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 51146902812).** Read 22:30 Riyadh on the analytics store tab: the approved shape with the source board in it, no «بلا دليل».
- **Owner 22:20–22:50:** the marks small and not understood; «من وين جت الطلبات» not consistent; no website (GA4) in the store comparison; then «غير مناسبة البيانات» — the platforms looked weak and the board was scattered. **Built:** STORE-BOARD-CLEAR-001, STORE-SOURCES-GROUPS-001, STORE-NO-SITE-001. IMPLEMENTED_NOT_VERIFIED.
- **Owner 23:20–23:57:** the parts that name platforms belong to running the campaigns: each its own report switch, controllable in analytics too; three states that neither prove nor deny; the matching and «من وين جت الطلبات» on the Karam client link /r/udKW…. **Built:** STORE-TRAIL-PARTS-001, STORE-THREE-STATES-001. The link's switches are set after deploy.
- **Next (Owner 23:49):** the website tab in analytics and reports in one page on the store tab's principle; a report shows the website or the store, not both.
- **Found, its own PR (figures):** the trail read UTC days, so Karam's first hours of 1 Dec (81 orders) fell out of it while the store tab counted them (5,596 against 5,677), read as «not read yet»; STORE-TRAIL-STORE-DAYS-001 on `fix/store-merchant-days`.

# CURRENT STATE — 2026-12-22 — the store tab back in its approved shape, the source board in it, on `feat/store-page-shape`

- **Owner 21:12–21:20:** the whole page in one idea and in the saved report's shape; «بلا دليل» not understood. **Built:** STORE-PAGE-SHAPE-001 (approved shape restored, the board and matching in it, one vocabulary). IMPLEMENTED_NOT_VERIFIED.
- **Owner 21:26 (relayed):** Karam Alnakhil now holds 5,675 orders for 1–22 Dec (5,492 confirmed against Salla's ~5,500); 18 Dec (31) and no cancellations to be checked against Salla's daily report.

# CURRENT STATE — 2026-12-22 — the group cards are the «كل المحتوى» card with a cover, on `feat/content-group-cards-cover`

- **Owner 20:55 (Karam Alnakhil live link):** the «المحتوى في كل المنصات» cards must look like the «كل المحتوى» cards.
- **Built (CONTENT-GROUPS-COVER-001):** both draw from one shared card (cover, name, platforms, figures). Two approved report files changed on the Owner's word; fingerprints re-recorded; no figure changed. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-22 — attribution matching on the real-sources board, marks only, #1934 merged `b346e3e8f`

- **Merged and deployed:** #1930, #1931 (Salla orders day by day, run 51118922299), #1933 (store boards, run 51119088446), #1932. #1931 and #1933 early merges logged in `CHANGE_MANAGEMENT.md` §5.
- **Owner 20:04–20:46:** the real orders after matching and why the platforms count more, without saying digital failed: repetition over up to 28 days, several platforms, integrated marketing; no text, fewer dimensions, the same format; keep the store-vs-claims parts and the funnel.
- **Built:** STORE-REAL-VS-CLAIMED-001, STORE-ATTRIBUTION-WHY-001 (server: each claiming platform's window in the trail), STORE-READ-COMPLETE-001 (Owner 21:02: Salla 5,500 against 2,168 stored — the store's own daily count kept at each read and compared on the board; unread orders stay the store's). IMPLEMENTED_NOT_VERIFIED.
- **Production read 21:20 Riyadh:** 3,619 orders stored for 1–22 Dec while the older days sync; 2–3 Dec empty, 1 Dec 1, 18 Dec 31.
- **Next:** a sync of Karam from 1 Dec (read only) to read whether the day-by-day listing reaches the store's count; products and carts read 0 (likely Salla's products.read and carts.read).

# CURRENT STATE — 2026-12-22 — the whole store tab in the source board's logic, on `feat/store-page-boards`

- **Owner 19:05:** «كل الصفحة عدلها في التحليلات والتقارير». **Built (STORE-PAGE-BOARDS-001):** four boards (sales, real sources, order detail with when customers buy, customers) on one shared kit, in analytics and in reports; stacked on #1930. IMPLEMENTED_NOT_VERIFIED.
- **Also open:** #1930 (main green, source words, journey removed), #1931 (Salla orders read day by day). After #1931 deploys: a sync of Karam from 1 Dec (read only) and a day-by-day comparison.

# CURRENT STATE — 2026-12-22 — main green after #1926/#1928, readable sources, the shopper journey removed, on `fix/whole-chain-order-fake` (#1930)

- **Deployed:** #1926, #1928, #1929, #1927 (`ff4e7519f`, Deploy Production 51090388534 success). The board read on Production 18:00 Riyadh (Karam, 1–22 Dec, 1470 px dark): 1,840 orders, 688 from ads, sources read 100%, five platform cards, no sideways scroll.
- **Found there:** the store holds 1,842 orders for 1–22 Dec against the Owner's 5,500 in Salla (2–8 Dec empty, other days partial: the 60 × 30 = 1,800 cap and a read past the worker timeout, fixed by #1925 and #1927; a sync from 1 Dec follows). Salla's docs: pages must be read in order (a later page alone answers empty), so STORE-LIST-CURSOR-001's resume cannot work as built.
- **Built:** the two main reds (`ProjectLinkSourcesWholeChainTest` fake, `kpiConsolidation` figure size), STORE-SOURCE-WORDS-001, STORE-JOURNEY-REMOVED-001. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-22 — one board of real order sources in analytics and reports, on `feat/store-source-board`

- **Owner 17:04:** «لا تبخل بالبيانات … قلل الابعاد … ووحّدها سوا بالتحليلات او بالتقارير»; an executive report of outputs, the added value of the Salla and Zid subscriptions.
- **Built:** STORE-SOURCE-BOARD-001 — `StoreTrailBoard` is the one board (totals, who brought the orders, a card per platform with real cost per order and return, why the gap, how sure), folding four boards; `others` and `previous` on the trail. IMPLEMENTED_NOT_VERIFIED. Stacked on #1926.
- **For a client report:** switch on «مصادر الطلبات الحقيقية وليش الفرق» in the report's store sections.

# CURRENT STATE — 2026-12-22 — every Salla order's source read, one order per webhook event, lists past the page cap, on `feat/store-source-data`

- **Owner 16:53–17:04 (the store-attribution proposal):** the gap between platforms and store must read clearly for the client — real sources, real orders, why the gap — as an added value worth Salla and Zid subscriptions; data first, then one board in analytics and reports, then the report switches. Karam Alnakhil's store: read and sync only.
- **Built (data, this PR):** SALLA-SOURCE-BACKLOG-001, SALLA-ORDER-WEBHOOK-001, STORE-LIST-CURSOR-001, STORE-SOURCE-CLIENT-001. IMPLEMENTED_NOT_VERIFIED.
- **Read on Production 17:00 Riyadh:** Karam's ledger still starts on 9 Dec (the hourly sweep reads 14 days); 1,832 orders for 1–22 Dec; products and abandoned carts 0 (the app's scopes).
- **Next:** the one source board (UI PR), then the report switches and a 1 Dec backfill read.

# CURRENT STATE — 2026-12-22 — the order-source board shows outputs only, on `feat/store-trail-executive`

- **Read on Production 13:45 Riyadh (Karam Alnakhil, 1–22 Dec):** 683 of 1,819 orders now carry their source (confirmed 159, partial 524); Google 366, Snapchat 274, TikTok 35, Meta 8.
- **Owner 13:50:** the client must read outputs only (real orders per platform, totals, comparison, why the gap), no campaign, group or ad names and no tables. **Built:** STORE-TRAIL-EXEC-001. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-22 — each Salla order's real source: the UTM read from its details, the store's steps, one journey board, on `docs/salla-source-journey-merged`

- **Owner 11:05–11:43:** matching orders between platforms and store, the real source, why the gap; all platforms and influencers; build on Salla's demo stores, never risk the live trial (Karam Alnakhil, one store, 21–28 Dec); incomplete parts behind a report-settings switch; GTM on Karam is allowed.
- **Found:** Salla's order list has no `source_details`; only the details do, so 1,801 orders read «غير معروف». **Built (#1917, carrying #1918, merged `35378c3` before CI ran):** SALLA-ORDER-SOURCE-001 (each order read from its details once, `source_read_at`), the tracker's ScCid and epik, STORE-JOURNEY-001 (sign-in, cart, checkout steps; customer join; `GET commerce/journey`; one journey board; report section `store_journey`, off by default; «كود التتبع» on the store card). IMPLEMENTED_NOT_VERIFIED.
- **Next:** read the deploy, the store card's snippet and Karam's trail (how many orders carry a UTM); the Owner pastes the snippet in Karam's GTM; then the influencer and coupon matcher and the per-platform link check (Meta `url_tags`, TikTok and Snapchat tracking fields are not stored today).

# CURRENT STATE — 2026-12-22 — #1915 and #1916 on Production; main's five red backend tests repaired, on `fix/main-red-tests`

- **#1916 merged `59a8e6b2a`, deployed (run 51012579734); #1915 merged `ea84f51a0`, deployed (run 51016401261, one SSH-timeout re-run).** Read 11:49–12:06 Riyadh: the served bundle carries the session dialog and the self-retry; the workspace mail previews draw «كيف نحمي حسابك» and the «SEC-…» reference, and list the two second-step notices. Not exercised: a real lapsed session, a real refusal card, a real waiting-request mail.
- **Built (CI-MAIN-REDS-001):** two test fixtures fixed, the reach bound recorded for RECONCILIATION-001's one read, its additive key left out of the two payload baselines. Tests only.
- **Seen, the Owner's call:** the content reconciliation's leads total 0 beside 480 attributed in the test world.

# CURRENT STATE — 2026-12-22 — calm state panels, a session-ended dialog, one portal-denied card, on `feat/states-session-ended`

- **Owner 10:20:** the red «أعد المحاولة» box, the lapsed sign-in with no way back, and «بوابة الوكالة غير متاحة لحسابك» needed to read professional.
- **Built:** STATE-PANELS-001, SESSION-ENDED-001, PORTAL-DENIED-001. IMPLEMENTED_NOT_VERIFIED. The mail half is #1915.
- **Local evidence:** vitest 198 files / 1,437 tests, `tsc -b`, oxlint; rendered in headless Chrome (light 1200 px, dark 390 px).

# CURRENT STATE — 2026-12-22 — a waiting request says what it would change; security notices show how the account is guarded, on `feat/proposal-security-mail`

- **Owner 10:20 and 10:29:** pages, error states and mail professional; no mail without the CampaignsHub layout (already enforced by `EmailSystemGuardTest`); security mail that conveys tracking; the waiting-request mail must say what waits and why.
- **Built:** PROPOSAL-MAIL-DETAIL-001, MAIL-SUBJECT-BIDI-001, SECURITY-MAIL-TRACKING-001. IMPLEMENTED_NOT_VERIFIED. The error and session-ended states are a separate frontend PR (`feat/states-session-ended`).
- **Local evidence:** `ProposalMailDetailTest` 5, `NewSignInAlertTest` 10, `TwoFactorSettingsTest` 12, `ApprovedSurfacesGuardTest`; mail render tests need PHP 8.4 (CI).

# CURRENT STATE — 2026-12-21 — a choice on the top bar moves the page, on `fix/top-scope-drives-page`

- **Owner 23:23:** changing the top project filter does not change the page. Reproduced on Production: a client's page kept Karam Alnakhil's figures under «ديوان القهوة 1kcoffee». 33 agency pages read in turn: every page whose address names a client or record stayed, and so did ten lists.
- **Built (SCOPE-DRIVES-PAGE-001):** `scopeAddress.ts` opens the page of the chosen client; the operations lists narrow on the server; keyed pages, so no draft crosses clients. IMPLEMENTED_NOT_VERIFIED.
- **Next:** the finance pages in their own PR; repeat the 33-page read on Production.

# CURRENT STATE — 2026-12-21 — one platform account is counted once: read on Production, on `docs/twin-spend-once-verified`

- **#1899 merged `86645160f` by the Owner before CI ran on its head (logged in `CHANGE_MANAGEMENT.md` §5); deployed with `32f3fbe48` (run 50887289816, 20:25 UTC).**
- **Read over MCP after the 20:50 UTC `funding:refresh`:** NASEL spent 63,236.99 → 59,991.70 ر.س, remaining −3,236.99 → +8.30. Analytics 25 Oct – 21 Dec 15,722.14 USD + the old Meta row's 25–31 Oct 275.65 = 15,997.79 USD × 3.75 = 59,991.71 ر.س: each platform-account day once; Meta 2,044.07 USD (Ads Manager 2,044.04). TWIN-SPEND-ONCE-001 PARTIAL: the statement file (one Meta line, six accounts) not opened on Production.
- **Also here:** `MailPreviewsTest` pins 108 files (#1906 added `account-store-link-code` in both languages; main read 108 against 106).
- **Next:** with the Owner's approval, re-read the current Meta row from 2026-10-25 (`sync_integration`, preview first) so analytics carries 25–31 Oct.

# CURRENT STATE — 2026-12-21 — budgets back to their earlier look and the compact integration cards read on Production, on `docs/budgets-integ-verified`

- **Deployed:** #1908 (budgets revert, run 50877779395) and everything through #1893 `32f3fbe48` (run 50887289816, with #1909, #1899, #1901, #1902, #1896, #1894, #1892, #1907).
- **Read 23:15–23:26 Riyadh in the Owner's Chrome:** /agency/budgets is the earlier board, no «المطلوب» card; the `/funding` answer adds up for all 14 projects (each platform = its account's own spend × rate, ±0.02 ر.س). /agency/integrations cards are two lines, also at 390 px. BUDGETS-PREVIOUS-LOOK-001 and INTEG-CARDS-COMPACT-001 VERIFIED.
- **Early merges logged** in `CHANGE_MANAGEMENT.md` §5: #1892–#1896, #1899, #1901–#1903, #1907–#1909.
- **Still red on main, not from these PRs:** `ProjectScopedMemberReachTest`, `LiveReportPayloadIdentityTest`, `ContentFormatComparisonTest`, `LiveReportQueryBudgetTest`, `ReportExistingSettingsUnchangedTest`.
- **Open, the Owner's word needed:** whether the other new card pages (alerts, tasks, recommendations, clients, follow-up, spend limits) get the same two-line cards.

# CURRENT STATE — 2026-12-21 — one platform account is counted once in budgets and statements, on `fix/twin-account-spend-once`

- **Owner 17:54–18:07 (NASEL statement, 25 Oct – 21 Dec):** extra spend inside Meta, illogical; «تم اعادة الربط وصحح كل الخلل بشكل عاجل».
- **Read:** one Meta account (act_1099582269349593) held by two `external_accounts` rows after the re-link; `funding_spend_days` kept the old row's 25 Oct – 27 Nov ($1,152.38) beside the new row's 1 Nov – 21 Dec ($1,768.39). Meta Ads Manager reads $2,044.04: 1–27 Nov ($876.73, 3,287.72 ر.س) counted twice, the budget read −2,878.55 ر.س, the statement 62,844.29 instead of 59,556.57 ر.س and seven accounts instead of six.
- **Built (TWIN-SPEND-ONCE-001):** `AccountTwins`; the refresher writes one row per platform account-day (a twin's day is replaced, a twin-only day kept); the statement and the board's export list one line per platform account. IMPLEMENTED_NOT_VERIFIED.
- **After deploy:** the next `funding:refresh` rewrites the rows; then re-read the current Meta row from 2026-10-25 so analytics carries 25–31 Oct.
- **Local evidence (PHP 8.3 + Postgres 16 here, no PHPStan):** `FundingTwinAccountsTest` 4 pass; with main's refresher two of them fail (525 against 375 ر.س, 262.5 against 187.5); Funding, budget-MCP, SpendLedger, BudgetGuard and RoleDashboard suites 146 pass; Pint clean on the touched files.

# CURRENT STATE — 2026-12-21 — the integration cards in two short lines, on `fix/integ-cards-compact`

- **#1908 merged `99f6fd71` (budgets back to their earlier look); its deploy (run 50877779395) was still waiting for a runner at 19:35 UTC.**
- **Owner 22:16:** the card logic and «المطلوب» are right, but the cards are far too big; improve them on Integrations or put the old look back.
- **Built (INTEG-CARDS-COMPACT-001):** each source two short lines, the remedy beside «المطلوب», cards wrap and fill each line. Five sources drop from 520 to 240 px. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-21 — the budgets page back to its earlier look, on `fix/budgets-previous-look`

- **Owner 21:56–21:57:** put the budgets page back as it was, urgently; change nothing on it except making the data match: spend and platforms 100% accurate.
- **Built (BUDGETS-PREVIOUS-LOOK-001):** the budgets board, drawer and page restored byte for byte to before #1900 (BUDGETS-CARDS-001, withdrawn). No backend or figure changed. IMPLEMENTED_NOT_VERIFIED.
- **Held:** #1902 (spend limits as cards; that page opens from a budget) is a draft with auto-merge off.
- **Next:** read the page on Production; then a read-only check of each budget's spend and platform split against the platforms.

# CURRENT STATE — 2026-12-21 — a Salla store links to a project from its install (Salla's easy mode), on `fix/salla-easy-mode-link`

- **Owner 21:17–21:29:** «ربط» for Salla on Karam Alnakhil ended on Salla's «redirect_uri does not match»; the welcome mail never reached his Salla address; Salla lets him resend the link data from the app, «عالجها برمجيًا».
- **Cause (read in the Partners Portal and the code):** the app is in Easy Mode (no redirect address exists); the start endpoint still issued a Custom-Mode authorisation URL. The installer was read only from Salla's deprecated user-info address.
- **Built (SALLA-EASY-LINK-001):** easy mode refuses the dead redirect; the project's link step names the store and links it from the install Salla sent — at once for the installer, else by a six-digit code mailed to the installer's address; the documented user-info address first; a reinstall renews the project's own connection. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest 927 (5 new), `tsc -b`, oxlint; PHP suites on CI only (`SallaProjectLinkTest` 10 new).

# CURRENT STATE — 2026-12-21 — every clickable control draws the hand, on `fix/clickable-hand-cursor`

- **Owner 18:11 (live test asked):** inside the pages the mouse stayed an arrow over buttons. Read on /agency/integrations: 57 of 57 enabled buttons and tabs `cursor: default` (Tailwind v4 preflight), links only drew the hand.
- **Built (CURSOR-HAND-001):** one `@layer base` rule in `index.css` (buttons, interactive roles, `summary`, a label around a checkbox or radio; disabled reads «not allowed»). A preview injected in his tab turned all 58 to the hand; Owner 18:13 «الان رجعت اليد». IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `cursorHand.test.ts` 3 (fails on main), styles guards 21, `npm run build`.
- **Also:** `pwa-install.spec.ts` waits for the service worker to reach «activated» (webkit read «activating» on this PR's CI).

# CURRENT STATE — 2026-12-21 — «المصدر» (STORE-TRAIL-001) merged and deployed, on `docs/store-trail-merged`

- **#1867 merged by the Owner 2026-12-20 (auto-merge was switched off by him first); Deploy Production run 50649205385 succeeded.** The board is named «المصدر», drawn as plain tables with platform marks, shared by the analytics store tab and live and saved reports.
- **Not read on Production in a browser; not run on a real Salla or Zid storefront.** The row stays IMPLEMENTED_NOT_VERIFIED.
- **Not built:** the source (campaign → ad group → ad) on the other store sub-pages; hashed phone/e-mail matching; GA4 `transaction_id`; heartbeat and alerts per store; visitor-data delete; install through the Salla and Zid apps.
- **Local evidence:** vitest analytics + reports 1,900, `tsc -b`.

# CURRENT STATE — 2026-12-21 — the budgets board in the card logic; the drawer's platforms on the shared board, on `feat/budgets-cards`

- **Owner 16:55:** «ابي بكل النظام والاجزاء بنفس المنطق بشكل واضح». Clients, integrations and requests are on #1897; alerts, rules, tasks, approvals and goals on #1892–#1896.
- **Built (BUDGETS-CARDS-001):** each project a card: what was spent of the budget → «المطلوب» in the state's colour, the period and pace at its foot; two a row from 1280 px. The drawer's platform split is the shared `ContributionBoard`, so main's `constitutionGuards` is green again. No figure changed. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest funding 67 and the style guards (all green), `tsc -b`, oxlint; rendered at 1440, 1084 and 390 px.

# CURRENT STATE — 2026-12-21 — clients, integrations sources and the requests inbox in the card logic; the rule card head on one line, on `feat/cards-system-2` (#1897)

- **Owner 16:34 and 16:55:** the rule card's head on one line as the design draws it; every part of the system in the automation board's card logic. Open: #1892 alerts, #1893 alert rules, #1894 tasks, #1895 approvals, #1896 goals.
- **Built:** OPS-V2-RULE-HEAD-ONE-LINE-001 (switch, name in two lines at most, platforms, modes on one row) and CLIENTS-CARDS-001 (each client: its state → «المطلوب» in the state's colour). IMPLEMENTED_NOT_VERIFIED.
- **Built too:** REQUESTS-CARDS-001 (each request: what was asked → the agency's next step; filters pressed), INTEG-SOURCE-CARDS-001 (each source: what it holds → «المطلوب», the remedy at the foot). And two browser specs red on main in every engine since #1869 grouped the client's tabs: `client-command-center` and `client-logo-upload` now open the tab's category first.
- **Local evidence:** vitest automation 19 and clients 74, `tsc -b`, oxlint; rendered at desktop and phone, dark and light.

# CURRENT STATE — 2026-12-21 — the follow-up page in the card logic, the brief without empty cells, on `feat/followup-cards`

- **Owner 16:55:** every part in the automation board's card logic. Open from this run: #1892–#1897, #1900–#1903.
- **Built (FOLLOWUP-CARDS-001):** each follow-up task is a card (project → «ماذا حدث» → «المطلوب» in the lateness colour → actions); the morning brief's tiles and boards wrap and grow on the follow-up page and the project manager's Home; the drawer's «متابعة» rows and the finance Home's «المطلوب منك» rows draw the same sentence. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest notifications + roleDashboard + styles + lib (only main's `constitutionGuards` red), `tsc -b`; rendered at 1440 and 1084 px and in a 390 px frame.
- **Also this run:** #1897 and #1900 rows moved their status into the seventh cell (`MatrixCensusTest`).

# CURRENT STATE — 2026-12-21 — the rule cards read on Production after #1890, on `docs/rule-card-room-verified`

- **#1890 merged `d46c54d9b` (Owner, CI still running; logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 50811371161, `index-DXaNMqoo.js`).** Read 16:33 Riyadh at 1084, 1280, 1470 and 390 px: each name has its own line, «إذن» and «إذا» read whole, cards 262 px tall, no sideways scroll. OPS-V2-RULE-CARD-ROOM-001 VERIFIED.
- **CI on its head, not from its diff:** firefox 2/5 (client command centre, client logo upload) and webkit 4/5 (the PWA offline page); main's known reds on frontend unit 1/3 and backend shards 2, 4, 6, 7.
- **#1900, #1897 and #1905 merged by the Owner before any CI run finished on their code** (logged in `CHANGE_MANAGEMENT.md` §5). Their deploys (runs 50861273129, 50868532553) were waiting for a runner at 18:30 UTC.

# CURRENT STATE — 2026-12-21 — the approvals read «لماذا → القرار», on `feat/approvals-cards`

- **Owner 16:55:** the whole system in the same logic. Alerts #1892, alert rules #1893, tasks #1894 open.
- **Built (APPROVALS-CARDS-001):** each request reads «لماذا» → «القرار» in the change's colour; the one column on the track and the buttons under the card kept (APPROVALS-THIN-QUEUE-001). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest agents 75 (one new), `tsc -b`; rendered at 1100 and 390 px.
- **Next:** the agents team board and the other sections, one PR each.

# CURRENT STATE — 2026-12-21 — «الجدولة» in the card logic, on `feat/delivery-cards`

- **Owner 16:55:** «ابي بكل النظام والاجزاء بنفس المنطق بشكل واضح». Already on branches: «فرص التحسين» (#1901) and «حدود الإنفاق» (#1902).
- **Built (DELIVERY-CARDS-001):** each client's week is a card. «ماذا حدث» shows the report and the invoice; «المطلوب» shows the next step in the client's colour; the foot carries the schedules and «افتح العميل». Two cards a row from 1280 px. No figure changed. Status: IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest delivery 18 (one new); `tsc -b`; oxlint; rendered at 1440 px and in a 390 px frame.

# CURRENT STATE — 2026-12-21 — the alerts as cards in the automation board's logic, on `feat/alerts-cards`

- **Owner 16:41 and 16:55:** the alerts page in the automation board's logic and graphics, clear and creative; then «ابي بكل النظام والاجزاء بنفس المنطق بشكل واضح».
- **Built (ALERTS-CARDS-001):** each alert a card («ماذا حدث» drawn → «المطلوب» in its colour → the decision), tiles with chips, the board beside the cards. IMPLEMENTED_NOT_VERIFIED.
- **Next, one PR each:** the alert rules on the same page, tasks, agents and approvals, then the other sections.

- **Then (ALERTS-RULE-CARDS-001, `feat/alert-rules-cards`, stacked):** the alert rules as cards, «إذا» → «إذن نبّه».
- **Next, one PR each:** tasks, agents and approvals, then the other sections.
- **Local evidence:** vitest alerts 67 (6 new), `tsc -b`, oxlint; rendered at 1470, 1280 dark, 1084 and 390 px.

# CURRENT STATE — 2026-12-21 — the tasks as cards in the same logic, on `feat/tasks-cards`

- **Owner 16:55:** «ابي بكل النظام والاجزاء بنفس المنطق بشكل واضح». Alerts (#1892) and alert rules (#1893) are in their own PRs.
- **Built (OPS-V2-TASKS-CARDS-001):** each task a card, «الاستحقاق» drawn → «المطلوب» in its colour → its step. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest tasks 27 (one new), `tsc -b`; rendered at 1280 and 390 px.
- **Next:** agents and approvals.

# CURRENT STATE — 2026-12-21 — «فرص التحسين» in the card logic, on `feat/recommendations-cards`

- **Owner 16:55:** «ابي بكل النظام والاجزاء بنفس المنطق بشكل واضح». Already on branches: alerts, rules, tasks, approvals, goals (#1892–#1896), clients, integrations and requests (#1897), budgets (#1900).
- **Built (RECOMMENDATIONS-CARDS-001):** each finding and each team recommendation is a card: what happened, drawn, then «المطلوب» in its colour, then the evidence link or the decisions. Two cards a row from 1024 px. No figure, source or decision changed. Status: IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest recommendations and the guards; `tsc -b`; rendered at 1366 px and in a 390 px frame.

# CURRENT STATE — 2026-12-21 — the client goals as cards of pressed choices, on `feat/goals-cards`

- **Owner 16:55:** the whole system in the same logic. Open: #1892 alerts, #1893 alert rules, #1894 tasks, #1895 approvals.
- **Built (GOALS-CARDS-001):** each goal a card, «المقياس» → «الهدف», platforms, metrics and direction pressed (no select left). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest goals 3 (one new), `tsc -b`; rendered at 1200 and 390 px.

# CURRENT STATE — 2026-12-21 — «حدود الإنفاق» in the card logic, on `feat/spend-limits-cards`

- **Owner 16:55:** «ابي بكل النظام والاجزاء بنفس المنطق بشكل واضح». «فرص التحسين» is on #1901.
- **Built (SPEND-LIMITS-CARDS-001):** the limits table is cards. Each card draws what was spent of the limit, then «المطلوب» in the state's colour, then the period, what is left and the three actions. Two cards a row from 1280 px. No figure changed. Status: IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest budget 45 (one new); `tsc -b`; oxlint; rendered at 1440 px and in a 390 px frame.

# CURRENT STATE — 2026-12-21 — a rule card gives its name and its words their room, on `fix/rule-card-room`

- **#1889 merged `4473c8d`** (docs), deployed (run 50803900597); Production still serves `index-BmefTQz-.js`, health 200.
- **Owner 15:47 «تم الدمج تحقق».** Read the band left unread (768–1280 px) through a same-origin frame at 820, 1084 and 1280 px. No page scrolls sideways, but at 1084, 1280 and 1470 px every two-column rule card cut its name to «رزه - إ…». The «إذن» box cut «خفض الميزانية اليومية» and the «إذا» box cut «تغير العائد %».
- **Built (OPS-V2-RULE-CARD-ROOM-001):** on a narrow card the name has its own line, with the platforms and modes on the next. The two icons wait for a 32rem card, and «إذن» uses the design's words. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest automation 19 (one new), `tsc -b`, oxlint; rendered at 263–600 px card widths.

# CURRENT STATE — 2026-12-21 — the operations pages read on a phone on Production, on `docs/ops-phone-verified`

- **#1888 merged `3049c60fd` (Owner, CI still running; logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 50798854796, `index-BmefTQz-.js`).** Read 15:33 Riyadh through a 390 px frame: no sideways scroll on the four pages, tiles two a row, rule cards 263 px with «إذا → إذن» side by side; the alerts head behind «ⓘ». OPS-V2-PHONE-001 VERIFIED.
- **CI on its head:** webkit shard 2/5 stopped on the runner's Microsoft apt source (403) before any test; the other reds are main's (`constitutionGuards`, four backend report and reach suites).

# CURRENT STATE — 2026-12-21 — the operations pages on a phone and parallel heads, on `fix/automation-phone`

- **#1887 merged `d0c38e1b`** (docs). Owner 14:50 «تحقق الان» with the approved design open: the four pages read on Production at 1084 px (the band below 1280 px now read: the ring beside the ready rules in two columns, the fifth card spans) and through a same-origin 390 px frame (no sideways scroll on any of the four, nor on approvals).
- **Found and built (OPS-V2-PHONE-001):** rule cards keep «إذا → إذن» side by side and their buttons together on a phone; two tiles a row on every operations page; the ready rules' last odd row spans; the alerts sentence behind «ⓘ» as on its three siblings. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest automation 18 (one new), alerts + components 396, `tsc -b`, oxlint; rendered at 390 and 1084 px. `constitutionGuards` (`BudgetDrawer.tsx`) still red on main.

# CURRENT STATE — 2026-12-21 — the automation board read on Production after #1886, on `docs/automation-board-verified`

- **#1886 merged `5d0d2cf7` (Owner, CI still running; logged in `CHANGE_MANAGEMENT.md` §5), deployed (run 50791761803, second attempt after an SSH timeout; `index-Cco6v_TQ.js`).** Read 14:43 Riyadh in the Owner's browser at 1470 px: the fifth card spans the row, «وشرطان آخران», ring and ready rules in the side column, no sideways scroll. OPS-V2-AUTOMATION-BOARD-001 VERIFIED (the band below 1280 px rendered locally only; phone width not read).
- **#1885's early merge** also logged: the browser-spec fixes in it (`simplification-appearance`, `request-conversion`) have not run on CI yet.
- **Still open:** OPS-V2-RULE-BUILDER-001 (saving a rule not exercised on Production); main's reds listed in the #1885 checkpoint below.

# CURRENT STATE — 2026-12-21 — the automation board read on Production; the side panel fits below 1280 px, on `fix/automation-board-fit`

- **#1885 merged `7ff5d4cc`, deployed (run 50788068429, second attempt after an SSH timeout; `index-Crd5S8Rh.js`).** Read 14:15–14:17 Riyadh in the Owner's browser at 1084 px: tiles, five rule cards, the builder and «لو شُغّلت الآن» answering from real data (0 match, 278 judged, 225 without enough data; nothing saved). OPS-V2-RULE-PREVIEW-001 VERIFIED.
- **Found in that read and built here:** below 1280 px the ring and the ready rules ran across the whole width with empty space, the fifth card left an empty cell, «و2 شروط أخرى». The side panel is a band (ring beside the ready rules, the rules in two columns), an odd last card spans the row, the Arabic dual. Rendered locally at 1084, 1440 and 390 px.
- **Local evidence:** vitest automation 17 (one new), `tsc -b`, oxlint. `constitutionGuards` (`BudgetDrawer.tsx`) still red on main, not from this PR.

# CURRENT STATE — 2026-12-21 — the automation board and the rule builder of the approved design, on `feat/automation-board` (#1885)

- **#1884 merged `073c525`** (ALERTS-LOG-DATE-001 VERIFIED). Owner 12:41: «تحقق واكمل».
- **Built (OPS-V2-AUTOMATION-BOARD-001):** `GET automation/rules` carries each rule's `activity` (last ten runs, executed in 7 days, waiting now; read only); the page is four tiles, the rules as cards («إذا» → «إذن», three modes pressed on the card, runs as bars, «جرّبها»), the authority ring and the ready rules beside them.
- **Built (OPS-V2-RULE-BUILDER-001, OPS-V2-RULE-PREVIEW-001):** the builder is one page of pressed choices with «إذا» → «إذن» on top and «لو شُغّلت الآن» beside it, judged by `POST automation/rules/preview` (the dry run's own judgement, nothing written). All IMPLEMENTED_NOT_VERIFIED.
- **Not built:** «انقل لمنصة» and «يُبلَّغ» of the design (not rule fields).
- **CI on `7b96478`:** the two new `AutomationRulesTest` cases and `DeliveryLogArabicTitleTest` (4, its first run) pass. Pint flagged #1882's import order in `NotificationController.php` and `IntegrationsCentre.test.tsx` counted the rows' new header ids (main since #1881): both fixed here; so are two browser specs red on main on all three engines: `simplification-appearance` found no `alerts-filters-controls` on the one-page alerts (#1878), and `request-conversion` did not open the client's «العمل والمتابعة» group before «الطلبات» (#1869). Still red on main, not from this PR: `ContentFormatComparisonTest`, `LiveReportQueryBudgetTest`, `LiveReportPayloadIdentityTest`, `ProjectScopedMemberReachTest`, `ReportExistingSettingsUnchangedTest`, `constitutionGuards` (`BudgetDrawer.tsx`).
- **Local evidence:** vitest automation 16, integrations 228 and the guards; `tsc -b`; oxlint; rendered with the system's CSS at desktop light and dark and at 390 px.

# CURRENT STATE — 2026-12-21 — the alerts log read on Production, on `docs/alerts-log-verified`

- **#1882 merged `a11aad84` (Owner, before its CI ran), deployed (run 50761827096, `index-CInqXzAP.js`).** Read 12:18 Riyadh in the Owner's browser: every row of «سجل الإرسال» carries its date, no «مكبوتة». ALERTS-LOG-DATE-001 VERIFIED. Logged in `CHANGE_MANAGEMENT.md` §5.
- **Not run yet:** `DeliveryLogArabicTitleTest` (its CI runs were cancelled to free a runner for the deploy). Red on main, not from the alerts PRs: `ReportExistingSettingsUnchangedTest`, `IntegrationsCentre.test.tsx`, `constitutionGuards`.

# CURRENT STATE — 2026-12-21 — the alerts log gets its dates back and loses «مكبوتة», on `fix/delivery-log-date`

- **#1880 merged `d273bf3b` (Owner, before its CI ran), deployed (run 50756588223, `index-CLj3BgkM.js`).** Read 11:11 Riyadh in the Owner's browser: no code on /agency/alerts, the currency rows say «السبب: عملة الإنفاق غير عملة الميزانية», the log in Arabic titles, channels and statuses. ALERTS-NO-CODES-001 VERIFIED.
- **Found in that read:** every date in «سجل الإرسال» read «—» (`optional()` of a string); suppressed rows read «مكبوتة». **Built:** ALERTS-LOG-DATE-001 (date parsed, «أُوقف إرسالها» / «لم تُرسل — حسب التفضيلات», «مكبوتة» retired in the glossary). IMPLEMENTED_NOT_VERIFIED.
- **Main's red guard fixed here:** RECONCILIATION-001 had ten cells (`MatrixTableIntegrityTest`, `MatrixStatusVocabularyTest`); its parity note folded into the Frontend cell, status bolded. Other backend reds on main (`LiveReportQueryBudgetTest`, `LiveReportPayloadIdentityTest`, `ContentFormatComparisonTest`, `ProjectScopedMemberReachTest`) and `constitutionGuards` are not from these PRs.
- **#1879 and #1880 early merges** logged in `CHANGE_MANAGEMENT.md` §5. `DeliveryLogArabicTitleTest` (now 4 cases) runs first on this PR's CI.

# CURRENT STATE — 2026-12-21 — no code reaches the alerts page, on `fix/alert-value-words`

- **#1878 and #1879 merged by the Owner (`642cb0d8`, `073f4a7f`); deployed (run 50752876759, `index-BN-9Gs-g.js`; the #1878 deploy failed on an SSH timeout).** Read ~10:45 Riyadh: the one page works (tiles, ring, project and platform bars that narrow, table, rules, both pop-ups, no select, no English row). #1878's early merge logged in `CHANGE_MANAGEMENT.md` §5 by #1879.
- **Found in that read:** «القيمة: currency_mismatch» on a currency-mismatch row; the delivery log in English titles and «queued». **Built:** ALERTS-NO-CODES-001. IMPLEMENTED_NOT_VERIFIED.
- **Also, two of main's red guards:** `chunkReload` (`ReportAdDetailLoader.tsx` now uses `lazyWithReload`; loading only, no figure) and `metricTableContract` (the stale `CampaignCommandCenter.tsx` exemption removed). `constitutionGuards` on `BudgetDrawer.tsx` is finance and stays for its own PR.
- **Local evidence:** vitest alerts + notifications 134 (the two new cases fail on main), the two guards, `tsc -b`; `php -l`, CI runs `DeliveryLogArabicTitleTest`.

# CURRENT STATE — 2026-12-21 — the alerts are one page: tiles, a table said in Arabic, the rules beside it, settings in pop-ups, on `feat/alerts-one-page`

- **Owner 09:27 (live test):** the category tabs and the page's own pills were not parallel; the «يحتاج قرارك» block never told him what was required; the filter block was random; rows read in English. Merge alerts, rules, preferences and the delivery log into one page, settings in a pop-up, the rules' clear logic, a table if clearer.
- **Built (ALERTS-ONE-PAGE-001):** `AlertEventRows::said()` on `GET alerts/events` (the mail's words, platform named, one action, campaign and platforms); one page: title + «الإعدادات» / «سجل الإرسال» pop-ups, tiles, ring + project bars that narrow + platform bars, the alerts table (الأولوية · التنبيه · الأرقام · المطلوب · القرار), the rules table with its form and ready-made rules in pop-ups; «يحتاج قرارك» removed. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest alerts 59 and the guards; `php -l` only, CI runs `AlertEventsSaidTest`.
- **#1876 on Production:** merged `a1129c3d`; its own deploy failed on an SSH timeout, #1877's deploy (run 50746177219, `index-Ck6qr9j3.js`) carries it. Read 10:20 Riyadh: راشد «عمله», لمى «عملها». AGENT-WORK-PANEL-001 VERIFIED.

# CURRENT STATE — 2026-12-21 — #1874 verified on Production; the agent's work panel says «عمله / عملها», on `fix/agent-work-panel`

- **#1874 merged `ce78a99`, deployed (run 50741341927, served `index-hnPPVt_F.js`).** Read 09:18–09:21 Riyadh in the Owner's browser: OPS-V2-PARALLEL-001, OPS-V2-TASKS-AR-001 and OPS-V2-AGENTS-COUNT-001 VERIFIED (phone width and the English locale not read).
- **Found in that read:** «إنجاز الوكلاء» titled the list «ما أنجزه اليوم» over failed rows, and spoke of لمى and ريم as men. **Built:** AGENT-WORK-PANEL-001. IMPLEMENTED_NOT_VERIFIED.
- **Still red on main, not from these PRs:** the integrations page draws its control two to four times (e2e and first-viewport sweep), the client page's tabs, `chunkReload`, `constitutionGuards`, `metricTableContract`, `ltrNumeralAlignment`, and five report/backend suites (PR #1874 comment lists them).

# CURRENT STATE — 2026-12-21 — the four categories share one top, tasks read in Arabic, the agents count only what was done, on `fix/agents-counters`

- **#1873 merged `1272c0f0` (Owner, 2026-12-20 23:55), deployed on the third attempt** (a docker layer error, then an SSH timeout; run 50678819787). Read on Production 07:40 Riyadh: the agents pages open.
- **Owner 07:49–07:50:** the four categories were not parallel (one strip merged «العمليات» and «الوكلاء», the rail keeps them apart; the big cards sat above it on some pages, below it on others, absent on others); tasks still in English.
- **Built:** OPS-V2-PARALLEL-001 (strip removed, each page shows its own rail category, alerts page title → four cards → work), OPS-V2-TASKS-AR-001 (alert tasks said in the reader's language from the event's facts, no data rewritten), OPS-V2-AGENTS-COUNT-001. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest touched areas 357 and guards (the two reds on main only), build; PHP `php -l`, CI runs `TaskSourceLinksTest`.

# CURRENT STATE — 2026-12-20 — «الوكلاء» as a department, «إنجاز الوكلاء», an agent's file, and tasks that say what they require, on `feat/ops-v2-agents-tasks`

- **Owner 2026-12-20 (approved design «تصور مركز العمليات — كمبينز هب», page «بسيط ومتوازن»):** «نفذ مباشرة على جيت هب».
- **Built (OPS-V2-AGENTS-001, OPS-V2-AGENTS-PERF-001, OPS-V2-AGENTS-PROFILE-001, OPS-V2-TASKS-001):** the named agents' team board, their performance by period with a follow-up button per item, one agent's file, four operations tabs (التنبيهات، المهام، الأتمتة، الوكلاء), the rules page named «الأتمتة» again, and tasks with «المطلوب» (kept in `meta.required`, no migration). IMPLEMENTED_NOT_VERIFIED.
- **Not built (OPS-V2-NEXT-001):** the approved alerts board and automation board and builder — the next batch on its own branch.
- **Local evidence:** `tsc -b`; vitest agents, tasks, ops, layouts, app, styles, lib (two reds that are on main: `chunkReload` on `ReportAdDetailLoader.tsx`, `constitutionGuards` on `BudgetDrawer.tsx`); `php -l` only, CI runs `TaskRequiredOutcomeTest`.

# CURRENT STATE — 2026-12-20 — every store order gets its platform, campaign, ad group and ad, on `feat/store-order-trail`

- **Owner 2026-12-20 (voice):** attribute each Salla and Zid order to its real platform → campaign → ad group → ad from the store itself, strict (multi-source), with «غير معروف» where evidence is missing, a justification for the gap against each platform's claim, a very creative display in the store tab's spirit, and the same in analytics and in the reports.
- **Built (STORE-TRAIL-001):** `store_touches` + a signed public ingest (`POST store-tracker/{key}`), `public/store-tracker.js` (visit with ad evidence + the order id, do-not-track respected), `StoreOrderTrail` (order row first, the script fills only what is empty, exact matching, tiers confirmed / partial / contested / unknown, differences measured / estimated / unexplained), `GET commerce/trail`, report section `store_trail`, and ONE `StoreTrailBoard` drawn by the analytics store tab and by live and saved reports. IMPLEMENTED_NOT_VERIFIED.
- **Not verified, the first thing after install:** Salla's `Order Completed` and Zid's `Purchase` event names and payloads, `source_details` fields, and whether the id a storefront announces is the order number or its internal id (the join tries both). See `docs/store-attribution-verification.md`.
- **Not built:** hashed phone or e-mail matching, GA4 `transaction_id` as a layer, a heartbeat and alerts per store, the visitor-data delete button, install through the Salla and Zid apps (each platform's approval).
- **Local evidence:** vitest for the board (7) and the script (7); `tsc -b`; PHP tests run on CI (see the PR for what ran locally).

# CURRENT STATE — 2026-12-20 — the budget guard stops pausing capped and idle campaigns, on `fix/budget-guard-caps-and-stale-sources`

- **Owner 2026-12-20 (1kcoffee):** Meta and Snapchat campaigns resumed by approval were paused again by the standing mandate within the hour, with the reason «الميزانية المعتمدة بعد الصرف غير المسجل لا تكفي ليومٍ إضافي».
- **Read first (MCP):** the guard reserved a day's daily budget for every campaign that reads «active» — including campaigns that spend nothing (the X ones) and ones the delivery check says cannot deliver — and ignored lifetime caps, so capped campaigns that cannot overspend were stopped for the sake of the others.
- **Built (BUDGET-GUARD-003):** a campaign `DeliveryEligibility` says cannot deliver reserves nothing and is not asked to pause; a campaign with a lifetime budget or spending limit reserves at most the room that cap has left. IMPLEMENTED_NOT_VERIFIED.
- **Not built:** a stale provider read (a failed sync such as TikTok `unmapped_rows`) is still counted as it was last stored; an X campaign that spends 0 but is not scheduled to end still reserves its daily budget when it has one.
- **Local evidence:** `php -l` only (no vendor here); CI runs `BudgetGuardTest` (two new cases).

# CURRENT STATE — 2026-12-20 — the content-types comparison adds up to the report's total, on `fix/format-orders-reconcile`

- **Owner 2026-12-20 10:05 (saved report):** orders read 19 for images and 13 for video against a report total of about 170 — «والباقي وين؟» — and it must be exact so the report's data is never doubted.
- **Read first:** the 32 are the orders platforms attributed to an AD; the rest are reported at the campaign (or ad set) and no creative carries them. The old note said so in a sentence; nothing added the rest up.
- **Built (RECONCILIATION-001):** the comparison states each count's whole from the same aggregator the report's cards read, and the board draws the remainder as «غير منسوب لمحتوى», so the types and that row add up to the total; the details table adds that column and «الإجمالي». IMPLEMENTED_NOT_VERIFIED.
- **Not built:** the remainder by platform, money reconciliation across currencies, the PDF's compact page.
- **Local evidence:** vitest content + reports + analytics, `tsc -b`, build, Pint; the PHP tests run on CI only (no vendor here).

# CURRENT STATE — 2026-12-17 — controls feel like Najiz's, inside portals only, on `feat/najiz-controls-feel`

- **Owner 2026-12-17:** after reviewing Najiz, only the filters, the search box, the popup's side line and the motion; no logic change.
- **Built (CONTROL-FEEL-001):** scoped CSS in `index.css` (portal frames only), `modal-scroll` / `modal-overlay` hooks in `Modal`, the search magnifier at the end side, tabs 200ms. IMPLEMENTED_NOT_VERIFIED.
- **Left out on purpose:** Najiz's soft focus shadow (NO-SHADOW-001); anything reaching a public report or email.
- **Local evidence:** vitest 974 over the touched areas, `tsc -b`.

# CURRENT STATE — 2026-12-17 — one name is one thing: no client is ever made from a project's name, on `fix/no-stray-client-from-budget`

- **#1794 merged `5d1637aea` (Owner, 01:26 UTC), deployed (run 49950670837).** Read 04:34 Riyadh in the Owner's browser: the picker reaches «ويم ماركت» and «رحاب الحرمين» as projects (SCOPE-PROJECT-REACH-001 VERIFIED). 04:37, on his word: the two empty clients archived over MCP.
- **Found after:** both still sat in the picker: `GET client-workspaces` never read `archived_at`. **Built (CLIENT-LIST-ARCHIVED-001):** archived clients leave every picker.
- **Owner 04:41–04:43:** fix it in code so it never recurs, not even 1%. **Built (CLIENT-NAME-ONE-001):** one name comparison (`NameKey`), one rule (`NameCollisions`) asked by every place that names a client or a project, a move that closes a unit client, a guard test over every create site, and `clients:name-audit` (read only). IMPLEMENTED_NOT_VERIFIED.
- **Production scan (read only, MCP, all 11 workspaces, 2026-12-17 ~05:20 Riyadh):** no client named as another client's project, no twin project. SMARTCODE's only empty clients are the two archived ones. One collision left, not touched: «CampaignsHub Meta Review» (Meta's app-review workspace) holds two clients of that same name, each with one draft project of it; archiving one is the Owner's call. Three self-serve workspaces refuse the client list (403) and hold one project each.
- **Local evidence:** `ClientNameOneTest` 11 (10 fail on main), the guard test, request and move cases; related suites 695 with only the 2 failures main has here; vitest touched suites; `tsc -b`, Pint. Onboarding suites need PHP 8.4: CI.
- **#1795 merged `54f9e51f2` (Owner, 02:42 UTC), deployed (run 49961550798).** Read 05:50–05:55 Riyadh in the Owner's browser: the client list answers 13 live clients without the two archived ones, the picker shows each client with its projects beneath it (CLIENT-LIST-ARCHIVED-001 VERIFIED); «أضف ميزانية» with a new client named «ويم ماركت» offers the existing project under «ديوان القهوة 1kcoffee» and keeps «أضف ميزانية» disabled (nothing saved). CLIENT-NAME-ONE-001 stays IMPLEMENTED_NOT_VERIFIED: its server refusals were not exercised on Production.
- **Red on the merge, none from the diff:** Pint and `ApprovedSurfacesGuardTest` on `ReportShareController.php` (main since #1783, the Owner's call), and `project-lifecycle.spec.ts` (firefox @390 line 100, webkit @1366 line 86), flaky on main too.

# CURRENT STATE — 2026-12-14 — a Meta throttle reads as a slow-down, not a failed link, on `fix/meta-throttle-not-failure`

- **Owner 2026-12-14 11:42 (razzahavenu, «التكاملات»):** after re-authorising Meta the account still read «فشلت آخر مزامنة» beside «إعادة المصادقة» while the link showed as bound. Read over MCP: authorisation valid, health check green, campaign figures stored; the run's error was Meta code 4 subcode 1504022 (app request limit) on ad-set insights, filed under `entity_grain_failed`.
- **Built (INTEG-THROTTLE-STATUS-001):** a throttled ad-set or ad grain is recorded as `provider_rate_limited` (partial, attention, action «wait»); the label table gains words for it and for `entity_grain_failed`. Nothing about a real failure changes. IMPLEMENTED_NOT_VERIFIED.
- **Not built:** staggering Meta syncs across accounts and a read of the Meta app's access level (the shared limit itself).
- **Local evidence:** `php -l`, the throttle pattern run standalone; PHP tests run on CI only (no vendor here).

# CURRENT STATE — 2026-12-16 — the picker reaches a project directly; a move closes the client it empties, on `fix/scope-picker-reaches-projects`

- **Owner 2026-12-16 20:14–20:20:** «ويم ماركت» is a project of «ديوان القهوة 1kcoffee» (as «رحاب الحرمين» of «جمعية افق»); Integrations read «لا مشروع» for it. Fixed in finance, still broken in integrations.
- **Read first (Production, read only):** both projects were made by «أضف ميزانية» with a new client of their own name, then moved with «نقل لعميل آخر»; the clients «ويم ماركت» and «رحاب الحرمين» stayed with no project, and choosing them read «لا مشروع».
- **Built (SCOPE-PROJECT-REACH-001, MOVE-EMPTIED-CLIENT-001):** the client picker lists a multi-project client's projects and finds a project by name (picking one sets client and project); the top bar leads with the project; a move may archive the client it empties (pressed by default in the dialog, `clients.archive`), and the moved project drops its old client's unit mark. IMPLEMENTED_NOT_VERIFIED.
- **Not done, the Owner's word needed:** archiving the two empty clients now on Production (auto mode refused it without his explicit yes).
- **Local evidence:** `ProjectTrashPurgeMoveTest` 2 new cases (fail on main), lifecycle suites 48; vitest agency, integrations, layouts, projects, lib; `tsc -b`, Pint. The one red guard is the known `ReportShareController.php` fingerprint on main.

# CURRENT STATE — 2026-12-16 — notices name the client and the project, on `fix/notifications-name-client-and-project`

- **Owner 2026-12-16 18:31:** when the accountant adds or corrects a budget, and in any notice, write «for client X, project Z»; check there is no error.
- **Read first:** the budget notice named the project only (`:project`); the client was nowhere. The Production deploy of #1791 failed on an SSH timeout (`dial tcp i/o timeout`, not the code) and was re-run.
- **Built (NOTIFY-CLIENT-PROJECT-001):** `client_name` joins every notice's data; one composed label «العميل — المشروع» in the subject, sentence, chips, text, bell and push title. No approved mail template, report file or `lang` string touched (`ApprovedSurfacesGuardTest` paths untouched). IMPLEMENTED_NOT_VERIFIED.
- **Left as is, on purpose:** `FundingNotifier`'s own notices (client in the title, project on the next line; tests assert the titles).
- **Local evidence:** `php -l` only (no vendor here); CI runs `NotificationClientAndProjectNameTest` and `InternalNotificationsCenterTest`.

# CURRENT STATE — 2026-12-16 — finance keeps its full reach without lifting a withheld-money membership; tests and ledger rows repaired, on `fix/finance-reach-keeps-money-withheld`

- **Found 2026-12-16 18:50 on the CI of the next PR (the real shards, not the cancelled aggregates I had wrongly set aside before):** #1789 widened finance's reach but also dropped the check that a project membership withholding money withholds the budget — a member with `funding.manage` and a withheld membership could add a budget (201 instead of 404). #1789 merged with `backend` red; the six ledger rows added since had 8 cells against a header of 9; one test of mine named a table that does not exist.
- **Fixed (FINANCE-FULL-REACH-001 correction):** the add step, the board, the card and `GET /funding/options` refuse or hide a project whose money the member's membership withholds, whatever else they hold. Four tests that encoded the old «a confined `funding.manage` member is refused» rule now use the withheld-money membership (the isolation they protect stays tested); two tests that said finance reads no campaigns now say it reads them (FINANCE-CAMPAIGNS-READ-001); five matrix rows split into Backend and Frontend cells.
- **Local evidence (PHP 8.3 + Postgres 16 started here, no phpstan):** 339 of 340 tests of the finance, access, dashboard, matrix and public-surface suites pass; the one error is `Dom\HTMLDocument`, PHP 8.4 only. Pint passes on every changed file.
- **Not mine, left alone:** `ReportShareController.php` no longer matches `approved-surfaces.json` and Pint flags it on `main` itself — an approved report file; re-recording its fingerprint is the Owner's call.
- **Effect to know:** a named-client list on a membership no longer confines someone who holds `funding.manage`; the explicit money withholding on a project is the tool that still does.

# CURRENT STATE — 2026-12-16 — the budget card names the client beside the project, on `fix/budget-drawer-client-name`

- **Owner 2026-12-16 18:00 (budget card screenshot):** «العميل:» was empty; both names must show.
- **Cause:** `FundingController::show` never returned `client_name`.
- **Built (BUDGET-DRAWER-CLIENT-NAME-001):** the answer carries `client_name`; the card always draws the client line when the client has a name. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest funding 60; `php -l` only, CI runs the new `FundingLedgerTest` case.

# CURRENT STATE — 2026-12-16 — the project name is visible on the budgets board and drawer, on `fix/budget-project-name-visible`

- **Owner 2026-12-16 17:45 (screenshots after #1789):** the board showed no project name and the drawer read «العميل:» empty; he asked for the earlier layout with the project name clear.
- **Cause:** the name used `text-brand-700` (dark green on the dark theme); the drawer drew its client line even with no client name.
- **Built (BUDGET-PROJECT-NAME-VISIBLE-001):** project name bold in the primary text colour on line one; the client's name beside the status chips, only when it differs; the drawer's client line only when present. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest funding 60.

# CURRENT STATE — 2026-12-16 — finance reaches every client and project, reads campaigns; the project leads on the budgets page, on `feat/finance-full-reach-project-first`

- **Owner 2026-12-16 ~15:40 (budgets page):** the accountant saw no clients or projects in «أضف ميزانية»; the project name was grey and the drawer showed the commercial name only; finance should read the campaigns classification without editing.
- **Read first (MCP):** the accountant's membership names 16 clients, which outranks `clients.view_all`; a client added later never appeared.
- **Built (FINANCE-FULL-REACH-001, FINANCE-CAMPAIGNS-READ-001, BUDGET-PROJECT-FIRST-001):** `funding.manage` reaches every client and project in the budgets domain, `GET /funding/options`, the dialog reads it; finance preset and a reversible migration add `campaigns.view` and `analytics.view`; board row and drawer put the project first, client second, once. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest funding + lib + layouts 626; `php -l` only (no vendor here), CI runs `FundingFinanceFullReachTest` and `WorkspaceRolePresetsTest`. No email or report file touched.
# CURRENT STATE — 2026-12-16 — the store's source parts round and interactive; the website tab's top cleaned; a whole report from any tab, on `feat/store-sources-interactive`

- **#1787 merged `d0237f8`, deployed.** Owner 11:55–11:58: the source parts interactive with round charts (six reference pictures); the website tab's repeated titles and stacked bars; the report from a tab was partial.
- **Built (STORE-SOURCES-INTERACTIVE-001, SITE-TOOLBAR-001, REPORT-FROM-VIEW-002):** `StoreDonut.tsx` donut, rings and gauges; one website toolbar; the report detailed and opened on its section. IMPLEMENTED_NOT_VERIFIED.
- **Not changed:** the website tab's tables (shared with client reports; waits for the Owner's word).
- **Local evidence:** `tsc -b`, vitest analytics + analyticsReport + lib + components; rendered at 780px and 1180px.

# CURRENT STATE — 2026-12-16 — the store's top cards like the website tab, and platforms / website / store side by side, on `feat/store-sources-side-by-side`

- **#1786 merged `982f492` (Owner, 10:40 Riyadh), Deploy Production succeeded.** Owner 11:12: the top cards as the website tab's; more creative parts after the source tracking, platform against website and why.
- **Built (STORE-BOARD-HERO-001, STORE-SOURCES-TRIAD-001):** curves and change chips on the four big cards, two icon strips under them; `StoreSourcesTriad.tsx` relay, trios and reason chips. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest analytics + lib + ui 1,468; rendered at 780px and 1180px.

# CURRENT STATE — 2026-12-16 — the store board's texts are no longer cut, on `fix/store-board-texts`

- **#1785 merged `d25025e` (Owner, 09:25 Riyadh), Deploy Production succeeded.** Owner 09:45 on Production: «النصوص صارت مخفية».
- **Built (STORE-BOARD-TEXT-FIT-001):** container-query columns, wrapping labels, no empty curve, Salla's `closed` / `external_epayment` named. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest analytics + store tab 829; headless render at 780px and 1180px, no element cut.

# CURRENT STATE — 2026-12-16 — the store tab is one orders board, in analytics and in reports, on `feat/store-board-creative`

- **Owner 2026-12-15 23:38–23:46:** the store page looked primitive; a creative board in the report style he sent, the orders only, whole figures in dollars then riyals, no explanation lines, the order named by what was bought, the empty header and repeated «المتجر» removed, the same part in reports; «نفذ وانشر مباشرة».
- **Built (STORE-BOARD-001, STORE-SALLA-SOURCE-001):** `StoreOrdersBoard` in analytics and the report store tab; order rows carry title, items, city, payment and USD/SAR rates; Salla's `source_details` read. IMPLEMENTED_NOT_VERIFIED.
- **Found:** ReSano's project is bound to Salla's demo store (`demostore.salla.sa`, sync failed 2026-12-14), so it shows one test order; its real orders need the app on its own store.
- **Local evidence:** `tsc -b`, vitest analytics + reports + lib; rendered with the system's CSS in headless Chromium. PHP tests run on CI only.

# CURRENT STATE — 2026-12-15 — «كل المحتوى» orders by «النتائج» on a lead-generation report, on `fix/content-sort-by-objective`

- **Owner 2026-12-15 22:55–23:01 (Nasel Riwaq live link):** the order list offered «الطلبات» and «العائد» on a leads report. The purchase event there is the landing-page form completion (173 in the summary), so it is a real result; the return reads 0.
- **Built (CONTENT-SORT-OBJECTIVE-001):** where the server states the report's objective as leads, the order list is الإنفاق · النتائج · الظهور · النقرات; «النتائج» is the figure the card prints (`verified_result`, else the ad's own leads); no return. Other reports keep their list. Approved file `LiveViews.tsx` changed on the Owner's word; fingerprints re-recorded. IMPLEMENTED_NOT_VERIFIED.
- **Not changed:** the «المحتوى في كل المنصات» cards still show orders and return.
- **Local evidence:** `tsc -b`, vitest `src/features/reports/live` 252.

# CURRENT STATE — 2026-12-15 — the direction switch's bars were invisible, on `fix/direction-switch-bars-visible`

- **Owner 2026-12-15 15:26 (screenshot of the live link):** the highest/lowest switch showed only the word, no bars. **Cause:** the bars used `bg-brand`, a colour the theme does not define (only `bg-brand-500` and up exist), so they drew transparent.
- **Built (CONTENT-DIRECTION-001 follow-up):** `bg-brand-500`, and a test that the four bars carry a defined brand colour. No approved report file changed. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest `contentExplorer.test.tsx` 11.

# CURRENT STATE — 2026-12-15 — «كل المحتوى»: highest or lowest first as a switch of four bars, on `feat/content-direction-switch`

- **Owner 2026-12-15 15:01–15:02:** the order list is approved; wanted a creative element, apart from the filter, for highest or lowest. He approved the proposal («اوك») without choosing between the switch alone and the switch with a bar under each card.
- **Built (CONTENT-DIRECTION-001):** a switch of four bars beside the order list (the bars fall from the tallest for «الأعلى», rise for «الأقل», animated, reduced motion respected); the metric keeps the chosen direction when it changes. No approved report file changed (`ContentExplorer.tsx` only). IMPLEMENTED_NOT_VERIFIED.
- **Not built:** the thin bar under each card (it needs `LiveViews.tsx` / `LiveContent.tsx`, approved report files — waits for the Owner's word).
- **Local evidence:** `tsc -b`, vitest `contentExplorer.test.tsx` 10.

# CURRENT STATE — 2026-12-15 — «كل المحتوى»: the order list names its figures, the search finds a platform by its Arabic name, on `fix/content-sort-metrics`

- **Owner 2026-12-15 14:29–14:38:** the filter was not clear; wanted a search box and a parallel «ترتيب حسب» list (spend, orders, return, impressions, clicks, always from the highest); the platform's Arabic name must be searchable («سناب» as «snap»); the product name is a guess from the naming style, so it is not searched.
- **Built (CONTENT-EXPLORER-002):** the label «ترتيب حسب» beside one list of five figures, the same height as the search box; the count reads «X / Y»; search covers the content name and the platform (key, English and Arabic name), no product. No approved report file changed (`LiveViews.tsx` untouched). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest `src/features/reports/live` 245.

# CURRENT STATE — 2026-12-15 — «كل المحتوى» back to a simple search box and one order list, on `fix/content-explorer-simple`

- **Owner 2026-12-15 13:22:** the filter went back to simple — a search box and one order list (results, spend or any order), checked to match exactly.
- **Built (CONTENT-EXPLORER-001 simplified):** chips, ready readings and the analysis panel are gone; the toolbar is the search box, one order list (each figure, highest or lowest first) and «يعرض X من Y», which always equals the rows drawn. Approved file `LiveViews.tsx` changed on the Owner's word; fingerprint re-recorded. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest live 245, `npm run build` passes.

# CURRENT STATE — 2026-12-15 — the content explorer's screen loads on demand so the public report stays inside its size budget, on `fix/content-explorer-bundle-budget`

- **Found:** Deploy Production for #1776 (`da332661`) failed at the frontend build: «Route over budget — PublicReport.tsx 1,333,888 bytes, budget 1,327,600». Nothing was deployed.
- **Built (CONTENT-EXPLORER-001 follow-up):** the toolbar and analysis are lazy-loaded; search, order and filter logic stay light. Approved file `LiveViews.tsx` changed again on the Owner's word; fingerprint re-recorded. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest live 246, `npm run build` passes.

# CURRENT STATE — 2026-12-15 — the live link's «كل المحتوى» gets search, order, filters and an analysis, on `feat/content-explorer-search-filters-analytics`

- **Owner 2026-12-15 (Karam Alnakhil live link):** search, order and filters on all content, an analytical side on results or spend, best content per product, every figure in step with the date filter.
- **Built (CONTENT-EXPLORER-001):** new `ContentExplorer.tsx` and `contentExplorerLogic.ts`, one hook-up in `ContentBody`; pressed chips and pills only, no select. IMPLEMENTED_NOT_VERIFIED.
- **Approved report file changed on the Owner's word:** `LiveViews.tsx` (its fingerprint re-recorded). No email, saved report, figure, metric or data-source file touched.
- **Not built:** one counting base for the content counts, rejecting a future end date on a link, merging creator spellings.
- **Local evidence:** `tsc -b`, vitest reports 952, oxlint (no errors); PHP tests run on CI only. Visual and cross-browser parity not verified here.

# CURRENT STATE — 2026-12-14 — the Salla welcome message redesigned, on `feat/salla-welcome-mail-pro`

- **Owner 2026-12-14 17:11 (after reading the mail on his phone):** update the message professionally and creatively, to global practice and the system's nature.
- **Built (SALLA-WELCOME-MAIL-002):** its own view inside the shared layout; benefits, next steps, the scope line (display and analytics only), validity, fallback link. The shared header and footer line («منصة إدارة الحملات المدفوعة») is the approved identity and was left alone; changing it is the Owner's call. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `php -l` only (no vendor here); CI runs `StoreWelcomeMailTest`, `SallaOnboardingTest`, `EmailSystemGuardTest`.
# CURRENT STATE — 2026-12-14 — the welcome mail's button no longer goes through Salla, on `fix/salla-activation-link`

- **Owner 2026-12-14 (Salla review in progress):** opening the activation link from the demo store ended on Salla's «redirect_uri does not match» page; the install webhook reached us (13:52 UTC) and created no workspace, as designed: a workspace is made when the merchant activates.
- **Built (SALLA-ACTIVATE-LINK-001):** the welcome mail carries the install's own claim; `/salla/activate` finishes the onboarding and signs in once. IMPLEMENTED_NOT_VERIFIED.
- **Left:** read it after deploy with a new test store; the mail cannot be read on a partner test address, so the workspace appearing is the evidence. The reviewer's trial password is not on the server (`SALLA_REVIEW_PASSWORD` absent); the app's trial fields say the account is created at install.
- **Local evidence:** `php -l` only (no vendor here); CI runs `SallaOnboardingTest`, `CommerceOAuthAndBoardTest`, `PublicSurfaceInventoryTest`.
# CURRENT STATE — 2026-12-14 — the store's order-source details without text blocks, on `feat/store-sources-no-text`

- **Owner 2026-12-14 15:24:** the «من أين جاءت الطلبات» section still read as text blocks.
- **Built (STORE-SOURCES-NO-TEXT-001):** the section heading, both card subtitles and the three «فرق طريقة القياس» chips are gone; each platform gap is one chip (logo · platform → store orders) with its sentence in the tooltip. Data and exports unchanged. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest analytics 826.
# CURRENT STATE — 2026-12-14 — Salla orders no longer land with a zero value, on `fix/salla-order-amounts`

- **Owner 2026-12-14 (Salla app review):** the demo store's order #306441663 (174.00 SAR) reached analytics as one order, net 0, currency USD. **Cause:** `SallaConnector::fetchOrders` read money only from the list row's `amounts` block, which list rows may lack.
- **Built (SALLA-ORDER-AMOUNTS-001):** a row without a money block is read from the order's details; the row's top-level totals stand in for a missing block. IMPLEMENTED_NOT_VERIFIED.
- **Left for the Owner / portal:** trusted IP in the app's access policy, the trial and plans, the listing features as icons; the Easy Mode selection is in place and the backend already handles `app.store.authorize`.
- **Local evidence:** `php -l` only (no vendor here); CI runs `CommerceStoreSyncTest`.

# CURRENT STATE — 2026-12-14 — the store tab in the website tab's order and shape, notes as chips, on `feat/store-no-text-blocks`

- **Owner 2026-12-14 13:05–13:11:** no text blocks, only creative answers; the store's cards and shape in the same order as the website tab; the sales card with the orders chart stays right under the big and small top cards.
- **Built (STORE-LIKE-WEBSITE-001, STORE-NO-TEXT-BLOCKS-001):** two website-style strips under the four big cards (sales: after discounts, discounts and coupons, customers, visit to purchase; marketing: ad spend, cost per order, new-customer cost, abandoned carts, only with ad spend); then the sales card with the orders chart, the sources and payments, the funnel, the readings and the platform-against-store part; every note paragraph (the platform gap repeated per platform, unattributed orders, period, coverage, assumed UTC, orders with no rate, cancelled) is one short chip with its full sentence in the tooltip and for readers. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest analytics + reports + components.

# CURRENT STATE — 2026-12-14 — the store's cities as ranked bars and its customers as one card, on `feat/store-cities-customers`

- **Owner 2026-12-14 12:24:** approved the three store concepts (summary order, money first, products and customers first) because he needs detailed store data. Read in the code first: concepts 1 and 2 and the product cards, week heat map, basket and coupons were already in #1766; the missing part was the cities and the customers.
- **Built (STORE-CITIES-CUSTOMERS-001):** `CityBars` (top six cities with each one's orders and sales, what the field leaves unstated said) and `CustomersCard` (new against returning, repeat rate, customer value only when the store sent it) replace the two compact donuts in the analytics store tab. Stacked on #1766; PR opens after it merges. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest analytics + reports 1,766.

# CURRENT STATE — 2026-12-14 — the store tab laid out like the report summary, on `feat/store-summary-layout`

- **Owner 2026-12-14 12:03–12:04:** the sources redesign did not please him; he saw a concept and asked to build it «بنفس فكرة وبيئة النظام» (the report summary's own environment).
- **Built (STORE-SUMMARY-LAYOUT-001):** the store hero is the summary's two rows — four large cards with their curve (sales before discounts, orders, MER, average order) and four plain tiles (sales after discounts, discounts and coupons, customers, visit to purchase); the sources and payments parts, the platform against store, the products and the readings follow, and the funnel closes the page like the summary's. Shared by the analytics store tab and the store tab of link and saved reports. No data, export or approved report file changed. IMPLEMENTED_NOT_VERIFIED.
- **Not built yet:** the website tab in the same layout, per-part settings of the store tab in the report, product cards styled as the content cards, financial analysis, AI summaries.
- **Local evidence:** `tsc -b`, vitest analytics + reports 1,765.

# CURRENT STATE — 2026-12-14 — the budget guard counts only what can deliver, once per day, on `fix/1763-budget-guard-exposure`

- **Issue #1763 (Owner 2026-12-14):** the proactive stop asked 19 pauses on Smart Code, some on campaigns from 2023, and a protective first lifetime cap was refused as `above_budget_headroom`.
- **Built (BUDGET-GUARD-002):** only campaigns scheduled to deliver count and are paused; each day is counted once (today inside `committed`, only the days before today as unrecorded); a first cap on an object with a known daily budget is not held for headroom; a `budget_guard` pause is re-read at approval. IMPLEMENTED_NOT_VERIFIED. Draft PR, not merged, nothing resumed, no data changed.
- **Local evidence:** `php -l` only (no vendor here); CI runs `BudgetGuardTest`.

# CURRENT STATE — 2026-12-14 — the store's order-source details told as pictures, on `feat/store-details-visual`

- **Owner 2026-12-14 11:19–11:21:** the store tab's details («الطلبات ومصادرها», «المنصات والمتجر والموقع», coverage) needed a radical, creative, chart-first redesign parallel to the summary; the store and website pages in analytics and reports should read like the report's summary (sparkline cards, donut with line chart, comparison table with bars, content cards, funnel bars).
- **Built (STORE-SOURCES-VISUAL-001):** `StoreSourcesVisual` (a ring of store orders by source; bars of website sessions with the confirmed-per-session rate; the table folded under «عرض الجدول»), the three sources as hero cards with a bar and the platform gaps as cards with the platform mark, the coverage as a four-cell fact strip with the warnings under it, and the «التفاصيل الفنية» fold opened as «من أين جاءت الطلبات». Data, exports and tests unchanged. IMPLEMENTED_NOT_VERIFIED.
- **Not built yet:** the store and website tabs laid out like the report summary (sparkline KPI cards, donut beside a line chart, platform comparison table with bars, product cards with pictures, a funnel of bars), per-part settings in the report, financial analysis, AI summaries.
- **Local evidence:** `tsc -b`, vitest analytics + reports 1,765.

# CURRENT STATE — 2026-12-14 — the store's sales card with the net last, parallel cards, a bar funnel for store orders, on `feat/store-sales-breakdown`

- **Owner 2026-12-14 10:12–10:38:** the full store sales detail like Salla's card (total before discounts, coupons, after discounts, product costs, shipping, tax, payment fees) and the net LAST, never first; cards parallel and not cramped; «تحليلات أعمق» understandable; the creative shapes of the content page adopted.
- **Built (STORE-SALES-BREAKDOWN-001):** `StoreSalesBreakdown` (costs and fees read «—», the store sends neither; the net in a quiet last box), `StoreHeroGrid` (six even cards, no net card) used by the analytics store tab and the store board, «تحليلات أعمق» as named groups in parallel cards, and the «طلبات المتجر» list of a link report drawn as a bar funnel with each stage's source. IMPLEMENTED_NOT_VERIFIED. Approved report file changed on the Owner's word; fingerprint re-recorded.
- **Local evidence:** `tsc -b`, vitest analytics + reports 1,764.

# CURRENT STATE — 2026-12-14 — the store's sales read before discounts, MER beside them, only inside the store classification, on `feat/store-mer-gross`

- **Owner 2026-12-14 09:12–09:20:** clients count total sales without discounts and coupons; MER as a main card of the store classification; **the store is never mixed with the platforms except inside the store classification** (analytics store section and the store tab of a link or saved report): platforms often read 4x while the store reads 2x after analysis, and mixing the two hurts him with new clients.
- **Built (STORE-SALES-LOGIC-001):** `salesBeforeDiscounts` (gross + discounts) and `merOf` (that over all ad spend); the store board draws six even cards (total sales before discounts, net, orders, MER with the new-customer cost, basket, customers); the analytics store tiles lead with total sales and MER. MER is absent, never zero, without ad spend. No platform card, summary, dashboard or website figure was touched. IMPLEMENTED_NOT_VERIFIED. Approved report files changed on the Owner's word; fingerprints re-recorded.
- **Also (STORE-CHAIN-001, Owner 09:33 «ربط الترويج بالمتجر … كم صُرف كم جاك»):** the chain spent → clicks → store orders → sales (cost per order, MER between the links), the platforms' spend and claimed orders, and the gap told as a difference of method; drawn only inside the store classification (analytics and the store tab of link and saved reports), never without ad spend.
- **Not built yet:** per-part settings for the store tab, store-vs-platform gap and CAC beyond the new-customer cost, the financial analysis, AI summaries; the report's spend and the store's sales are taken as one currency (a mismatch is not converted here).
- **Local evidence:** `tsc -b`, vitest analytics + reports 1,760; PHP tests run on CI only.

# CURRENT STATE — 2026-12-14 — the store is its own tab in a link report and a saved report, on `feat/store-tab-reports`

- **Owner 2026-12-14 00:49:** a store classification in the link report and the saved report, not merged with the website (GA4), with the store's own statistics and creative detail.
- **Built (STORE-REPORT-TAB-001):** «المتجر» view after «الموقع» (`ReportViews` `store`, kept for older lists unless saved without it); `StoreReportDetail` (allow-list: status, payment, city, heat map, basket, coupons without codes, composition, categories, carts; money withheld under `hide_revenue`); the tab draws the analytics board over the report block; the website tab no longer draws the store. Print keeps the compact store page. IMPLEMENTED_NOT_VERIFIED. Approved report files changed on the Owner's word; fingerprints re-recorded.
- **Local evidence:** `tsc -b`, vitest reports + analytics + lib 2,205 and the new `storeTab.test.tsx`; PHP tests run on CI only (no vendor here).

# CURRENT STATE — 2026-12-13 — channel names read in the system's voice, on `fix/channel-labels-voice`

- **Owner 2026-12-13 23:36:** the compact channels and devices shape is approved; the wording must be the system's voice, not literal translation.
- **Built (CHANNEL-VOICE-001):** the GA4 channel names in `CHANNEL` and the workbench's own copy: سوشال مدفوع / سوشال مجاني, إعلانات أخرى, من مواقع أخرى, بنرات, تسويق بالعمولة, متعدد القنوات, بدون قناة محددة. Labels only; keys, metrics and data unchanged. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest ga4 + reports + voice guard 1,028.

# CURRENT STATE — 2026-12-13 — channels and devices drawn small: a strip, dense rows, a ring, on `feat/channels-devices-compact`

- **Owner 2026-12-13 23:12:** the channels and devices cards were far too big; wants them creative, professional and compact, in analytics and in reports.
- **Built (SHARES-COMPACT-001):** `CompactShares` (`ShareStrip`: one segmented strip, dense icon·name·figure·share rows, six shown and «+N»; `ShareRing`: a ring with the leading share in the middle and short rows) used by `AcquisitionVisual`, so the website and store tabs in analytics and the website part of link and saved reports draw it. New file beside `ShareTiles`, which stays for its other uses. No fingerprinted report file changed. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest reports + analytics 944.

# CURRENT STATE — 2026-12-13 — the store is its own pill in analytics, drawn whole before any order, on `feat/store-section-analytics`

- **Owner 2026-12-13 22:41–22:43:** the store beside the website in the top bar, every part visible, creative and visual rather than text; the earlier layout was creative but hidden because there is no data.
- **Built (STORE-SECTION-001, STORE-GHOST-001):** «المتجر» is a section pill of its own beside «الموقع»; with no store connected, an empty period, or no orders, the tab keeps the whole layout as outlines (tiles with curves, orders line, circles, funnel, platform-against-store bars, week heat map, best sellers, cities, customers, coupons, carts) with Salla and Zid marks. IMPLEMENTED_NOT_VERIFIED.
- **Not built:** the «المتجر» tab in the link report and the saved report (touches approved report files and the server's view list; its own PR), per-store cards with webhook freshness, a real read on Production.
- **Local evidence:** `tsc -b`, vitest analytics 815. No report or email file touched.

# CURRENT STATE — 2026-12-13 — eligibility read on Production; an enabled ad is live, on `fix/eligibility-ad-status`

- **#1732 merged `900c9ee`, Deploy Production succeeded; read over MCP (1kcoffee, 7 days):** every campaign row carries `deliverable`, blockers and warnings; Snapchat's 1Nov campaign reads «no» (ended and exhausted ad sets, 0.2 left) and the X campaigns with ended ad sets read «no», both correct.
- **Defect found in that read:** TikTok's «Reach» campaign spent $199 in the week yet read `no_active_ad` — TikTok spells an ad that is on `enable`, and only `active` was counted. **Built:** an ad or ad set is off only when its status is a known «off» spelling (`disable`, `paused`, `removed`…). IMPLEMENTED_NOT_VERIFIED; read again after deploy.
- **Local evidence:** `php -l` only; CI runs `DeliveryEligibilityTest` (one new case).

# CURRENT STATE — 2026-12-13 — each MCP connection says how many tools it lists and why not, on `feat/mcp-connection-summary`

- **Owner 2026-12-13 00:25:** the connection page must state each connection's level, its tool count, what it may do and why anything is restricted; development must not wait on the discovery problem.
- **Built (MCP-SUMMARY-001):** `connectionSummary` and a line per connection on «ربط MCP». IMPLEMENTED_NOT_VERIFIED. #1714 (tier raise) is merged; #1713 (LinkedIn, X, ChatGPT Ads write adapters, execution off) is merging.
- **Not built, and why:** campaign duplicate and archive, catalogues, pixel and conversion events, partial rollback of an operation: each needs its own platform adapter, tests and review. No platform execution was enabled.
- **Local evidence:** `php -l` and pint only; CI runs `McpOAuthTest`.

# CURRENT STATE — 2026-12-13 — «Active» is not delivery: one eligibility answer, on `fix/delivery-eligibility`

- **Owner 2026-12-13 12:53:** review and fix budgets, spending limits and schedules for every platform. **Read first:** Meta's sync never stored `spend_cap`, `effective_status` or the campaign's dates, and `ImportExternalCampaigns` kept no campaign `starts_at`/`ends_at` for any platform, so an ended schedule or a used-up cap could not be seen.
- **Built (DELIVERY-ELIGIBILITY-001):** `DeliveryEligibility`, wired into `ProposalRules`, `list_campaigns` and `RebalancePlanner`; Meta sync fields; campaign dates kept; `set_spend_limit` payload tolerant. IMPLEMENTED_NOT_VERIFIED.
- **Not built:** Snapchat / TikTok / Google / X cap fields, the blockers card in the UI, «executed but not delivering» in the read-back. Nothing run on a real platform.
- **Local evidence:** `php -l` only (no vendor here); CI runs `DeliveryEligibilityTest` and the agent suites.

# CURRENT STATE — 2026-12-13 — a budget guard: reserve, committed, unrecorded, proactive pause, on `feat/budget-guard`

- **Owner 2026-12-13 01:45:** finish items 3–8 without a sign-off per stage. Stacked on #1716 and #1717.
- **Built (BUDGET-GUARD-001):** `BudgetGuard` (available = remaining − reserve − committed − not yet recorded, FX through the one engine), raises refused over it, resumes refused into an empty budget, `agents:protect-budgets` (a pause request per active campaign when the budget cannot cover another day), budget approvals serialised per project, `budget_guard` in the spend-caps API, MCP and card. IMPLEMENTED_NOT_VERIFIED.
- **Not built:** redistribution sized to the guard's room (a raise over it is blocked and the plan finishes partly), a guard for credit and performance projects.
- **Local evidence:** `php -l`, pint, `tsc -b`; CI runs `BudgetGuardTest` and the touched suites.

# CURRENT STATE — 2026-12-13 — Meta's campaign spending limit as its own action, on `feat/meta-spend-limit`

- **Owner 2026-12-13 01:45:** run every remaining item of the spend-limit brief without a sign-off per stage; #1715, #1716 and #1713 still waiting on CI.
- **Built (SPEND-LIMIT-META-001):** `set_spend_limit` (Meta campaigns, `spend_cap` sent and read back apart from the lifetime budget); Meta's read-back now also reads `lifetime_budget`. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `php -l` and pint only; CI runs `AgentExtendedActionsTest`.

# CURRENT STATE — 2026-12-13 — spend caps: «no cap» is not «unreadable», TikTok budget kinds are kept apart, on `fix/spend-caps-state`

- **Owner 2026-12-13 01:37:** root-fix of spend limits across platforms. Read in the code and on Production (1K Coffee: every campaign `cap:{by:'ad_sets', left:0}`).
- **Built (SPEND-CAP-STATE-001):** a first lifetime cap on a synced row is no longer `current_budget_unknown`; end-date-only ad sets no longer count as 0 left, and `cap_state` names none / open / time_bound_only / exhausted / unreadable; TikTok daily vs total budget is refused on a mismatch in the proposal rules and in the write service. IMPLEMENTED_NOT_VERIFIED.
- **Not built:** Meta campaign `spend_cap` as its own cap, a safety reserve, a proactive pre-exhaustion pause, one-command redistribution by objective, surfacing `cap_state` in the UI. No platform execution was run.
- **Local evidence:** `php -l` and pint only; CI runs the three touched test files.

# CURRENT STATE — 2026-12-13 — a saved report opens as a page, on `feat/saved-report-default-page`

- **Owner 2026-12-13 09:59:** the saved report's viewer opened on slides and readers did not notice they were pages; the default is now the page. #1724 (logo platforms, report-driven objectives) is merged.
- **Built (REPORT-SAVED-DEFAULT-PAGE-001):** first mode `scroll`; «شرائح» still one press away; print / PDF untouched. IMPLEMENTED_NOT_VERIFIED. Approved file changed on the Owner's word; fingerprint re-recorded.
- **Local evidence:** vitest reports 940.

# CURRENT STATE — 2026-12-13 — a historical backfill that reads an account's older history on its own queue, on `feat/history-funding-floor`

- **Owner 2026-12-13 09:25:** why does حلويات برديسي show nothing before Oct 2026, and build a Historical Data Backfill for all projects and platforms, Bardisi first as the live test. **Read first:** stored data begins 2026-10-11 (the first sync read 30 days); the Meta account holds nine campaigns with earlier spend that were discovered but never fetched.
- **Built (HISTORY-BACKFILL-001, HISTORY-FLOOR-001):** `history:backfill` (dry run by default) plans windows newest first over what is older than the first stored day, `HistoricalBackfillJob` reads one window at a time on the new `backfill` queue through the ordinary sync, `unavailable` is never counted as zero, and a per-project floor keeps open budgets counting from where they always counted. Manual workflow `production-history-backfill.yml`. IMPLEMENTED_NOT_VERIFIED.
- **Not done:** no run on any account; the Bardisi comparison with Meta, Snapchat and TikTok; internal gap detection, the coverage read over API/MCP, the UI card and the period comparison views; platform limits other than Meta's are unverified.
- **Local evidence:** `php -l` only (no vendor here); CI runs `HistoricalBackfillTest` and `SyncQueueIsolationTest`. No report or email file is touched.
# CURRENT STATE — 2026-12-13 — «تحليل الإعلان»: platform logos and objectives that follow the report, on `feat/ad-analysis-icons-objectives`

- **Owner 2026-12-13 09:43:** the filters read as text; wants the platforms as logos like the live report and the objective filter limited to the report's objectives (a sales report: awareness, traffic, sales). #1720 and #1722 (fatigue floor and no double counting) are merged.
- **Built (AD-ANALYSIS-ICONS-FUNNEL-001):** logo platform chips; objectives offered only where ads exist and inside the main objective's funnel; «الكل» unchanged. IMPLEMENTED_NOT_VERIFIED. Approved report file changed on the Owner's word; fingerprint re-recorded.
- **Local evidence:** vitest 2,434 (lib, reports, content, components), `tsc -b`, oxlint.

# CURRENT STATE — 2026-12-13 — fatigue is not judged on a handful of orders and counts each fact once, on `fix/fatigue-orders-floor`

- **Owner 2026-12-13 09:33 («نعم»):** apply the two fixes found in the ad-fatigue review. #1720 (the section's pressed filters and clearer alerts) is merged `496ed83e`; its deploy was running.
- **Built (FATIGUE-ORDERS-FLOOR-001, FATIGUE-NO-DOUBLE-COUNT-001):** conversion signals need 10+ orders in both periods; CTR/CPC and conversion rate/CPA are scored once per cluster. IMPLEMENTED_NOT_VERIFIED. Changes verdicts on live links (fewer false «fatigued»).
- **Local evidence:** `php -l` only; CI runs `CreativeAnalysisTest`, `CreativePulseApiTest`, `CreativeInsightsTest`.

# CURRENT STATE — 2026-12-13 — «تحليل الإعلان» in a report: the report's own period, pressed filters, clearer fatigue alerts, on `feat/ad-analysis-click-filters`

- **Owner 2026-12-13 09:19:** the section's date must follow the report's date and details only, its filters must follow the system policy (press, never a list), nothing lost; and the «تنبيهات إجهاد الإعلان» block looked faulty.
- **Built (AD-ANALYSIS-CLICK-FILTERS-001):** no date fields (the period is stated), platform / objective / sort as pressed buttons, alerts show «N من M», platform and spend, and improved signals apart from worse ones. IMPLEMENTED_NOT_VERIFIED. An approved report file changed on the Owner's word; its fingerprint is re-recorded.
- **Found, not changed:** `CreativeFatigue` counts correlated signals twice and judges on few orders; the alert list is capped at the server's limit. Both change what clients read, so they wait for the Owner.
- **Local evidence:** vitest 2,099 (lib, reports, content), `tsc -b`; backend guard fingerprint recomputed by script (no PHP here), CI runs it.

# CURRENT STATE — 2026-12-13 — a connection's tier can be raised on the same connection, on `feat/mcp-connection-tier`

- **Owner 2026-12-13 00:13:** ChatGPT shows 23 tools after the deploy (scope `mcp`, «Allow all actions»). #1712 and the pending deploy of `83d4d6c3` are now live; the first deploy attempt hit an SSH dial timeout twice and the runner queue was full of CI runs of already merged PRs (cancelled, mine).
- **Cause read in the code:** a connection keeps the tier it was granted with; `tools/list` is built from it, so a read-only or propose-only grant never lists the decide, rules and execution tools. ChatGPT's toggle is on its side only.
- **Built (MCP-TIER-001):** `PUT /me/mcp-tokens/{id}/access` and a per-connection button on «ربط MCP». IMPLEMENTED_NOT_VERIFIED.
- **Not done:** reading the tier of ChatGPT's real connection; the person pressing «تحكم كامل», refreshing the connector in ChatGPT and a real execution.
- **Local evidence:** `php -l`, pint only; CI runs `McpOAuthTest`.

# CURRENT STATE — 2026-12-12 — the final acceptance gate and its three separate numbers, on `feat/mcp-acceptance-gate`

- **Owner 2026-12-12 23:32:** a final acceptance gate for full management from ChatGPT and Claude (nine statuses, 12 coverage columns, zero overruns, both clients verified separately). Deploys of #1708, #1709 and #1711 are live (`e8d9fcf8` and later).
- **Built (MCP-ACCEPTANCE-001):** `docs/AI_FINAL_ACCEPTANCE_GATE.md`; `get_tool_catalog` → `page_actions.register[].status` and `page_actions.summary` with `code_coverage_pct`, `operational_coverage_pct` and `verified_end_to_end_pct`, kept apart. The last two read 0: no recorded execution or end-to-end test exists. IMPLEMENTED_NOT_VERIFIED.
- **Gate result today:** NOT MET. Neither client has listed the new tools (ChatGPT still 23); X, LinkedIn and ChatGPT Ads have no write adapter; campaign duplicate/archive, catalogues and pixel events are not built; no test account was named for spend-bearing operations.
- **Local evidence:** `php -l` and pint only; CI runs `McpToolCatalogTest`.

# CURRENT STATE — 2026-12-12 — a connection says how many tools it lists, on `fix/mcp-tools-list`

- **Owner 2026-12-12 23:21:** Deploy Production succeeded but ChatGPT still lists 23 tools; find the real cause. **Read in the code:** `tools/list` returns the whole list unpaginated; `listChanged` is false and the server version was a fixed `1.0.0`; an OAuth grant stays read only unless the owner chose full access at consent (new grants), so a connector made read only lists only the read tier; clients keep the list from when the connector was added. The same session's own connector also stayed at 64 tools after a refresh while main carried the new tools.
- **Built (MCP-DISCOVERY-001):** `initialize` answers `serverInfo.version` = `1.0.0+<8 hex of the offered list>` and a first line in the instructions with the number of tools this connection lists and how to refresh; no permission, tier or token changed. IMPLEMENTED_NOT_VERIFIED.
- **Not done, and why:** the new tools have not been seen in ChatGPT or Claude and none was executed from a conversation; the cause for ChatGPT's 23 is not established (cached list or a read-only grant). It needs the connector re-added with full access and `get_tool_catalog` read from inside it.
- **Local evidence:** `php -l` and pint only; CI runs `McpServerTest`.

# CURRENT STATE — 2026-12-12 — a coverage register per feature area, on `feat/mcp-coverage-register`

- **Owner 2026-12-12 21:59:** complete everything (brief §12). #1708 (operations) is merged; its deploy was still pending.
- **Built (MCP-REGISTER-001):** `get_tool_catalog` → `page_actions.register`: a line per feature area counted from the routes (actions, MCP none / partial / full, remaining limits by reason). ChatGPT, Claude, executed and verified read untested / not_recorded / false: nothing is claimed that no test recorded. IMPLEMENTED_NOT_VERIFIED.
- **Not done:** a recorded test per client and per feature; X, LinkedIn and ChatGPT Ads write adapters; campaign duplicate/archive, catalogues, pixel and conversion events.
- **Local evidence:** `php -l` and pint only; CI runs `McpToolCatalogTest`.

# CURRENT STATE — 2026-12-12 — several page actions run as one operation, on `feat/mcp-operations`

- **Owner 2026-12-12 21:44:** keep going (brief §3, the unified execution engine). #1706 (tool catalogue) and #1707 (coverage register) are merged.
- **Built (MCP-OPERATIONS-002):** `run_operation` (1–10 page actions: one preview of every change, one operation token, run in order as the person, stop at the first failure, never twice) and `get_operation` (read the result by execution id). Extends `ActionMcpTools`; no new service, no route changed. IMPLEMENTED_NOT_VERIFIED.
- **Not done:** rollback of a partly run operation (each step's own undo stays on its page or `restore_change`); read-back per step beyond what each route does; ChatGPT and Claude have not run it.
- **Local evidence:** `php -l` and pint only; CI runs `McpFullControlTest`.

# CURRENT STATE — 2026-12-12 — the coverage of the page actions is counted from the routes, on `feat/ai-coverage-register`

- **Owner 2026-12-12 21:40:** continue every permission and feature to 100% (brief section 12: a coverage register per feature and platform).
- **Built (MCP-COVERAGE-001):** `ActionMcpTools::refusal()` names why a route is not offered through `run_action` (delete, an area never offered, secrets / sign-in / money / files, report-share-mail-connect changes that have their own tool), and `coverage()` counts every signed-in API action, offered or refused, by area and by reason from the route table; `get_tool_catalog` returns it as `page_actions`. The count cannot drift from the code. IMPLEMENTED_NOT_VERIFIED.
- **What this does and does not say:** «offered» means the conversation can run that page action as the person, with their permissions, previewed and confirmed. It is not a test that each one works: ChatGPT and Claude have not been tested per action, and no action has a recorded real execution except what earlier rows record.
- **Not done:** per-feature rows for ChatGPT / Claude / real execution; the unified operation engine; per-platform write adapters beyond the existing ones; a page on the MCP connection screen.
- **Local evidence:** `php -l` and pint only; CI runs `McpToolCatalogTest`.

# CURRENT STATE — 2026-12-12 — a connection can say why it sees only N tools, on `feat/mcp-tool-catalog`

- **Owner 2026-12-12 21:30:** ChatGPT still lists 23 tools after new ones were deployed (brief «FULL PLATFORM CONTROL & AI EXECUTION», section 7). #1700 and #1702 (report read and composition, Google Ads search read and keyword change) are merged; their deploy had not finished when this was written.
- **Read in the code:** `tools/list` is built per token. A token made read only never lists the write tools; one without the decide or rules opt-in never lists those; a person without a page's permission never lists its tool; `listChanged` is false and a client keeps the list from when the connector was added. So a count that does not move after a deploy is the token's tier or the client's cached list, not a missing deploy. Which of the two ChatGPT's connection is has NOT been read from ChatGPT.
- **Built (MCP-CATALOG-001):** `get_tool_catalog` — the token's tier, the tools offered, the tools not offered with the reason, a version id of the list; listed for every token. IMPLEMENTED_NOT_VERIFIED.
- **Not done:** reading it from inside ChatGPT and from a fresh Claude connector; a page on the MCP connection screen that shows the same answer; the other items of the brief (unified execution engine, per-platform capability matrices, full coverage register).
- **Local evidence:** `php -l` and pint only; CI runs `McpToolCatalogTest`.

# CURRENT STATE — 2026-12-12 — Google Ads keywords and negatives can be changed from the conversation, on `feat/mcp-google-ads-keywords`

- **Built (MCP-GOOGLE-KEYWORDS-001), stacked on MCP-GOOGLE-SEARCH-001 in the same PR:** `change_google_keywords` (add keyword, pause/resume, bid, campaign or ad-group negative) over `POST projects/{id}/google-ads/keywords` (`campaigns.update`): previewed, sent once with the preview's token, only for a token made to decide, held back while execution is off for Google, a new keyword created PAUSED, bids only on manual CPC and at most +50% a step, nothing removed, every change read back from Google (`executed` / `mismatch`). IMPLEMENTED_NOT_VERIFIED; no real Google write has been run, none will be without the Owner naming the change.
- **Local evidence:** `php -l` only; CI runs `McpGoogleKeywordsTest` and `McpGoogleSearchTest`.

# CURRENT STATE — 2026-12-12 — Google Ads keywords, search terms and spend concentration are readable from the conversation, on `feat/mcp-google-ads-keywords`

- **Owner 2026-12-12 20:38:** the full AI control brief; this is its Google Ads read batch (section 05). #1700 (report read and automatic composition) is merged and deployed; the automatic composition is applied on the Fahd law firm link (26 sections hidden, link, data and sync unchanged).
- **Built (MCP-GOOGLE-SEARCH-001):** `get_google_search` (keywords, search terms, negatives, bidding, concentration) over `GET projects/{id}/google-ads/search` (`campaigns.view`), the project's own bound account only, a closed set of read views in `GoogleAdsConnector::readSearch`, no free-form query; a thin read says why and offers no negative candidates. Additive. IMPLEMENTED_NOT_VERIFIED.
- **Not built:** adding, pausing, changing bids or negatives (needs previews, read-back and approval, next batch); the rest of the brief (execution engine, tool catalogue tools, ad-set and ad creation) is not started.
- **Local evidence:** `php -l` only (no PHP 8.4 / vendor); CI runs `McpGoogleSearchTest`.

# CURRENT STATE — 2026-12-12 — a report is read from its link and composed automatically from the conversation, on `feat/mcp-report-read-compose`

- **Owner 2026-12-12 19:23:** full control of reports and Google Ads from ChatGPT and Claude; first applied to the Fahd law firm link.
- **Built (MCP-REPORT-READ-001, batch 1):** `read_report_link` (a link's address read as its client sees it, no view counted, this workspace's links only, `empty_parts`, the composer's proposal) and `change_report` actions `auto_compose`, `auto_compose_revert`, `report_sections` through the page's own routes (preview, then the preview's token). Additive: no report view, email, link or figure file changed. IMPLEMENTED_NOT_VERIFIED.
- **Not built, and why:** Google Ads keywords, search terms, negatives, match types and bids — no such code exists, it needs its own routes, read-back and review (next batch).
- **Local evidence:** `php -l` only (no PHP 8.4 / vendor here); CI runs `McpReportsTest`.

# CURRENT STATE — 2026-12-12 — external tools, first stage (view only), on `feat/mcp-client`

- **#1692 merged** (approved-surfaces guard).
- **Built:** MCP-CLIENT-001 — «الأدوات الخارجية» under التكاملات in both portals; reads `tools/list`, runs nothing.
- **Not verified:** a real external server, a signed-in browser. Next stage (running a tool) waits for an approval design.

# CURRENT STATE — 2026-12-12 — a guard over the approved email and report files, on `chore/approved-surfaces-guard`

- **#1691 merged** (before its browser checks finished).
- **Built:** `ApprovedSurfacesGuardTest` fingerprints 79 approved files (mail and report views, mail classes, client report components); a change or removal fails CI, new files pass. No product code changed.
- **Not covered:** figures and visual parity are not proven by a fingerprint; services that compute report numbers are covered by their own tests only.

# CURRENT STATE — 2026-12-12 — additive only; approved report wording restored, on `fix/restore-approved-report-wording`

- **Owner 2026-12-12:** develop and add, never change approved email or reports (CLAUDE.md, «Additive only»).
- **Restored:** the three phrases #1685 reworded (shared report creative alerts title, creative pulse title, creative detail empty line).
- **Not merged:** #1690 and the backend wording batch touched reports and email; #1690 stays a draft, the backend edits were discarded.
- **Left as is, older than the rule:** #1667/#1670 turned selects (also report filters) into pressed choices at the Owner's request.

# CURRENT STATE — 2026-12-12 — one header on the category pages, on `feat/page-headers-voice`

- **#1686–#1688 merged.** #1688 keeps the analytics first screen (no section bar above the board).
- **Built:** quotes, invoices, payments, creative groups, and the no-project states of campaigns and project integrations now use `PageIntro` (NAV-SECTIONS-001 follow-up; the header ratchet lost four lines).
- **Queue:** the Lander had waited since 2026-12-04 on the already-merged #1503; resumed, it lands this branch.

# CURRENT STATE — 2026-12-12 — main categories in the rail, one voice standard, on `feat/rail-ten-sections`

- **Owner 2026-12-12:** main categories in the side menu with their pages inside the page; one Saudi white professional voice, written permanently in `CLAUDE.md`.
- **Built:** NAV-SECTIONS-001 (agency rail; advertiser rail unchanged) and VOICE-STANDARD-002. IMPLEMENTED_NOT_VERIFIED. Local: vitest layouts + lib 567; backend guards run on CI.
- **Then, on `fix/rail-guard-test`:** #1685 deployed (`d2438a9`); it left one old rail guard red on `main`, fixed here with the advertiser rail on the same shape.
- **Left:** a page-by-page header and wording review.
# CURRENT STATE — 2026-12-11 — attention badges on the phone, on `feat/phone-more-badges`

- **#1672 and #1674 merged and deployed (`915bb34`, Deploy Production succeeded):** the advertiser shell's palette and badges, and the MCP tools `get_integrations` / `sync_integration` (MCP-INTEGRATIONS-001, `McpIntegrationsTest` green in CI). Read on Production 14:10 Riyadh in the Owner's browser: the agency palette and rail dot work; «مزامنة الكل» is absent because NASEL reads «0 تحتاج إجراء»; `/app` redirects to `/agency` for this login, so the advertiser shell is read from tests only.
- **Built:** the phone bar draws the alerts and late-tasks counts on its More tiles, a dot on «More» and on a tab. IMPLEMENTED_NOT_VERIFIED. Local: vitest layouts + styles 138, `tsc -b`.
# CURRENT STATE — 2026-12-11 — the advertiser portal gets the jump-and-act box and the attention badges, on `feat/app-shell-palette`

- **Built (OPS-READY-AGENTS-002, 2026-12-11):** three more ready agents (budget nearly used up, budget used up, spend with no result by the campaign's own objective), each a filled-in rule in «توصية» mode, hidden where the server's catalogue lacks the metric. IMPLEMENTED_NOT_VERIFIED. Local: vitest automation 13, `tsc -b`. #1683 (NAV-PALETTE-RECENT-001) merged `97023e0`, Deploy Production succeeded on a re-run after an SSH dial timeout.
- **Built (NAV-PALETTE-RECENT-001, 2026-12-11):** the jump-and-act box shows the last five things this person jumped to while it is empty (kept in this browser, ids only, drawn from what the box offers now) and the agency palette gains four actions (review pending approvals, add a budget, plan a campaign budget, create a report). IMPLEMENTED_NOT_VERIFIED. Local: vitest layouts + shell 117, `tsc -b`. #1682 (MCP-TRACKING-001) merged `17faadb`, Deploy Production succeeded.
- **Built (MCP-TRACKING-001, 2026-12-11):** the conversation can read smart links and tracking. `TrackingMcpTools`: `get_tracking` (smart links with follows and the 30-day curve, one link's history, a project's tracking summary and health), read only, through the pages' own routes, so the tools section, the plan's modules and the member's reach answer as on the page; a WhatsApp number is never returned. IMPLEMENTED_NOT_VERIFIED: backend tests run on CI only; not read on Production. #1681 (MCP-AGENCY-001) merged `272cd31`, Deploy Production succeeded.
- **Built (MCP-AGENCY-001, 2026-12-11):** the conversation can read the agency's own picture and the content studio. `AgencyMcpTools`: `get_agency` (dashboard, overview for a period) and `get_content` (layout families, a project's brand kit, one session), read only, through the pages' own routes, so `clients.view` / `content.view`, the portal gate and the member's reach answer as on the page. Nothing is written or computed. IMPLEMENTED_NOT_VERIFIED: backend tests run on CI only; not read on Production.
- **Built (MCP-FINANCE-001, 2026-12-11):** the conversation can read the agency's own money. `FinanceMcpTools`: `get_finance` (finance centre overview, payments, receivables, quotes, invoices by status), read only, through the finance pages' own routes, so `billing.view`, the agency portal gate and the member's reach of clients answer as on the page; bank, tax and contact fields are removed. No figure is computed and nothing is written; issuing, sending, correcting and taking payments stay on the page. IMPLEMENTED_NOT_VERIFIED: backend tests run on CI only; not read on Production.
- **Built (MCP-OPERATIONS-001, 2026-12-11):** the conversation can read the lead pipeline and the weekly delivery. `OperationsMcpTools`: `get_leads` (leads with received/unique counts, the follow-up manager screen, the executive view, one lead, opportunities) and `get_delivery` (weekly overview, packs, one pack), read only, through the CRM and delivery pages' own routes, so permission, portal gate and the member's reach answer as on the page; phone, email and WhatsApp are removed from every answer. Moving or assigning a lead and approving or sending a pack stay on the page. Billing/finance MCP coverage is a separate PR. IMPLEMENTED_NOT_VERIFIED: backend tests run on CI only; not read on Production.
- **Built (MCP-FOLLOWUP-001, 2026-12-11):** the conversation can say what needs the person today. `FollowupMcpTools`: `get_followup` (the morning brief, the follow-up tasks with counts, one task with its history) and `change_followup` (snooze or close one task, previewed then sent once with the preview's token, only for a token made to decide), through the follow-up page's own routes. Reassigning and rerouting stay on the page. Influencer MCP tools were NOT built: the influencers service is withdrawn (INFL-OFF-001), so they would answer nothing on Production. IMPLEMENTED_NOT_VERIFIED: backend tests run on CI only; not read on Production.
- **#1671 merged `f7288d1`, Deploy Production succeeded; read 11:08 Riyadh in the Owner's browser (agency portal):** Ctrl+K opens the box and finds «حاسبة الميزانية» / «الميزانيات»; the alerts entry reads 21; ticking one waiting request draws the bulk bar (nothing decided).
- **Built:** the same palette and the alerts / late-tasks badges in the `/app` shell (its «Search…» button was a drawing that did nothing). IMPLEMENTED_NOT_VERIFIED. Local: vitest layouts + shell 116, `tsc -b`.
- **Not read:** «مزامنة الكل» did not appear on /agency/integrations (it shows only with a source that needs a sync); the late-tasks badge.
# CURRENT STATE — 2026-12-11 — a jump-and-act box, rail attention badges, bulk approvals, sync-all, on `feat/command-palette-rail-attention`

- **Owner 2026-12-11:** the recent work was only selects; develop the side menu, agents and integrations for real. Read on Production first: the rail had no way to search and said nothing about what waits (20 flat links); 27 requests waited on /agency/automation with one decision per card; no sync-all.
- **Built:** NAV-PALETTE-001, NAV-ATTENTION-001, APPROVALS-BULK-001, INTEG-SYNC-ALL-001. All IMPLEMENTED_NOT_VERIFIED (frontend only; each uses the product's existing endpoints, so no migration and no new route).
- **Local evidence:** vitest shell + layouts + agents + projects green, `tsc -b`.
- **Next, if kept:** the advertiser shell's palette, badges on the phone More sheet, and MCP integration tools (need CI; a backend change with the generated capability doc).
# CURRENT STATE — 2026-12-11 — the shared selects are pressed choices; instructions allow continuous delivery, on `feat/no-select-and-phone-batch`

- **Owner 2026-12-10 23:19:** execute the whole remaining scope without stopping after each batch; one consolidated PR; GitHub protected merge when the Lander is unreachable, never a bypass. Written into `CLAUDE.md`, the guard, the contract and `CHANGE_MANAGEMENT.md`.
- **Built:** NO-SELECT-SHARED-001 — `Select`, `FilterSelect`, `ProjectSwitcher`, rows per page, dial code, compare type and the calendars' month/year. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest `src` all green after 16 tests moved to `chooseOption`; `tsc -b`; the e2e specs use `choose` and run in CI only.
- **Left:** about 90 native selects on admin, settings and other pages; phone stacking of other tables; backend items that need CI (PHP/Postgres), X, LinkedIn and ChatGPT Ads write adapters (credentials), the reversible live test (an account the Owner names).
# CURRENT STATE — 2026-12-10 — the rules page read on a phone on Production, on `docs/automation-phone-verified`

- **#1665 merged `f7a1303`, Deploy Production succeeded; read 23:18 Riyadh at 390px in the Owner's browser: rules rows are blocks with labelled cells, no sideways scroll, page 400px. AUTOMATION-PHONE-001 VERIFIED.**
# CURRENT STATE — 2026-12-10 — the rules page reads on a phone, on `fix/automation-mobile`

- **Owner 23:05 («لا يوجد توافق للجوال»):** read at 390px on /agency/automation — the rules table scrolled sideways inside an 860px box and the ready-agents strip ran 1,480px.
- **Built:** AUTOMATION-PHONE-001 — the rules and history tables stack one block per row below 768px (`.stack-rows`), the agents strip stacks. IMPLEMENTED_NOT_VERIFIED until read at phone width on Production.
# CURRENT STATE — 2026-12-10 — the dashboard, budgets and automation selects read gone on Production, on `docs/no-select-pages-verified`

- **#1663 merged `96e1d03`, Deploy Production succeeded; read 23:05 Riyadh in the Owner's browser: 0 selects on /agency/dashboard, /agency/budgets and /agency/automation; their choices are pills and chips. NO-SELECT-AGENCY-PAGES-001 VERIFIED.**
- **Left:** selects in the shared `Select`, `FilterBar`, `ProjectSwitcher`, date and phone fields and the admin pages.
# CURRENT STATE — 2026-12-10 — three more selects are choices you press, on `fix/remaining-selects-chips`

- **Found on Production (Owner's browser, 22:52):** a select on /agency/dashboard (client picker), /agency/budgets (month) and /agency/automation (filter). **Built:** NO-SELECT-AGENCY-PAGES-001 — the first two open the page's one menu, the third is three chips. IMPLEMENTED_NOT_VERIFIED.
- **Left:** selects in the shared `Select`, `FilterBar`, `ProjectSwitcher`, date and phone fields and the admin pages — separate batches.
# CURRENT STATE — 2026-12-10 — the integrations sort chips read on Production, on `docs/integ-sort-chips-verified`

- **#1661 merged `4990e77`, Deploy Production succeeded; read 22:51 Riyadh in the Owner's browser: four chips, no select, pressing «الاسم» reorders the rows. INTEG-SORT-CHIPS-001 VERIFIED.**
- **Left:** the other selects (shared `Select`, `FilterBar`, `ProjectSwitcher`, admin pages) — a cross-product design batch; backend work needs PHP and Postgres; X, LinkedIn and ChatGPT Ads write adapters and the live test need the Owner's credentials and an account.
# CURRENT STATE — 2026-12-10 — the integrations sort is chips, not a select, on `fix/integrations-sort-chips`

- **Found on Production (Owner's browser, 22:43):** /agency/integrations drew a native select for the sort, against the Owner's rule of no dropdown. At 390px the page had no sideways overflow.
- **Built:** INTEG-SORT-CHIPS-001 — four chips over the same sort. IMPLEMENTED_NOT_VERIFIED.
- **Left:** other selects remain in the shared `Select`, `FilterBar`, `ProjectSwitcher` and the admin pages; replacing them is a cross-product design change and its own batch.
# CURRENT STATE — 2026-12-10 — what the audit still needs from outside, on `docs/audit-remaining-gaps`

- **#1654, #1655, #1656, #1657, #1658 merged and deployed; the mandate card is VERIFIED on Production.**
- **Not built, by decision:** a separate emergency stop (the mandate's «سحب التفويض الآن» already halts every automatic change and the continuous cycle; a second switch would duplicate it). Written in `docs/AI_EXECUTION_AUDIT_2026-12-09.md` §7.
- **Blocked outside the code:** write adapters for X, LinkedIn and ChatGPT Ads (official write APIs, write-scope credentials, a reversible test) and the live test of any platform (an account the Owner names). Nothing is LIVE_VERIFIED.
# CURRENT STATE — 2026-12-10 — the project's budget moves are readable on the Approvals page, on `feat/rebalance-ui-018`

- **#1657 merged (ledger: MANDATE-UI-016 VERIFIED, SPEND-CAPS-UI-017 PARTIAL).**
- **Built:** REBALANCE-UI-018 — a read-only `rebalance-plans` answer and a card drawn only when a plan exists. IMPLEMENTED_NOT_VERIFIED. Starting a plan from the page is not built, on purpose: a start moves real budgets and stays a conversation step with the plan's fingerprint.
- **Local evidence:** vitest agents 113 (2 new), `tsc -b`; `RebalancePlansReadTest` is `php -l` only here (no vendor), CI runs it.
- **Next, in order:** emergency stop, write adapters for X, LinkedIn, ChatGPT Ads, Snapchat's reversible live test (an account the Owner names).
# CURRENT STATE — 2026-12-10 — mandate and spend-cap cards read on Production, on `docs/mandate-caps-ui-verified`

- **#1654 `5371144b7`, #1655 `8b7c519`, #1656 `22ae875` merged; Deploy Production succeeded on `22ae875`.** Read 22:22 Riyadh in the Owner's browser on /agency/agents/approvals: both cards render under «التنفيذ التلقائي», platform states honest (four execute, X / LinkedIn / ChatGPT Ads no write link), no select, no sideways scroll. MANDATE-UI-016 VERIFIED; SPEND-CAPS-UI-017 PARTIAL (set and lift not exercised: they change real limits).
- **Next, in order:** rebalance plan UI, emergency stop, write adapters for X, LinkedIn, ChatGPT Ads, Snapchat's reversible live test (an account the Owner names).
# CURRENT STATE — 2026-12-10 — the owner's spend caps are drawn on the Approvals page, on `feat/spend-caps-ui-017`

- **#1654 merged `5371144b7` (MANDATE-UI-016); Deploy Production run 48621614183 was still running when this was written.**
- **Built:** SPEND-CAPS-UI-017 — `SpendCapsCard`: caps with use now, set at project or platform scope, lift, over SPEND-CAPS-013's routes. IMPLEMENTED_NOT_VERIFIED.
- **Not built:** account and campaign cap setting, plan UI, emergency stop, adapters for X, LinkedIn and ChatGPT Ads, the reversible live test.
- **Local evidence:** vitest agents 52 (4 new), `tsc -b`; backend untouched.
# CURRENT STATE — 2026-12-10 — the owner's standing mandate is drawn on the Approvals page, on `feat/mandate-ui-016`

- **Owner 2026-12-10:** carry out the audit's remaining gaps (#1634) without a sign-off per batch.
- **Built:** MANDATE-UI-016 — `MandateCard`: platforms that run today, the active mandate with use and expiry, grant and revoke by chips, over the existing routes. IMPLEMENTED_NOT_VERIFIED.
- **Not built:** spend-cap and plan UI, emergency stop, adapters for X, LinkedIn and ChatGPT Ads, the reversible live test.
- **Local evidence:** vitest agents 48 (6 new), `tsc -b`; backend untouched.
# CURRENT STATE — 2026-12-10 — a published link can hide its campaign table, on `feat/link-edit-campaign-breakdown`

- **Owner 2026-12-10 12:00 Riyadh (the الروائح الراقية live link):** remove «الحملات (3)» from the report; the edit dialog and the sections dialog had no switch for it. Read in his browser: the table is in the platforms view, «الجداول التفصيلية» is already off, and the link's own `campaign_breakdown` setting (creation path only) is what fills it.
- **Built:** LINK-EDIT-CAMPAIGN-BREAKDOWN-001 — a switch in «تعديل الرابط», saved through the link's update route. IMPLEMENTED_NOT_VERIFIED.
- **Not done:** the link itself is unchanged; after deploy the Owner switches it off and reads the link. The report-level sections dialog is not changed.
- **Local evidence:** vitest 10 in `ShareEditDialog.test.tsx`, `tsc -b`; `php -l` only (no vendor here), CI runs the new `ReportShareTest` case.
# CURRENT STATE — 2026-12-10 — a live link can be told to follow its ad accounts from the conversation, on `feat/mcp-link-follow-accounts`

- **Owner 2026-12-10 10:38 Riyadh (the نادي الاتفاق link):** the report showed nothing for the campaigns launched on 9 Dec although the platforms' figures were synced (12 Dec match campaigns on Snapchat, X and Meta).
- **Built:** MCP-LINK-FOLLOW-ACCOUNTS-001 — `follow_accounts` on `change_report` `update_link`. IMPLEMENTED_NOT_VERIFIED.
- **Not done:** the link itself is unchanged; after deploy, preview and approve it on the Owner's link and read a 9 Dec campaign in it.
- **Local evidence:** `php -l` only; CI runs the new `McpReportsTest` case.
# CURRENT STATE — 2026-12-10 — a store reconnect reads the store at once, on `fix/store-sync-after-relink`

- **Owner 09:37 Riyadh («تم»):** Zid reconnected from the razzahavenu card at 06:36 UTC; the connection read `connected` and the tile «متصل», nothing was read until the hourly sweep, and both cards kept «أعِد الربط» beside «زامن».
- **Built:** STORE-RELINK-SYNC-001 — a new consent queues a read of the stores the connection already feeds (from a day before the last good read); a card whose refusal was answered by a reconnect says «أُعيد الربط. اضغط «زامن»». IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `ProjectLinkStoresAndGa4Test` 4 new cases (2 fail on main), `StoresPanel.test.tsx` 1 (fails on main); store suites; vitest commerce + integrations 233; `tsc -b`; pint.
- **Still the Owner's:** whether to detach the two Zid test stores from razzahavenu; the uninstall subscription in Zid's Partner Dashboard.
- **#1649 merged `25694848d` (06:54 UTC, CI still running; logged in `CHANGE_MANAGEMENT.md` §5) and deployed (run 48491216962).** All checks then green. Next: a store reconnect on Production shows a `queued` run on its card.
# CURRENT STATE — 2026-12-10 — a refused store refresh reads as «أعِد الربط» and counts in «تحتاج إجراء», on `fix/store-relink-wording`

- **#1643 merged `b6f13ec8` and deployed (run 48423766063).** Diagnostics run 48479873578 (read only): the 23:20 UTC sweep refreshed once, Zid refused (400), the connection went to `error`, nothing asked Zid since.
- **Owner's browser 08:31 Riyadh (razzahavenu, «المنصات»):** tile «يحتاج إعادة الربط», both cards «إعادة الربط», no raw text; the card line was the generic «رفضت المنصة الطلب…» and «تحتاج إجراء» read 0.
- **Built:** STORE-RELINK-WORDING-001. IMPLEMENTED_NOT_VERIFIED. Local: two new vitest cases fail on main; vitest 370; `tsc -b`.
- **#1647 merged `dc20d15c` and deployed (run 48481609967). Owner's browser 08:46 Riyadh:** both cards «توقّفت المنصة عن قبول هذا التفويض. أعِد الربط…», «تحتاج إجراء» 2. STORE-AUTH-REVOKED-001 and STORE-RELINK-WORDING-001 VERIFIED; ZID-APP-EVENTS-001 waits for a real uninstall event.
# CURRENT STATE — 2026-12-10 — the optimisation engine: mandate, rebalance, spend caps, one command, a continuous cycle, on `feat/continuous-015`

- **Owner 2026-12-09 19:36 → 23:12:** carry out every gap of the audit (#1634) without a sign-off per batch; no merge before the required checks pass; no real client budget changed for a test.
- **Merged and deployed:** #1635 MANDATE-MCP-010, #1636 REBALANCE-011, #1637 READBACK-META-012 and REBALANCE-RECOVERY-012, #1638 SPEND-CAPS-013 (caps on project, platform, account and campaign; raises only), #1644 OPTIMIZE-014 (`plan_optimization` and `run_optimization`: the rebalance plan, every enabled rule and the active caps in one command). IMPLEMENTED_NOT_VERIFIED.
- **This PR:** CONTINUOUS-015 — a mandate that covers daily budgets may keep the project balanced on its own (`agents:optimize-continuously`, every N days, never while a plan is live). IMPLEMENTED_NOT_VERIFIED.
- **Not built, in order:** raises sized to the cap's room; lifetime, ad-set and shared budgets in the plan; scoring beyond cost per result (ROAS, MER, CVR, tracking quality, learning phase, conversion lag); ad-level actions (duplicate, bids, targeting); the UI for mandate, plans and caps; emergency stop; write adapters for X, LinkedIn, ChatGPT Ads; Snapchat's reversible live test (an account the Owner names); why Meta's read-back answers «unverifiable» (read `meta.readback_refused` on Production).
- **Limit:** nothing here is LIVE_VERIFIED; the cycle does not yet compare before and after.

# CURRENT STATE — 2026-12-10 — a store whose token the platform withdrew says so and asks for one step, on `fix/store-auth-revoked`

- **Owner 2026-12-09 23:56 → 2026-12-10 00:01 (Zid test store cards on /agency/integrations):** why «HTTP 401 … Unauthenticated»; fix it, «بدون أخطاء 100%».
- **Read on Production (read only):** Zid connection authorised 2026-11-29, two test stores bound to project razzahavenu, every sweep refused with HTTP 401 since 2026-12-03 18:20 Riyadh while the tile read «متصل»; 81 test orders from those stores sit in razzahavenu's store figures (detaching them is the Owner's call, not made).
- **Built:** STORE-AUTH-REVOKED-001 (a 401 on the store's identity read → one refresh → the connection marked for reconnecting; not asked again; Arabic on the card with «إعادة الربط», «يحتاج إعادة الربط» on the tile, no raw text on screen) and ZID-APP-EVENTS-001 (Zid's `app.market.application.uninstall` also marks the store's connection for reconnecting, beside ZID-SUBSCRIPTION-001's record on the tenant). IMPLEMENTED_NOT_VERIFIED.
- **Owner:** subscribe the uninstall event in Zid's Partner Dashboard (`docs/INTEGRATION_CREDENTIALS_CHECKLIST.md`).
- **Local evidence:** `StoreAuthorisationRevokedTest` 12 (9 fail on main); store and webhook suites 355; vitest commerce + integrations 230 (6 new fail on main); `tsc -b`, oxlint, pint.
# CURRENT STATE — 2026-12-10 — the project integrations page is one control centre, on `feat/integrations-control-center`

- **Owner 2026-12-10:** a smart, compact, chat-controllable integrations page covering ads, Salla, Zid and the website.
- **Built (batch 1):** INTEG-CONTROL-001 — what needs you first (relink, sync, details), compact source cards, a side drawer per source, unlinked platforms as logos that start the link flow with the platform chosen, no project select, five figures instead of four repeated cards. IMPLEMENTED_NOT_VERIFIED.
- **Not built, in order:** MCP integration tools (status, diagnose, sync, relink) and a verified-action log; auto-repair and priority by impact; merging the technical bindings list into the cards; a read at 1366×768 and on a phone.
- **Local evidence:** vitest projects + integrations 321, `tsc -b`, oxlint (warnings only). No backend change in this PR.

# CURRENT STATE — 2026-12-10 — Zid's app events are handled, on `feat/zid-subscription-webhooks`

- **Zid review reply 2026-12-10:** the app needs the subscription hooks `warning`, `upgrade`, `refunded` (plus the English screenshots, the Owner's from the Partner dashboard). Found: no `app.market.*` event had any handler, and Zid names the event `event_name`.
- **Built:** ZID-SUBSCRIPTION-001 — all documented `app.market.*` events recorded on the store's tenant, never cutting access. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `php -l`; CI runs `ZidSubscriptionWebhookTest`. The webhook subscription for the three new events must also be created in Zid's Partner dashboard (Owner).
# CURRENT STATE — 2026-12-09 — Meta read-back falls back, a rebalance is preflighted and restorable, on `fix/meta-readback-fallback-012`

- **Owner 2026-12-09 23:12:** continue every remaining phase without a sign-off per batch; first the reliability of execution. #1635 and #1636 are merged and deployed.
- **Built:** READBACK-META-012 (a refused Meta read is asked again with fewer fields and the refusal is logged), REBALANCE-RECOVERY-012 (preflight before the first cut, a stopped plan withdraws waiting cuts and files restore requests, owners are told, cuts held to what the raise limit can undo). IMPLEMENTED_NOT_VERIFIED.
- **Not built, in order:** project/platform/account spend caps; lifetime and ad-set budgets in the plan; the one-command optimise and the continuous cycle; the UI; adapters for X, LinkedIn, ChatGPT Ads; Snapchat's live test (needs an account the Owner names).
- **Local evidence:** `php -l`; the planner's arithmetic run standalone; CI is the first run of every PHPUnit test.
# CURRENT STATE — 2026-12-09 — the owner's mandate over MCP and the cross-platform rebalance, on `feat/mcp-mandate-010` and `feat/rebalance-011`

- **Owner 2026-12-09 19:36:** carry out every gap named in the audit (#1634) without a sign-off per batch; no merge before the required checks pass; no real client budget changed for a test.
- **Built, batch A (#1635):** MANDATE-MCP-010 — `get_mandate`, `change_mandate` (grant or revoke; preview, then the preview's token, once; only a token made to decide). IMPLEMENTED_NOT_VERIFIED.
- **Built, batch B (stacked on A):** REBALANCE-011 — `RebalancePlanner` (cost per result inside each objective, raises never above what the cuts free), `RebalanceRunner` (cuts first, each read back, raises only after, scaled to what was verified; any bad cut ends the plan), `agents:advance-rebalances`, MCP `plan_rebalance`, `run_rebalance`, `get_rebalance`. IMPLEMENTED_NOT_VERIFIED.
- **Not built, in order:** project/platform/account spend caps; lifetime and ad-set budgets in the plan; the one-command optimise and the continuous re-measure; the UI; adapters for X, LinkedIn, ChatGPT Ads; a reversible live test per platform.
- **Local evidence:** `php -l`; the planner's arithmetic run standalone against the real `ObjectiveResult`; composer cannot install here, so CI is the first run of every PHPUnit test.
# CURRENT STATE — 2026-12-09 — an owner's execution mandate lets the engine act without an approval on each change, on `feat/execution-mandate-009`

- **Owner 2026-12-09 14:57:** #1626 added one action and kept «never autonomous»; he wants an integrated, self-managing execution engine inside the owner's authority. First bounded batch of that scope, after #1626 (MCP-LIFETIME-008).
- **Built:** MANDATE-009 — `agent_execution_mandates` and `AgentMandateController` (`/projects/{id}/agent-mandate`): inside it a pending change runs in the granter's name; limits, expiry, daily count, platforms, permissions and every `ProposalRules` check still apply; engineering guide §4 amended to say the approval may be given in advance. IMPLEMENTED_NOT_VERIFIED.
- **Not built, in order:** grant over MCP with a confirm token; cross-platform rebalance and project/platform/account caps; one-command optimise; the continuous cycle; the UI; write adapters for LinkedIn, X, ChatGPT Ads.
- **Local evidence:** `php -l` only; composer could not install here. CI runs `AgentMandateTest`.
# CURRENT STATE — 2026-12-09 — a budget can be corrected to zero to close it, on `fix/budget-adjust-zero`

- **Owner 2026-12-09 16:55:** correcting a budget so nothing remains (closing the campaign) was refused; the accountant typed 1 riyal, as on مشوار جو.
- **Found:** the edit dialog and `FundingLedgerActions::adjust` both required a direct budget's total above 0.
- **Built:** BUDGET-ZERO-CORRECTION-001 — a correction of an already-direct budget may be 0; negative, a switch to direct without an amount, a blank field and a new budget with 0 are still refused. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest funding 58, `tsc -b`; `php -l` only, CI runs the new `FundingBudgetModesTest` case.

# CURRENT STATE — 2026-12-09 — an open budgets page sees another person's change, on `fix/budgets-live-refresh`

- **Owner 2026-12-09 16:14:** the accountant added an amount and the page showed it only after a reload.
- **Found:** the person's own save already refreshes the page; another person's change never did (`refetchOnWindowFocus: false` and no interval on the budgets queries).
- **Built:** BUDGETS-LIVE-REFRESH-001 — the budgets board, its card and the drawer ask again every 30 seconds while visible and on return to the tab; every other reader unchanged. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `budgetsLiveRefresh.test.tsx` 2, vitest funding 57, `tsc -b`.

# CURRENT STATE — 2026-12-09 — the reports list offers «إعادة الإنشاء» for an old XLSX and CSV too, on `fix/exports-stale-all-formats`

- **Owner 2026-12-09 14:15:** inside the report the new export works, but the icons on /agency/reports still hand out the old file. **Found:** the list's chips download the stored export; `ExportStaleness` exempts tabular files on purpose (a stale flag would also refuse their download), so only the PDF could ever be regenerated (#1621).
- **Built:** `ExportStaleness::listReason` — the download rule plus «regenerate» for a completed CSV or XLSX whose template version is old; the download endpoint still uses `reason()` and serves them. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `php -l`; CI runs `ExportStalenessOneRuleTest` (one new case).
# CURRENT STATE — 2026-12-09 — leads only in lead-generation campaigns, on `fix/report-leads-only-in-lead-campaigns`

- **Owner 2026-12-09 15:17 (live report of نادي الاتفاق, sales campaigns):** the results strip read «العملاء المحتملون 14» next to 606 orders; leads belong to lead-generation campaigns only.
- **Built:** LEADS-ONLY-IN-LEAD-CAMPAIGNS-001 — `leadsInScope` gates the leads and cost-per-lead cards on the results board and the default KPI row; a KPI chosen by name is left alone. IMPLEMENTED_NOT_VERIFIED.
- **Not built, and why:** the same rule on the server's snapshot, PDF, CSV and MCP analytics, and on the tables and content views, is a separate batch.
- **Local evidence:** vitest reports + reportLogic 963, `tsc -b`.

# CURRENT STATE — 2026-12-09 — a platform's lifetime spend cap can be asked for from the conversation, on `feat/mcp-lifetime-budget-008`

- **Owner 2026-12-09:** the chat could set daily budgets only, so a lifetime cap (Snapchat, TikTok) had to be edited by hand in each platform; he asked for the first step of the cross-platform optimization and execution engine.
- **Built:** MCP-LIFETIME-008 — `set_lifetime_budget` through the approval path (validated, a person's approval, the one write path, read back on Snapchat and TikTok, restorable). IMPLEMENTED_NOT_VERIFIED.
- **Not built, and why:** the rest of the spec (rebalance across platforms, project/platform/account caps, emergency stop, bulk and continuous optimisation) is several bounded batches, not one PR.
- **Local evidence:** `php -l` on every touched file only; composer could not install here, so no test, pint or phpstan ran. CI runs the four new `AgentExtendedActionsTest` cases.

# CURRENT STATE — 2026-12-09 — a stored report PDF is stale once the statement layout ships, on `fix/pdf-statement-template-version`

- **Owner 2026-12-09 13:47:** the PDF he downloaded was the 08:55 slide deck again. **Found:** the list's «PDF» is a download link for the stored export and offers «إعادة الإنشاء» only when `ExportStaleness` flags it; #1616 changed the layout without bumping `ReportExporter::TEMPLATE_VERSION`, so no existing report could ever produce the statement.
- **Built:** REPORT-STATEMENT-PDF-001 follow-up — `TEMPLATE_VERSION` 2 → 3, so every stored PDF reads stale and its chip becomes «إعادة الإنشاء»; two tests that hardcoded '2' use the constant. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `php -l` only; CI runs the staleness and export suites.

# CURRENT STATE — 2026-12-09 — «الأتمتة» is renamed «وكلاء», on `feat/rename-automation-to-agents`
# CURRENT STATE — 2026-12-09 — «الأتمتة» is renamed «الوكلاء», on `feat/rename-automation-to-agents`

- **Owner 2026-12-09:** the section's marketing name is «الوكلاء» (definite article, parallel to «التنبيهات» and «المهام») / "Agents"; he chose to rename the old «الوكلاء» entry beneath it so the two do not collide.
- **Built:** NAV-RENAME-AGENTS-001 — labels only: both rails, the operations bar tab, the Automation page title; the old agents entry, chip and Agent Center title read «المساعد» / "Assistant". Routes, API and keys unchanged. IMPLEMENTED_NOT_VERIFIED.
- **Not changed, and why:** mail, WhatsApp and notification wording that says «الأتمتة» (backend) and the «قواعد الأتمتة» phrases inside settings — a separate batch once the Owner reads the new name on Production.
- **Local evidence:** `tsc -b`, vitest ops + layouts + agents + automation 164.

# CURRENT STATE — 2026-12-09 — the report PDF is a statement like «البيان المالي», on `feat/report-statement-pdf`

- **Owner 2026-12-09 12:53 (read `البيان المالي - ديسمبر 2026.pdf`):** why does the report PDF not take this shape — tables and summaries, nothing creative. He chose: replace the slides entirely; summary and platforms, campaigns, content, the daily measure.
- **Found first:** the two PDFs he re-sent were one stored export (same md5, created 10:05:27, before today's changes); a download of a saved export never re-renders. His 41-page file is the 16:9 slide deck, tall slides clipped at the foot.
- **Built:** REPORT-STATEMENT-PDF-001 — `ReportStatementPdf` and `reports/statement.blade.php`, Blade → Chromium → Arabic text-layer repair, the CSV's own document; `pdf_type` presentation or document still selects the old layouts. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `php -l` only; CI runs `ReportStatementPdfTest` and the PDF specs. The specs that measure the deck's pages through the export route are the ones to watch.

# CURRENT STATE — 2026-12-09 — every plain table export takes one path, on `feat/exports-one-path`

- **Owner 2026-12-09 12:44:** continue the PDF, Excel and every export in the system with the same logic.
- **Built:** EXPORT-ONE-PATH-001 — `TabularDownload` gains the UTF-8 mark, the budgets header, a frozen row and column widths; the traffic explorer's own copy of that code now calls it. IMPLEMENTED_NOT_VERIFIED.
- **Open:** the client report PDF is a 16:9 slide deck (`PrintReport`); the Owner's 41-page file shows tall slides clipped at the foot (page 2's spend split under the footer) and half-empty pages. Not changed: it needs a real export to reproduce. Next: his re-export after the latest deploy.
- **Local evidence:** `php -l` on the files; CI runs `TabularDownloadTest`.

# CURRENT STATE — 2026-12-09 — the report PDF follows the budgets file's look, on `feat/report-pdf-like-budgets`

- **Owner 2026-12-09 11:56:** the exports still looked primitive; xlsx and csv were live (#1599, #1608), the PDF was not touched.
- **Built:** REPORT-PDF-LOOK-LIKE-BUDGETS-001 — CSS only in `PrintDocument.tsx` (green brand rule, soft facts box, dark table headers, zebra rows, soft footer); sizes unchanged so the layout gate's fit holds. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `printDocumentBranding.test.tsx` 7, `tsc -b`; the layout gate and PDF specs run in CI only.

# CURRENT STATE — 2026-12-09 — the report csv follows the budgets file, on `feat/report-csv-flat`

- **Owner 2026-12-09 11:14 («نعم نفذ», csv first, then the PDF):** after #1599 (xlsx identity and the readable name, merged `46f928d`) the csv and the PDF were not built, so he saw no change in them.
- **Built:** REPORT-CSV-LIKE-BUDGETS-001 — UTF-8 mark (Excel reads Arabic), a total row under Platforms where every platform reported the figure, formula-like text kept as text. IMPLEMENTED_NOT_VERIFIED.
- **Not a single flat table, and why:** the csv carries many sections (KPIs, platforms, objectives, funnel, budget, campaigns, creatives, daily); flattening them into one table drops sections the Owner's detailed list names and breaks `ReportFourSurfaceParityTest`. The PDF's look is not built.
- **Local evidence:** `php -l` only (composer cannot install here); CI runs the suites.

# CURRENT STATE — 2026-12-09 — the campaigns chart takes metric chips and draws filled curves, on `feat/campaigns-daily-measure`

- **Owner 2026-12-09 09:15:** the live report (`/r/lfji…?view=tables`) is the model for the whole system — its look, colours, details, the small coloured marks, content shown as a small cover card, never a bare name. On the campaigns chart he asked for chips to choose the metrics like the report, curves that are not flat, the shape of «القياس اليومي». He chose «all pages in one batch».
- **Built (first slice):** CAMPAIGNS-CHART-CHIPS-001 — Ads Manager metric chips and a filled-curve mode of the shared-axis chart. IMPLEMENTED_NOT_VERIFIED.
- **Not built, and why:** matching every other page to the report (pill tabs, rounded cards, donuts, platform-filter chips, content cards instead of names) is many pages; it goes as a series of PRs, each read on Production, not one PR that cannot be verified. Next slices proposed: content shown as small cover cards, analytics and Home cards, platform-filter chips.
- **Local evidence:** vitest campaigns + analytics 1,157, `tsc -b`, headless Chrome render.
- **Owner 10:56 after deploy:** no colouring between the lines, keep the report's chart details, purple, the comparison as before. **Built on `fix/campaigns-chart-report-lines`:** CAMPAIGNS-CHART-COMPARE-LINES-001 — the card's figure in purple against one compared figure in blue, lines only, chosen by chips after «مقارنة مع». IMPLEMENTED_NOT_VERIFIED.
- **Owner 11:36 after #1606 on Production:** the comparison as a professional filter, not chips on show. **Built on `fix/campaigns-compare-filter`:** CAMPAIGNS-COMPARE-FILTER-001 — one «مقارنة مع» pill opening a panel of buttons (hover on desktop, tap on touch). IMPLEMENTED_NOT_VERIFIED.
- **Production 12:07 Riyadh (#1609 `26c2641dd`, Deploy Production run 48263604907), Owner's browser:** the pill opens two columns of buttons under the mouse, «النقرات» redraws the chart, no list; Owner 12:08 «ممتاز جدا ابداعي». CAMPAIGNS-CHART-COMPARE-LINES-001 and CAMPAIGNS-COMPARE-FILTER-001 VERIFIED (phone width not read). Still lists on that page: the KPI tabs' metric choice and the preset. #1606 and #1609 merged before CI finished (logged in `CHANGE_MANAGEMENT.md` §5); `simplification-portals.spec.ts` presses the tasks chips on `fix/tasks-chip-filters-spec`.
- **Owner 12:12–12:14:** the filters primitive; every objective offered and the figures following it; an attribution filter; every figure working (reach «—»). **Built on `feat/campaigns-filters-objectives`:** CAMPAIGNS-FILTERS-PILLS-001, CAMPAIGNS-OBJECTIVE-ALL-001, CAMPAIGNS-ATTRIBUTION-PILL-001. IMPLEMENTED_NOT_VERIFIED. Reach is its own PR (REACH-UNREPORTED-PLATFORM-001): read 1–9 Dec on Karam Alnakhil over MCP, every platform answers reach except ChatGPT Ads, whose API returns impressions, clicks and spend only, so the total read «—».
- **#1612 merged `9117119f` (12:33, CI red from #1610; fixed by #1613).** Owner 12:33: switching campaigns / ad sets / ads misbehaves. Read in his browser: rail «الحملات» on `?level=ad_sets` kept the ad sets; uncaught «Transition was skipped» on every rail switch; API all 200. **Built on `fix/campaigns-level-in-address`:** CAMPAIGNS-LEVEL-URL-001, VIEW-TRANSITION-REDIRECT-001; and the «الإسناد» pill removed (Owner 12:45: it changes nothing there). IMPLEMENTED_NOT_VERIFIED.
- **Owner 12:30:** keep the name «المؤشرات» and only add every objective: the set no longer narrows the data and shows no counts.
- **#1615 merged `98f57fbe` (12:55, CI queued) and deployed (Deploy Production run 48275715342, success).** Next: read /agency/campaigns in the Owner's browser — rail «الحملات» / «المجموعات» / «الإعلانات» and the tabs move the level, the rail lights the right entry, no «Transition was skipped» in the console, no «الإسناد» pill.
- **Production 13:46 Riyadh, Owner's browser:** rail and tabs move the level (11 / 59 / 10 / 11 rows), the right entry lit, no console error, no «الإسناد». CAMPAIGNS-LEVEL-URL-001, VIEW-TRANSITION-REDIRECT-001, CAMPAIGNS-ATTRIBUTION-PILL-001 VERIFIED.
- **Owner 13:23:** the popups primitive → professional, even cards with a creative side; the platform control too; a cover for content everywhere, never a name alone. **Built on `feat/entity-popup-cards`:** ENTITY-POPUP-CARDS-001, ENTITY-COVERS-001, ENTITY-NAME-READS-001. IMPLEMENTED_NOT_VERIFIED.
- **#1623 merged `e98c4fcbc` (14:00 Riyadh, CI running; logged in `CHANGE_MANAGEMENT.md` §5) and deployed (Deploy Production run 48286931227, success).** Next: read the four popups (account, campaign, ad set, ad) and the platform control on /agency/campaigns in the Owner's browser, at his width and on a phone.
- **Production 15:30 Riyadh, Owner's browser (Bardisi, 1084px):** the four popups and the names read in order (ENTITY-NAME-READS-001 VERIFIED); the control panel never loaded (`provider-writes` 500 after 32.7 s), the popup scrolled, the ad set had no covers, the table squeezed names beside the spend-limit chip. **Built on `fix/popup-control-and-names`:** ENTITY-POPUP-FITS-001, ENTITY-COVERS-ADSET-001, ENTITY-NAME-WIDTH-001, ENTITY-TABLE-FITS-001 (PARTIAL). The 32.7 s read is its own PR (ENTITY-CONTROL-FAST-001).
- **Production 15:30 Riyadh:** a Snapchat campaign's `provider-writes` answered 500 after 32.7 s (the control never loaded). **Built on `perf/write-options-once`:** ENTITY-CONTROL-FAST-001 — the capability table and each account's state read once per call. IMPLEMENTED_NOT_VERIFIED.
- **Production 23:16 Riyadh (#1629, #1630 deployed; Owner's browser, ReSano, 1084px):** the four popups fit, ad set covers draw, `provider-writes` 200 in 2.0 s — ENTITY-POPUP-FITS-001, ENTITY-COVERS-ADSET-001, ENTITY-CONTROL-FAST-001 VERIFIED. Left: the accounts table 80px over its card (**built on `fix/accounts-table-fits`:** the name column 150px there), the control step scrolls inside, the limit chip and phone width not read.
- **Production 23:36 Riyadh (#1639 `9d5b97748` deployed, run 48397757046):** the accounts table 962px in its 962px card, eleven columns and four covers — ENTITY-TABLE-FITS-001 VERIFIED (phone width not read). Left: the control step scrolls inside (the Owner's call), the limit chip under the name not read.
# CURRENT STATE — 2026-12-09 — report exports start to follow the budgets export, on `feat/report-export-like-budgets`

- **Owner 2026-12-09:** make the report exports (pdf, xlsx, csv) the same idea as the budgets export. Chosen: all report exports; the PDF's look only; xlsx with logo, title and four facts on every sheet; file name «اسم التقرير - الفترة»; csv a flat table with a total row.
- **Built (REPORT-EXPORT-LIKE-BUDGETS-001 PARTIAL):** REPORT-XLSX-IDENTITY-001 (every sheet dressed by `ReportWorkbookIdentity`, a total row on Platforms only where every platform has the figure) and REPORT-EXPORT-FILE-NAME-001 (readable name with the ASCII fallback, on the page's download and the shared link's). IMPLEMENTED_NOT_VERIFIED.
- **Not built, and why:** the PDF's look (the Chromium print layout sits behind the layout gate and the PDF specs) and the csv (`ReportFourSurfaceParityTest` asserts its lines, so a flat table is its own batch).
- **Local evidence:** `php -l` on every file only; composer could not install here (GitHub authentication), so no backend test and no pint ran. CI runs them. A sheet's header is no longer row 1: `ReportColumnsExportTest` finds it by its first cell.

# CURRENT STATE — 2026-12-09 — a daily-chart chip is offered only when the link carries its data, on `fix/trend-chips-need-data`

- **Owner 2026-12-09 09:11:** on the Karam Alnakhil live report «الظهور» in «الطلبات خلال الفترة» drew no line.
- **Found (read on Production after #1598):** the link's daily series carries spend, clicks, purchases and revenue and no impressions (the link shows no impressions card), so the chip switched on nothing. The earlier reading — numbers arriving as text — was wrong as the cause here (#1598 stays, harmless).
- **Built:** REPORT-TREND-CHIP-DATA-001 — the chip is offered only for a metric the daily series carries. IMPLEMENTED_NOT_VERIFIED. Local: vitest reportLogic + reports 960, `tsc -b`.
# CURRENT STATE — 2026-12-09 — tasks: one thin column, every change a named step, no dropdowns, on `feat/tasks-thin-queue`

- **Owner 2026-12-09 09:12–09:13:** the tasks page «بنفس الفكرة» as approvals; no dropdown anywhere, filters included; only clear steps (next, approve, cancel, reject, transfer).
- **Built:** TASKS-CLICK-STEPS-001 — chip filters; one column as wide as the page (09:26, never centred) on a track with the lateness ring as node; steps under each card (start / complete / approve / send back / cancel / reopen, «تحويل» by pressing a name); the drawer and the new-task form without selects; the six-lane board view removed. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest tasks + styles + lib 490, `tsc -b`; headless Chrome 1084 / 390 / 320px, no sideways scroll, no select.
# CURRENT STATE — 2026-12-09 — approvals: one thin column on a track, smaller cards, on `fix/approvals-thin-column`

- **#1595 merged `ccb47f01` and deployed (Deploy Production succeeded).** Owner 08:52–09:00: the details are approved; one thin column instead of two, creative; the card too big; the buttons under the card at its full width.
- **Built:** APPROVALS-THIN-QUEUE-001 — one column as wide as the page (Owner 09:26: never centred) on a track whose nodes are the platform marks ringed by status; compact cards (decision, reason, object with group · campaign, the rule as the closed «التفاصيل»); the two buttons under the card at its full width; 268px → about 145px tall. IMPLEMENTED_NOT_VERIFIED.
- **Owner 09:05:** 100% for phones and every browser. New `e2e/approvals-queue-fit.spec.ts` (fit, one column, buttons under the card, details) runs on chromium, firefox and webkit under `full-gate`.
- **Local evidence:** vitest agents + lib + styles 511, `tsc -b`; headless Chrome measured at 320–1366px, no sideways scroll.

# CURRENT STATE — 2026-12-09 — an unanswered request is cancelled after 24 hours, on `fix/proposals-expire-24h`

- **Owner 2026-12-09 02:27:** automatic recommendations are instantaneous; one that stood 24 hours must be cancelled.
- **Built:** PROPOSAL-TTL-24H-001 — `agents.proposal_ttl_hours` 72 → 24; the hourly `agents:expire-proposals` (PROPOSAL-LIFECYCLE-001) closes it. Applies to requests filed from now on; ones already pending keep their earlier `expires_at`. IMPLEMENTED_NOT_VERIFIED. No test written or run here (no Postgres).
# CURRENT STATE — 2026-12-09 — the budgets card no longer reopens when the month changes, on `fix/budgets-url-live`

- **Found on CI (chromium shard 3/6, every PR from #1567 to #1595):** `budgets-ledger.spec.ts:122` timed out on «أضف ميزانية» under the card's scrim.
- **Cause, reproduced in a unit test:** the card (`?project=`) and the month (`?month=`) were written through `setSearchParams(fn)`, which hands `fn` the last render's address; closing the card and changing the month before the first navigation committed wrote `?project=` back.
- **Built:** BUDGETS-URL-RACE-001 — the budgets board and both integrations pages write through `useLatestSearchParams` (URL-WRITE-RACE-001). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** the new `BudgetsPage.test.tsx` case fails on main (the card's scrim in the DOM) and passes here; vitest funding + integrations + projects + lib 811, `tsc -b`.
# CURRENT STATE — 2026-12-09 — a daily figure sent as text still draws on the shared axis, on `fix/campaigns-chart-like-report`

- **Owner 2026-12-09 09:11:** the campaigns chart (#1594) «غير مناسب ابدا»; he named Snapchat's chart and the live report's «الطلبات خلال الفترة» (/r/lfji…) as the references. Read on both: Snapchat draws spend and impressions on two zero-based axes with four equal steps, the lines crossing; the report draws one logarithmic axis with series chips (orders, clicks, impressions), the larger above.
- **Found:** on the report, switching «الظهور» on drew no line and the axis stayed at 10K — the live `timeseries` is typed `unknown` and sends numbers as text; `linePlot` (#1594) read only real numbers, so the largest series fell off the shared axis.
- **Built:** CHART-SHARED-AXIS-NUMERIC-001 — numeric strings are read as numbers. IMPLEMENTED_NOT_VERIFIED. Local: `chartPanels.test.ts` 5, vitest reportLogic + analytics, `tsc -b`.
- **Still open, the Owner's word needed:** what on /agency/campaigns is «غير مناسب» besides this (read there after #1594: impressions above spend on a log axis, spend flat near the bottom).
# CURRENT STATE — 2026-12-09 — every line chart draws its metrics on one shared axis, the larger above, on `fix/line-chart-shared-axis`

- **Owner 2026-12-09 08:01 (read on Production after #1590, `/agency/campaigns?from=2026-12-01&to=2026-12-09`):** the two-axis chart (spend left, impressions right) still drew spend above impressions; he wants impressions and every other metric ABOVE spend.
- **Built:** CHART-SHARED-AXIS-001 — one axis for all series, linear when they share a scale and logarithmic when the biggest is over 20 times the smallest (order preserved); the tooltip reads the real figure. Supersedes CHART-NO-DUAL-AXIS-001 (VERIFIED as built on Production 2026-12-09 08:00, then rejected by the Owner). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `chartPanels.test.ts` 4, vitest analytics 813; `tsc -b`; rendered in headless Chrome with the page's figures (impressions > clicks > spend).
- **Owner after deploy:** open the same page; the green impressions line sits above the yellow spend line.
# CURRENT STATE — 2026-12-09 — approvals: the decision on the card, the rule under the campaign, on `fix/approvals-card-decide`

- **Owner 2026-12-09 08:02–08:03:** remove «التفاصيل والقرار»; «اعتماد» / «رفض» in its place; the rule's name under the campaign; the measurements small and hidden; the decision the rule applies was not stated.
- **Built:** APPROVALS-DECISION-WORDS-001 — no pop-up; a bold decision line («رفع الميزانية اليومية 20%: من … إلى …», «إيقاف المجموعة»), the plain reason, the rule's name under the campaign, a closed «التفاصيل» in small text (age in whole days), the two buttons at the card's foot; the list sends the synced budget as «من» for a waiting request that never kept it. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest agents + lib 481, `tsc -b`; the new `AgentApprovalGatewayTest` case `php -l` only (CI runs it).

# CURRENT STATE — 2026-12-09 — card hover lift and page View Transitions, on `feat/hover-lift-view-transitions`

- **Owner 2026-12-09:** only two changes — a card lifts 4px with a graded shadow over 0.2s on hover, and page navigation uses View Transitions.
- **Built:** UX-HOVER-LIFT-001 (screen-only hover shadow behind `--hover-lift-shadow`; print, touch and reduced motion get none, so NO-SHADOW-001's PDF reason stays honoured; contract amended with this one exception), UX-VIEW-TRANSITIONS-001 (the router's `navigate` is wrapped once). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b` clean; vitest styles + lib + app + components + roleDashboard 973 pass; build ok. Full vitest and Playwright not run here (full run exceeded the session limit); backend `NoShadowConstitutionTest` not run (no composer here), the change adds no `box-shadow` literal.
- **Owner after deploy:** hover a Home KPI tile with a mouse; export a PDF and confirm no halo; change page in Chrome.
- **Follow-up on `fix/view-transition-clicks` (VIEW-TRANSITION-SAME-PAGE-001):** the dashboard's period write cross-faded the whole page and dropped the next click for 0.2s (bell drawer, content pick, rail toggle red on CI); only a pathname change is animated now. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-09 — a comparison line chart is one plot with two aligned zero-based axes, on `fix/line-chart-no-dual-axis`

- **Owner 2026-12-09 (`/agency/campaigns?from=2026-12-01&to=2026-12-09`):** the chart showed spend above impressions; spend is the smaller number.
- **Found:** `MetricLineChart` put a second series on an independent right axis (0–240 against 0–120K), so the lines crossed wherever one scale was tighter; two more charts in `OverviewCompositions` did the same.
- **Built:** CHART-NO-DUAL-AXIS-001 — drawn the way Snapchat draws «Amount Spent vs Paid Impressions»: one plot, each metric on its own zero-based axis, both axes with four equal round steps so every gridline reads on both sides, axis labels in the line's colour, the second axis on the reader's far side; for every call site at once (separate panels were tried and dropped: the Owner wanted one comparison chart). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `chartPanels.test.ts` 3 (`niceAxis`), vitest analytics, campaigns, content, roleDashboard, admin 2,146 (one guard, `axisDirection`, fixed); `tsc -b`; rendered in headless Chrome with the page's figures.
- **Owner after deploy:** open the same page; spend (left, $) and impressions (right) share one plot with matching gridlines.

# CURRENT STATE — 2026-12-09 — approvals: small rectangular cards, the rule and the decision in «التفاصيل», on `fix/approvals-rect-cards`

- **Owner 2026-12-09 02:37–02:40:** the cards were too big; wanted small rectangles seen without scrolling; the rule name instead of the label «القاعدة»; clear simple details; the rule and approve / reject shown when «التفاصيل» is pressed.
- **Built:** APPROVALS-RECT-CARDS-001 — a grid of small cards (client · account · platform · status, action, target, group, campaign) with one «التفاصيل والقرار» button; the pop-up shows the rule's name, one plain reason, the rule's measurements in words (never metric codes) and the large «اعتماد» / «رفض». IMPLEMENTED_NOT_VERIFIED. Local: `tsc -b`, vitest agents + lib 480.

# CURRENT STATE — 2026-12-09 — the approvals page is a plain queue again, on `fix/approvals-queue`

- **Owner 2026-12-09 02:28:** remove the requests ring and the by-platform bars; cards back to the earlier queue shape (approve or reject).
- **Built:** APPROVALS-QUEUE-001 — the board is gone; one column of cards, waiting requests first, each with the client, ad account, platform, action, campaign, one plain reason and two large buttons under the text. IMPLEMENTED_NOT_VERIFIED. Local: `tsc -b`, vitest agents 41.

# CURRENT STATE — 2026-12-09 — the approvals page without the limits line and tiles, smaller cards, on `fix/approvals-compact`

- **Owner 2026-12-09 02:17:** remove the «سقف الزيادة…» line and the two count tiles; smaller cards; approve and reject at the card's full width.
- **Built:** APPROVALS-COMPACT-001 — limits line and tiles removed (the ring and the platform bars stay), three cards a row on wide screens, tighter spacing. IMPLEMENTED_NOT_VERIFIED. Local: `tsc -b`, vitest agents 41.

# CURRENT STATE — 2026-12-09 — the approvals page is a board with one clear decision per card, on `feat/approvals-decision-clear`

- **Owner 2026-12-09 02:00:** the cards overflowed in some browsers, showed the rule's numbers, and the page needed the automation page's look.
- **Built:** APPROVALS-DECISION-CLEAR-001 — a board (tiles that filter, a status ring, bars by platform); each card names the client, the ad account, the platform, the action and the campaign, one plain line of why («صرف بدون نتائج آخر 7 أيام») with the rule's measurements closed, and two large buttons under the text; the trust ladder is folded at the foot. IMPLEMENTED_NOT_VERIFIED.
- **Not built:** an email when a rule files a request (a per-rule notification choice needs its own batch).
- **Local evidence:** `tsc -b`, vitest agents 96; the backend names (`client`, `account`) not run here.

# CURRENT STATE — 2026-12-09 — the approvals page names the object and decides clearly, on `feat/approvals-page-clear`

- **Owner 2026-12-09:** a clear, creative approvals page with clear approve and reject and the ads and ad groups beside each request.
- **Built:** APPROVALS-TARGET-NAMES-001 — `target` (name, campaign, ad group) on every request; cards with a level icon, the platform mark, the action's icon and large «اعتماد» / «رفض»; filters. IMPLEMENTED_NOT_VERIFIED.
- **Also today:** Snapchat joined the executing platforms (#1585) and was read back from Snapchat on a campaign and an ad; TikTok and Google read back verified; Meta read-back answers «unverifiable» every time (own batch). LinkedIn, X and ChatGPT Ads have no write adapter; the official ChatGPT Ads API documents pause and activate.
- **Local evidence:** `tsc -b`, vitest agents 41; the new backend case not run here.
# CURRENT STATE — 2026-12-08 — a rule can read the whole budget and its end date, on `feat/rules-budget-end`

- **Owner 2026-12-08:** when a budget ends the rules must stop the campaign or move budget; the existing «budget_utilization» was the platform's DAILY cap, not the budget finance recorded.
- **Built:** RULES-BUDGET-END-001 — metrics `total_budget_utilization` and `days_to_end` through `FundingBalance::of`; «no data» (never zero) for a project with no budget, one on performance or with no planned end. IMPLEMENTED_NOT_VERIFIED. No rule was created or switched on.
- **Not built, and why:** the 72-hour lock after a manual resume — nothing records when a campaign's status changed from paused to active, so the resume time is unknown; it needs a status-change record in the sync (a migration) and is its own batch.
- **Local evidence:** `php -l`; the new `AutomationRulesTest` case not run here (no Postgres); CI runs it.
# CURRENT STATE — 2026-12-08 — Home content and the campaign, ad-set and ad tables read only what delivered in the chosen period, on `fix/dash-content-strict`

- **Owner 2026-12-08 12:35 (after #1567 on Production):** «أفضل المحتويات» still listed ads with 0 $ spend and 0 impressions (stopped X posts, a stopped TikTok app campaign); asked the same rule for all campaigns, ad groups and ads, in sync with the date filter.
- **Built:** DASH-CONTENT-STRICT-001 (Home content best, weakest and per-objective shelves keep only ads with spend, impressions, clicks or results in the window), DASH-PERIOD-STRICT-001 extended (the analytics campaign, ad-set and ad tables drop rows with no delivery day in the window; drafts and pending stay). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest analytics + campaigns; new `deliveredInWindow` cases in `campaignRelevance.test.ts` (table filter, one rule); new `RoleDashboardTest::test_home_content_shelves_drop_ads_that_delivered_nothing` (`php -l` only, composer not run here — CI runs it).
- **Also (Owner 2026-12-08 14:07, «نعم»):** DASH-COUNTS-PERIOD-001 — Home campaign counts (total, active, stopped) count only campaigns that spent or showed an impression in the chosen window; drafts and pending stay; active still means spent in the last 7 days. IMPLEMENTED_NOT_VERIFIED. New `RoleDashboardTest::test_the_campaign_counts_follow_the_chosen_window` (`php -l` only; CI runs it).
- **Owner after deploy:** Home «أفضل المحتويات» with no 0 $ ads; /agency/ad-groups and /agency/ads for 1–8 Dec list only what ran.

# CURRENT STATE — 2026-12-08 — a rule can be scoped to the objectives it judges, on `feat/rules-objective-scope`
# CURRENT STATE — 2026-12-08 — several changes are approved as one fingerprinted plan, on `feat/mcp-plans-007` (stacked on #1577)

- **Owner 2026-12-08 (full scope):** sixth batch. **Built:** MCP-PLANS-007 — `preview_change_plan` (a read: every change, budget added and removed, what cannot be part of it, a `plan_hash`) and `approve_change_plan` (decide token only): it runs only while the hash still matches, under one lock per project, each change through the approval gateway; an amended budget or a request added, removed or already decided refuses the whole plan and nothing runs. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `ChangePlanTest` 6; with the earlier suites 145+; pint.
- **Limit:** the plan is a hash over existing requests, not a stored record; the lock is a cache lock, not a database reservation.
- **Next:** atomic budget reservations; monitors; integration health; the approval wording (approve / reject / ignore).
# CURRENT STATE — 2026-12-08 — an ad set and an ad can be created from the conversation, paused, on `feat/mcp-create-006` (stacked on #1575)

- **Owner 2026-12-08 (full scope):** fifth batch. **Built:** MCP-CREATE-006 — `create_ad_set` (on a campaign: name, optimization goal, countries except Google, optional budget, bid, start, Page) and `create_ad` (on an ad set, bound to an existing creative; Meta and Snapchat — Google and TikTok need more and are refused with `create_ad_needs_more_for_provider`). Validated, `campaigns.update` / `campaigns.create`, never autonomous, always created PAUSED by the adapters, mirrored at once, and read back as the new object itself (a created object found active is a mismatch). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `AgentCreateActionsTest` 11; with the earlier suites; pint.
- **Not built:** creating a whole campaign from the conversation is the existing launch tools; a creation has no plain inverse here (its undo is a pause or a removal of the new object, a separate decision).
- **Next:** hashed change plans with approval versioning; atomic budget reservations; monitors; integration health; the approval wording.
# CURRENT STATE — 2026-12-08 — a change can be put back, on `feat/mcp-restore-005` (stacked on #1573, #1572, #1569)

- **Owner 2026-12-08 (full scope):** fourth batch. **Built:** MCP-RESTORE-005 — each executed change keeps what it replaced (read from the mirror just before the write, in its own log); `restore_change` (MCP, a write tool, `ai.use`) files the inverse as an ordinary request: validated, waiting for a person's approval, executed through the one write path and read back. Not restorable, with the reason, when the old value is unknown (never synced, an end date that did not exist, a budget never recorded). Pause and resume restore each other. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `AgentRestoreTest` 5, `McpCapabilitiesTest` 7; with the earlier suites 134 pass; pint.
- **Limit:** the snapshot is CampaignsHub's last synced copy, not a live read, so a change made on the platform since the last sync is not seen.
- **Next:** creating ad sets and ads from a conversation; hashed change plans with approval versioning; monitors; integration health; atomic budget reservations.
# CURRENT STATE — 2026-12-08 — targeting, placements and creative binding join the approval path, on `feat/mcp-targeting-004` (stacked on #1572 and #1569)

- **Owner 2026-12-08 (full scope):** third batch. **Built:** MCP-ACTIONS-004 — `set_targeting` (countries, ages 13–65, gender; ad sets only), `set_placements` (automatic or custom list; ad sets only), `set_creative` (ads only): validated payloads, permission `campaigns.update`, never autonomous, read back on Meta (countries, ages, placement list, creative id; a field the platform did not show is `unverifiable`). IMPLEMENTED_NOT_VERIFIED.
- **Also fixed here:** Meta's read-back asked every level for every field, and Graph answers an error for a field the node's type lacks; it now asks per level (campaign `stop_time`, ad set `end_time` and `targeting`, ad `creative{id}`).
- **Local evidence:** `AgentTargetingActionsTest` 15; with the earlier suites 106+; pint.
- **Next:** creating ad sets and ads from a conversation, hashed change plans with approval versioning, restore, monitors, integration health, atomic budget reservations.
# CURRENT STATE — 2026-12-08 — what each platform can be asked to do is read from the adapters, on `feat/mcp-capabilities-003` (stacked on `feat/mcp-actions-002`, #1569)

- **Owner 2026-12-08 (full AI Campaign Management scope):** a capability registry with honest statuses, offered to the conversation before a request is made.
- **Built:** MCP-CAPABILITIES-003 — `CapabilityMatrix` (per platform, action and level: verified / restricted / unsupported / pending_review / untested, read from the write adapters and `ExecutionGate`; `verified` stays empty until a recorded real test), the `get_capabilities` MCP tool (a read, offered to a read-only token), and `docs/AI_CAMPAIGN_CAPABILITY_MATRIX.md` (generated; also lists every MCP tool). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `McpCapabilitiesTest` 5; pint.
- **Next batches:** targeting, placements and creation through the proposal engine; hashed change plans with approval versioning; restore; monitors; integration health; atomic budget reservations.
# CURRENT STATE — 2026-12-08 — one finding about one object is one alert and one task, on `fix/alert-one-identity`

- **Owner 2026-12-08 (Smart Code workspace):** the «result» a rule judges must follow each campaign's own objective (sales: cost per order or ROAS; traffic: cost per visit; awareness: reach, frequency, CPM); a rule saved without a scope read «no orders» against traffic and awareness campaigns.
- **Found:** `scope.objectives` was not part of the rule's validated scope, so it was silently dropped on save; `RuleTargets` knew only accounts, platforms and ids; the product already has one objective vocabulary (`ObjectiveFamily`, `ObjectiveResult`) that the engine never used.
- **Built (batches 1–2 of the objective-linked result):** RULES-OBJECTIVE-SCOPE-001 — `scope.objectives` validated against `ObjectiveFamily`, offered by the catalogue, applied in `RuleTargets` to campaigns and, through them, ad sets and ads. RULES-OBJECTIVE-RESULT-001 — metrics `result_count` and `cost_per_result` read each object's result through `ObjectiveResult` by its own campaign's objective (an unclassified one has none and is not judged). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `php -l` on every touched file; the three new `AutomationRulesTest` cases are written but not run here (no Postgres, composer install incomplete); CI runs them.
- **Builder:** the objectives picker sits beside the platforms in the rule builder; the new metrics come from the catalogue. vitest automation 10, `tsc -b` clean.
- **Next batches:** per-rule currency (already a rule field; the objective-result metrics follow it), budget-end metrics, per-executed-action notices.
# CURRENT STATE — 2026-12-08 — stopping a budget is said «إيقاف وأرشفة», with its reason drawn, on `fix/budget-archive-notice`

- **Owner 2026-12-08 13:02 (1kcoffee, «إيقاف الميزانية وأرشفتها»; the mail «أُزيلت ميزانية … كانت 0 ر.س»):** it is an archive, not a removal; the notice must say so and carry the reason, drawn; the reason in his example is «انتهت الحملة» (a temporary exhibition).
- **Built:** BUDGET-ARCHIVE-NOTICE-001 — wording in both languages, `BudgetArchiveReason` (kind from the dialog's ready phrases), the observer carries what the budget held, the engine mail draws chip, note quote, three figures and the approved §3 note. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** see the matrix row.
- **Owner after deploy:** stop and archive a test budget with a reason and read the mail on the phone.
# CURRENT STATE — 2026-12-08 — the alert-identity attempt (#1568) is reverted, on `fix/revert-alert-one-identity`

- **#1568 merged with two backend shards red** (`AlertSweepCharacterisationTest`: 37 alerts instead of 53; `AlertSweepBatchedReadsTest`: statement bound and a project-bound rule). It suppressed a second rule's alert on the same object even where that rule carries another severity, channel or recipient.
- **Done:** reverted (ALERT-ONE-IDENTITY-001 stays in the ledger as NOT_STARTED with the reason).
- **Next:** read the real duplicate alerts and their rules on Production; then suppress only rules identical in severity, channels and recipients, or stop duplicate rules at creation.
# CURRENT STATE — 2026-12-08 — Home reads only campaigns that delivered in the chosen period, on `fix/dash-period-strict`

- **Owner 2026-12-08 11:48 (Home, 1kcoffee, 1–8 Dec):** stopped X campaigns with zero spend and zero results sat under «أفضل الحملات»; the columns did not say what they counted (reach in thousands, cost per thousand); «تكلفة الألف وصول» read «0 $».
- **Found:** `byCampaign` returns every campaign with a row in the window, and a dark campaign has a row of zeros for each day; the panel sorted a zero result above an unknown one. The awareness cost was spend ÷ raw reach, not per 1,000.
- **Built:** DASH-PERIOD-STRICT-001 (Home rows keep only campaigns with a positive day in the window; the panel drops no-spend, no-result rows, adds a spend column and names the result and cost columns by the objective's own words), DASH-COST-PER-THOUSAND-001. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `topCampaigns.test.ts` 2 (fail on main), vitest roleDashboard 38, `tsc -b`; `php -l` only (composer not run here).
- **Owner after deploy:** open Home on 1kcoffee, 1–8 Dec: no X rows under «أفضل الحملات», the cost card reads about 1.05 $.
# CURRENT STATE — 2026-12-08 — rename, bid strategy and schedule join the one approval path, on `feat/mcp-actions-002`

- **Owner 2026-12-08 (AI Campaign Management spec, full scope approved):** the closed «pause, resume, budget» vocabulary is replaced step by step by a capability-driven one; first batch of the comprehensive scope.
- **Built:** MCP-ACTIONS-002 — `rename`, `set_bid_strategy`, `set_schedule` as proposal actions: validated payload (`name_invalid`, `strategy_invalid`, `bid_amount_invalid`, `schedule_invalid`, ads refused for strategy/schedule), permission `campaigns.update`, the one write path, never autonomous, read-back (name, bid strategy, dates; a field the platform did not show is `unverifiable`, never verified), exposed through `propose_change` / `propose_changes`, the approvals API and WhatsApp wording. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `AgentExtendedActionsTest` 17 (16 fail on main); agent, executor, gateway, rules, autonomy, MCP decide and write-adapter suites 106; pint. phpstan not installable here (packagist blocked).
- **Still gated:** execution is on for meta, google only; Snapchat and TikTok wait for the Owner's reversible test.
- **Next batches (same scope):** `get_capabilities` and the per-platform matrix, targeting/placements/creation, hashed change plans with approval versioning, restore, monitors, integration health, atomic budget reservations.
# CURRENT STATE — 2026-12-08 — pending requests expire and are superseded, on `fix/proposals-expire-supersede`

- **Owner 2026-12-08:** asked for a unified, self-managing alerts, tasks, automation, agents and approvals system; first review found requests piling up (54 pending, some past `expires_at`).
- **Found:** expiry was read only when a person pressed approve; the proposed figure is part of the idempotency key, so each rule run added a request for the same object.
- **Built:** PROPOSAL-LIFECYCLE-001 — hourly `agents:expire-proposals`, and a newer automatic request supersedes the older pending one. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `php -l` only (composer could not download packages here); CI runs `AgentApprovalGatewayTest` and `ScheduledWorkInventoryTest`.
- **Next:** one problem identity across alert, task and proposal; skipped rule actions not counted as success; the rule gallery.
# CURRENT STATE — 2026-12-08 — the budget card's export is the monthly statement, on `fix/budget-card-export-statement`

- **Owner 2026-12-08 (ملخص الشهر ← تصدير):** the card produced a bare two-sheet workbook, not the approved statement file.
- **Found:** the card sent `project_id + from + to`; `/funding/export` only builds the approved four-sheet statement (logo, brand header, total row, notes, Arabic and English) when `month` is sent, so the card fell to the legacy path.
- **Built:** BUDGET-CARD-EXPORT-STATEMENT-001 — the card sends `month` (`YYYY-MM`, or `all` for the cumulative total) with `project_id`. IMPLEMENTED_NOT_VERIFIED. Frontend only; the workbook builder is unchanged.
- **Local evidence:** `BudgetsPage.test.tsx` new case fails on main and passes here; vitest funding 54; `tsc -b`.
- **Owner after deploy:** open a project's card, press «تصدير» in «ملخص الشهر» in Arabic and English, compare with the board's export.
# CURRENT STATE — 2026-12-07 — the budget card follows the chosen period, on `fix/budget-card-period`

- **Owner 2026-12-07:** changing the month left the drawer's budget, spend, remaining, split, chart and ledger on the budget's whole life (its own month picker); asked for every element to follow the period, a «الإجمالي التراكمي» option, one source with the statement, for all projects.
- **Built:** BUDGET-PERIOD-CARD-001 — `FundingPeriodReader` and `GET /funding/projects/{id}?month=` (`period`), the drawer reads only `period`, run-out for the running month only, carried-in rounded once per platform-month. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest funding 51 (the new case fails on main), oxlint no errors. **Backend suites not run here** (composer could not authenticate to GitHub); `php -l` clean; CI runs `FundingPeriodCardReconciliationTest` and the funding suites.
- **Owner after deploy:** open a project's budget card, switch month and «الإجمالي التراكمي», compare with the board row and the monthly statement.
# CURRENT STATE — 2026-12-06 — movers on what the link shows, two CTR signals named apart, on `fix/movers-fatigue-labels`

- **Owner 14:12 Riyadh («نعم», defect 243):** on the Razzah link «معدل العائد» printed with no value under «الأسرع تحسنًا» and «المتراجع»; one fatigue card listed «معدل النقر» twice (−17%, +21%).
- **Found:** movers were measured on ROAS, which the link withholds; the ads' orders went 1–3 → 0. The two CTR chips are two signals: this period against the last, and the late half of this period against its early half.
- **Built:** REPORT-MOVERS-VISIBLE-METRIC-001 (movers on the first metric of the path's order the link shows; a still-withheld mover shows its arrow alone), FATIGUE-SIGNAL-WINDOW-001 («معدل النقر · آخر الفترة»). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `SharedReportCreativesTest` 1 new (fails on main), pulse/shared/scope suites 53; `SharedCreativeSection.test.tsx` 2 cases fail on main, 27 pass here.
# CURRENT STATE — 2026-12-06 — #1551 on Production and read on the Razzah link, on `docs/creative-detail-verified` (ledger only)

- **#1551 merged `3800c5ccc` by the Owner before CI finished (logged in `CHANGE_MANAGEMENT.md` §5); Deploy Production run 47637610858 succeeded.**
- **Production 13:32 Riyadh (Owner's browser, the Snapchat ad e0150372… on /r/r5w0…):** the popup draws the funnel chart, «بدء الدفع 42» wears «تعريفات مختلفة» with no rate, no cost line, no «الحملة» line, «سناب شات · المبيعات». CREATIVE-DETAIL-FUNNEL-001 and CREATIVE-DETAIL-FACTS-001 VERIFIED; defect 241 closed.
- **Still open:** «معدل العائد» with no value under «الأسرع تحسنًا» and «المتراجع»; one fatigue card lists «معدل النقر» twice.
# CURRENT STATE — 2026-12-06 — the rail's account menu fits the screen; the homepage back to its size, on `fix/rail-account-menu-fits`

- **#1546 merged `c77d488` and deployed (run 47625434147).** Production 12:12 Riyadh, Owner's browser: «تبديل الحساب» opens the account chooser, still signed in; hover then click keeps the menu open. PUBLIC-SWITCH-ACCOUNT-001 VERIFIED. Owner 12:20: the dark-theme brand buttons keep the deep green ink.
- **Owner 12:33 (defect 242):** «تسجيل الخروج» not on screen in the collapsed rail's avatar menu. Read: 724px window, menu 591px held to 522px above the button. **Built:** MENU-RAIL-FIT-001. IMPLEMENTED_NOT_VERIFIED.
- **Found on #1546's CI after merge:** chromium shard 4/6 `homepage.spec.ts` 4021px against 4017px. **Built:** MKT-HERO-CAPTION-SIZE-001 (the hero captions keep the heading's line height; Owner's browser 4637 → 4633px). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `UserMenu.placement.test.tsx` 4 (all fail on main), account suites 35; `tsc -b`; oxlint.
- **CI:** green on `0db3cd0` and `746071e`, chromium shard 4/6 included — `homepage.spec.ts` matches both baselines again, so no baseline was retaken.
- **Owner after deploy:** collapse the rail on a window about 724px tall and open the avatar menu: «تسجيل الخروج» visible with no inner scroll.
# CURRENT STATE — 2026-12-06 — the snapshot link's ad popup draws the content page's funnel, on `fix/creative-detail-funnel`

- **Owner 12:49 Riyadh (Razzah link /r/r5w0…, a Snapchat ad):** «الحملة: غير مُرسَل», «سناب شات · sales», and a funnel table reading «بدء الدفع 42 · 381.8%» with «غير معروضة في هذا الرابط» in every cost row (defect 241).
- **Built:** CREATIVE-DETAIL-FUNNEL-001 (the popup draws `ConversionFunnelChart`: «تعريفات مختلفة» and no rate over 100%, zero stages left out, a withheld cost not drawn; the content page's chart passes `ar`), CREATIVE-DETAIL-FACTS-001 (no campaign line the link withholds, the objective in words). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `SharedCreativeSection.test.tsx` 3 new, `CreativeDetailPage.test.tsx` 1 new (all fail on main); vitest reports + content; `tsc -b`.
# CURRENT STATE — 2026-12-06 — #1547 and #1549 on Production and read on the Razzah links, on `fix/live-baseline-and-film-route` (ledger only)

- **#1549 merged `1eacfac12` by the Owner before CI finished (logged in `CHANGE_MANAGEMENT.md` §5); Deploy Production run 47633862080 succeeded.**
- **Production 12:38–12:41 Riyadh (Owner's browser, /r/r5w0…):** «أداء المحتوى» switched off in «الأقسام» → the link's `creatives.creatives` false, `/creatives/summary` 404, no «تحليل الإعلان», the deck 13 → 11 slides; switched back on → all three content switches read on, the section returns. REPORT-SHARE-CONTENT-SWITCH-001 VERIFIED; defect 240 closed. The report is left as it was found (content on).
- **Still open:** «معدل العائد» printed with no value under «الأسرع تحسنًا» and «المتراجع»; one fatigue card lists «معدل النقر» twice.
# CURRENT STATE — 2026-12-06 — #1547 on Production and read on the Razzah link, on `fix/live-baseline-and-film-route` (ledger only)

- **#1547 merged `b9c2e7bc0` by the Owner before CI finished (logged in `CHANGE_MANAGEMENT.md` §5); Deploy Production run 47623417188 succeeded.**
- **Production 10:42–10:44 Riyadh (Owner's browser):** «تحليل الإعلان» lists 181 creatives over 22 – 28 نوفمبر 2026, the Meta card names its own best ad, the roster reads «و840 لم تعمل خلال الفترة». REPORT-SHARE-CONTENT-SCOPE-001, REPORT-PLATFORM-BEST-OWN-001, REPORT-ROSTER-NO-DELIVERY-001 VERIFIED; defect 238 closed.
- **CI on #1547's head:** the two payload baselines and the public film route were fixed on main by #1546; this branch carries the ledger only.
- **Still open:** the store-link guard and one count base for the content-type comparison (own PRs); the Owner corrects the Razzah report's period and unlinks the demo Salla store.
# CURRENT STATE — 2026-12-06 — content switched off in the settings leaves the snapshot link, on `fix/share-settings-apply`

- **Owner 12:08 Riyadh (new Razzah link /r/r5w0…, 29 Nov – 5 Dec):** unticking «تحليل الإعلان» or parts of the content in the settings changed nothing (defect 240).
- **Found:** the snapshot page mounts «تحليل الإعلان» on the link's content panel alone; the «المحتوى» view left it in full, «أداء المحتوى» left an error box. Every content switch of that report and link read on at 12:14.
- **Built:** REPORT-SHARE-CONTENT-SWITCH-001 — one gate (section + content view, report then link) for the page flag and the four content endpoints; the section renders nothing on a 404. IMPLEMENTED_NOT_VERIFIED (VERIFIED on Production, see the checkpoint above).
- **Local evidence:** `SnapshotLinkContentScopeTest` 7 (4 new fail on main), report/share suites 208, vitest reports 932 (1 new fails on main), `tsc -b`, pint.
- **Seen on that link, not in this batch:** «الأسرع تحسنًا» and «المتراجع» print «معدل العائد» with no value; one fatigue card lists «معدل النقر» twice with opposite signs.
# CURRENT STATE — 2026-12-06 — the public menu switches account; the marketing page held to 100, on `fix/public-switch-account-and-speed`

- **Owner 09:44–09:49 Riyadh:** «تبديل الحساب» went to the dashboard (defect 239); the marketing page at 95+ in PageSpeed, «الصفحة 100%», phone first.
- **PageSpeed read 09:48 (mobile = desktop):** Performance 100, Accessibility 93, Best Practices 96, SEO 91; causes in MKT-SPEED-A11Y-001.
- **Built:** PUBLIC-SWITCH-ACCOUNT-001, MKT-SPEED-A11Y-001, MKT-AUTHED-CTA-001. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest 180 files / 1,347, `tsc -b`, oxlint, build; local build in headless Chrome (390 / 1350 px) — no console error, no `/auth/me`, no icon catalogue, 103 requests.
- **After deploy:** PageSpeed on campaignshub.io (mobile and desktop), the avatar menu's «تبديل الحساب», `/robots.txt` and `/.well-known/ard.json` (404).
# CURRENT STATE — 2026-12-06 — a link with no ceiling shows its report's content, on `fix/report-content-scope`

- **Owner 09:59 Riyadh (Razzah Avenue link):** «كل المحتويات ليش ما تظهر؟ … او تحليل الإعلان» (defect 238). Read through the link's API: `/creatives` total 0, no platform, window clamped to 6 Nov – 6 Dec, over a report whose roster lists 227 ads that spent in 22–28 Nov.
- **Built:** REPORT-SHARE-CONTENT-SCOPE-001 (a scopeless snapshot link reads its report's project, campaigns, platforms and period), REPORT-PLATFORM-BEST-OWN-001 (each platform card names its own best ad), REPORT-ROSTER-NO-DELIVERY-001 («لم تعمل خلال الفترة» apart from «غير معروضة هنا»). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `SnapshotLinkContentScopeTest` 2 (fail on main); share/report suites 203; vitest roster + platform ads 27 (3 new fail on main); `tsc -b`.
- **Found, not code:** the report is titled 29 Nov – 5 Dec and saved fixed on 22–28 Nov (the Owner corrects its period); the project's Salla link is the partner demo store (7 orders, test products) while GA4 counts 95 purchases — the Owner unlinks it. TikTok and Snapchat both read 925 adds to cart that week in `daily_metrics` (the week before 615 and 801): stored as the platforms sent it, no code defect found.
- **Next, own PRs:** a store-link guard (store domain against the GA4 stream, Salla demo stores flagged) and one count base for the content-type comparison.
# CURRENT STATE — 2026-12-06 — every content film plays, on `fix/content-films-always-play`

- **Owner 00:00 Riyadh (ReSano's live link):** TikTok videos show only covers; a full check so every content item from every platform plays (defect 237).
- **Read on that link:** TikTok 120 films — 69 play, 32 lapsed links (cover, no player), 3 no film stored, 16 Spark posts with no file; Snapchat 24 play.
- **Built:** MEDIA-FILM-FRESH-001 (our film address renews a lapsed TikTok/Meta link on play) and MEDIA-PLATFORM-EMBED-001 (TikTok's Embed Player for Spark posts, YouTube's for Google video ads; the player falls back to it). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `ContentFilmsAlwaysPlayTest` 9 (fails on main); media/report/live-payload suites; vitest content 710, reports 969; `tsc -b`.
- **After deploy:** play the lapsed TikTok films and the Spark posts on ReSano's link; a Google video ad on a link that has one.
# CURRENT STATE — 2026-12-05 — a person's own AI key answers them everywhere, on `feat/assistant-personal-key`

- **Owner 16:01 Riyadh:** «مساعدك» on OpenAI for him personally, every user with their own key; at 16:03 he chose: without a key the free platform agent stays, his key answers him in every workspace and on WhatsApp.
- **Built:** AI-PERSONAL-KEY-001 — `user_ai_keys`, the person's key first (then the workspace's, then the platform's), its failure handed to the platform agent in the same turn; «مفتاحك الخاص» in the drawer. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `AgentAssistantTest` 3 new (fail without the change), related suites 149; vitest 281; `tsc -b`; pint.
- **Owner after deploy:** his OpenAI key and model in «مفتاحك الخاص», «اختبار», then a question in the product and on WhatsApp.
# CURRENT STATE — 2026-12-05 — what is live after #1519, #1524 and #1527, on `docs/owner-access-evidence`

- **Read on Production 13:50–13:58 Riyadh (Owner's browser, the CampaignsHub connector):** ADMIN-ACCOUNT-001 VERIFIED (/admin/account/security stays in the console; two-step on). MCP over every workspace answers `list_workspaces` (10). Phone codes: SMS offered, WhatsApp hidden until `ch_auth_code` is approved. Platform AI key: Gemini and OpenRouter «يعمل»; DeepSeek and Kimi hold no key.
- **Overrides logged:** #1524 and #1527 were merged with checks running; all 25 required checks then passed on each head.
- **WhatsApp code, 15:52:** payment method added; `ch_auth_code` refused (`code 10`) because the account's daily limit is 250 and authentication templates need 2,000. **Owner 15:58:** SMS only until Meta raises the limit on its own, then rerun `whatsapp:meta-auth-template`; close #1522; a DeepSeek or Kimi key, or OpenRouter credit, if he wants them (no free model of either on OpenRouter today).
# CURRENT STATE — 2026-12-05 — a rule set to «auto» executes directly, on `feat/rules-direct-execution`

- **Owner 2026-12-05 14:19:** rules with three logics (direct execution, approval and alert, alert), like TikTok's and Meta's automated rules; he sets a rule and wants it to run without coming back to him.
- **Found:** the three modes already existed (`monitor`, `recommend`, `auto`) but `auto` still waited for the trust ladder (30 days, 10 decisions, 90% approved) and a grant, so it never ran on its own.
- **Built:** RULES-DIRECT-001 — `auto` pauses and budget cuts run at once in the name of whoever saved the rule; a raise or a resume still waits for a person; direct runs are not counted towards the ladder. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `AutomationRulesTest` 27 (three new); agent, proposal, autonomy and MCP suites 233; pint.
- **Still gated:** `AGENTS_EXECUTE_PROVIDERS` is meta, google; Snapchat and TikTok answer `execution_not_enabled_for_provider` until the Owner's reversible test. **Next:** an MCP read of what each rule did and whether the platform confirmed it.
# CURRENT STATE — 2026-12-05 — TikTok joins the platforms that execute approved changes, on `feat/enable-tiktok-execution`

- **Owner 2026-12-05 14:31:** two TikTok pauses on Kaf Roasters were approved and blocked with `execution_not_enabled_for_provider`; he told me to carry it out.
- **Built:** OPS-CONTROL-EXEC-001 — `scripts/set-agent-execution.sh` (one key, fixed values, backup, byte-for-byte proof) and a manual workflow `production-agent-execution.yml` (`enable` = meta, google, tiktok; `rollback` = meta, google). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** the script run on temp env files (key present, absent, no trailing newline, rollback).
- **Owner after merge:** dispatch the workflow with `enable`; then I approve proposals 89915e80 and bb7d11f7 again and read the pause back from TikTok. Snapchat stays off.
# CURRENT STATE — 2026-12-05 — campaigns launched and several changes decided from the chat (MCP), on `feat/mcp-launch-campaigns` (issue #1530)

- **#1529 merged `ebc0360`** (the owner's visits in the platform trail only). The Owner's connection works from this session: `list_workspaces` returned 10 workspaces.
- **Owner 13:52:** full control from the chat, in four batches. **Built (batch 1):** MCP-LAUNCH-001 — launch options, strategy, draft, publish and switch on, list plans; `propose_changes` and `decide_proposals` for a budget spread over campaigns. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `McpLaunchTest` 4; MCP, launch and agent suites 62; pint.
- **Batch 2 built on `feat/mcp-budgets` (issue #1532, stacked on #1531):** MCP-BUDGETS-001 — `list_budget_entries` and `change_budget` (add, adjust, reallocate, undo), previewed first and recorded only with the preview's token. `McpBudgetsTest` 3. IMPLEMENTED_NOT_VERIFIED.
- **Batch 3 built on `feat/mcp-workspace` (issue #1535, stacked on #1533):** MCP-WORKSPACE-001 — `list_clients`, `list_team`, `change_workspace` (15 actions on clients, projects and team through the product's own routes; previewed, token spent once, nothing deleted for good). `McpWorkspaceTest` 7. IMPLEMENTED_NOT_VERIFIED.
- **Batch 4 built on `feat/mcp-reports` (issue #1540, stacked on #1538):** MCP-REPORTS-001 — `list_reports`, `list_report_links`, `get_report_link`, `get_report_options`, `change_report` (nine actions through the report pages' own routes; a link answers with its address, never its token or a password; nothing revoked or deleted). `McpReportsTest` 4. The preview/confirm engine is now one class, `ConfirmedRoutes`. IMPLEMENTED_NOT_VERIFIED.
- **#1538 merged `c29b4a4` by the Owner before its backend shards finished (logged in `CHANGE_MANAGEMENT.md` §5); it carried #1531 and #1533, so batches 1–3 are on Production (Deploy Production run 47514381680).** This branch carries the engine refactor and batch 4. **Then:** Snapchat and TikTok execution after a reversible test each (the Owner names the account and the test ad).
# CURRENT STATE — 2026-12-05 — a conversation learns whether a platform will execute, before approval, on `feat/ops-control-audit`

- **Owner 2026-12-05:** audit CampaignsHub and MCP against all seven platforms so ads run from one conversation; handle `execution_not_enabled_for_provider`; real execution and read-back.
- **Found:** the adapters carry far more than the conversation can ask for — `ProposalAction` is closed at pause, resume and daily budget; execution is on for `meta, google` only; LinkedIn, X and ChatGPT Ads have no write adapter. The error appeared only after an approval. Matrix: `docs/OPS_CONTROL_MATRIX_2026-12-05.md`.
- **Built:** OPS-CONTROL-EXEC-VISIBLE-001 — `execution` (enabled / not_enabled / no_write_adapter) on `propose_change` and `list_proposals`. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `ExecutionGateTest` 3, MCP decide, server, rules and executor suites 35 pass; ledger guards 29; pint on touched files.
- **Next PRs:** MCP-ACTIONS-002 (rename, bid strategy, schedule), MCP-OPS-READ-003 (integration state, reports), MCP-BATCH-004.
- **Owner:** one reversible test per platform on a real Snapchat and TikTok account, then `AGENTS_EXECUTE_PROVIDERS`; which account and test ad is his to name.
# CURRENT STATE — 2026-12-05 — the platform owner's visits are recorded for the platform only, on `feat/owner-visit-platform-trail` (issue #1528)

- **Deployed:** #1524 `6d7bb72b6` (run 47508729712) carried #1522: «اختر المساحة» at /admin/workspaces and the full visit are on Production; #1522 is left open with nothing new, to be closed.
- **Owner 2026-12-05 13:15:** «يُسجَّل عندي فقط» — what he does inside a workspace is recorded in the platform's trail, not the workspace's. **Built:** `audit_logs.platform_only` (migration), marked on every row of a full visit or an owner connector call; tenant-scoped reads never see it. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `PlatformOwnerFullAccessTest` 7 (the new case fails without the change), `SupportAccessTest`, audit/access/activity suites (failures identical on main here: PHP 8.3, bcmath).
- **Owner after deploy:** enter a workspace from «دخول المساحات», change one thing, read it in /admin «سجل التدقيق» and not in the workspace.
# CURRENT STATE — 2026-12-05 — a phone code over WhatsApp leaves through Meta, on `fix/phone-code-whatsapp`

- **Owner 12:30 Riyadh:** phone codes do not arrive. Read on Production: the SMS code reached Twilio and Twilio accepted it; it expired while his phone was off (Twilio Verify log: earlier Saudi codes `Approved`). The WhatsApp choice read «مفعّلة» and sent nothing (`awaiting_provider_credentials`).
- **Built:** PHONE-CODE-WHATSAPP-001 — one WhatsApp sender for every code (Meta authentication template `ch_auth_code` with a copy-code button, offered only once Meta approves it), `whatsapp:meta-auth-template`, WhatsApp first on the account page. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `PhoneCodeWhatsAppTest` 6 (three fail on main); related suites 321; vitest 17; `tsc -b`.
- **Twilio account, read only:** pay-as-you-go, $19 with auto-recharge, Verify service «CampaignsHub» (SMS, 6 digits), Fraud Guard standard, no blocked attempt in 30 days, SMS and voice open to all 249 countries, «do not share» line off. Narrowing the countries and that line: proposed, not approved, not changed.
- **Owner after deploy:** submit the template, wait for Meta's approval, send a code by WhatsApp.
# CURRENT STATE — 2026-12-05 — the platform owner runs every workspace from the chat (MCP), on `feat/mcp-platform-owner`

- **Owner 2026-12-05 04:16 Riyadh:** MCP with full control of every workspace, project and client from the chat, approvals in the chat; «نفذ مباشرة على جيت هب».
- **Built:** MCP-PLATFORM-SCOPE-001 — OAuth «سماح» for the platform owner with the authenticator code; a 12-hour token over every workspace, `list_workspaces` then `workspace_id` on every tool, each call pinned to that workspace and audited in its trail; decisions through the approval gateway. MCP-REVOKE-GRANT-001 — revoking a connection now ends its refresh grant (everyone). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `McpPlatformOwnerTest` 6 (revoke case fail-first); MCP/support/proposal/executor/automation/WhatsApp suites 131; vitest 106 files / 723; `tsc -b`; pint.
- **Order to merge:** #1519 merged as `dabe766`; this PR carries #1522, so merging it lands both (#1522 can then be closed).
- **Owner after deploy:** authenticator on, add `https://mcp.campaignshub.io` in Claude, type the code at «سماح», ask for the workspaces, approve one pending proposal in the chat.
# CURRENT STATE — 2026-12-05 — the platform owner enters every workspace as its owner, on `feat/platform-owner-full-access`

- **Owner 2026-12-05 04:16 Riyadh:** the admin account signs in to every workspace without exception, active in all, with a choose-the-workspace step after sign-in; then «نفذ مباشرة على جيت هب».
- **Built:** PLATFORM-OWNER-ACCESS-001 — support access gains `mode: full` (8 h, writes allowed, secrets/money/permanent deletion refused, every write in the tenant's audit), authenticator app required, one password per 8 h; «اختر المساحة» at /admin/workspaces after sign-in. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `PlatformOwnerFullAccessTest` 5, `SupportAccessTest`; vitest 99 files / 687 incl. the new page test; `tsc -b`; pint. Failures in `DigestsVisualV2Test`, `Membership*`, `RegistrationOnboardingTest` are identical on main here (PHP 8.3).
- **Next:** MCP-PLATFORM-SCOPE-001 — MCP for the platform owner over every workspace, approvals in the chat, its own PR.
# CURRENT STATE — 2026-12-05 — #1525, #1519 and #1521 on Production, on `docs/1521-evidence`

- **Deployed:** #1525 `2f43789ac` (run 47502379155), #1519 `dabe76675` (run 47503365200), #1521 `ea76b7b59` (run 47505103567; merged before CI finished, logged in `CHANGE_MANAGEMENT.md` §5; CI then green on its head).
- **CI after #1525:** chromium shard 6 green on two heads; the PDF specs no longer fail. PDF-WEBSITE-FUNNEL-PAGE-001 stays IMPLEMENTED_NOT_VERIFIED until a client PDF with the website parts is read on Production.
- **Owner:** read /admin/settings/ai with the browser's saved sign-in (SECRET-FIELD-AUTOFILL-001); keys for DeepSeek and Kimi if wanted (paid per use; Kimi gives a trial credit).
- **Next:** AI layer batch 2 (a light and a strong model per request, order set from the admin page).
# CURRENT STATE — 2026-12-05 — #1516 and #1518 on Production; secret fields keep the browser's sign-in out, on `fix/secret-fields-autofill` (issue #1520)

- **Deployed:** #1516 `2897b42` (run 47467201637), #1518 `bf0ffdd` (run 47467932928; merged before CI finished, logged in `CHANGE_MANAGEMENT.md` §5).
- **Production 05:34 Riyadh, Owner's browser, /admin/settings/ai:** «سيرفر خاص» row present; «اختبار» on Gemini and OpenRouter answers «يعمل». AI-KEY-PROBE-001 VERIFIED.
- **Found there:** Chrome filled the saved admin sign-in into the own-server address and key. **Built:** SECRET-FIELD-AUTOFILL-001 (one helper, every key field). IMPLEMENTED_NOT_VERIFIED.
- **Found on `main`'s CI:** client PDF export refused by the print layout gate when the GA4 acquisition page needs a scale under 0.85 (shard 6). Fixed by #1525 (`2f43789ac`, Deploy Production run 47502379155); this branch carries it.
# CURRENT STATE — 2026-12-05 — the platform owner's own password and security inside /admin, on `fix/admin-account-pages`

- **Owner 2026-12-05 04:11 Riyadh:** every personal item of the admin avatar menu sent him back to the console home; he could not change his password. Read in his browser: the menu pushed `/app/account/*`, the `/app` guard replaced it with `/admin`.
- **Built:** ADMIN-ACCOUNT-001 — `/admin/account/{profile,password,security,preferences}`, the menu and tabs resolve personal links inside the console; backend unchanged. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `portalPath.test.ts` new cases; vitest `src/app` + `src/features/account` 149; `tsc -b`; oxlint.
- **Owner after deploy:** change the admin password, turn on two-step and sign out other sessions from /admin/account/security.
# CURRENT STATE — 2026-12-05 — a client PDF with the website parts prints again, on `fix/pdf-website-funnel-page` (issue #1523)

- **Found on `main`'s CI (chromium shard 6, every run today):** the client PDF export refused by the layout gate — `__ga4_acquisition` needed fit 0.836 (floor 0.85). Reproduced locally on the store project's client report (page 6, 0.836).
- **Built:** PDF-WEBSITE-FUNNEL-PAGE-001 — on paper the website funnel has its own page; its bars count as chart ink so the page is not read as blank. IMPLEMENTED_NOT_VERIFIED.
- **Next:** AI layer batch 2 (a light and a strong model per request, order set from the admin page).
# CURRENT STATE — 2026-12-05 — AI layer batch 1: own server, key test, fallback in the same turn, on `feat/ai-self-hosted-fallback` (issue #1517)

- **Owner 04:13:** a unified AI layer on what exists. Compared first (`docs/AI_SELF_HOSTING.md`): API now, a GPU server only when volume justifies it.
- **Built:** AI-SELF-HOSTED-001 («سيرفر خاص»: address, generated key shown once, tried first), AI-FALLBACK-ANY-001 (a provider's failure hands the same turn to the next key), AI-KEY-PROBE-001 («اختبار» reads each provider's model list). IMPLEMENTED_NOT_VERIFIED.
- **Next batches:** per-request routing (a light and a strong model) with an order set from the admin page; cost per provider and per workspace.
# CURRENT STATE — 2026-12-05 — a project question reads the project's totals, on `fix/assistant-project-totals` (issue #1515)

- **#1514 merged `c0dd3db` by the Owner before CI finished (logged in `CHANGE_MANAGEMENT.md` §5); Deploy Production run 47457028093 succeeded.** One chromium spec failed after it (the removed key field); fixed here.
- **Production 2026-12-05 04:03 Riyadh (read in the Owner's browser):** /admin/settings/ai holds Gemini `gemini-3.8-flash` (active) and OpenRouter `nvidia/nemotron-3.5-super-vl:free`, both on. 04:06: the assistant answers, but long and from one campaign.
- **Built:** AI-ASSISTANT-PROJECT-TOTALS-001 — `list_campaigns` carries project and per-platform totals with their change; one answer shape for a project question; WhatsApp about 600 characters, at most 2 messages. IMPLEMENTED_NOT_VERIFIED.
- **Next (Owner 04:13, unified AI layer):** self-hosted open-weight endpoint as a provider, per-request routing and fallback on any failure, cost per provider, after the self-hosting vs API cost comparison.
# CURRENT STATE — 2026-12-05 — «مساعدك» on one platform key, no key asked of anyone, on `feat/platform-agent-no-keys` (issue #1513)

- **#1512 merged `6c56c99` and deployed (run 47453449610).** Then the Owner, 03:22–03:36 Riyadh: no user adds a key; the assistant in the product and on WhatsApp free, like TikTok's Ad Assistant (read in his browser: a floating «Ask anything», a side panel, a first line on the account's state, three suggested questions, history, support).
- **Built:** AI-PLATFORM-AGENT-001 — the platform key takes DeepSeek, Kimi, OpenRouter with a named model; the drawer's key section removed; a key that hits 429 rests and the next answers. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** four new backend cases fail on main; agent/AI/WhatsApp suites 437 (failures identical on main); vitest agents + admin + settings 423, `tsc -b`.
- **Owner after deploy:** one free key and its model in /admin/settings/ai, switch it on, ask on WhatsApp.
- **Next batch (Owner agreed the order):** the floating «اسأل مساعدك» and side panel on every page, TikTok-style.
# CURRENT STATE — 2026-12-05 — «مساعدك» on DeepSeek, Kimi or OpenRouter, on `feat/ai-compatible-providers` (issue #1511)

- **Owner 2026-12-05:** after the WhatsApp number answered «لا يوجد مفتاح ذكاء اصطناعي», he asked for DeepSeek, Kimi and free models.
- **Built:** AI-COMPAT-PROVIDERS-001 — three OpenAI-compatible providers through the existing OpenAI client (own address, `max_tokens`, reasoning kept across tool rounds), listed in the settings drawer with an example model name. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `AgentOpenAiClientTest` 10 (three fail on main), agent/AI/WhatsApp suites 173, `AIBYOKTest` 5; vitest agents 39, `tsc -b`.
- **Owner after deploy:** add the key and model in «مساعدك» ← الإعدادات, press «اختبار», ask on WhatsApp.
# CURRENT STATE — 2026-12-05 — Meta videos play on 1kcoffee's links, on `docs/meta-video-verified`

- **Production 2026-12-05 02:20 Riyadh (#1509 `8ee9626`, sweep run 47441962014):** `video_files` wanted 36, with_source 36; the two Meta videos play (20 s, 15 s, 720×1280) in the shared links' content tab, read in the Owner's browser on all four active links. META-VIDEO-FILES-DIAG-001 and META-VIDEO-NO-SOURCE-001 VERIFIED.
- **Found:** two links had «تشغيل الفيديو» off (link settings) and showed «شاهد الإعلان على ميتا»; both switched on by the Owner's word. Open: `act_628943503215859` (older connection, code 10) needs a reconnect with the work account.
# CURRENT STATE — 2026-12-05 — what Meta returned for each video is counted, on `fix/meta-video-files-diag`

- **Owner 2026-12-05:** after reconnecting every Smart Code connection with the work account the Page list is 65 and no video is left unasked, yet 1kcoffee's Meta videos have no `video_url`.
- **Built:** META-VIDEO-FILES-DIAG-001 — `media.video_files` counts videos wanted, answered with a file, with a picture only, not answered. IMPLEMENTED_NOT_VERIFIED.
- **Found (structure-shapes probe):** the library returns `source` for 11 of 12 videos; every ad video node answers `{id, picture}` without `source`, was counted answered, so the Page-token route never ran. **Built:** META-VIDEO-NO-SOURCE-001 — only a file counts as an answer. IMPLEMENTED_NOT_VERIFIED.
- **After deploy:** one Meta structure pass, then read `video_url` and `media.page_films` for act_724261185969080.
# CURRENT STATE — 2026-12-05 — «مساعدك» on WhatsApp over Meta's Cloud API, on `feat/1506-whatsapp-agent` (issue #1506)

- **Owner 2026-12-04:** run «مساعدك» on WhatsApp for CampaignsHub; Meta set up in the browser, code by issue → branch → PR.
- **Meta, done in the browser (read in WhatsApp Manager):** app «CampaignsHub Messaging», messaging account «CampaignsHub», number verified and its profile, 36 `ch_*` templates submitted (all in review except `ch_security_alert` ar rejected; Meta moved several to Marketing), system user «CampaignsHub Messaging» (Admin) on that app and account only. The ads app was not touched. Stopped at «Generate token»: the Owner's.
- **Built:** WHATSAPP-AGENT-001 (adapter, webhook, linking, assistant channel, prompt-cache metering, UI) and NOTIFICATION-CHANNELS-001 over Meta. IMPLEMENTED_NOT_VERIFIED.
- **#1507 merged `75fb727` by the Owner before CI finished (logged in `CHANGE_MANAGEMENT.md` §5); Deploy Production run 47437328517 succeeded.** Two guards red on main, fixed on `fix/whatsapp-voice-and-retries`.
- **Local evidence:** `WhatsAppAgentTest` 22 (two fail without their fix); related suites — every failure also fails on main here (bcmath and PHP 8.4 mail render); vitest settings + agents 187, `tsc -b`.
- **Owner:** token and app secret on the server, `whatsapp:meta-register`, `whatsapp:meta-status`, callback + `messages`, app Live, payment method.
- **After Meta decides the templates:** edit each Arabic one to name the product «كامبينز هب» (BRAND-LANG-001); Meta locks them while in review.
# CURRENT STATE — 2026-12-04 — a Page shared as a partner is asked for its token through the business, on `fix/meta-partner-pages`

- **Production read (#1504 deployed, sweep and diagnostics 2026-12-04 22:50 Riyadh):** act_724261185969080 — 36 videos unanswered, all name a Page, the user's list returns 9 Pages and none of them is theirs (`page_not_listed 36`). The Owner: the Pages reach the agency as a partner share. The launcher's page list (read in his browser, nothing sent) shows the same 9.
- **Built:** META-PARTNER-PAGES-001 — the missing Pages are asked for a token through `owned_pages` and `client_pages` of each business, then by their own node. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `MetaStructureResilienceTest` 26 (the partner case is new).
- **After deploy:** one Meta structure sweep, then read `media.page_films.partner_pages` for act_724261185969080.
# CURRENT STATE — 2026-12-04 — planner and tools verified on Production, on `docs/planner-tools-verified`

- **Production 2026-12-04 11:30 Riyadh (#1483 `0346b3e62`, run 47284407369), read in the Owner's browser:** `/b` opens the planner with the homepage header and footer and `noindex`; the planner chunk carries ChatGPT; `/me/access` holds `tools`. TOOLS-FOR-ALL-001, TOOLS-SHORT-LINK-001, PLANNER-CHATGPT-001, SITE-CHROME-001 VERIFIED. Not exercised: switching `tools` off on a real member.
# CURRENT STATE — 2026-12-04 — two goals in the planner verified on Production, on `docs/two-goals-verified`

- **Production 2026-12-04 12:30 Riyadh (#1493 `2c27ca25f`, run 47305467945), read in the Owner's browser on /b:** sales + offline branches, total 30,000 ر.س split 21,000 / 9,000, one table per goal. BUDGET-PLANNER-TWO-GOALS-001 VERIFIED. CI note: `report-pdf-download.spec.ts` failed once on shard 6 (not planner code) and passed on its one re-run.
# CURRENT STATE — 2026-12-04 — why a Meta film is still missing is counted in the sweep's outcome, on `fix/meta-video-page-diag`

- **#1503 merged `01de5e8d2` and deployed (run 47394731734).** Owner reconnected 1kcoffee's Meta; a structure sweep ran (run 47396050203): that account `asked 98, resolved 67, stopped_by null`, and the two Meta videos still have no `video_url` (7 of 7 carry `watch_url`).
- **Found in Meta Developers (read only, nothing saved):** the Live app is «كامبينز هب» 2522024788304349 (the Owner is its administrator); 4655623471339675 is its configuration's id, not an app. The configuration holds five permissions and offers no Instagram permission, so `instagram_basic` cannot be added without adding the Instagram product.
- **Built:** META-VIDEO-PAGE-DIAG-001 — the Page-film route records counts (no Page named, Page not in the user's list, reads, refusals by kind) in the media outcome that `integrations:diagnose` prints. IMPLEMENTED_NOT_VERIFIED.
- **After deploy:** one Meta structure sweep, then read `media.page_films` for act_724261185969080.
# CURRENT STATE — 2026-12-04 — a Meta film a Page posted is read with the Page's own token, on `fix/meta-video-page-token`

- **Owner 2026-12-04 20:40 Riyadh:** the fb.me link needs a Meta sign-in, so he asked for the radical fix so all content appears, and approved the Page-token read and `instagram_basic`.
- **Built:** META-VIDEO-PAGE-TOKEN-001 — a video the library and the user token did not return is asked with the token of the Page its ad names (`/me/accounts`); never another Page's token. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** two new `MetaStructureResilienceTest` cases (the first fails on main); Meta suites 344 pass, two failures identical on main; ledger guards 35; pint.
- **Still open:** adding `instagram_basic` to the Live app's configuration (Meta Developers) then one reconnect; after deploy a Meta structure pass on 1kcoffee and a read of how many Meta videos carry a `video_url`.
# CURRENT STATE — 2026-12-04 — read-back on every platform, a mismatch notified, rules managed over MCP, on `feat/verify-all-platforms`

- **Owner 2026-12-04 13:58:** finish the MCP items without coming back; he also had every alert and task older than a day closed (19 alerts resolved, 7 tasks cancelled, through the app's own API).
- **Built:** AGENTS-VERIFY-ALL-001 (Google Ads and TikTok read-back, an owner notice on a final mismatch, `verification` on the approvals page, `list_proposals` and the proposals endpoint) and MCP-RULES-001 (`save_rule`, `set_rule_enabled`, behind the token's own `mcp:rules` tick, through the rules page's validation and permission answer). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** 72 backend tests across executor, MCP, automation, notification-policy and token suites pass; vitest agents 37 and `aiConnectToken` 3; `tsc -b`.
- **Still the Owner's:** the 24 pending requests (expire 5–7 Dec), the reversible test per platform then `AGENTS_EXECUTE_PROVIDERS` for Snapchat and TikTok, autonomy grants, and the weekly pause rule's weekday and minimum spend (10 or 20 USD).
# CURRENT STATE — 2026-12-04 — an open budget «على الأداء», on `feat/budget-on-performance` (NO-BUDGET-REMINDER-CAP-001 merged as #1500 `42a7033`)

- **Owner 2026-12-04 15:17 Riyadh:** his own clients (Razzah Avenue, ReSano, SADA, Tamayoz) run on performance with no total budget, some with a daily cap on the platforms only.
- **Built:** BUDGET-PERFORMANCE-OPEN-001 — payment mode `performance`: no amount, spend counted, no remaining, no budget notice, counts as a budget. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `BudgetOnPerformanceTest` 2 (fail on main), `FinanceChaseTest` 15; vitest funding/projects/clients 220, `tsc -b`.
- **Owner after deploy:** record those four as «على الأداء» from «أضف ميزانية».
# CURRENT STATE — 2026-12-04 — the planner PDF's issue date reads in order, on `fix/planner-pdf-date-order`

- **Owner 2026-12-04 15:21:** the date at the foot of the PDF was reversed.
- **Built:** BUDGET-PLANNER-PDF-DATE-ORDER-001 — the date takes the page's direction, the time alone is left to right. VERIFIED on Production 2026-12-04 20:36 Riyadh (#1499 `63759cc`): the print block on /b carries the date right to left and the time left to right (the printed file itself was not opened).
- **Local evidence:** vitest planner 21, `tsc -b`, oxlint.
# CURRENT STATE — 2026-12-04 — the no-budget reminder: today's spend, three then one, then silence, on `fix/no-budget-reminder-cap`

- **Owner 2026-12-04 15:17 Riyadh (inbox open):** «صرف بدون ميزانية: Tamayoz» 51 mails since 1 Dec with the campaigns stopped four days; three then one the next day then none; today's spend only. Owner defect 236.
- **Found:** three producers for one fact — `unfunded()` (7-day window, hourly because its daily key only held 60 minutes), the scan's daily «مشروع يصرف بلا ميزانية» (7-day window), and the uncapped chase.
- **Built:** NO-BUDGET-REMINDER-CAP-001 — the chase is the one message, capped per episode (3 + 1); `unfunded()` retired; the scan opens the task without a mail. IMPLEMENTED_NOT_VERIFIED.
- **Next:** BUDGET-PERFORMANCE-OPEN-001 — an open budget «على الأداء» (no amount) for Razzah Avenue, ReSano, SADA, Tamayoz, its own PR.
# CURRENT STATE — 2026-12-04 — a Meta ad that has no film of ours offers «شاهد الإعلان على ميتا», on `feat/meta-watch-on-meta`

- **Owner 2026-12-04:** the reconnect through #1487 worked (the ad account ending 9080 stays linked) but the token still holds `ads_read, business_management, public_profile`, so Meta keeps refusing video nodes; the Page-permission route is parked and the fallback is a link.
- **Built:** META-WATCH-ON-PLATFORM-001 — Meta's own shareable preview, offered as one link where we hold no film. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `MetaWatchOnPlatformTest` 3, presenter suites, vitest 38, `tsc -b`.
- **Owner decision still open:** add `pages_show_list` and `pages_read_engagement` to the live app's Configuration, then one more reconnect.
# CURRENT STATE — 2026-12-04 — two goals read as one table in the budget planner, on `feat/planner-one-table`

- **Owner 2026-12-04 13:55:** one table per goal was a poor design; merge both goals into one clear table, impressions and clicks from the budget for every goal, an extra column only for goals that need results (sales, leads, installs).
- **Built:** BUDGET-PLANNER-ONE-TABLE-001 — one table per platform across both goals (screen and PDF); a result goal adds its cost and result columns, the branches goal none. VERIFIED on Production 2026-12-04 15:20 Riyadh (#1496 `c38b018`): /b with sales + branches reads one table, total 30,000 ر.س, 558 orders.
- **Local evidence:** vitest planner 20, `tsc -b`, oxlint.
# CURRENT STATE — 2026-12-04 — an executed change is read back from the platform, on `feat/self-managed-verify`

- **Owner 2026-12-04 11:28:** «ابني أساس قوي وبدون مراجعتي لكي أتحقق من تفعيلها 100% لأني أحتاج إدارة ذاتية».
- **Found:** `executed` only meant the platform answered the write with success; nothing read the entity back.
- **Built:** AGENTS-VERIFY-001 — read-back after every execution (Meta, Snapchat), `verified` / `mismatch` / `unverifiable` in the proposal's log, a mismatch counted against the trust ladder. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `AgentExecutorTest` 13, `AgentAutonomyTest` 7; agent/proposal/MCP/automation/write/ledger suites 639 pass, 6 fail the same on main (PHP 8.3 render, PDF, VAT review).
- **Not done, the Owner's:** enabling Snapchat and TikTok execution (`AGENTS_EXECUTE_PROVIDERS`) after one reversible test each, autonomy grants, the 21 pending requests (deadline 7 Dec). **Next:** Google Ads and TikTok read-back.
# CURRENT STATE — 2026-12-03 (night) — one balance reads its spend rows in two statements, on `perf/funding-balance-grouped`

- **Owner 2026-12-03 23:00:** «صفحة الميزانيات ثقيلة». Timed from his browser at 22:59 Riyadh: `/funding` 2.0–2.5 s (1.3–1.5 s when quiet).
- **Built:** FUNDING-BALANCE-GROUPED-001 — `FundingBalance::of` reads a budget's spend rows in two grouped statements instead of ten; no figure changes. IMPLEMENTED_NOT_VERIFIED. Finance, its own PR.
- **Local evidence:** new `FundingLedgerTest` case fails on main (10 reads, here 2); `of()` identical old against new on a generated fixture; board of three budgets 111 → 90 statements; 58 funding tests pass.
- **Next:** read `GET /funding` in `production-perf.yml` after deploy; the grouped read across budgets (payments, freshness, ledger per budget remain); DB-STATEMENT-COST-001.

# CURRENT STATE — 2026-12-04 — two goals in the budget planner, and the offline branches goal, on `feat/planner-two-goals`

- **Owner 2026-12-04 11:30–11:31:** a campaign has several paths (offline branches, sales), so the goal step takes two goals; the branches path is impressions and landing-page visits only.
- **Built:** BUDGET-PLANNER-TWO-GOALS-001 — goal «زيارات الفروع (أوفلاين)», an optional second goal with its share of the budget, one table per goal in the outputs and the PDF. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest planner + components + lib + app (125 files, 909), `tsc -b`.
# CURRENT STATE — 2026-12-03 — planner and tracking links for every role, /b, ChatGPT in the planner, on `feat/planner-for-everyone`

- **Owner 2026-12-03 22:12–22:20:** the planner and tracking links for finance, project management and every role, switchable per member in the settings; the public planner on a short hidden address; ChatGPT among the platforms.
- **Built:** TOOLS-FOR-ALL-001 (section `tools`, held by everyone, switched off per member), TOOLS-SHORT-LINK-001 (`/b`, noindex), PLANNER-CHATGPT-001. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest lib + planner + components (155 files), `tsc -b`; backend `php -l` only (Composer could not reach GitHub), CI runs `AccessSectionsTest` and `ShortLinkTest`.
# CURRENT STATE — 2026-12-03 (night) — a Meta reconnect also looks at the businesses' accounts, on `fix/meta-reconnect-business-edge`

- **Owner 2026-12-03 23:05:** the reconnect of one client's Meta connection was refused a fourth time with the same account chosen.
- **Production log read (diagnostics run 47192209904):** the new token listed 17 accounts and not the connection's one (ending 9080). The old connection is untouched and keeps syncing.
- **Built:** META-RECONNECT-BUSINESS-EDGE-001 — verification also reads the token's business edges, as discovery does. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `MetaMultiAppTest` 25 pass (the new case is the shared-in account).
- **After deploy:** one more reconnect by the Owner; then a read-only probe for the new permissions.
# CURRENT STATE — 2026-12-03 — one header and one footer on every public page, on `feat/site-chrome-unified`

- **Owner 2026-12-03 22:38:** the homepage's header and footer on every marketing page, starting with the public planner.
- **Built:** SITE-CHROME-001 — `SiteHeader` / `SiteFooter` in `PublicPageShell`, the services page and the homepage. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest 134 files / 978, `tsc -b`; headless Chrome of the planner.
# CURRENT STATE — 2026-12-03 — rules judge complete days, an ad's own age, active days, weekly runs, on `fix/rules-complete-days`

- **Owner 2026-12-03 22:22–22:24 (before a manual run of Karam's ad rule, which was not made):** a period long enough to judge; last 7 complete days; the ad active and older than 7 days itself; then the goal metric and a minimum spend; weekly on a chosen day. Owner defect 235.
- **Built:** RULES-COMPLETE-DAYS-001 (windows end yesterday), RULES-AD-OWN-AGE-001 (an ad's age from its own first delivered day), RULES-ACTIVE-DAYS-001 (`active_days`), RULES-WEEKLY-001 (weekly on a weekday). Minimum spend already existed (`min_spend`). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** the three new `AutomationRulesTest` cases fail on main; automation, agent, MCP, proposal and FX suites 340 pass; vitest automation 9, `tsc -b`.
- **#1484 merged `c9e2b996d` by the Owner before CI finished (logged in `CHANGE_MANAGEMENT.md` §5); Deploy Production run 47188405177 succeeded; CI then green on its head.** Production read 23:09 Riyadh: the rule catalog offers `weekly` and `active_days`. Next: read the 2026-12-04 09:00 run.
- **First run, 2026-12-04 09:00 Riyadh (read 09:20 over MCP):** the ad pause rules of Karam and Fursato read `acted` and filed 18 ad-level pause requests; Karam's increase recommendation filed 3 Snapchat ad-squad budget requests. All pending a person (no autonomy grant; Snapchat execution off). Rows stay IMPLEMENTED_NOT_VERIFIED until one executes.

# CURRENT STATE — 2026-12-03 (late) — a nightly database copy, bounded logs, a clean that lists first, on `ops/backups-cleanup`

- **Owner 2026-12-03 21:51 Riyadh:** «تحقق وسرع السيرفر … خذ نسخة احتياطية او يومية او اسبوعية وحماية السيرفر … ونظف المخلفات».
- **Since the checkpoint of the night:** the Owner merged #1473 (`12bb675`) before CI had run; it carried #1469, closed as superseded. Both deploys succeeded, the database restarted at 18:23 UTC (24 s). DB-SIZED-FOR-HOST-001 VERIFIED: the settings are in force (runs 47175330145, 47176137314). Override logged in `CHANGE_MANAGEMENT.md` §5.
- **Timed from the Owner's browser, 21:38 Riyadh:** `/funding` (11 budgets) 1.30–1.53 s quiet, 1.86–2.14 s during a sync sweep; `/me/dashboard` 0.29–0.33 s; `/bootstrap` 0.62–0.71 s. `/funding` is still over a second.
- **Built:** HOST-BACKUP-DAILY-001, HOST-LOG-ROTATION-001, HOST-CLEANUP-001, DB-ROUNDTRIP-PROBE-001. IMPLEMENTED_NOT_VERIFIED. Nothing on the server was removed.
- **Production, dispatched from this branch:** a nightly-type dump of 66 MB read back whole (run 47182277472); the evening's full dump is whole. One statement costs 0.73–0.94 ms as sent today and 0.17–0.37 ms when the driver builds it (three samples).
- **Found, the Owner's to decide:** Handover's queue and scheduler have not run for two weeks (exited 137); a stopped `vps` stack; 24 volumes attached to nothing, among them `crmv2_postgres_data`; how the server accepts sign-in (HOST-PROTECTION-001).
- **Also:** #1480 — RUNS-LATEST-PROBE-001's plan test failed CI on two branches that evening; it asserts what the indexes guarantee.
- **Next:** the working-hours window of 2026-12-04; DB-STATEMENT-COST-001 in its own PR (the switch, then the whole suite with it on); `/funding`'s grouped read.
# CURRENT STATE — 2026-12-03 (night) — every Meta video is asked and Meta refuses them, on `docs/meta-video-each-asked-evidence`

- **#1474 merged `4c2c8dd0b` by the Owner before CI finished (logged in `CHANGE_MANAGEMENT.md` §5); Deploy Production run 47175690753.**
- **Production, read-only:** probe run 47177500890 — on the account he was reading 35 video nodes asked (10 before), all code 10, stills 38 of 38. After the 18:55 UTC structure pass (diagnostics runs 47182193408, 47184084730) 12 of 14 accounts read `not_asked: 0`; two runs still `running` at 19:21 UTC (four deploys restarted the workers). Owner's browser 19:23 UTC: 29 of 471 Meta videos carry a film, no project's count moved.
- **Cause, established:** Meta refuses the video nodes. Access probe run 47179879680: the 13 connections in use hold `ads_read, business_management, public_profile`; one connection of the second app also holds the two Page permissions; no Instagram permission anywhere.
- **Not known:** whether those videos are Page or Instagram media (the creative's post identity is not read); whether the two unfinished accounts close on the next pass.
- **Owner decision pending:** Page and Instagram permissions on the app in use and one reconnect, or a «watch on Meta» link, or covers only. META-VIDEO-EACH-ASKED-001 stays IMPLEMENTED_NOT_VERIFIED; defect 232 open.
# CURRENT STATE — 2026-12-03 — a campaign budget held on its ad sets is moved there, on `fix/rules-squad-budget` (stacked on `fix/rules-pause-ads`)

- **Built:** AUTO-RULES-SQUAD-BUDGET-001 — a budget rule on a campaign whose money sits on its ad sets (Snapchat ad squads; Karam had 19 `skipped_no_budget`) files one request per active ad set by the rule's percent; each has its own cooldown and gateway checks. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** two new `AutomationRulesTest` cases fail on main; `AgentExecutorTest` Snapchat squad budget in micros; 257 automation/agent/MCP/write tests pass.
- **After deploy:** read Karam's next Snapchat budget-rule run: `proposed` per ad squad, not `skipped_no_budget`.

# CURRENT STATE — 2026-12-03 — decide proposals from the conversation (MCP), on `feat/mcp-decide` (stacked on `fix/rules-pause-ads`)

- **Built:** MCP-DECIDE-001 — `list_proposals` and `decide_proposal` over MCP; deciding only for a token made with the new `mcp:decide` tick (only on a proposing token); same `ProposalService` gate. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `McpDecideTest` 5 (4 fail on main), MCP and approval suites 82 pass; vitest `aiConnectToken` 2; `tsc -b`.
- **Owner after deploy:** make a token with both ticks in «ربط MCP», ask for one pending proposal to be approved, read it executed on the platform.

# CURRENT STATE — 2026-12-03 — ad-level pause rules reach the ad; operations-control audit, on `fix/rules-pause-ads`

- **Owner 2026-12-03 (brief «Full Advertising Control & AI Operations»):** a strict audit, then execution batches; first named defect: pause rules never act on a single ad. Audit: `docs/OPERATIONS_CONTROL_AUDIT_2026-12-03.md`; brief mapped to OPS-CONTROL-001 (PARTIAL). Owner defect 234.
- **Production read 2026-12-03 20:25–20:40 Riyadh (read-only, Owner session + MCP):** Karam 83 ad-level pause matches since 29 Nov, Fursato 57 since 18 Nov — all `unsupported_level`; `execution_enabled` only for meta and google; no autonomy grant on any project read; 4 Karam proposals pending since 2 Dec 23:40 UTC; 19 Snapchat campaign budget moves `skipped_no_budget` (budget on squads).
- **Built:** AUTO-RULES-AD-EXEC-001 — the engine asks for the ad itself, the executor carries `ad` targets, `propose_change` accepts ads and `list_creatives` names their platform ids. IMPLEMENTED_NOT_VERIFIED.
- **Owner:** one reversible test per platform, then `AGENTS_EXECUTE_PROVIDERS=meta,google,snapchat,tiktok`; autonomy grants if `auto` rules are to act alone; the four pending Karam proposals.
- **Next batches:** MCP-DECIDE-001, AUTO-RULES-SQUAD-BUDGET-001, MCP-VERIFY-001.
# CURRENT STATE — 2026-12-03 — the budget planner: thin line, small cards, PDF-plain outputs, no green, on `fix/planner-form-look`

- **Owner 2026-12-03 21:42–21:47:** thin top line, small cards for choosing, a form with «التالي», no green, outputs as plain as the PDF; preview approved 21:53.
- **Built:** BUDGET-PLANNER-FORM-LOOK-001. IMPLEMENTED_NOT_VERIFIED. Frontend only. Also folds the duplicated BUDGET-PLANNER-STEPS-001 row (the stale IMPLEMENTED_NOT_VERIFIED copy).
- **Local evidence:** vitest planner + components + lib + styles (110 files, 806), `tsc -b`; headless Chrome dark and light.
- **Production 2026-12-03 22:08 Riyadh (#1477 `b25e8ec`, Deploy Production run 47180080989):** read in the Owner's browser on /agency/planner. BUDGET-PLANNER-FORM-LOOK-001 VERIFIED.
# CURRENT STATE — 2026-12-03 — money added after a budget's end reopens it, on `fix/budget-end-superseded`

- **Owner 2026-12-03 18:50 (Fursato):** «انتهت الفترة المخططة والصرف مستمر» mailed right after finance added the budget; Production read: approved 25,000, remaining 18,290.83, `period_end` 2026-11-30. Owner defect 233.
- **Built:** BUDGET-END-SUPERSEDED-001 — a passed planned end that money was added after reads open everywhere (one method); the notice needs the re-read budget and real spend after the end; the next addition closes an open one. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `php -l` only (Composer could not reach GitHub here); CI runs the two new `FundingNotificationsTest` cases.
# CURRENT STATE — 2026-12-03 — every Meta video node is asked, on `fix/meta-video-reads-not-cut`

- **Owner 2026-12-03 21:12 Riyadh:** «كانت تشتغل فيديوهات ميتا ليش واقفه!», after being told a Meta film needed a new Meta permission. Owner defect 232.
- **Production read (his browser and diagnostics run 47137178145):** Meta films on three projects (22 of 46, 3 of 16, 3 of 34), none on six; on 11 of 14 accounts the video reads ended at ten refusals in a row with 3 to 188 videos not asked (26 on the account he was reading).
- **Built:** META-VIDEO-EACH-ASKED-001 — a video's permission refusal no longer ends the read; every video is asked, up to 150 refusals a pass. IMPLEMENTED_NOT_VERIFIED.
- **Corrected:** the earlier conclusion «a Meta film needs a Meta permission» (defect 231, META-VIDEO-LIBRARY-001) rested on the ten nodes that were asked. It is not established.
- **Not known until Production:** how many of the unasked videos answer. After deploy: the structure probe on that account, one Meta structure pass, the link's content tab.
- **Local evidence:** the new test fails on main and passes here; `MetaStructureResilienceTest` 23/23, neighbouring suites 53 (PHP 8.3, Postgres 16; phpstan not installed here).
# CURRENT STATE — 2026-12-03 (night) — host upgraded to 4 cores / 16 GB; database sized for it, on `perf/db-sized-for-host`

- **Host:** the Owner upgraded the VPS (KVM 1 → KVM 4) at 21:05 Riyadh after a snapshot (20:53). Read-only, run 47170992457 at 18:13 UTC: 4 cores, 15,992 MB, 23 MB swap, 193 GB disk, 22 containers up (CampaignsHub, LeadFlow, Platform, Handover, Caddy).
- **#1467 merged `ecc3d30` and deployed on the new host (run 47169683030).** Its rows stay IMPLEMENTED_NOT_VERIFIED until a `production-perf.yml` window shows the slow-statement list.
- **Timed from the Owner's browser, one request at a time, quiet server:** before the upgrade (20:37 Riyadh) `/me/dashboard` 0.29–0.34 s, `/funding` 1.03–1.12 s; after it (21:16, caches cold after the restart) `/me/dashboard` 0.31–0.43 s, `/funding` 1.68–1.93 s. More cores do not shorten a single quiet request; the morning's `/funding` 10.9 s was contention. The working-hours window of 2026-12-04 is the comparison that counts.
- **Built:** DB-SIZED-FOR-HOST-001 — Postgres memory settings, statement statistics, `shm_size`. IMPLEMENTED_NOT_VERIFIED. #1468 is merged (`e10325a`); stacked on #1469, merge that one first.
- **Next:** read 2026-12-04's working-hours window; then `/funding`'s remaining reads (about 32 statements a budget) if it is still over a second.
# CURRENT STATE — 2026-12-03 — the budgets board reads each budget's window once, on `perf/funding-window-once`

- **#1467 (`ecc3d30`, deployed, run 47169683030) and #1468 (`e10325a`) are merged; this branch carries main.**
- **Built:** FUNDING-WINDOW-ONCE-001 — `/funding` cost 52 statements a budget, 24 of them the same two repeated; the window is read once per figure. Six budgets locally: 312 statements → 192. No figure changes. IMPLEMENTED_NOT_VERIFIED.
- **Left on the board, not in this batch:** one balance still makes about 20 reads of its own rows that could be one grouped read; roles and permissions are read once per budget.
# CURRENT STATE — 2026-12-03 — the budget planner walks steps and ends on an outputs table, on `feat/planner-simple`

- **Owner 2026-12-03 20:22 / 20:34 (after #1463 on Production):** inputs and answers were mixed; keep the step-by-step questions, mark inputs and required ones, end on the outputs as a table like his «Total Paid Media Plan» sheet.
- **Built:** BUDGET-PLANNER-STEPS-001 — stepper with «مدخل · إلزامي/اختياري», an «المخرجات» page (answer box, tiles, the plan table with CPA and CPM, the note), his own cost per result taken as typed, a click ceiling on default costs. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest 152 files / 1,109, `tsc -b`, oxlint; headless Chrome 1280 / 390 px.
- **Production 2026-12-03 21:40 Riyadh (#1472 `b10042a`, Deploy Production run 47172996086):** read in the Owner's browser on /agency/planner — steps, «إلزامي/اختياري», outputs page and plan table as built. BUDGET-PLANNER-STEPS-001 VERIFIED.
# CURRENT STATE — 2026-12-03 — the scheduler's commands start from compiled scripts, on `perf/scheduler-cli-opcache`

- **#1467 (`perf/background-load`) merged `ecc3d30`; this branch carries main.**
- **Built:** SCHED-CLI-OPCACHE-001 — CLI OPcache (files only, timestamps checked) for the scheduler service alone, through a second ini directory named in its environment. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** an artisan start 224 ms → 87 ms (best of six); `SchedulerCliCodeCacheTest` 3/3; the CI `image` job proves it in the image that ships.
- **Rollback:** remove `PHP_INI_SCAN_DIR` from the scheduler service and recreate the container.
# CURRENT STATE — 2026-12-03 — background load: run probes, held Home board, prune walk, on `perf/background-load`

- **Owner 2026-12-03:** «جميع النظام بطيء جدًا … أحتاج حل جذري»; agreed order: code and scheduler fixes, then the server upgrade (KVM 1 → KVM 4, the Owner pays), then measure.
- **Production read (read-only, `production-perf.yml`, six hours):** one core, load about 3, 140 MB free and 820 MB in swap, four systems on the host. `/funding` 911 statements a request, `/me/dashboard` 320. Scheduled commands about 2,280 s of the six hours; every one boots PHP without OPcache.
- **Built:** RUNS-LATEST-PROBE-001 (newest run per provider by index probes; new index on `metric_sync_runs`), DASH-GEN-PERSON-ONLY-001 (only a person's edit drops the held Home board), RAW-PRUNE-INDEX-WALK-001. IMPLEMENTED_NOT_VERIFIED. `production-perf.yml` no longer exits 1 on an env key that is absent.
- **Local evidence:** PHP 8.3, Postgres 16: the new cases fail on main and pass here; figures in the matrix row.
- **Next, separate PRs:** CLI OPcache for the scheduler's commands (an artisan boot measured here 224 ms → 87 ms); `/funding` statement count; then the upgrade and Postgres settings for the new size.
# CURRENT STATE — 2026-12-03 — Meta video covers read at full size on the link, on `docs/meta-cover-evidence`

- **Read in the Owner's browser 2026-12-03 19:41 Riyadh (after the hourly cover run of 15:40 UTC):** the link's Meta video cover is 1080×1080 (was 64×64), drawn whole in the viewer; no Meta video cover in that project is 64px any more (8 before). META-VIDEO-STOP-SCOPE-001, COVER-FOLLOWS-FULL-STILL-001 and COVER-ADDRESS-FOLLOWS-PICTURE-001 VERIFIED.
- **#1464 (COVER-JOB-AFTER-COMMIT-001) merged `cc85586c2` by the Owner with checks green; Deploy Production run 47153426920 succeeded.** Stays IMPLEMENTED_NOT_VERIFIED until a pass is seen with its cover copied before :40.
- **Open, Owner:** no Meta film on that account (its ads' videos are not in the account's library; their nodes answer code 10) — a Meta permission in Meta Developers. META-VIDEO-LIBRARY-001 stays IMPLEMENTED_NOT_VERIFIED.
- **Seen, not read further:** every Meta video cover on that project is square (1080, 608 or 360 a side); whether Meta cuts a vertical film to the asked 1080×1080 box is not read.
# CURRENT STATE — 2026-12-03 — the cover job waits for the import's commit, on `fix/cover-job-after-commit`

- **Production after #1461 (merged `3105a5c08`, Deploy Production run 47133168795), read-only:** probe run 47133785727 — `advideos` HTTP 200 (12 videos, 11 with `source`), ten video nodes HTTP 400 code 10, then 38 creative stills at 1080 all HTTP 200. Meta structure pass run 47134890797 (14 accounts, finished 15:18 UTC); diagnostics run 47137178145 — that account's media outcome resolved 67 (was 29), not asked 26 (was 64).
- **Found:** the Meta video's cover was still the earlier file at 15:30 UTC (media probe run 47139265310) and another file after the hourly cover run of 15:40 (run 47142018154). The cover job is dispatched inside the import's transaction; a free worker reads the row before the commit and does nothing.
- **Built:** COVER-JOB-AFTER-COMMIT-001 — `CacheCreativeCoverJob` is handed to the queue after the commit. IMPLEMENTED_NOT_VERIFIED. Owner defect 231.
- **Not seen yet:** the cover's size on the link in a browser (the Owner's browser did not answer; the probe names a cover's file, not its size). No Meta film on that account: its ads' videos are not in the account's library and their nodes answer code 10 — a Meta permission (Owner, Meta Developers).
- **Local evidence:** the new test fails on main and passes here; cover and structure suites 109 pass (PHP 8.3, Postgres 16; phpstan not installed here).
# CURRENT STATE — 2026-12-03 — the budget planner in every workspace and on hidden public tools, on `feat/budget-planner`

- **Owner 2026-12-03:** a budget calculator under «روابط التتبع» for every workspace, SAR/USD, five objectives plus leads, three levels with a risk margin, visual, PDF with the workspace logo, the exporter and the English note; a hidden public copy under /tools with marketing and e-commerce calculators.
- **Built:** BUDGET-PLANNER-001, BUDGET-PLANNER-PDF-001, TOOLS-PUBLIC-001. IMPLEMENTED_NOT_VERIFIED. Frontend only; default costs read from the Smart Code workspace's synced data (90 days, 11 projects).
- **Found while reading the data, not fixed here:** TikTok (Fursato) 69,406 conversions against 10 purchases, LinkedIn conversions equal to clicks, Meta clicks on Bardisi at 0.03 USD — event mappings to check.
- **Local evidence:** vitest planner + lib + layouts + app (673), `tsc -b`, build; headless Chrome 1280 / 390 px and a printed PDF.
# CURRENT STATE — 2026-12-03 — Meta video covers at full size, films asked from the account's library, on `fix/meta-video-media`

- **Owner 2026-12-03 (a client's live link, content tab, Meta):** «معاينة ميتا ما تظهر ولا حتى الفيديوهات». Owner defect 231.
- **Production read (read-only):** diagnostics run 47098708408 — that account's media outcome asked 98, resolved 29, not asked 64, stopped by `permission_missing`; structure probe run 47098871161 — every `/{video_id}?fields=source,picture` HTTP 400, code 10; the link's Meta video cover 64×64, no film; Meta images full size.
- **Built:** META-VIDEO-STOP-SCOPE-001 (refused video nodes no longer stop the creatives' 1080 stills), META-VIDEO-LIBRARY-001 (`/act_{id}/advideos` before any video node), COVER-FOLLOWS-FULL-STILL-001 (a cover copied from the 64px thumb is taken again when the full-size still arrives), COVER-ADDRESS-FOLLOWS-PICTURE-001 (another picture is another address; browsers held a cover for a week). IMPLEMENTED_NOT_VERIFIED.
- **Not known until Production:** whether the library edge returns `source` to this app. If not, a playable Meta film needs a Meta permission (Owner, Meta Developers); the cover is fixed either way.
- **Local evidence:** new tests fail on main and pass here; 1,072 tests across the 67 files that touch Meta and video pass (PHP 8.3, Postgres 16; phpstan not installed here).
- **After deploy:** one Meta structure sync of the account, the structure probe (the library call's status and key names), then the link's content tab. PR #1461.
# CURRENT STATE — 2026-12-03 — a grouped budget mail names the addition, on `fix/budget-group-says-addition`

- **Owner 2026-12-03 17:17 (Fursato):** the accountant corrected, undid and then added a budget within ten minutes; the one grouped mail said «عُدّلت ميزانية … 69 ← 69. السبب: undo:adjustment. (3 حالات)».
- **Built:** BUDGET-GROUP-ADD-001 — a grouped `budget.changed` tells the net story (first before, last after; an addition outranks a correction; additions summed); «undo:…» reads in words. Owner defect 230. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `php -l`; merge logic run standalone; CI runs the two new `InternalNotificationsCenterTest` cases (vendor not installable here).
# CURRENT STATE — 2026-12-03 — a shared account's project reads as synced, on `fix/shared-account-freshness`

- **Owner 2026-12-03 13:59 (two clients' live links over one shared agency TikTok account):** both printed «الأرقام في هذا التقرير لا تشمل: تيك توك» and «الفترة السابقة غير مكتملة (تيك توك)» over figures that matched the platform.
- **Built:** SHARED-ACCOUNT-FRESHNESS-001 — the freshness stamp, the freshness verdict and the coverage checkpoint count the runs of the accounts a project reads as SHARED (they are logged under the home project). Owner defect 229. VERIFIED on Production (below).
- **Production, done by hand the same day (no code):** the agency's TikTok account is home in the agency's own project through the workspace-wide sign-in and shared by campaign with the two client projects; first sync succeeded; spend, impressions, clicks, reach and adds to cart for the complete days matched the platform's manager.
- **Found, Owner decision:** the link picker shows an account as «مشترك» and then answers 409 «مرتبط بمشروع آخر» when the first project linked it through its own sign-in (the row carries that project's client). Sharing across clients works only from a workspace-wide sign-in today.
- **Local evidence:** `SharedAccountFreshnessTest` 4/4 fail-first; 168 tests of the touched suites pass (PHP 8.3, Postgres 16).
- **Production after #1459 (merged `86a1fdbf3` by the Owner's override with `backend (tests 4/8)` red, Deploy Production run 47095687402; payload read 2026-12-03 14:30 Riyadh):** both links answer `freshness.state: synced`, `data_status: fresh`, `comparison.comparable: true`; opened in the Owner's browser at 14:33, neither line is drawn. SHARED-ACCOUNT-FRESHNESS-001 VERIFIED. `fix/live-budget-shared-read` records the one statement the change adds to a live build (137 → 138) and logs the override in `CHANGE_MANAGEMENT.md` §5.
# CURRENT STATE — 2026-12-03 — the project manager sees only the budgets he shares with finance, on `fix/pm-brief-budget-only`

- **Owner 2026-12-03:** improvement recommendations (Karam Alnakhil) are not the project manager's; show him only what finance and project management share.
- **Built:** PM-BRIEF-BUDGET-ONLY-001 — Home brief, morning brief and follow-up list carry budget items only for «مدير مشروع». IMPLEMENTED_NOT_VERIFIED.
- **Also (Owner 2026-12-03, Karam spend limit fixed, Home still showed the note):** DASH-FRESH-AFTER-EDIT-001 / BRIEF-LIVE-001 — an edit refreshes the held Home board and drops what was fixed from the brief. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest roleDashboard + notifications + funding + budget (203); backend `php -l`, CI runs the new `FollowupBriefAndRerouteTest` case.
# CURRENT STATE — 2026-12-03 — a late bar says what is asked, on `fix/brief-late-says-task`

- **Owner 2026-12-03 02:03 Riyadh:** «أيام التأخير … كرم النخيل 15 يوم، ما فهمت وش المطلوب». Production read: Karam's bar is an open `decide_recommendation` follow-up due 2026-11-17 (a pending improvement recommendation).
- **Built:** BRIEF-LATE-SAYS-TASK-001 — each bar names the task and opens where it is done. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest roleDashboard + notifications + guards (15 files, 112).
# CURRENT STATE — 2026-12-03 — reach complete on live links, tables back to plain, on `fix/reach-complete`

- **Built (Owner 2026-12-03, 1kcoffee link):** REACH-COMPLETE-001 (summed reach where no single provider answer covers the scope; a never-asked window fetched on the first open), REPORT-TABLES-PLAIN-001 (tables restored to their shape before #1440). IMPLEMENTED_NOT_VERIFIED.
- **Production read 2026-12-03 00:31 Riyadh:** /r/L79OZ… to 2 Dec: TikTok reach 60,306 (freq 4.08), Meta 53,556 (1.99) once the queued fetch finished; to 3 Dec null (never asked); Snapchat and totals null (no single answer).
- **Found, not code:** the Snapchat branch campaigns carry an ad squad «Makkah 5% ــ Branches» targeting the whole Makkah region (no 20 km radius); Makkah read 41% of Snapchat impressions. Owner decision pending.
- **Local evidence:** `tsc -b`, vitest reports (154 files, 937); backend `php -l` (no vendor here), CI runs `PeriodReachOnTheCardsTest`.
# CURRENT STATE — 2026-12-03 — the finance brief says what to do, on `fix/finance-brief-clear`

- **Production read 2026-12-03 00:48 Riyadh after #1443 (deploy 30e861b86):** with 1kcoffee chosen the brief request carries `client` and `project` and nothing of another project shows (1kcoffee owes nothing, so no box); under «كل العملاء» the three tiles read 1 · 2 · 2 with chips, strips and «الأقدم: 17 يوم» / «الأقرب: تنتهي اليوم», the list three rows with dates. Three rows left a blank fourth cell → `fix/finance-list-odd-row` (an odd last row spans both columns).

- **Production read 2026-12-02 23:53 Riyadh after #1427 (deploy 2ea65f610):** the finance Home drew the brief's budget parts (follow-up 2, ending 2, no budget 1, gauges, «أيام التأخير» bars); the Owner could not tell what was asked of finance, and the cards were not even.
- **Built (Owner 2026-12-02):** FINANCE-BRIEF-CLEAR-001 — three even tiles and one «المطلوب منك» list, a row per project with its action, days and a link to its budget. IMPLEMENTED_NOT_VERIFIED.
- **Then (Owner 2026-12-03):** FINANCE-BRIEF-FULL-001 (tiles with project chips, urgency strip and one fact; two-column list with dates) and HOME-BRIEF-SCOPE-001 (the brief follows the client and project chosen on Home — it showed الهاجري and فورساتو under 1kcoffee). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, oxlint, vitest roleDashboard + notifications + guards (15 files, 112); backend `php -l` (no vendor here), CI runs the new `FollowupBriefAndRerouteTest` case.
# CURRENT STATE — 2026-12-02 — the audience read by campaign objective, ROAS as the report's standard, professional tables, on `feat/report-audience-by-objective`

- **Built (Owner 2026-12-02, 1kcoffee and Bardisi links):** REPORT-AUDIENCE-OBJECTIVE-001, REPORT-AUDIENCE-LABELS-001, REPORT-ROAS-STANDARD-001, REPORT-FREQUENCY-KPI-001, REPORT-TABLES-PRO-001. IMPLEMENTED_NOT_VERIFIED.
- **Found, not a code defect:** the new 1kcoffee link (/r/RbKX…) read 0 orders because its result events were saved as `snapchat: {lead_form: purchases}` only (set through the builder by index); the link is to be recreated with Snapchat «كل المسارات» → purchases.
- **Local evidence:** `tsc -b`, oxlint, vitest reports + audience + reportLogic (153 files, 950); backend `php -l` (no vendor here), CI runs `AudienceCenterTest` with the new case.
# CURRENT STATE — 2026-12-02 — one shown Cc, each manager on his own copy, recording a budget alerts nobody, on `fix/mail-cc-one-manager`

- **Built (Owner 2026-12-02, after the first 1kcoffee reminder):** MAIL-CC-PRIVATE-001 (finance's copy shows the workspace manager alone, delivered to finance alone; every manager receives his own copy naming nobody else), MAIL-LINES-WHOLE-001 (no «…» in mail lines; the budget note always whole), FIN-ADD-QUIET-001 (the opening of a recorded amount triggers no «قرّبت تخلص», step or reminder). Owner defects 223–225. IMPLEMENTED_NOT_VERIFIED.
- **Production read 2026-12-02:** #1425 merged 08:14Z, Deploy Production run 46839530662 succeeded (its served-asset check passed). The Smart Code workspace has three owner accounts (digital@smartcode.sa, agency+demo@campaignshub.io, al2020harbidm@gmail.com) and two finance accounts; the mail From in production is no-reply@campaignshub.io (mail diagnose, 2026-10-22).
- **Local evidence:** `FinanceChaseTest` 12/12 (after main #1441: a role named from the head of projects is a manager too — his own copy, never a Cc; fail-first), `FundingNotificationsTest`, `SpendLimitsBecomeBudgetTest`, `NovBudgetZeroSpendTest` pass; the wide mail/notification/funding filter fails the same 238 tests on main and on this branch (PHP 8.3 `Dom\HTMLDocument`, the PDF browser).
# CURRENT STATE — 2026-12-02 — the morning brief on Home, by permission, on `feat/dashboard-brief-board`

- **Production read 2026-12-02 11:40 Riyadh after #1426 (deploy d930a85e9):** /agency/followup?brief=2026-12-02 draws the tiles (3 · 2 · 1 · 5), the ring 92% (34/3/0), gauges فورساتو «اليوم» and برديسي «3 أيام», late bars 17/15/13 and the task cards with workspace chips (dark, desktop). FOLLOWUP-BRIEF-VISUAL-001 page read; email not yet read (next brief).
- **Built (Owner 2026-12-02):** HOME-BRIEF-001 — the brief on the project-manager and finance Home, scoped to the member's pages; finance keeps budgets only. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, oxlint, vitest roleDashboard + notifications + guards (19 files, 133).
# CURRENT STATE — 2026-12-02 — roles the workspace names itself, on `feat/named-roles`

- **Production after #1439 (deploy b2a147089):** team tab of /agency/team printed role slugs («tenant-owner», «project-manager»); roles were ten long cards of area chips; a ready-made role could only be copied.
- **Built (Owner 2026-12-02, «اسمي آلي وأعطيه خصائص أختارها مع وجود افتراضيات»):** TEAM-ROLES-NAMED-001 — rename and edit every ready-made role (slug and routing kept, reset to default), made roles start from one and route as it, one roles matrix, role names in the members list. IMPLEMENTED_NOT_VERIFIED.
- **Decision taken on «كمل»:** a made role inherits its base role's budget notices, summary defaults and home board; what it opens is its own boxes.
- **Production read after #1439 (deploy b2a147089), 2026-12-02 19:40 Riyadh:** «من يصله ماذا» on the workspace notifications team tab: 7 members, 49 switch groups, one card per member at the Owner's card width (710px, no sideways scroll), «نسخة» on the three administrators, «مطالبة» on the two finance members; «سجل الإرسال» carries the search box. The roles there still read «Tenant Owner» (the stored English name) — this branch names them. No switch was pressed (it changes a real member's notices).
- **Local evidence:** `NamedRolesTest` 8/8, `FundingNotificationsTest` new case fail-first; access/team/digest suites green except the PHP 8.4 mail render here; vitest 307.
# CURRENT STATE — 2026-12-02 — alerts, tasks and automation drawn like the brief, on `feat/ops-pages-visual`

- **Built (Owner 2026-12-02):** OPS-PAGES-VISUAL-001 — shared board parts; alerts tiles that switch the queue + status ring + open by kind/project; tasks tiles + lateness rings; automation tiles + rules ring + actions by kind/outcome. IMPLEMENTED_NOT_VERIFIED.
- **Open alongside:** #1427 HOME-BRIEF-001 (the brief on the PM and finance Home, by permission).
- **Local evidence:** `tsc -b`, oxlint, vitest alerts/tasks/automation/notifications/roleDashboard + guards (30 files, 215).
# CURRENT STATE — 2026-12-02 — the team's reach is editable, fits, and the log searches, on `fix/team-reach-fit`

- **Built (Owner 2026-12-02 after #1438):** TEAM-REACH-EDIT-001 (each bell, envelope and summary in «من يصله ماذا» switches that member's notice, audited), TEAM-REACH-FIT-001 (fits its card; one role chip; «نسخة» for the cc'd administrator; one card per member under 820px), DELIVERY-LOG-SEARCH-001. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `TeamNotificationsTest` 19/19; vitest settings + notifications 215; headless Chrome at 1084 / 760 / 390 px.
- **Waiting on the Owner:** whether a role the agency names itself starts from a ready-made role and keeps its budget-notice routing (`FundingNotifier::audience` routes by preset slug).
# CURRENT STATE — 2026-12-02 — who receives what, per member, on `feat/team-notification-reach`

- **Built (Owner 2026-12-02):** TEAM-REACH-001 — the team tab of the workspace notifications shows each member's reach by kind and channel, their summaries, and the role that brings budget notices. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `TeamNotificationsTest` 14/14 (2 new, fail-first); vitest settings + notifications 210.
- **Next (same request):** workspace roles the agency names itself with chosen permissions (presets as defaults); note that budget notices route by preset slug (`FundingNotifier::audience`), so a custom role must carry its preset's routing.
# CURRENT STATE — 2026-12-02 — personal notifications on one screen, on `feat/notifications-one-page`

- **Built (Owner 2026-12-02, defect 222):** NOTIF-ONE-PAGE-001 — four tabs, checkbox matrix, settings rows, auto-save; quiet hours and projects once. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest 85 files / 567; Playwright chromium on system Chrome 66/66 + 33/33.
- **Production read after #1436 (deploy 46900527019):** the page is one screen (scroll height 668 = window) in the system font; at his card width the side list squeezed the timing selects → `fix/notif-centre-narrow` (also: the product's pill bar with the choice filled, phone lists, switches keep their shape on touch; Playwright chromium 81/81; Firefox and WebKit through the `full-gate` label).
- **Next (same request):** the admin view of what each member receives; workspace roles the agency names itself with chosen permissions, the current presets as defaults.
# CURRENT STATE — 2026-12-02 — the mail pages' tab icon is the app's own open mark, on `fix/mail-pages-favicon-svg`

- **Owner 2026-12-02 after #1432 (deploy 099a9bca6), comparing two tabs:** «لوقو النظام مفرغ ولو الصفحة الحالية لا» — the page showed the mark inside a dark square. PAGE-BRAND-001 follow-up: `/favicon.svg` and `apple-touch-icon.png` on the API host are byte copies of the app's (test-guarded), the same tags as `frontend/index.html`; `favicon.ico` redrawn from the SVG, transparent; the square PNGs removed. IMPLEMENTED_NOT_VERIFIED.

# CURRENT STATE — 2026-12-02 — content groups switch, pick mode on a phone, on `fix/content-groups-setting-and-pick`

- **Built (Owner 2026-12-02, Karam Alnakhil link):** CONTENT-GROUPS-SETTING-001 («المحتوى في كل المنصات» is a report section under «المحتوى», on by default) and CONTENT-PICK-LAYOUT-001 (pick mode no longer pushes the grid off screen; the total shows its figures at once and never cuts one). Owner defect 226. IMPLEMENTED_NOT_VERIFIED.
- **Production read before the fix (2026-12-02 16:10 Riyadh):** pick mode at a 444px window made the page 1,259px wide; 12 picked ads opened after ~15s with «…388 USD».
- **Live check on the Owner's own tab (2026-12-03 00:55 Riyadh, old bundle `index-x0mH1nVB.js`):** pick mode at 1,084px made the page 1,963px wide; the fix's three classes applied to the 24 pick cells in the DOM brought it to 1,084px with no tile wider than its cell.
- **Also here:** REPORT-AUDIENCE-LAZY-001 — the audience blocks load with their view (the link's first load 1,330,044 B → 1,305,532 B; main's deploy had stopped on the bundle ceiling after #1445). Ledger rows that #1443, #1444, #1445 and #1447 added in the wrong shape are brought to the table's nine cells.
- **Not this branch:** `AlertSweepBatchedReadsTest` statements bound (565 against 564) fails on main alone since #1447.
- **Production read 2026-12-03 01:50 Riyadh after #1435 (merged `a72e7a850` by the Owner's override, Deploy Production run 46987871212, bundle `index-y8eYK_5s.js`):** pick mode on /r/lfji…?view=content at the Owner's 1,084px window keeps the page at 1,084px, 24 cells with check marks, 3 picked; the total drew 2,628 USD · 26,471 USD · 389 · 10.07× · 6.76 USD within 0.7s, none cut, the grade after 2.5s. In a 390px viewport: two columns, page 390px, the total 390px wide, none cut. The payload names `content_groups` and the strip draws. CONTENT-PICK-LAYOUT-001 VERIFIED; the switch's off state is not exercised (it changes a client link).
- **Phone read of the whole link (Owner 2026-12-03 01:54, Production, 360 / 390 / 414px, five views):** the page never scrolls sideways, nothing sits outside the screen, no figure is cut, the content popup fits; the pick spec passed on firefox and webkit in CI on four heads of #1435 (runs 46899014323 to 46968763750). The one gap: every table scrolled sideways inside its card (a 640px floor in the shared table) — TABLE-FITS-PHONE-001 on `fix/tables-fit-phone` (the floor starts at `sm`; the daily log fits at 360px; a table of five or more columns still scrolls inside its card).
- **Follow-up on `fix/audience-lazy-reload-and-evidence`:** `AudienceBlocks.tsx` split the audience card with a raw `lazy()` in #1447, which fails `chunkReload.test.ts` on main; it uses `lazyWithReload` now. The override is logged in `CHANGE_MANAGEMENT.md` §5.
- **#1452 on Production (2026-12-03 02:38 Riyadh, `dc75f536d`):** Karam Alnakhil tables at 360 / 390 / 414px — page as wide as the screen, no 640px floor, daily log exactly its card; the content table still 481px inside its card. #1455 then gave the daily log three bars (316px in a 286px card at 360px; the phone spec failed on main).
- **#1456 on Production (merged `4326a1056` by the Owner's override, Deploy Production run 47004955806, bundle `index-DMq5KEDL.js`; read 2026-12-03 03:50 Riyadh on the Karam link):** «مقارنة أداء المنصات» — one bar beside the leading figure in each of five rows, no dotted line, no bar under a figure; «المحتوى في كل المنصات» — 12px between the title and its cards; tables at 360 / 390 / 414px — daily log and content table exactly their card. REPORT-PLATFORM-TABLE-USUAL-001, CONTENT-GROUPS-HEADING-001 and TABLE-FITS-PHONE-001 VERIFIED.
- **#1457 on Production (Owner 2026-12-03 03:40, the same picture again: «اعتمد بنفس الفكرة»; merged `44d7e8f42` by the Owner with checks green, Deploy Production run 47046321775, bundle `index-KVSdYnDE.js`; read 2026-12-03 09:04 Riyadh on the Karam link's tables tab):** daily log and content table at 1084 / 360 / 390 / 414px — one bar beside the leading figure a row, none under a figure, the return plain, each table exactly its card on a phone. REPORT-TABLES-USUAL-001 VERIFIED (the platforms and accounts tables are not drawn on this link; unit tests only).
- **Budget status on the Karam link:** it appeared at 02:25 with #1450 (the platforms' own lifetime limits gave the section, on by default for a detailed link, its first rows). The Owner switched «الميزانية ووتيرة الصرف» off for this report himself at 02:44; Production read: `report_sections` without `budget_pacing`, the dashboard draws no «حالة الميزانية». He also switched «المحتوى في كل المنصات» off and on again (the list followed both times).
- **Main's guards:** `kpiConsolidation.test.ts` named `ClientAttention.tsx` after #1450 (fixed on main by #1454); the ledger carried twelve 14-cell rows and five requirements twice (folded to nine cells in #1456, duplicates dropped). `live-shared-report.spec.ts:223` kept asking for a table inside the budget block that #1450 made cards (chromium shard 4/6 red on every head since); on `fix/tables-tab-usual` it reads the cards: each figure under its own label, both directions.
- **Local evidence:** vitest content + reports + guards (288 files, 2,080), `tsc -b`, build (/r/ 1,315,996 B); backend: the 31 suites that touch report sections (412 tests) on PHP 8.3 + Postgres 16 (phpstan not installable here); e2e `live-content-pick.spec.ts` on chromium at 390px and 1280px — fails on main (sideways scroll, cut total), passes here.
# CURRENT STATE — 2026-12-02 — one content across platforms, on `feat/content-group-aggregate`

- **Built (Owner 2026-12-02, «كيف أداء مقاطع ابوبلال» in every platform):** CONTENT-GROUP-AGGREGATE-001 — ads grouped by the creator in the agency name and by hand; totals and the same scorecard graded on paired sums; live link cards «المحتوى في كل المنصات» + «تحديد للإجمالي»; library «الإجمالي». IMPLEMENTED_NOT_VERIFIED.
- **Also:** CONTENT-CREATIVE-SIDE-001 read on Production (#1431, deploy 46866286187) on the Karam link; the library page is left.
- **Local evidence:** `tsc -b`, oxlint, vitest content + reports (232 files, 1,613).
# CURRENT STATE — 2026-12-02 — the mail pages wear the official lockup and the system faces, on `fix/unsubscribe-page-brand`

- **Production read 2026-12-02 13:05 Riyadh after #1430 (deploy d89df1b1e, migration `mail_deliveries_mandatory` DONE):** the Owner's own link opens on «إيقاف تنبيهات ميزانية المشروع؟» with SMARTCODE, the http link redirects to https, the form posts to a path; his earlier click had recorded nothing (state confirm).
- **Built (Owner 2026-12-02, defect 221):** PAGE-BRAND-001 (official lockups, the tab icon — `favicon.ico` on the API host was empty — and IBM Plex Sans Arabic / Inter from the API host on `/mail/unsubscribe`, `/n/u`, `/n/confirm`; the last two also posted to http) and UNSUBSCRIBE-HTTPS-002 (`MailLinks::api()` for every mail link on the API host). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `MailPagesBrandTest` 4/4, `MailUnsubscribeTest` 15/16 and the consent test (the 16th is the PHP 8.4 render); NotificationsV2 + external recipients: the same 28 failures on `main` and on this branch in this PHP 8.3 container, none new; headless Chrome of all three pages, light and dark, with the fonts and lockups served from `public/`.
# CURRENT STATE — 2026-12-02 — the content scorecard's creative side, on `feat/content-creative-side`

- **Built (Owner 2026-12-02, Karam Alnakhil «أبو بلال»):** CONTENT-CREATIVE-SIDE-001 — one figures/creative toggle on the scorecard (report and library popup) and on the ad's page; same score and colours, each tile named as a part of the ad with its action, a timeline strip, one creative verdict. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, oxlint, vitest content + reports (230 files, 1,604). Not in this batch: MCP `analytics_content` (no backend scorer) and the PDF.
# CURRENT STATE — 2026-12-02 — unsubscribe asks first, undoes, never silences a mandatory notice, on `fix/unsubscribe-confirm-undo`

- **Built (Owner 2026-12-02, «إلغاء الاشتراك» on a budget mail opened Chrome's «النموذج غير آمن»):** UNSUBSCRIBE-PAGE-001 (confirm page naming the alert and workspace, no auto-submit, form posts to its own origin), UNSUBSCRIBE-UNDO-001 («تراجع», audited), UNSUBSCRIBE-MANDATORY-001 (urgent budget mail — the finance chase — is held back by no switch or earlier click and carries no way out; migration `mail_deliveries.mandatory`), UNSUBSCRIBE-HTTPS-001. Owner defect 220. IMPLEMENTED_NOT_VERIFIED.
- **Owner's own click:** Chrome stopped the auto-submitted POST on its warning page; unless «إرسال على أي حال» was pressed, nothing was recorded. After deploy read `mail_unsubscribes` for his address hash and scope `project_budget` (read-only).
# CURRENT STATE — 2026-12-02 — the morning brief drawn, page and email, on `feat/followup-brief-visual`

- **Built (Owner 2026-12-02):** FOLLOWUP-BRIEF-VISUAL-001 — /followup: tiles, follow-up status ring, budget gauges, days-late bars, task cards with lateness rings; the email draws the same (no SVG); an empty brief is not emailed. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, oxlint, vitest notifications (11 files, 74). Backend `php -l` only (composer could not reach GitHub here); CI runs the two new `FollowupBriefAndRerouteTest` cases.
# CURRENT STATE — 2026-12-02 — the chase starts when a day of spend is not covered, on `fix/finance-chase-day-of-spend`

- **Production read 2026-12-02 10:35 Riyadh after #1424 (deploy e7d5198b2):** 1kcoffee `delivering:true, reason:running`, today 80.92 ر.س, remaining −32.46; first on the budgets board (`margin`, running); the panel shows «حتى 10:37» under today's spend. Fursato: no spend 1–2 December (all four campaigns last delivered 30 Nov), 68.96 ر.س left of 6,708.
- **Built (Owner 2026-12-02):** FINANCE-CHASE-DAY-001 — a relaunch on a nearly spent budget reaches finance with its first riyal. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `FinanceChaseTest` 6/6 (the new case fails with the old zero rule); funding suites 56 tests pass.
# CURRENT STATE — 2026-12-02 — finance chase, spending is running, replies to the workspace, on `fix/finance-chase-running-state`

- **Built (Owner 2026-12-02):** RUNNING-BEATS-BUDGET-001 (1kcoffee spending today read «واقفة — انتهت الميزانية» and fell off the board), ORDER-DESC-001, FINANCE-CHASE-001 («مهم: أضف ميزانية للعميل …» to finance every two hours while money goes out today past the recorded budget or with none, CC the administrator, until recorded), QUIET-7D-BUDGET-001, MAIL-REPLY-WORKSPACE-001, NOTIFY-SCENARIOS-001 (`docs/rules/notification-scenarios.md`). Owner defects 217–219. IMPLEMENTED_NOT_VERIFIED.
- **Production read 2026-12-02 09:42 Riyadh (before this branch):** `/me/dashboard` delivery row 1kcoffee `delivering:false, reason:budget_spent`, platforms meta/snapchat/tiktok running, budget 3,899, spent 3,931.46, remaining −32.46 (status `margin`), today 73.5 ر.س; 12 rows, the panel showed 10 with stopped-with-money first.
- **Local evidence:** PHP 8.3 + Postgres 16 here (composer from source, phpstan left out: dist-only download refused); `FinanceChaseTest` 5/5 (fails without the chase), `FundingNotificationsTest`, `DeliveryStateTest`, `RoleDashboardTest`, `NotificationsRoleLinksBudgetsTest`, funding and digest suites — every failure is the known PHP 8.4 `Dom\HTMLDocument` mail render or the PDF browser; vitest roleDashboard + funding (76), `tsc -b`, oxlint, pint.
- **Owner after deploy:** the dashboard shows 1kcoffee running with «خلصت الميزانية والصرف مستمر»; finance receives the first reminder (administrator in CC) while it stays unrecorded; to give existing members the new defaults: `notifications:enrol-members --role-defaults` (dry run), then `--apply`.
# CURRENT STATE — 2026-12-02 — a corrected still replaces the cached cover, on `fix/cover-follows-new-still`

- **Built (Owner 2026-12-02):** COVER-FOLLOWS-NEW-STILL-001. IMPLEMENTED_NOT_VERIFIED; `php -l` only here.
- **Production read 2026-12-02 00:18 Riyadh (after #1422, deploy 2dfcb9435):** Riwaq link videos — Snapchat 6/6 film + 540×960 covers; Meta 6/6 no film and the 400×400 logo cover, unchanged: the earlier copy is kept (this PR) and no Meta sync had run since the deploy.
# CURRENT STATE — 2026-12-02 — Meta flexible-format video media, on `fix/meta-flexible-video-media`

- **Built (Owner 2026-12-01, Riwaq link):** META-FLEXIBLE-MEDIA-001 — asset-feed creatives give their video id, poster and image hash to the media reads. IMPLEMENTED_NOT_VERIFIED; `php -l` only here.
- **Production read 2026-12-02:** REPORT-COPY-LINK-BACKFILL-001 (#1421, deploy 39aa04359) — after one open of /r/y5i0…, «نسخ الرابط» on the Riwaq row reports the link copied. Snapchat videos carry a film (6/6) after the link's «تشغيل الفيديو» was switched on; Meta videos 0/6 (this PR covers the cover; the film needs Meta's `source` read).
# CURRENT STATE — 2026-12-01 — older links become copyable once opened, on `fix/report-copy-link-backfill`

- **Built (Owner 2026-12-01):** REPORT-COPY-LINK-BACKFILL-001. IMPLEMENTED_NOT_VERIFIED; `php -l` only here, CI runs the new `ReportLifecycleTest` case.
- **Production read after #1420 (deploy 259f1224a):** «أداء أنواع المحتوى» gone from summary/dashboard/content on /r/y5i0…; copy now picks the one live link but answers «created before copy support» (this PR).
- **Riwaq link settings changed by the Owner's request (2026-12-01):** «الإعلان» options turned on — تشغيل الفيديو، تكبير الصور، مقارنة الإعلانات، النص الأساسي، العنوان، زر الإجراء، الإنفاق، التحليلات، فرص التحسين (download, destination link, revenue, cost per order, ROAS left off). Snapchat videos now carry a playable film (6/6).
- **Open, not in this batch:** Meta creatives on the link have no `video_url` (0/6 videos) and the Meta video cover is a 4 KB still (the page logo) — the `/{video_id}?fields=source,picture` read in `MetaConnector` likely refused; needs a Production media probe. Content tab opened on one platform in one read.
# CURRENT STATE — 2026-12-01 — NASEL Meta content and report period, on `fix/nasel-meta-content-sync`

- **Built (Owner 2026-12-01, NASEL Riwaq /r/y5i0…):** META-AD-GRAIN-FORM-LEADS-001 (ad-grain `form_leads` column; Meta content «غير متاح» → its leads), META-CONTENT-AD-NAME-001 (Meta content named by its ad), COVER-THUMB-001 (`?w=640` JPEG covers on report tiles). The rolling-link start the Owner asked for the same evening landed separately as REPORT-ROLLING-FROM-START-001 (#1419); this branch's duplicate was dropped when main was merged in. IMPLEMENTED_NOT_VERIFIED.
- **Found on Production the same evening:** the Meta binding had been revoked (no entry in the audit log), relinked by the Owner 21:24; Meta 2 Nov – 1 Dec now equals Ads Manager (920.15 USD, 87 form leads, 85,9xx impressions); CampaignsHub lacks Meta 25 Oct – 1 Nov (996.93 vs 1,273.53 USD). The NASEL Snapchat account also carries the separate «Nasel Aqiq» test campaign (40 leads, 264.93 USD) inside the Riwaq report — an Owner decision (separate project), not touched.
- **Local evidence:** frontend `tsc -b`, vitest content + reports/live + live report suites (116 files, 900) and `sizedCover.test.ts`; backend `php -l` only (composer could not reach GitHub here); CI runs `CoverThumbTest`, `EntityDailyMetricsTest`.
- **Owner after deploy:** run `production-scope-cleanup.yml` → resync-window for the NASEL Meta account from 2026-10-25 to today (dry run, then apply); one structure sync; consider `REPORTS_LIVE_CACHE_ENABLED=true` (the live build measured ~7 s cold).
# CURRENT STATE — 2026-12-01 — the project chooser beside the rail, on `fix/e2e-rail-under-chooser`

- **Built:** RAIL-CHOOSER-BESIDE-001 — supersedes the layer of RAIL-CHOOSER-ABOVE-001 (#1414): the chooser goes back under the rail (z-40) so the rail's client/project control is usable again (four chromium specs timed out on it), and on md+ it is centred beside the rail (inline-start padding = 264px open / 76px collapsed), so the open rail no longer covers it. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest projects (20 files, 100), `tsc -b`.
# CURRENT STATE — 2026-12-01 — copy link copies, empty format heading removed, on `fix/report-copy-link-and-format-heading`

- **Built (Owner 2026-12-01, Riwaq report):** REPORT-COPY-LINK-ACTIVE-001 (only links that answer today are counted; one live link beside paused ones is copied; refused clipboard shows the address) and REPORT-FORMAT-HEADING-REMOVED-001. IMPLEMENTED_NOT_VERIFIED.
- **Production read 2026-12-01 after #1419 (deploy c30e547cd):** REPORT-ROLLING-FROM-START-001 — platforms, content and tables on /r/y5i0… read «25 أكتوبر – 1 ديسمبر 2026». Budget status turned off for this report by the Owner's request (report sections, «الميزانية ووتيرة الصرف»).
- **Local evidence:** new vitest cases failed before, pass after; vitest reports (148 files, 909), `tsc -b`, oxlint.
# CURRENT STATE — 2026-12-01 — a rolling link opens on its own start, on `fix/live-rolling-from-start`

- **Built (Owner 2026-12-01, Nasel Riwaq link «من 25 اكتوبر يتحدث تلقائي»):** REPORT-ROLLING-FROM-START-001 — every view of a rolling link reads from the report's own start to today until the reader picks a range (was: last 30 days on platforms/content/tables). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** new vitest failed 3/4 before, passes after; vitest reports (148 files, 906), `tsc -b`, oxlint.
- **Found on the same link, not in this batch:** a «Nasel Aqiq» ad inside the Riwaq report; Meta LeadForm and TikTok/Google landing results «غير متاح»; budget status Snapchat 267 USD only; the dashboard view blank; the scope editor opens empty for a live-builder report (its scope lives on the share).
# CURRENT STATE — 2026-12-01 — the budget pop-up removed, dialogs on the page body, on `fix/header-dialog-portal`

- **Built (Owner 2026-12-01, «مزعج جدا… احذفه»):** BUDGET-FIX-POPUP-REMOVED-001 — the budget pop-up that opened by itself on every staff page is gone (`FixPopup`, `WherePanel`; the notice link no longer carries `fix=1`), superseding BUDGET-FIX-POPUP-001. MODAL-PORTAL-001 — every `Modal` renders on `<body>`, so a dialog opened from the blurred top bar is centred on the screen instead of cut at its top. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, oxlint, vitest layouts/funding/components (72 files, 487); backend `php -l`.
# CURRENT STATE — 2026-12-01 — content page all visual, on `feat/content-detail-visual`

- **Built (Owner 2026-12-01):** CONTENT-DETAIL-VISUAL-001 — the content page keeps its first screen (media, ad card, figures, verdict) and below it only the rating ring, funnel, watch-through and daily charts; tabs and text sections removed; CTA tokens read as words. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest content (79 files), `tsc -b`, oxlint.
# CURRENT STATE — 2026-12-01 — the project chooser above the open rail, on `fix/project-chooser-over-rail`

- **Built (Owner 2026-12-01, «القائمة الجانبية لم يتم حلها»):** RAIL-CHOOSER-ABOVE-001 — `ProjectChooser` z-40 → z-[60], above the side rail. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest projects (20 files, 99), `tsc -b`.
# CURRENT STATE — 2026-12-01 — project-manager review batch, on `fix/pm-review-batch`

- **Built (Owner 2026-12-01, signed in as a project manager):** DASH-EVEN-001, RAIL-PICKER-FIT-001, ADS-MANAGER-CAMPAIGN-LINK-001, ADS-SETS-VISUAL-001, CONTENT-LIBRARY-LIGHT-001 (measured: 547 KB / 3.4 s per page of 25, 310 KB of it the ad picker), CONTENT-AD-CARD-001. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, oxlint, vitest content/campaigns/roleDashboard/agency/layouts; backend `php -l` (composer not run here).
# CURRENT STATE — 2026-12-01 — downloads named «اسم الملف - الفترة», on `feat/export-file-names`

- **Built (Owner 2026-12-01):** EXPORT-FILE-NAME-001 — «البيان المالي - نوفمبر 2026», «ميزانيات المشاريع - …», «ميزانية {المشروع} - …»; the server's UTF-8 file name matches. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest funding (6 files, 49), `tsc -b`, oxlint; backend `php -l` (CI runs `FundingFinanceStatementTest`).
# CURRENT STATE — 2026-12-01 — sign-out on the public site, on `feat/public-account-menu`

- **Built (Owner 2026-12-01, «الصفحة التسويقية ليش ما فيها تسجيل الخروج»):** PUBLIC-ACCOUNT-MENU-001 — a signed-in reader gets an account avatar in the public header: name, email, workspace, «الرئيسية», «تبديل الحساب», «تسجيل الخروج» (complete sign-out, back to `/` as a visitor). Visitors unchanged. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest marketing (9 files, 77), `tsc -b`, oxlint.
# CURRENT STATE — 2026-12-01 — a statement for the accountant, apart from the projects team's, on `feat/finance-statement-for-accountant`

- **Built (Owner 2026-12-01, the accountant needs the month's spend only):** FINANCE-STATEMENT-001 — `audience=finance` export (PDF, XLSX, CSV): spend per client × platform and each ad account in its invoice currency, same header and footer; the export menu names who each file is for. PROJECTS-STATEMENT-DELIVERY-001 — the projects PDF says whether campaigns run and how long the rest lasts, and names «ضمن الهامش». Owner defect 216. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest funding (5 files, 46 + the menu case), `tsc -b`, oxlint; backend `php -l` only (composer could not reach GitHub here); CI runs `FundingFinanceStatementTest`.
# CURRENT STATE — 2026-12-01 — a used-up budget says it ended, not 90%, on `fix/budget-alert-highest-threshold`

- **Built (Owner 2026-12-01, Experts Live alert mail «وصل الإنفاق 90%» with nothing remaining):** BUDGET-ALERT-USED-UP-001 — percentage steps never speak at or past 100%; «انتهت الميزانية» inside the tolerance with the spend stopped, closing the earlier step; the home board counts «تجاوز» only past the tolerance, like the budgets board. Owner defect 215. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** vitest colors + roleDashboard (2 files, 31), `tsc -b`; backend `php -l` only (composer could not reach GitHub here); CI runs `FundingNotificationsTest` with two new cases.
# CURRENT STATE — 2026-12-01 — the riyal is 3.75 exactly and each platform is rounded once, on `fix/budget-sar-from-account-total`

- **Built (Owner 2026-12-01, November statement for the accountant):** FX-PEG-EXACT-001 (a pegged pair answers with `OfficialPegs` exactly, never the inverse of a stored decimal) and FUNDING-SAR-PRECISION-001 (`funding_spend_days.amount_sar` keeps 6 places; board, board list and monthly statement add each platform's figure rounded once; the file's state reads «ضمن الهامش» inside the tolerance). Owner defect 214. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** the new board SQL and the migration's rollback run on Postgres 16 here; a standalone script reproduces the drift (old 5,230.14 vs exact 5,230.16) and the fix; `php -l`. Composer could not reach GitHub here; CI runs `FundingSarPrecisionTest`.
- **Owner after deploy:** wait for one `funding:refresh` (:20/:50), then export November: every platform row = USD × 3.75, total 111,832.03 ر.س.
# CURRENT STATE — 2026-12-01 — share card: date order served, start date on rolling links, on `fix/share-card-dates`

- **Built (Owner 2026-12-01, Tamayoz and Buzz cards in WhatsApp):** SHARE-CARD-CACHE-BUMP-001 — PERIOD-RTL-001 (#1394) fixed the card template but not `ShareCardRenderer::DESIGN_VERSION`, so cached PNGs and the versioned image URL kept serving the reversed date («نوفمبر – 26 نوفمبر 2026 18»); bumped to `v3-period-rtl-start-date`. SHARE-CARD-START-DATE-001 (supersedes the dateless label of SHARE-CARD-ROLLING-001) — a rolling link states its start and that it moves: «1 ديسمبر 2026 – يتحدث عند كل فتح»; monthly or unstarted → first of the current month. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `php -l` only (no vendor here); CI runs `ShareCardRollingPeriodTest`.
- **Owner after deploy:** send a rolling and a fixed link in WhatsApp (a new message; the chat keeps cards it already fetched).
# CURRENT STATE — 2026-12-01 — a budget's month follows its date, on `fix/budget-month-follows-date`

- **Built (Owner 2026-12-01, Experts Live November budget):** BUDGET-MONTH-FOLLOWS-DATE-001 — «حتى نهاية الشهر» in «أضف ميزانية» is the month of the chosen «التاريخ», not of today; changing the date after picking the period moves it. Owner defect 213. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** two new tests failed before the fix and pass after it; vitest funding (5 files, 46), `tsc -b`, oxlint.
- **Owner after deploy:** add Experts Live 5,815 ر.س dated 2026-11-01 «حتى نهاية الشهر»; the drawer reads 1–30 November.
# CURRENT STATE — 2026-12-01 — content cards side by side, on `fix/content-cards-parallel`

- **Built (Owner 2026-12-01, Karam Alnakhil link):** CONTENT-CARDS-PARALLEL-001 — «أفضل المحتوى أداءً» and «محتوى بفرصة للتحسين» start their cards on the same line (one sub-line each), rows are even (`auto-rows-fr`), a card's figures fill its width whatever their count and sit at its foot; same tile everywhere (`ContentTile`). CONTENT-CARDS-THREE-FIGURES-001 — the summary and analytics content cards carry the same figures as every other content card (spend · orders · return for sales, spend · clicks for traffic), superseding the results-only summary tiles. Covers untouched (`AdPoster` unchanged). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest reports (147 files, 902) + analyticsReport; look checked on the real link (DOM preview).
# CURRENT STATE — 2026-12-01 — no shadow anywhere, bare platform marks, on `fix/no-shadow-constitution`

- **Built (Owner 2026-12-01):** NO-SHADOW-001 (shadow tokens `none` in both themes, root rule neutralising every Tailwind shadow/drop-shadow utility, select popover, PWA toast and OG card without shadow; PDF slides no longer print grey halos around the cover, logos and file details; written into the constitution in `MASTER_EXECUTION_CONTRACT.md`) and PLATFORM-MARK-BARE-001 (`ProviderMark`/`ProviderName` `bare` inside frames the caller already draws: website tab, campaign page, creative library, ads manager filter, budgets board, clients portfolio, objective chips, interactive report). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, `vite build`, vitest components/reports/funding/campaigns/content/clients/app (371 files, 2,496); `NoShadowConstitutionTest` through a bare harness (no vendor here); CI runs it.
- **Owner after deploy:** export a report PDF and read the cover and logos; open the report link and the campaign page in light and dark.

# CURRENT STATE — 2026-12-01 — flat platform filter on live links, on `fix/live-platform-filter-flat`

- **Built (Owner 2026-12-01):** PLATFORM-FILTER-FLAT-001 — the live/saved report platform filter draws each logo in one thin frame instead of three nested ones (read as a shadow). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest reports/live + components (88 files, 544); look checked on the Karam Alnakhil link in dark and light (DOM preview).

# CURRENT STATE — 2026-12-01 — budgets: strict spend, strict alerts, monthly statement, on `feat/budgets-ledger`

- **Built (Owner 2026-12-01, budgets rework):** BUDGET-STRICT-SPEND-001, BUDGET-TOLERANCE-001, BUDGET-STRICT-ALERT-001, BUDGET-WHERE-001, BUDGET-MONTH-STATEMENT-001, BUDGET-ADD-WORDING-001, BUDGET-OPENING-001. Renew-all (BUDGET-RENEW-ALL-001) and auto-carry (BUDGET-AUTO-CARRY-001) removed by the Owner. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** frontend `tsc -b`, oxlint, vitest funding/budget/money/layouts (29 files, 251). Backend `php -l` only (composer could not reach GitHub here); CI runs the suites.

# CURRENT STATE — 2026-11-30 — add an amount from the budget drawer, next month's date, on `fix/budget-add-amount-drawer`

- **Built, not merged (Owner 2026-11-30, Karam Alnakhil December budget):** BUDGET-ADD-FIXED-001 (the drawer's «إضافة مبلغ» button stayed disabled for a budget row with no client name) and BUDGET-NEXT-MONTH-001 (an added amount may be dated up to the 1st of next month; a first amount is never dated ahead). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** frontend `tsc -b`, vitest funding (6 files, 50). Backend `php -l` only (no vendor here); CI runs `FundingLedgerTest`.

# CURRENT STATE — 2026-11-30 — the chromium gate green again, on `fix/e2e-gate-shards`

- **Built, not merged (Owner 2026-11-30 «صلح كل شيء»):** GATE-SHARDS-GREEN-001 — shards 3/4/6 had failed on every PR since #1326; retired specs for Owner-removed sections, dynamic dates, GA4 specs follow the technical-details layout, deferred website figures awaited; PRINT-EMPTY-PAGE-001 (client PDF exports failed on an empty data-quality page) and FIXED-BOX-001 (tables card kept its height). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** first local e2e run in this container (vendor via `composer --prefer-source --ignore-platform-reqs`, PHP 8.3, Postgres 16): the eight specs 33 passed; vitest 256 files / 1,733.

# CURRENT STATE — 2026-11-30 — metric registry and sync audit, batch 1, on `feat/metric-registry-audit`

- **Built, not merged (Owner 2026-11-30, «تدقيق شامل لمزامنة المؤشرات»):** METRIC-REGISTRY-001 batch 1 — `MetricRegistry` + `MetricRegistryTest` drift guard + `docs/METRIC_REGISTRY_AUDIT_2026-11-30.md`. Findings F1 (LinkedIn writes the objective result into orders), F2 (Meta messaging stored as orders), F3 (pixel website leads not read on Meta/TikTok/Snapchat), F5 (LinkedIn traffic result) are batch 2. PARTIAL.
- **Local evidence:** the test's assertions through a bare harness (composer could not reach GitHub here); CI runs the test.
- **Next:** batch 2 root fixes with fail-first tests, then a dry-run re-sync from 2026-09-01 for the Owner's approval.

# CURRENT STATE — 2026-11-30 — lead strip removed, leads parity, Snapchat content types, on `fix/report-drop-lead-strip-and-leads-parity`

- **Built, not merged (Owner 2026-11-30, Tamayoz /r/9Cd5…):** REPORT-LEAD-STRIP-REMOVED-001 (the landing-page lead strip is gone from every report); LEADS-ALL-SOURCES-001 («العملاء المحتملون» in analytics, campaigns and details = `leads + form_leads`; it read 0 for Snapchat/TikTok native forms); CONTENT-FORMAT-SNAP-MEDIA-001 (Snapchat single-snap creatives typed by their top snap's media, not «غير مصنّف»). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** frontend `tsc -b`, vitest `src/features/reports/live` (35 files, 212). Backend `php -l` only (composer could not reach GitHub here); CI runs the suite.
- **Owner after deploy:** wait one Snapchat structure sync, then read Tamayoz: no strip under the report; analytics/campaigns leads 133; content types صورة/فيديو.

# CURRENT STATE — 2026-11-30 — the report objective sets the report, on `feat/report-objective-defaults`

- **Built, not merged (Owner 2026-11-30, Tamayoz link «العملاء المحتملون: غير متاح»):** REPORT-OBJECTIVE-DEFAULTS-001 — a leads report with no configured events reads the objective's own Results (native lead-form leads per platform, landing-page leads apart), like the NASEL link; the builder asks the objective first; sales opens on spend · clicks · orders · revenue · ROAS; changing the objective in the report settings re-opens its links on that objective's cards. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest reports + reportLogic (147 files, 923) and the new builder test; backend `php -l` and the new unit test through a bare harness (composer could not reach GitHub here); CI runs the suite.
- **Owner after deploy:** open /r/XWlwgIgGTSfqNDrVtZC5Fv and compare its leads with the campaigns page (133 for 1–30 Nov).

# CURRENT STATE — 2026-11-29 — the home board opens at once, on `perf/dashboard-instant`

- **Built, not merged (Owner 2026-11-29 «النظام بطيء جدًا»):** DASH-INSTANT-001 — `GET /me/dashboard` measured on Production at 3.5–5s per open (about 20s while the page's scope settled), every box empty until then. The board is now held two minutes and served up to fifteen while a fresh copy is read after the response (`Cache::flexible`). The key carries role, sections, money visibility and reachable projects, so a narrowed member never reads a wider copy; the late refresh puts back the request's own tenant and membership and takes them down again. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `php -l` only (composer could not reach GitHub here); CI runs `RoleDashboardTest` with two new cases.
- **After deploy:** time `/me/dashboard` on Production twice; the second read should be well under one second.

# CURRENT STATE — 2026-11-29 — the home board follows each member's pages, on `fix/dashboard-by-permission`

- **Built, not merged (Owner 2026-11-29 «تكييف الداشبورد الرئيسية وفق صلاحيات كل عضو»):** DASH-BY-PERMISSION-001 — a home card, chip or panel whose page the member cannot open (role page list, section switches, permission) is not drawn: e.g. a project manager no longer sees «عملائي», «المهام», «الموافقات», «مهام وموافقات»; finance sees no analytics figure. The agency manager sees everything. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest roleDashboard.

# CURRENT STATE — 2026-11-29 — every ready-made role's pages and notification defaults, on `fix/role-defaults-visibility`

- **Built, not merged (Owner 2026-11-29, before real invitations):** ROLE-DEFAULTS-ALL-001 — every ready-made role has a stated page list (`ROLE_PAGES`): finance = budgets + invoices; paid media specialist = campaigns, new campaign, content, analytics, budgets, tracking links, improvement chances, alerts, tasks; content specialist = content, campaigns, analytics; analyst = analytics, campaigns, content, reports, budgets, alerts; reporter = reports, delivery, analytics, campaigns, content; viewer = campaigns, content, analytics. No ready-made role but the agency manager opens team, settings, integrations, automation, clients, requests or conversations. Each role also has stated notification defaults (`ROLE_DIGESTS`), applied when the invitation is accepted. Finance and project-manager board cards open the budgets board instead of a client page. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest lib, layouts, settings, roleDashboard; backend `php -l`.

# CURRENT STATE — 2026-11-29 — delivery rows open the budgets board, on `fix/delivery-row-budgets`

- **Built, not merged (Owner 2026-11-29):** DELIVERY-ROW-BUDGETS-001 — a row of «الحملات: شغّالة ولا واقفة» opens the budgets board (the project's budget drawer when the row is one project) instead of the client's page, which a project manager cannot open and which sent him home. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest roleDashboard.

# CURRENT STATE — 2026-11-29 — one reach gate for every notification, on `fix/notification-reach`

- **Built, not merged (Owner 2026-11-29 «عزل 100% وفق صلاحيات كل عضو»):** NOTIFY-REACH-GATE-001 — `NotificationDispatcher::dispatch` refuses a notification whose project or client is outside the recipient's own ceiling (active membership; named projects; named clients; agency member without clients only with `clients.view_all`, ownership or the client's team), logged as `refused_out_of_reach`. MCP read on the same day: tools go through `ProjectAbilities` and the pinned membership, money stripped by `WithholdMoneyForMember`, influencers scoped by `reachableClientIds` — no change needed. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `php -l` only (composer could not reach GitHub here); CI runs `NotificationReachGateTest` and the notification suites.
# CURRENT STATE — 2026-11-29 — one platform-mark look, on `fix/provider-mark-outline`

- **Built, not merged (Owner 2026-11-29):** PLATFORM-MARK-OUTLINE-001 — every `ProviderMark` with a logo is the filter chip's look: the logo in the platform's colour on the surface inside a thin outline, both themes (dashboard delivery list, reports, campaigns, budgets). Read on Production before this: analytics filter grid with the full objective row, light-theme marks correct after THEME-DARK-VARIANT-001 (#1375). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest components, funding, roleDashboard, reports (205 files).

# CURRENT STATE — 2026-11-29 — objective row, light-theme platform marks, on `fix/analytics-filter-grid-objective`

- **Built, not merged (Owner 2026-11-29):** ANALYTICS-FILTERS-GRID-001 follow-up — the objective row spans both columns so «المبيعات» is no longer cut; the «more filters» button sits at the row's end. THEME-DARK-VARIANT-001 — `dark:` follows `data-theme`, not the OS (TikTok's mark was pale on pale in the light theme on a dark OS); stopped platform marks a little stronger. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, `vite build`, vitest styles, funding, components, analytics.

# CURRENT STATE — 2026-11-29 — analytics project filter, on `fix/analytics-project-filter`

- **Built, not merged (Owner 2026-11-29 «الفلاتر لا تعمل»):** ANALYTICS-PROJECT-FILTER-001 — picking another client's project in the analytics filter snapped back to the rail's client (the scope reconcile dropped it); the client now follows the chosen project. RAIL-SCOPE-NOTE-001 — «عملاء محدّدون» removed from the rail label. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, vitest analytics (108 files, 808) and layouts.
- **Owner after deploy:** on /agency/analytics pick نادي الإتفاق while the rail shows مشوار جو; the filter, the rail and the figures all follow.
# CURRENT STATE — 2026-11-29 — campaign page for readers, campaign feedback, analytics filter grid, on `fix/campaign-readers-no-write-panel`

- **Built, not merged (Owner 2026-11-29):** CAMPAIGN-READER-NO-WRITE-001 (a reader with no provider write never sees the write registry, the platform control or «إدارة» — the project manager saw red «تعذّر قراءة…» blocks); CAMPAIGN-SETTINGS-OWNER-001 (the campaign «الإعدادات» tab is the agency manager's only; the write registry, events and sync log removed from it); CAMPAIGN-FEEDBACK-001 (classification reads «تقييم الحملة», tracking/stale-data states no longer offered as feedback); ANALYTICS-FILTERS-GRID-001 (the analytics/dashboard filter bar is two even columns filling the box, one label column, 40px controls, 20px logos). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, oxlint, vitest campaigns, components, analytics, lib (265 files).

# CURRENT STATE — 2026-11-29 — the agency's role names (Owner), on `feat/marketing-roles`

- **Built, not merged:** MARKETING-ROLES-001 — «مدير الوكالة» (was مدير المساحة, unchanged keys); new «مدير التسويق» and «مدير قسم المشاريع» (read-only over every client: projects, campaigns, content, analytics, budgets, funding, invoices); new «أخصائي محتوى»; renamed أخصائي إعلانات ممولة / محلل أداء وبيانات / أخصائي تقارير العملاء / مطّلع (قراءة فقط). Marketing manager gets the overall summaries only; head of projects also gets per-project summaries, alerts and every project's budget notices. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** frontend `tsc -b`, vitest settings + lib (66 files, 549). Backend `php -l` only; CI runs `WorkspaceRolePresetsTest`.
- **Owner after deploy:** the new roles appear in the access center; give a member «مدير التسويق» and read his rail and mail.

# CURRENT STATE — 2026-11-29 — content analysis in analytics, filter bar polish, on `fix/content-insight-everywhere`

- **Built, not merged (Owner 2026-11-29):** CONTENT-INSIGHT-EVERYWHERE-001 (a content card on the analytics «المحتوى» tab opens the client report's own detail — media and download, every figure, the creative scorecard and its reason, viewer journey, video retention — instead of a dialog repeating the card); ANALYTICS-FILTERS-ALIGN-001 (one 36px control height, larger platform logos, even gaps, no budget sentence under the period, only the project's own platforms). IMPLEMENTED_NOT_VERIFIED.
- **Previous batch:** PM-TWO-JOBS-001 and its rows merged as #1367 and deployed; read on Production as project-test (rail of five, closed address → dashboard, library 1,612 creatives, watch-board filter holds).
- **Local evidence:** frontend `tsc -b`, oxlint, vitest for components, analytics, analyticsReport, dashboard.
- **Not in this batch:** the daily trend inside the analytics content detail (the live link has one through its share token; the project side has no per-content daily endpoint yet).

# CURRENT STATE — 2026-11-29 — project manager: budgets and performance only, on `fix/pm-two-jobs`

- **Built, not merged (Owner review as project-test, 2026-11-29):** PM-TWO-JOBS-001 (preset = dashboard, budgets, campaigns, content, analytics; migration re-applies it to every tenant's `project-manager` role with the before keys in `audit_logs`, reversible), role page list + `PageAccessGuard` (a closed address goes to the dashboard instead of a «ليس لديك صلاحية» screen), PM-CONTENT-REACH-001 (client-scoped manager saw an empty content library: `ReachableProjects` now asks his ceiling's projects), PM-CLIENT-PICKER-001 (`client-workspaces` open to `clients.view` under the same ceiling; the switcher keeps a choice when its list fails — the «لوحة المتابعة» client filter reset), HOME-POPUP-SCOPE-001 (a home popup never opens the project chooser or changes the scope), ANALYTICS-FIVE-TABS-001 (quality and compare tabs removed), PM-BUDGET-NOTICE-001 (budget low/over/ended notices reach every project manager of the project; «انتهت الميزانية» when nothing remains), PM-DIGEST-DEFAULTS-001 (migration runs `notifications:enrol-members --apply --role-defaults --role=project-manager`). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** frontend `tsc -b`, oxlint, vitest for analytics, home, agency, lib, layouts. Backend `php -l` only (no vendor here); CI runs the suite.
- **Owner after deploy:** sign in as project-test: rail shows five pages; /agency/integrations and /agency/settings open the dashboard; content library shows Fursato's creatives; the watch-board client filter holds its choice.

# CURRENT STATE — 2026-11-29 — one attribution window for the product on `feat/attribution-window-default`

- **Built, not merged:** ATTRIBUTION-WINDOW-DEFAULT-001 — default 7d click + 1d view, impression time, Riyadh days; project may choose 1/7/28-day click from the report settings; Snapchat now asked for the window (was its API default 28d/1d by conversion time); live links state each platform's window. IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** frontend `tsc -b`, vitest `src/features/reports` (145 files, 898 tests). Backend not run here (composer could not reach GitHub); CI runs it, including `AttributionWindowDefaultTest`.
- **Owner after deploy:** re-sync Snapchat for the period, compare the Razzah link with Ads Manager on «7d Click, 1d View, By Impression Time», save that view as a Preset in Snapchat.

# CURRENT STATE — 2026-11-29 — finance adds a budget for a new client on `fix/finance-add-client-budget`

- **Built, not merged:** FIN-ADD-NEW-CLIENT-001 (a new client/project created with the budget by `funding.manage`, same caps and records as the Clients page, setup notice to workspace admins), FIN-ADD-SIMPLE-001 (payment mode and platform split separated; split grid fixed). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** frontend `tsc -b`, vitest funding (49), `vite build`. Backend not run here (composer could not reach GitHub); CI runs it, including the new FundingLedgerTest case.
- **Owner after deploy:** finance adds a budget for a new client; check Clients, Projects, and the notice.

# CURRENT STATE — 2026-11-29 — sign-in account chooser on `feat/login-account-chooser`

- **Built, not merged:** LOGIN-ACCOUNT-CHOOSER-001 (Salla-style saved accounts → password step; switching without signing out; /switch offers the other saved accounts). IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** `tsc -b`, oxlint, `vite build`, vitest for auth/stores/layouts/brand (47 files) pass. Playwright not run here (no backend); e2e sign-in helpers take «إضافة حساب آخر» when a chooser shows.
- **Owner after deploy:** open /login on a browser with two saved accounts, pick one, then switch from /switch to the other.

# CURRENT STATE — 2026-11-28 — notifications review (Owner, 10 points) on `fix/notifications-roles-links-budgets-sar`

- **Built, not merged:** MAIL-LINK-RECIPIENT-001, NOTIFY-STOPPED-001, BUDGETS-ONE-SOURCE-001, ENGINE-MAIL-VISUAL-001, NOTIFY-ROLE-DEFAULTS-001, TEAM-MAIL-LOG-001, DIGEST-STRIP-RESTORED-001 (matrix rows at the end). All IMPLEMENTED_NOT_VERIFIED.
- **Local evidence:** the touched backend suites pass on PHP 8.3 except the render tests that need PHP 8.4's `Dom\HTMLDocument` (CI); frontend `tsc -b`, vitest for auth and settings, oxlint clean.
- **Owner after deploy:** `notifications:enrol-members --role-defaults` (dry run), then approve `--apply`; compare the next «ملخص المشاريع» with /agency/budgets; check no mail arrives about الهاجري.

# CURRENT STATE — 2026-11-08 — main at 1769c5307 (#989), deployed; covers and viewer formats read on one real link

- **Landed since 2026-11-05:** #973, #975, #976, #978, #979, #980, #981, #982, #983, #984, #985, #986, #989 (list and evidence in `docs/PROJECT_STATE.md`). Deploy Production run 42456226278 succeeded on `1769c5307`.
- **Production read 2026-11-08 (read-only, one real link):** Meta 13/13 covers (was 0); TikTok 175 of 269 with our copy, 57 by first frame, 37 unavailable (26 Asset Library no data, 9 Spark nothing, 2 Spark no identity); Snapchat 657 of 658; Google 3 text ads; ChatGPT Ads 11 chat cards as text; Website tab English view reads the gap with no source named. Rows CREATIVE-PREVIEWS-001, CREATIVE-COVERS-COVERAGE-001, CREATIVE-VIEWER-FORMATS-001, CREATIVE-SYNC-MEDIA-001, CONTENT-FORMAT-COMPARISON-001, REPORT-WEBSITE-GAP-READING-001 stay IMPLEMENTED_NOT_VERIFIED, with the evidence and the gap written in each row. Not claimed: X, LinkedIn, ChatGPT or Google images, TikTok rows that returned nothing, the Arabic Website tab.
- **Waiting on the Owner:** TikTok Asset Library re-grant; Google Cloud steps for the GA4 sign-in client (Analytics APIs, redirect `https://api.campaignshub.io/api/v1/oauth/measurement/ga4/callback`, `analytics.readonly`, test users); enabling his own digests; approval for `notifications:enrol-members --apply`; the 2FA decision; WhatsApp via Twilio (sender, templates, secrets); Meta #930 (HOLD); trying Google sign-in.
- **Safe next actions:** read the Arabic Website tab on a real link; fix conversion rate above 100% in the demo format cards; LinkedIn media needs `r_organization_social`, X needs API v2 media (Owner/access); re-read TikTok after the Asset Library re-grant. Do not touch the Lander queue from a docs branch.

## Earlier state — 2026-11-05 (evening)

- **Governing index:** `docs/CampaignsHub_Cumulative_Execution_Reconciliation_2026-11-05.md`. Per-item record: matrix section `Cumulative execution record 2026-11-05`, rows EXEC-REC-001 to 018. No second inventory, no competing branches.
- **Order:** security, money, isolation and integrations, filters and Duplicate, Smart Code and email, integrations UI, GA4 and the rest.
- **Queue (one Lander):** #968, `feat/admin-full-control`, #967, `feat/email-test-send`, webhooks, sources removal, status model, capability, this docs branch, filters, Duplicate, version history, live-last-confirmed, sync-isolation-2, meta-diagnostics, store-attribution.
- **Next action on #968 deploying:** the Owner-authorised one-period waiver for registration 904ac4d5 only, through `RegistrationDecisionService`, preview first.
- **Waiting on the Owner, held and not blocking:** TikTok e0414015 resync, razzahavenu key, closing #964, `FX_RATE_DRIVER` and an EGP rate, Meta `email` permission, shared resources, isolated test accounts, `REPORTS_LIVE_CACHE_ENABLED`, `INTEGRATIONS_ABANDONED_SWEEP_ENABLED`, `WEBHOOK_RECONCILE_ENABLED`.

## Earlier state — 2026-11-05 (midday)

- **Binding contract:** `docs/CampaignsHub_P0_Master_Execution_Report_Source_Isolation_2026-11-04.md` (the share token in it is withheld), on top of the 2026-11-03 requirements file and the permanent guard. Order: security first, then the seven P0s, then the rest.
- **Landed and deployed 2026-11-04 → 11-05, in order:** #950 `3174b6ea` · #951 `30d0bdad` · #952 `7bdabe9e` · #953 `c3c9bec4` · #954 `046a9b35` · #955 `6435b2f3` · #956 `c8d58c18` · #957 `a1dd01ab` · #958 `11ec953a` (stored report copies are kept) · #959 `9dc13107` · #960 `18b6cca9` · #961 `bd7d0426` · #962 `0abb2b9f` (report source isolation).
- **Isolation incident (master contract §19):** root cause and Production evidence are in matrix row REPORT-SOURCE-ISOLATION-001. Ten stored reports hold 90 creatives from outside their accounts; all are contained at read time; nothing stored was rewritten. Rewriting needs the Owner.
- **Owner P0 2026-11-05 — ChatGPT Ads riyals shown as dollars:** the connector read `currency` where the API sends `currency_code`; all four accounts stored with no currency, every row labelled USD to USD (160 daily rows, 5363.41). Fix: #965 `fix/openai-account-currency`, moved to the head of the queue on the Owner's word. The Owner approved, for this incident only: discovery refresh for `openai_ads`, a resync of each account from 2026-09-29, and regenerating the report behind the reported link. Generalisation (`fix/currency-never-assumed`: no assumed currency, connector audit, `money:currency-audit`, an ECB rate source that is not the default) is being built on top.
- **Found and fixed, waiting to land:** a password-protected link served its files without the password (#963); seven report options that changed the page and not the data (`fix/report-filters-functional`, PARTIAL: unchosen metric and column values still travel in page and print payloads).
- **Queue (one Lander, in order):** #965 → #963 → `fix/report-filters-functional` → `fix/report-duplicate-draft` → `feat/report-version-history` → `perf/live-last-confirmed` → `perf/sync-isolation-2` → `feat/meta-diagnostics` → `feat/store-attribution-depth` → `feat/registration-and-switches` → `feat/email-test-send` → #934 → `feat/integrations-center-2` → pricing chain (#916 …) → `feat/portal-request-attachments` → #905 → `ux/type-scale-migration` → `ci/webkit-engine-evidence`. #930 Meta stays HOLD.
- **Waiting on the Owner:** isolated test accounts for every role (blocks every signed-in proof); `FX_RATE_DRIVER` for floating currencies once the rate source lands; whether unchosen metrics and columns leave the page payload; turning on `REPORTS_LIVE_CACHE_ENABLED`; the plan to rewrite the ten stored copies; Meta, TikTok and ChatGPT credentials.
- **Resume point:** this section, `ch-scripts/lander/lander.sh status`, and `ch-scripts/lander/EXECUTION_STATE.md` on the workstation.

## Earlier state — 2026-11-03 (morning) — queue isolation deployed and measured; selected-only sync proven by census; data repair verified; queue: deny-by-default → email → kpi-parity → GA4 → integrations-2 → frontend → pricing chain

- **Unified Integration Platform (Owner contract 2026-11-05) — Stage A gap map:** `docs/UNIFIED_INTEGRATION_GAP_MAP_2026-11-05.md` (inventory of the existing engine, §1.1–1.16, the eight acceptance gates and the §3 edge cases against their evidence, per-provider table, overlap with in-flight branches, at most ten batches with Stage B boundary tests first). Matrix rows `INTEG-UNIFIED-001` to `INTEG-UNIFIED-011`; nothing is VERIFIED by them that was not already VERIFIED elsewhere. Read against `origin/main` `fe32f9542`; no Production access was used. Owner decision needed for batch 8 (shared resource versus the one-active-binding rule).

- **Repair applied 2026-11-02 (Owner approved both plans):** verified backup first (#928, 996 MB dump, contents listed, restore not rehearsed). Batch `65f35749-bec1-4450-bdb9-6f7db47aac3b` and batch `42c9f3af-f1ee-4725-8e50-636a85cb5e2a` in `isolation_quarantines`; restore with `isolation-quarantine.yml restore_batch=<id>`. Live Nasel report 1,914.40 → 1,538.84, ChatGPT Ads row gone. Still open: prove no return after a sync; the Nasel link `vTvh…` now answers 404 (state to be read with `production-perf.yml tokens=`), the `6lpb…` link stays suspended; do not re-enable either.
- **Incident:** ChatGPT Ads spend of another advertiser (Razzah Avenue) appeared in the Nasel Riwaq client report.
- **Root cause (proved from Production, read-only):** the ChatGPT Ads connector ignored `$adAccountId` and read whatever its key answered for. A pasted key re-credentialed the single connection per (tenant, workspace, provider), so every account row on it synced the last key's data into its own project. Evidence: identical sync runs (92/14/14/70) on four accounts; the same campaigns (187.73 / 17,954 impressions) under Nasel and ReSano.
- **Deployed:** #917 `89c630785` (Deploy Production run 41342760534). It stops the cause. It does not repair stored rows, and the Nasel report still showed the foreign 375.56 after it: stored history, not a query or cache leak.
- **Production audit (run 41343190384):** 260 provider campaign ids sit under more than one account. 244 are the same provider account authorised in two tenants (a decision for the Owner, not a mix of advertisers). 7 are not explained: ChatGPT Ads 3 (this incident) and Snapchat 4 (not yet investigated).
- **In the queue:** #918 (dry-run plan, provider-confirmed ownership, incident regression test), then the observability PR, then the code split. The feature chain (#916 …) waits behind them.
- **Owner:**
  - the public link for the Nasel report answered 200 with data after being suspended; it was not re-enabled by us. Check its state;
  - after #918 is deployed the dry run is read and shown with its numbers; nothing is moved until the Owner approves the final plan;
  - decide whether one advertiser's account authorised in two tenants is intended.
- **Do not:** enter a new ChatGPT Ads key until #917 is live in every worker (it is), and never name a quarantine owner by guess: the provider confirms.

# CURRENT STATE — 2026-11-01 (evening) — the launchd lander, the open-row code items, decisions waiting
- **Landing runs without a Claude session.**
  - A launchd agent (`~/Library/LaunchAgents/com.campaignshub.lander.plist`) runs `ch-scripts/lander/lander.sh` at login and every 10 minutes.
  - A lock admits one runner. State lives in `lander/queue.tsv`; evidence in `lander/state/evidence/`; blocked reports in `lander/state/blocked-*.log`.
  - Commands: `status`, `logs`, `show <branch>`, `resume <branch>`.
  - Verified: a restart resumes without redoing anything; a merged PR is only re-verified, never merged or deployed twice; an outage never blocks a row.
- **Landed and deployed by the lander:**
  - #911 `d959b374`;
  - #912 `0d56e351` (readiness: SUPERADMIN-FEATURES / MEMBERS / CONSOLE-HOME / SUPPORT-ACCESS = DEPLOYED from inside production);
  - #913 `c4debd76`.
- **#914 was blocked by the gate** — four real failures. Fixed: comparison rows on ad accounts, no catalogue data printed as features, plan cards fit 390px, the login E2E picks Solo. The fix is cascaded down the whole stack, then the row resumed.
- **Queue after #914:** seats → add-ons → migration → usage-credits → pricing-console → tenancy-scope → vat-console → tenancy-unify-2 → portal-request-attachments → #905 docs (last, so it can cite every test named in the matrix).
- **From the end-to-end walk** of console and subscriber (fixed on tenancy-unify-2):
  - a superseded scheduled move is now cleared on assignment;
  - the current-plan card shows the price actually paid, with its VAT;
  - the displayed plan follows the subscription;
  - the drawer refreshes caps after an add-on change;
  - add-ons stack on overrides;
  - edition VAT is limited to standard 15%;
  - seats are shown to the subscriber and in the console.
- **Open-row code items:**
  - built: CP-REQ-ONE-001 (portal attachments), CAMPAIGN-INTELLIGENCE-HUB (parity test + deep-link E2E), GATE-WK-ENGINE-FAULT-001 (connection log);
  - already done: FUNNEL data-quality.
- **Owner decisions waiting:**
  - UX-COMPACT-CHARTS-001 — spark on the inflow card only / a separate chart / none;
  - BRANDING-HIERARCHY-001 — font source;
  - FORMS-DISPATCH-001 — TikTok Events and LinkedIn CAPI need their official specs before payload builders (no invented formats);
  - TYPOGRAPHY-PRODUCT-POLISH-001 is large (1,122 arbitrary sizes) and still to do.
- **Guarantees kept:** no collection, no renewal run, no bulk move, no existing subscription or invoice changed.
# CURRENT STATE — 2026-11-01 (afternoon) — landing chain, VAT option A, usage and credits, tenancy audit
- **Deployed today:** #909 console home (`11b1fbd5`, run 41269705307, health 200); #910 member management (`15e65991`, run 41285384063, health 200).
- **Restack:** #907 and #910 were squash-merged, so every branch after them carried their pre-squash commits and merging main failed lint. The stack was rebuilt on main with each branch's own commits (`ch-scripts/restack-pricing.sh`, `union_resolve.py` keeps only add-only conflicts and never de-duplicates non-import lines). The full backend suite on the rebuilt top passed (5,914). Old heads are kept as `backup/2026-11-01/*`.
- **Landing order** (`ch-scripts/chain-pricing.sh` → `chain-vat.sh` → `chain-unify2.sh`; each step resets the local branch to origin, then CI → merge → deploy → health and bundle):
  - #911 plan features, then evidence, tenant limits, SAR catalogue, seats, add-ons and migration;
  - then usage-credits, pricing-console (VAT-001 and limits), tenancy-scope and #905 docs;
  - then vat-console (VAT-002), then tenancy-unify-2.
- **VAT (Owner: option A):**
  - launch subscribers keep the totals they agreed, with VAT shown as included;
  - 2026-11 SAR prices exclude VAT and are charged with VAT added, shown before payment;
  - invoices equal what was charged;
  - VAT terms are captured per subscription, and the console changes new sales only (standard 15% only at edition level; customer-dependent treatments are not selectable);
  - historical invoices are never rewritten — `subscriptions:vat-review` flags them for an accountant.
- **Usage and credits:** built. Own-key AI usage is never charged. Platform meters charge only once the Super Admin prices them and switches charging on.
- **Tenancy audit (27 findings):** fixed and tested — limits counted on every create path, client-portal users are not team seats, AI key scope, onboarding and Salla filing, alert scoping, wording. Recorded as decisions: findings 20, 25 and 29–31.
- **Open matrix rows triaged (51):**
  - 8 need code: CP-REQ-ONE-001 portal attachments, CAMPAIGN-INTELLIGENCE-HUB parity test, BRANDING-HIERARCHY-001, FORMS-DISPATCH-001, UX-COMPACT-CHARTS-001, TYPOGRAPHY-PRODUCT-POLISH-001, FUNNEL-ANALYTICAL-PATTERN-001, GATE-WK-ENGINE-FAULT-001;
  - 15 need credentials, 25 need production evidence, 3 need an Owner decision.
- **Guarantees kept:** no real collection, no renewal run (SUBSCRIPTION_LIFECYCLE_ENABLED off), no bulk plan move, no historical invoice changed.
# CURRENT STATE — 2026-11-01 — Super Admin completed in code; pricing programme phases 1–3; deploys unblocked
- **Deploys were blocked** from 2026-10-31 20:26: contributor PR #877 (Twilio OTP) added uncommented keys to the production env example, so env-contract refused every deploy and Production stayed on 45c08f07. Fix #908 comments them out and adds `EnvContractNewKeyTest`, which fails a PR that adds a new uncommented key.
- **refresh.sh no longer drops main.** Conflicts go through `resolve_safe.py` (diff3: superset / add-add / one-side-unchanged only; a real two-sided edit aborts). Every merge then runs `guard_main_lines.py`, which fails if any line main added is missing. Tests: `ch-scripts/test_refresh.sh` (9). Replaying the broken #906 merge 78871eee flags its four lost lines. This is local tooling, outside the repo.
- **Super Admin landing order** (serial, safe refresh): #906 support access (E2E fixed: wait for the fresh sign-in; a visit is replaced per browser) → #907 feature control → console home → memberships → plan-level features → console evidence → limit overrides → this docs PR.
- **Pricing (Owner, 2026-11-01):**
  - SAR catalogue Solo/Team/Agency/Enterprise. Launch plans grandfathered: withdrawn from sale, untouched.
  - Seats by real ad account with the 30-day replacement allowance.
  - Add-ons: capacity packs sold; feature packs «coming soon» with no price.
  - Stack: `feat/pricing-catalogue` → `feat/ad-account-seats` → `feat/pricing-addons`, landing after Super Admin.
- **Not started:** PRICING-USAGE-CREDITS-001 (needs AI to become a priced platform service first) and PRICING-MIGRATION-001 (per-tenant preview and audited moves).
- **Guarantees kept:** no subscription re-priced, no collection or renewal run (SUBSCRIPTION_LIFECYCLE_ENABLED off), no real payment.
- **Owner:**
  - sign in to walk the admin screens (Claude does not sign in);
  - rotate and enter the Moyasar keys;
  - enter the Twilio Verify credentials if wanted;
  - reconnect Meta «Project 1» and X;
  - Meta Developers: business_management, Basic settings, Business Verification;
  - set the feature-pack prices after cost measurement;
  - decide whether new plans get an introductory month.
# CURRENT STATE — 2026-10-31 (evening) — payment-gateway console, workspace creation and access recovery
- **Deployed:**
  - #902 (`80d13e17`): six-gateway console, PayTabs and HyperPay adapters, and the «keys ≠ available» checkout fix.
  - #901: env-file key states in the readiness workflow.
- **Landing in order:** #903 (create a workspace and owner link), then #904 (access recovery and real sign-out-everywhere).
- **Moyasar on Production (proven):** in the env file `SUBSCRIPTION_PROVIDER=sandbox` and the three `MOYASAR_*` keys are empty; `SUBSCRIPTION_LIFECYCLE_ENABLED` is absent, so false. The file was last edited 2026-10-30 18:40Z, before the backend's 2026-10-31 09:47Z start. Keys can now be entered in the console instead of the env file. BLOCKED_EXTERNAL_CREDENTIALS until the rotated keys are saved, tested and enabled.
- **Gateways:**
  - Moyasar: implemented; live blocked on keys.
  - Tap, Stripe: awaiting credentials.
  - PayTabs, HyperPay: implemented against the official contracts; not verified with a sandbox.
  - StreamPay: not implemented (needs products and prices plus a sandbox to confirm the schemas).
- **Support access:** «الدخول للدعم» is built (#906): read-only, 30 minutes, audited in the tenant's trail.
- **Feature control:** built (#907): platform-wide and per-workspace switches, enforced by the `module:` checks.
- **Next task:** SUPERADMIN-CONSOLE-HOME-001 (reconnect-needed accounts, alerts, recent audit and quick actions on /admin); then per-tenant role change, membership removal and plan-limit overrides.
- **Then:** SUPERADMIN-CONSOLE-HOME-001; per-tenant role change and membership removal from the console; plan change and limit overrides per tenant.
- **Owner:**
  - sign in so the admin screens can be walked: payment console, create workspace, access recovery;
  - rotate the Moyasar keys and enter them in the console;
  - reconnect Meta «Project 1» and X;
  - in Meta Developers: business_management, Basic settings, Business Verification;
  - mark #877 ready if wanted.
# CURRENT STATE — 2026-10-31 (morning) — #897/#898/#899/#854 deployed; X joins the reconnect fix; billing lifecycle registered (gated)
- **Deployed:**
  - #896 docs (`afea4a63`);
  - #854 agent-chat retention (`b1e1d794`);
  - #897 billing (lifecycle registered + payment reconciliation; first deploy stopped at env-contract);
  - #899 env-contract fix (`76a307c4`, which carried #897);
  - #898 X UNAUTHORIZED_ACCESS → reconnect (`0333aa42`).
- **Verified in Production:**
  - X connection went from connected=1 to error=1 after the 06:32 sweep, and the sweep stopped calling X;
  - payment webhook 401/404 (PAY-WEBHOOK-REFUSAL-001);
  - Meta 190 (META-SESSION-190-001).
- **Integrations audit (read-only, all providers):** TikTok, Google, LinkedIn and Snapchat sync. Per-account grant refusals («Joodtelecom» TikTok 40001, «joodtelecom» Snapchat) are correctly «sync failed» for that account only. Reconnect needed (Owner): Meta «Project 1» connection, X connection.
- **#877 (Twilio OTP, contributor):** fully green and mergeable, but a **draft**; not merged. The contributor or Owner marks it ready, then it lands. #879 was closed as superseded.
- **Lesson:** a new uncommented key in deploy/backend.production.env.example blocks every deploy (env-contract). Optional keys go in commented.
- **Owner:**
  - rotate Moyasar keys and set the env, then decide SUBSCRIPTION_LIFECYCLE_ENABLED after reading the lifecycle preview;
  - reconnect Meta «Project 1» and X;
  - admin sign-in for the SaaS report test and the ops/scheduled-run proof;
  - Meta Developers: business_management, Basic settings, Business Verification;
  - mark #877 ready if wanted.
# CURRENT STATE — 2026-10-31 — #894 and #895 deployed; Moyasar waits on rotated keys
- **#895** deployed at `b02e73c3`. The payment webhook now refuses forged events: on Production, an empty body twice gives 401 and 401 (it was 200, then 500); a wrong token gives 401; an unknown gateway gives 404; health 200. PAY-WEBHOOK-REFUSAL-001 is VERIFIED.
- **Moyasar** is BLOCKED_EXTERNAL_CREDENTIALS. production:check: SUBSCRIPTION_PROVIDER sandbox; the three MOYASAR_* variables are missing. The Owner rotates the exposed keys and edits the env file; Claude then re-runs the deploy and the check. Claude never enters payment keys.
- **#894** (docs, META-SESSION-190-001 VERIFIED) deployed at `9eab6f46`.
- **Still waiting on the Owner:**
  - reconnect the «Project 1» Meta connection;
  - an admin sign-in, for the SaaS report test;
  - Meta Developers: business_management, Basic settings, Business Verification.
# CURRENT STATE — 2026-10-30 (late) — #892 and #893 deployed; Meta 190 connection now asks for reconnection
- **#892** deployed at `31919faa` (run 41089272925): the deletion callback matches the user id exactly (fail-first). Production: forged and unsigned callbacks return 401. A genuinely signed call can only come from Meta (no secret is used outside the server), so the fix's live path is proven by tests plus deploy, not by a real Meta call.
- **#893** deployed at `c6333a1b` (run 41115705157). Meta code 190 marks the connection `error` → «يحتاج إعادة مصادقة»; rate limits and transient errors don't. Production after the 20:02 sweep: Meta connections went from connected=3 to connected=2, error=1. The «Project 1» connection (hanka and RazahAvanue) has failed since 2026-10-25; the others are unchanged. **Owner action:** reconnect that connection. I do not reconnect.
- **SaaS test account** (EGP): syncs every 30 min with `no_data`, and Meta returns 0 campaigns, so zero is correct. A report on it proves report generation only, not non-zero metrics.
- **Blocked on an Owner sign-in:** the admin session expired (401). The SaaS test report and export, and the owner name on the Project 1 connection, wait for it.
- **Meta approval blockers:** business_management in Configuration 1138211818567426; an ad account with delivery for video 1; a paused test campaign plus written approval for video 3; Business Verification; data-deletion URL and App Domains in Basic settings; Marketing API tier eligibility.
# CURRENT STATE — 2026-10-30 (night) — App Review readiness; deletion-callback idempotency fix
- **#891** (permission traceability) deployed at `d0a3bb1d` (run 41076495275).
- **business_management:** requested only through the FLfB Configuration (the dialog sends no scope). Developer action: add it to Configuration 1138211818567426, then «Test connection». The discovery code already reads me/businesses and the owned and client accounts.
- **Deletion callback:** mechanism reviewed. Fixed the substring idempotency defect (fail-first test). A genuine signed call can only come from Meta.
- **Blocked on an Owner sign-in:** the admin session expired (401). Daily metrics vs Meta, report creation and export in the test workspace, and the Live before/after re-read wait for it. I do not sign in.
- **GO/NO-GO:** public_profile GO; everything else NO-GO; see docs/META_SAAS_PERMISSIONS.md.
# CURRENT STATE — 2026-10-30 (evening) — Meta SaaS real round trip and test connection; #889 deployed
- **#889** (https data-deletion callback) deployed at `ec176e58` (run 41056283746). The readiness page now shows `https://api.campaignshub.io/api/v1/webhooks/data-deletion/meta-saas`; unsigned and bad-signature POSTs return 401.
- **Meta SaaS (App ID ••••8530):** the secret was rotated (••••d56e); the admin round trip passed; granted scopes are ads_management, ads_read and public_profile; 1 account was discovered.
- **Test workspace:** created by the Owner; the SaaS connection is bound and synced. Journey: oauth, discovery, binding and sync are true; metrics, reports and disconnect are not yet.
- **Live unchanged:** 2 connections, 52 accounts, 3 synced in 24h, oldest sync 2026-10-25 20:01, 0 moved. Primary is locked, and new connections still go to Live.
- **Next:** metrics need an ad account with delivery (or proof that zero is correct); a report in the test workspace (test-user session); disconnect last. Meta: Business Verification, App Review, Advanced Access (Owner).
- **Open question:** only 3 of 52 Live accounts synced in the last 24h, and the oldest is 2026-10-25. Investigate whether that is unbound accounts or stalled sync.
# CURRENT STATE — 2026-10-30 (afternoon) — #884, #886, #885 and #887 deployed; SaaS test GO for the Owner
- **#884** (test workspace) at `cc46fbdb`, then **#886** (modes) and **#885** (records), deployed together at `d8143a8f` (run 41008742683; the bundle contains the modes screen). **#887** (AUTH-LOGIN-UX-002) deployed at `36ec24bd` (run 41022698292).
- **AUTH-LOGIN-UX-002: VERIFIED** in Production. `/auth/methods` returns `email_code.available=false` because mail is failing. The card is 440px, methods are stacked, and the security card is gone.
- **#887 webkit gate:** the first run failed and the log could not be downloaded (GitHub kept timing out); `rerun --failed` passed.
- **META-SAAS-MODES-001 and META-SAAS-TEST-WORKSPACE-001: IMPLEMENTED_NOT_VERIFIED.** The admin Chrome session expired, and Claude does not sign in for the Owner. The live check (Primary locked, live 2 / saas 0) waits for the Owner's sign-in.
- **Owner steps for the SaaS test:** sign in; at /admin/settings/integrations/meta-saas create the test workspace with a fresh email (the set-password link is shown once, because mail is failing); enter App ID 2604968763258530, Configuration ID 1138211818567426 and the ROTATED secret; in Meta Developers, set the redirect URI and the privacy, terms and data-deletion links and add testers; then connect from the test workspace.
- **Owner external actions:** SMTP password; rotated Meta secret; Moyasar; FX rate source; agency session for #881 and #878.
# CURRENT STATE — 2026-10-30 (morning) — #883 VERIFIED in Production; #880 VERIFIED; #884 in CI; modes PR next
- **#883** (META-APP-SWITCH-GUARD-001), deployed at `69d1d49c`: **VERIFIED.** Production rollback guard reports `safe: false, affected: 2`, and the rollback button is disabled. Read-only.
- **#880** (report delete audit): **VERIFIED.** A real `report.deleted` row with the actor, report fields and link metadata, and no token field.
- **#884** (isolated SaaS test workspace) is in CI; the lander will merge and deploy it.
- **Modes PR** (`feat/meta-saas-modes`: Live / SaaS Test / SaaS Primary, Primary locked behind evidence and the Owner's named approval) opens after #884 merges. Its full suite is running locally.
- **SaaS real test:** NO-GO until #884 is deployed and its isolation is verified live.
- **Still waiting on the agency session:** #881 export parity and #878 chips.
- **PROD-READINESS-001: VERIFIED** (run 40994202712). **Owner:** the subscription gateway is sandbox (set Moyasar and its credentials), and there is no FX rate source (set FX_RATE_DRIVER or record rates at /admin/settings/currency-rates).
- **MAIL-HEALTH-001: VERIFIED.** Production mail is **failing**: SMTP authentication for info@campaignshub.io is refused, and nothing has been sent (`last_sent_at` null). **Owner action:** correct the SMTP password in the Production mail settings (BLOCKED_EXTERNAL_CREDENTIALS). Until then every transactional email fails, so the SaaS test workspace shows its set-password link once to the creating admin (modes PR).
# CURRENT STATE — 2026-10-30 (day) — Meta switch guard; SaaS app = NEW independent app (Owner correction)
**Owner correction (binding):**
- The Meta SaaS app is a NEW app, independent of Live and Candidate. Its goal is Meta's official approval for public use.
- Replacing the current apps is a separate future phase (approval, migration plan, no interruption).
- Forbidden: changing Live or Candidate, moving connections, promote/rollback.
- Not VERIFIED until a real round trip from the new Meta app and Meta's approval.
**In flight:** `fix/meta-switch-guard` (META-APP-SWITCH-GUARD-001). Promote and rollback refuse to strand connections the current Live app issued. Full backend suite: 5742 passed.
**Next (Owner, 2026-10-30):** an isolated SaaS test workspace inside CampaignsHub. Before Meta's approval, the SaaS app is usable only in designated test workspaces, never in a customer workspace. Then the full journey: OAuth → discovery → binding → sync → campaigns → metrics → reports → reconnect/disconnect.
# CURRENT STATE — 2026-10-30 — META-SAAS-APP-001 at maximum readiness on #871; AUTH-LOGIN-UX-002 queued
**#871 (`feat/meta-saas-app`, `500345da`), rebased on main `bc422bf9`:**
- A readiness list on `/admin/settings/integrations/meta-saas` (ready / not_verified / needs_credentials / owner_action), computed from evidence the server holds.
- Routing new connections to the SaaS app needs the Owner's recorded Meta approval.
- Production defect fixed: the Live deletion callback answered 503 because it read config keys that do not exist.
- Routing stays Live. No credentials in chat; Live and Candidate are not used for testing.
- Details: `docs/META_SAAS_APP_REVIEW.md`, section 2026-10-30.
**#871 merged and deployed** at `5c79c079` (run 40973609502):
- Local backend: 5733 passed. CI fully green on `500345da`.
- Production: `/data-deletion/meta` answers 401 to a bad signature instead of 503. `/meta-saas` answers 503 because no secret is entered, as designed. The bundle carries the readiness list.
- Routing stays Live.
**#877/#879 (Twilio OTP, not merged):** the 13 backend failures plus 2 more in `PhoneConfirmationTest` were test defects, now fixed on #879 (`5c029c4a`, `f3b2dd04`):
- The tests did not carry the session cookie that the OTP's `ownerKey` binds to.
- One test re-verified an email inside the 60 s cooldown.
- A new test proves a code cannot be redeemed from another session.
- No auth logic changed. The contributor was told on #879.
- #877 stays unmerged until full CI; no production OTP or real SMS.
**Queue, in order:**
1. Done: #871 (see above).
2. Production proof for #881, #878 and #880 once the Owner signs in to the agency session (see below).
3. **AUTH-LOGIN-UX-002** (secondary; starts only after 1–2 are closed or blocked). It extends `LOGIN-CARD-001` and `LOGIN-OTP-001`, so it adds no duplicate rows. Scope:
   - premium login card, at most 440px wide, keeping the dark/green identity;
   - every sign-in method stacked vertically at full width;
   - the button reads «المتابعة برمز عبر البريد الإلكتروني»;
   - the verify screen uses «تحقق من بريدك الإلكتروني» / «رمز التحقق» / «تأكيد الرمز والمتابعة» / «إعادة إرسال الرمز» / «استخدام بريد إلكتروني آخر»;
   - remove the «حماية حسابك» card, keeping password recovery, «تذكرني» and sign-up;
   - responsive layout, RTL/LTR, light and dark themes, loading, error and expired-code states;
   - verify the backend Email OTP for real (send, verify, resend, expiry) and show no sign-in method that is not ready;
   - no change to auth logic and no break to Google OAuth;
   - then a11y, Playwright, CI, PR, deploy and a Production check.
4. The remaining non-VERIFIED requirements.
# CURRENT STATE — 2026-10-29 (late night) — #881, #878, #880 deployed; Production proof waits on an Owner sign-in; #871 CI rerun
**Deployed (serial lander, each health 200):**
- #881 at `100e45d1` (run 40924194281, bundle `index-Bj_dCVkO.js`). Live-report files are built from the page's builder.
- #878 at `6d900f23` (run 40924269959, bundle `index-DoWgiNqs.js`). The served bundle contains `landing-comparison-evidence`.
- #880 at `bc422bf9` (run 40935643681). Report deletions write `report.deleted`.
**Production proof: BLOCKED_OPERATIONAL_EVIDENCE.** The agency session has expired in both Chrome and the in-app browser (`/api/v1/auth/me` → 401). Claude does not sign in for the Owner. Once the Owner signs in to agency@campaignshub.io in Chrome:
1. Export `a2065cf6` as CSV, XLSX and PDF (`POST …/reports/a2065cf6…/export`; refresh `/sanctum/csrf-cookie` first) and compare each with the live page: period, currency, KPIs, Results.
2. Open `/agency/campaigns` and check the chips' evidence panel.
3. Confirm a `report.deleted` audit row only when a deletion really happens. No test deletion runs on NASEL data.
None of #881, #878 or #880 is VERIFIED until those checks are done.
**META-SAAS-APP-001 / #871** (`feat/meta-saas-app` at `8b2ab861`, not merged):
- backend, frontend, image, chromium and webkit passed.
- firefox first failed one unrelated spec: `launch.spec.ts:13`, where a rail click stayed on `/app/dashboard`. The diff is backend and docs only. The rerun passed (run 40923447073), so CI is fully green on `8b2ab861`.
- Status: code IMPLEMENTED_NOT_VERIFIED; real round trip BLOCKED_EXTERNAL_CREDENTIALS; Business Verification and App Review BLOCKED_OPERATIONAL_EVIDENCE. See `docs/META_SAAS_APP_REVIEW.md`.
# CURRENT STATE — 2026-10-29 (night) — #876 deployed; live-file defect found in Production; queue #878 → #881 → #880
**Deployed:** #876 at `f9737930` (run 40898730692, health 200, bundle `index-Bj_dCVkO.js`). Files follow the link's Results contract. The first WebKit attempt hit the known «WebKit encountered an internal error» crash (999 passed); the rerun passed.
**Production check of #876: FAILED → #881.**
- Session: agency@campaignshub.io, signed in by the Owner in Chrome.
- The NASEL live report `a2065cf6` exported to an empty CSV: « → » period, no KPI rows, platform header with revenue / conversions / ROAS / CPA.
- Cause: live reports store no `data` snapshot, and every file path read that snapshot.
- #881 (`fix/live-report-files`) renders files from the page's builder, in memory. It also carries a fix for a flaky `SharedLinkDownloadTest` substring assertion («42» matched the file's timestamp).
**NASEL links, read from the agency session:**
- One report, `a2065cf6`, with link `5392753f`: active, downloads off.
- Reports behind Dk7… and brSe9… are absent from the list.
- Deletion was unaudited, so cause and actor are unknown.
- #880 (`fix/report-delete-audit`) audits deletions from now on.
**Queue (one lander at a time):**
- **#878** campaigns opportunity / higher-cost chips: comparable groups, data floor, explanatory evidence. One WebKit failure (`cross-product-consistency` › «/agency/settings never rendered») is unrelated to the diff; the job was rerun.
- **#881**, then **#880**.
**#877 Twilio OTP: NOT merged; no production OTP; no SMS sent.**
- #879 (into #877's branch) fixes the first-send cooldown and the six-box OTP E2E. Its E2E now pass on all three browsers; backend failures went from 109 to 13.
- The 13 left are #877's own: the session-bound `ownerKey` (12) and intake requiring `email_verification_id` (1). Both are written up in #879 for the contributor.
- Credentials: Twilio vars are not wired into the deploy workflows; Saudi sender ID registration and Geo Permissions are operational. A Saudi handset test needs Owner approval.
**Snapchat 477 rows:** dry run only (run 40867774062). No `--apply` or `--revert` without explicit Owner approval.
**After the queue lands:**
1. Re-export the NASEL CSV and compare with its page.
2. Open `/agency/campaigns` (or `/app/campaigns`) and check the explanatory chips.
3. Then the next non-VERIFIED requirement.
# CURRENT STATE — 2026-10-29 (late) — Results contract deployed; exports on fix/nasel-exports-contract
**Deployed:** #875 at `9515c939`:
- section switches
- KPI Results cards
- the Results contract: «none» or undefined = Results disabled everywhere, never clicks; a chosen generic conversion is named «تحويلات المنصة»
- Results label and clicks option
- landing coverage note
- revenue auto-hide
- delete dialog with bulk delete
**Production proof: BLOCKED_OPERATIONAL_EVIDENCE.** The public endpoint answers 404 «invalid, expired or revoked» for Dk7… and brSe9…. That says the links are not publicly active; it is NOT proof of deletion. The only browser session available is advertiser@campaignshub.io, which has no access to the NASEL project, so its empty report list proves nothing about NASEL. No replacement links are created without the Owner's authorisation. Next: an agency session, then read the links' state and ownership from it.
**Branch fix/nasel-exports-contract:** files follow the link's Results contract (matrix NASEL-EXPORTS-RESULTS-CONTRACT-001).
**Snapchat cross-project impact report (read-only)**, dry run 40867774062 on 2026-10-29:
- 477 rows: 192 daily, 112 entity, 96 creative-daily, 53 creatives, 24 runs
- dates 2026-10-19 → 26; non-zero only on 10-25 (97.31) and 10-26 (149.07)
- both campaigns already filed in NASEL; the source project reads 0 of these rows
- rollback via `--revert`
- AWAITING OWNER APPROVAL. Do not apply.
# CURRENT STATE — 2026-10-29 (evening) — NASEL report controls
**Deployed:** #874 at `7aaf4535`: content and tables Results come from the resolver, plus landing evidence and docs.
**Branch fix/nasel-report-controls, the Owner's 10 points** (see owner defects «a new link ignored its own settings»):
- section switches
- KPI Results cards
- explicit Results «none» = Results disabled, never clicks (Owner correction)
- Platforms cards = the defined result, or nothing
- Results label and clicks option
- landing coverage note, campaign landing column, revenue auto-hide
- delete dialog with bulk delete
**Test link:** /r/Dk7ibxCC1O90rADKDAypSM (report 9c7ed2b5, share 3c872f48):
- monthly rolling, all five NASEL accounts
- KPIs: spend, impressions, clicks, CTR, CPC, native leads
- off: funnel, detailed tables, account breakdown
- revenue hidden, download off
**Owner link:** /r/brSe9FErgwKjnx5RnmSf1i (P5SAK-UPPYG). Expected Platforms cards: TikTok 5,525, Meta 400, Snapchat 363.
**Next:**
- Exports (PDF / XLSX / CSV) under the same section and Results rules.
- Phase 2 link UX program (Owner message 2026-10-29): presets, live preview, steps, campaign filtering, sharing, edit-in-place UI, slug, OG image, analytics, trash, client viewer.
# CURRENT STATE — 2026-10-29 — NASEL Live client reports (supersedes the checkpoints below where they disagree)
**Deployed:**
- #872 `89e6ccd0`: in-place KPI, label and campaign-table edit of an existing link.
- #873 `b2e5f6ec`: platforms summary reads native leads from the one resolver, plus the landing-page funnel over landing campaigns only.
- Both deploys reported health 200.
**Production configuration (audited):**
- NASEL project a8dcd0a4: lead_events and result_events are meta, tiktok, snapchat lead_form → form_leads and landing_page → purchases, plus x landing_page → purchases. campaign_paths are LeadForm and LandingPage.
- The three links carry the same events and the KPIs spend, impressions, clicks, native_leads: 17vj… share 7db3351e (audit e678d48d), 8uv6… share a8009682 (24252f3e), i2PMJ… share 6a80831d (9007afa7).
**Production figures, 2026-10-29 11:00:**
- Native leads: Meta 39, TikTok 13, Snapchat 48 = 100.
- Landing completions (platform-attributed Purchase): 2. Total 102.
- Landing funnel: visits 43, form starts 127, rate 1.6%, cost per completion 149.19 USD.
- These match the provider probes and the Riwaq Leads Tracker sheet.
**Follow-up PR (branch fix/nasel-landing-evidence):**
- Snapchat START_CHECKOUT is counted as a form start (container evidence).
- A confirmed-website-leads card reads «غير مربوط» and names its source.
- Content tiles and the Tables view take Results from the resolver (`verified_result`, `results.by_platform`) and never from generic conversions.
- Matrix, owner defects and docs/NASEL_RIWAQ_TRACKING_HANDOFF.md are updated.
**Blocked:**
- nasel.co / GTM-TL4KFDMG changes (server lead_id, idempotency, single Meta event id, GA4 single init): BLOCKED_EXTERNAL_CREDENTIALS.
- Contact events: BLOCKED_OPERATIONAL_EVIDENCE.
- Snapchat 10-25/26 cross-project rows: awaiting Owner approval. Do not apply.
**Next:**
- Land the follow-up PR, then re-read Content and Tables on /r/17vj… in the browser.
- Meta #871 restack.
- A confirmed-lead intake (lead_id, time, UTM only, no PII) on the Forms hub, when the site can send one.
# CURRENT STATE — 2026-10-28 — NASEL Live client report (supersedes the checkpoints below where they disagree)
**Release queue (one lander, `ch-scripts/land.sh`):** #867 `a15fdd6f` deployed (run 40742467737, health 200). #868 merged; #869 → #870 follow; Meta SaaS app #871 waits behind them (backup of its superseded-sync guard: `backup/2026-10-28/meta-saas-superseded-sync`, `564a6de1`).
**#870 carries the Owner's 2026-10-28 NASEL defects:** report objective = KPI template only, objective filtering a separate switch that starts off (NASEL-OBJECTIVE-TEMPLATE-001); chosen KPI order kept and «غير متاح» instead of a dropped card, spend shown when chosen (NASEL-KPI-ORDER-001); client-safe campaign table over every scoped campaign including those awaiting metrics, with reported / zero / no_data / disconnected (NASEL-CAMPAIGN-BREAKDOWN-001); TikTok fractional clip length stored as whole seconds (TIKTOK-CLIP-DURATION-001); Meta instant-form leads synced as `form_leads` (META-FORM-LEADS-001).
**Later 2026-10-28 (Owner «NASEL lead ingestion»), also on #870:** the existing client link /r/8uv6Tuk6Zlu0IgUG9RGW0j read NO data because `ReportPeriod::monthly` anchored on the link's year-ahead ceiling (period 2027-10-01 → 2026-10-28) — REPORT-PERIOD-ANCHOR-001; TikTok `onsite_form` and Snapchat `native_leads` → `form_leads` (NATIVE-FORM-LEADS-001; TikTok's v1.3 metric list read in the browser — `form` is the WEBSITE form); Results and their cost from one event, the platform table no longer reads generic conversions (RESULT-COST-CONSISTENCY-001); strict result_events validation, `native_form` alias, per-platform panel seeding, and `PUT …/shares/{share}/result-events` to correct the existing link in place (RESULT-EVENTS-LINK-EDIT-001). The Snapchat cross-project reassignment is NOT authorised: evidence-only dry runs (SCOPE-REASSIGN-INTEGRITY-001), no --apply.
**NASEL Production facts (read-only diagnostics, 2026-10-28; project a8dcd0a4):** five accounts bound and connected — Snapchat «Nasel» (bff03e24, 44 campaigns), TikTok «Nasl Real Estate» (48350582, 12), Meta «Nasl Real Estate» (b1272e2c, 2), ChatGPT Ads «نصل العقارية» (e7144dcf, 1), Google Ads «شركة نصل العقارية» (ee6e2df8, 0). Live builder options: 59 campaigns — other 25, leads 25, traffic 6, sales 2, conversions 1.
- **TikTok:** every structure run since 18:56 failed `invalid input syntax for type integer: "9.734"` (clip length) → fixed in #870; proof = a successful structure run after deploy.
- **Google Ads:** not a manager account (discovery never records one), listed by `listAccessibleCustomers`, GAQL `FROM campaign WHERE status != 'REMOVED'` answers successfully with zero rows. The probe's «calls made: 0» is a logging gap (Google's `searchStream` bypasses the call log), not a missing call. The account holds no live or paused campaign → provider-side.
- **Meta:** the lead-form campaign's rows carry `onsite_conversion.lead_grouped` (probe run 40759177466); the connector dropped it → `form_leads` in #870. Synced days start 2026-10-26.
- **Snapchat:** the provider reports both active campaigns from 2026-10-25; NASEL holds 2026-10-27/28 only (196.42 USD). The missing 192 `daily_metrics` rows (plus 112 entity, 96 creative, 53 creatives, 24 runs) are stored under project 2afc450d, where this account is DESELECTED. A re-sync cannot move them (the upsert never updates `project_id`). `production-scope-cleanup` reassign dry run (run 40762221270) plans exactly those 477 rows → NASEL; **applying it awaits the Owner's explicit approval** (it changes another project's stored history).
- **TikTok native form leads:** no native-form metric is fetched; the exact TikTok metric name has not been verified from TikTok's own reference → BLOCKED_OPERATIONAL_EVIDENCE (no field is guessed).
# CURRENT STATE — 2026-10-25 (supersedes every checkpoint below where they disagree)
**Production:** the env-contract blocker is RESOLVED. `Production Ads Env Repair` (#832, run 39975925093; Owner-authorised, add-only, no inputs) added the four key names; `eb9465fb` deployed (run 39975796320) and every release since goes through. Everything merged after #828 — #793, #829, #830, #831, #832, #835 — is on Production. **Still Owner-only:** the three `GOOGLE_ADS_*` VALUES (blank by design → Google Ads = Awaiting Credentials), SMTP password, payment-gateway keys, live conversion-platform credentials, X Ads approval, an authenticated Production session in an authorised test workspace (all Forms Hub / saved-views / launch Production acceptance), Owner authorisation before any real campaign launch or spend.
**Public site (Owner 2026-10-23):** `/welcome` is retired — permanent 301 to `/` at the edge, no query string (`infrastructure/nginx/frontend.conf`, `absolute_redirect off` after the first release answered `http://host:5173/`). **Production 2026-10-23, #836 `69698c3b` (deploy run 40007529011):** `/welcome`, `/welcome/`, and both with `?utm_source=chatgpt.com…` answer `301` with `Location: /` — no query string — and following it lands on `https://campaignshub.io/` (200). The legal name «شركة حنكة الترويج للخدمات التسويقية شخص واحد» appears ONLY in the homepage footer; `/business-disclosure` names no one. Verified on Production for #835 (`681030c4`): footer present on `/` with and without UTM, Arabic and English, 375px without overflow; absent from /business-disclosure, /privacy, /terms, /services.
**Census (the repo's own definition, `MatrixCensusTest`, 2026-10-23, before the delivery-11 batch):** 939 requirement rows — VERIFIED 605, IMPLEMENTED_NOT_VERIFIED 140, BLOCKED_EXTERNAL_CREDENTIALS 82, BLOCKED_OPERATIONAL_EVIDENCE 62, PARTIAL 41, IN_PROGRESS 7, NOT_STARTED 2. Older numbers in this file (833 / 866 / 902 / 911 / 965 …) were counted by other rules and are history, not state. BLOCKED_EXTERNAL_CREDENTIALS (an Owner or provider must give something) and BLOCKED_OPERATIONAL_EVIDENCE (needs a Production session or real data) are different and are never merged.
**Delivered 2026-10-24/25 (batch 14) — merged and deployed, in order:** #842 `6141ea0e` (isolation probes: CP-ISOLATION-001, PROJECTS-RBAC-CLOSURE-001), #845 `2d0e75e8` (DELIVERY-SETTINGS-001), #843 `a9611bd4` (UPLOAD-SCREENSHOT-001), #844 `9c6a02fc` (CLIENT-REPORTS-UNIFIED-001), #846 `57251387` (BRANDING-TARGET-PICKER-001), #847 `c7ffd228` (DELIVERY-LINK-001), #852 `e187e575` (the homepage footer legal-name line removed at the Owner's request). **Live evidence:** the upload edge limit — an unauthenticated 3 MB POST answers 401, not 413 (authenticated attach: BLOCKED_OPERATIONAL_EVIDENCE); #852 — campaignshub.io (Arabic, English, 375px) no longer shows the line, contact details and email/phone links intact, no sideways scroll, and `/business-disclosure`, `/privacy`, `/terms`, `/security`, `/login` carry no legal-name text. **Merged and deployed after those:** #850 `afccd355` (LOGO-UPLOAD-001: logo as a file for agency/client/project, inheritance report → project → client → agency), #853 `23b56e72` (AGENT-CHAT-PRIVACY-001, P0: agent conversations private to their author, search/filters/delete/clear, enforced retention), #848 `0ccd7c25` (DELIVERY-NOTES-001), #851 `a1aa390b` (DELIVERY-REMINDERS-001), #849 `79a89c36` (this record). **Production main = `79a89c36`; the Deploy Production run for it succeeded and the API health check answers 200 (checked 2026-10-25).** No PR is open. **In flight on branches, none merged:** `batch/agent-chat-retention` (AGENT-CHAT-RETENTION-001), `batch/integration-lifecycle` (INTEGRATION-LIFECYCLE-001 and STORE-LIFECYCLE-001), `batch/commerce-insights` (COMMERCE-INSIGHTS-001). Every row above stays IMPLEMENTED_NOT_VERIFIED where its proof needs a signed-in Production session. **Next, by operational impact:** Store/GA4 attribution reconciliation reading, delivery e-mail recipients/send time (needs SMTP and sending authorisation), agency delivery dashboard, AI rewrite of notes (needs the AI key), a report-specific logo upload control.
**Security isolation closure 2026-10-24 (`batch/client-isolation`):** automated proof added, no code defect found: `ClientPortalWriteIsolationTest` (every `/client` write with the other client's ids → 404, Beta unchanged, own-record controls, route-coverage guard), `ProjectIsolationProbeTest` (member confined to one project: 228×403 + 3×404 on another client's project, control on their own), `ProjectIntegrationIsolationTest` (cross-project detach/sync 404, other client's account refused singly and in a batch with nothing partial). 79 related tests pass. **Not closed:** a real two-membership Production session for defects 91/100/103 and CP-ISOLATION-001 stays BLOCKED_OPERATIONAL_EVIDENCE until authorised access exists; no real client data was touched.
**Delivered 2026-10-24 (batch 12):** #840 `2d1e4ccc` is merged and deployed (run 40063203651; bundle `index-B3iWmnfM.js` carries the clean-account-list launch page markers; health 200). Absence-is-not-evidence readiness (`no_data` / `not_reported`), spend-limit warnings, stage-advance alert, results links, CP-REQ related record, `OWNER_ACCEPTANCE_CHECKLIST.md`. The Owner's acceptance of the launch pages is the signed-in look in that checklist (BLOCKED_OPERATIONAL_EVIDENCE). **Next after it, by impact:** the P0 security acceptance rows (91/100/103) need two memberships in one tenant; `MONEY-RECON-RUNGS-001` now has the portfolio rung automated; then `EMAIL-TRANSACTIONAL-SET-001` (welcome / role-change messages; delivery waits for SMTP), `CP-REQ-ONE-001` attachments, `ANALYTICS-FILTER-TRUTH-001`.
**Delivered 2026-10-24 (later):** #839 `8c75e6fd` (StatCard wraps a wide movement pill; PORTAL-DELTA-WIDTH-001 — every PR's Firefox/WebKit gates had gone red on `/portal` at 375px after a UTC midnight shifted the seeded comparison window to «+2,681%») and #838 `02ff8472` (Arabic sign-in wording, text only) are merged; deploy run 40058684499 succeeded. **Production check of #838 (browser, `/login`):** the five new strings are present and the three old ones absent; at 375px the code button and the Google button are single lines of 44px with no sideways scroll; at a ~1024px viewport (split layout, a 400px card) the Google label «الدخول عبر Google» wraps to two lines — the same width pressure the old wording had, and not fixable without a layout change the Owner ruled out; wide desktops and phones are clean. **Merge queue, checked for real:** `.github/workflows/merge-queue.yml` runs every 15 minutes and after each CI and succeeds, but `docs/MERGE_QUEUE.md` lists no waiting PR, so it merges nothing — landing is done by the local scripts in `ch-scripts` until a PR number is put in that file on purpose. **New:** `docs/OWNER_ACCEPTANCE_CHECKLIST.md` (the 102 register rows only a signed-in look can close, plus one needing authorisation). **Exact next requirement IDs:** `LAUNCH-ACCEPTANCE-001` Production walk (needs a signed-in session), then the P0 security acceptance rows 91/100/103 (two-membership session), then `INTEG-CLOSE-*` and `FORMS-DISPATCH-001` once credentials exist.
**Delivered 2026-10-24:** batch 11 (#837, `23004bbb`) is merged and deployed — bundle `index-DjNz4wuy.js` carries the launch markers and the launch routes answer 401 (gated) with a 404 control; the authenticated look at the launch pages is still BLOCKED_OPERATIONAL_EVIDENCE. #838 (login wording) is waiting on its own CI after a branch update; #836 `/welcome` 301 is verified (see above). **Was in flight (`batch/delivery-11`, one PR):** Smart Launch (readiness per account, per-account strategy, budget split, spend approval with one-publisher claim, chat drafts the one LaunchPlan, faked-platform acceptance journey), Tracking Health alerts, project deletion closing forms, the carried-over Production-verified rows from the stale ledger PRs #807/#808/#816, two Matrix corrections (ATTRIB-PRESETS-001, CONTENT-BROWSER-PARITY-001), and the webkit race fix in `lead-pipeline-drawn.spec.ts`.
**Open PRs:** #833 (superseded — closed, its evidence is in this batch), #807 #808 #809 #813 #814 #816 (stale ledger branches: the valid rows were carried over; the rest only reformatted rows now normalised on main — closed as superseded).
**Next, by impact on real operation:** (1) real campaign launch — the per-account permission/limit data in the launcher, `SpendLimit` check at publish (warn), staged allocation and reallocation with rollback, Authorised Automation needs an authorisation model (Owner decision); (2) Smart Sales Journey advance proposals as a job and the link from launch results to forms/leads/attribution/weekly reports; (3) tracking and integrations closure (`INTEG-CLOSE-*`, `FORMS-DISPATCH-001`, `TRACKING-HEALTH-001`); (4) reports parity and email rows; (5) client management (`CP-*`). Never re-do VERIFIED rows; a demo or a green test is never Production proof.
# START HERE — 2026-10-21 — #789 and #790 deployed; a scripted serial queue is merging the rest; two Owner P0s open (advertiser portal, real launch)
**CHECKPOINT 2026-10-23 (late) — batch 9: the census fixed for good, saved views, and the Forms & Conversion Hub (`batch/forms-9`, stacked on `batch/census-8`).** Read this first if you resume.
- **Delivered on main:** #825 (`5c214c99`), #826 (`430f1bef`), #827 (docs), #828 (`8b665cf2`; platform logos measured on the live Resano link — zero bare names on every tab, no overflow; the PDF export is the one open acceptance).
- **Census (real, from the Status column only):** 911 requirement ids; 575 VERIFIED, 143 IMPLEMENTED_NOT_VERIFIED, 41 PARTIAL, 7 IN_PROGRESS, 2 NOT_STARTED, 81 BLOCKED_EXTERNAL_CREDENTIALS, 62 BLOCKED_OPERATIONAL_EVIDENCE (336 not VERIFIED). The earlier «965 / 632» was a counting error (every bold status word on a line was counted, so a row whose notes quote another status counted twice). `MatrixCensusTest` now defines the census once: unique ids, a bare status cell, counts from the status column. 23 duplicated ids were folded into their first row («Also recorded under …»), 38 status cells had their evidence moved to the notes.
- **Forms & Conversion Hub (all IMPLEMENTED_NOT_VERIFIED or PARTIAL; none walked on Production yet):** FORMS-HUB-001 (versioned forms, public `/f/:slug`, a submission becomes exactly one lead in the Leads Centre), FORMS-BUILDER-UI-001, FORMS-FUNNEL-EVENTS-001, FORMS-DISPATCH-001 (GA4, Meta, server GTM, web GTM, Snapchat — test mode first, live is confirmed and audited, the second optional measurement consent gates every report), FORMS-DASHBOARDS-001, TRACKING-HEALTH-001, FORMS-ASSIGNMENT-001, FORMS-REFERRALS-001, FORMS-PDPL-001. Backend `LeadForms*`, `TrackingHealthTest`, `LeadFormRetentionTest`, `LeadFormReferralTest`; frontend `src/features/forms`.
- **DEPLOY BLOCKER (read first):** Production is stuck at `8b665cf2` (#828). The deploys for #793 (`94a66d4d`) and #829 (`e5732c38`) failed at the env-contract step: the VPS env file lacks `AD_PLATFORM_REDIRECT_BASE`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_DEVELOPER_TOKEN`. Owner adds them to `deploy/backend.production.env` on the VPS (`AD_PLATFORM_REDIRECT_BASE=https://api.campaignshub.io`, the other three blank until Google Ads credentials exist) and re-runs the failed deploy. Matrix row DEPLOY-ENV-CONTRACT-001. Keep merging; every later deploy fails the same way until this is done.
- **Blockers, exact:** live conversion delivery (each platform's credentials + Owner authorisation to send customer identifiers); TikTok / LinkedIn / Google Ads / X adapters (official references not retrievable from their own sites in this session; Google Ads also needs a developer token and OAuth grant).
- **Next executable:** Production walk with a synthetic test form in an authorised workspace; raising Tracking Health findings as rows in the alert ledger; workspace deletion (LEGAL-002) reaching form data; then back to the 336 not-VERIFIED rows by user-visible priority.
- **PHPUnit memory (measured, 2026-10-23) — what is and is not known:** one process, growing with the suite: 394 tests ≈ 115 MB, 996 ≈ 223 MB, 2,032 ≈ 303 MB; the full suite (≈ 5,500 tests, ≈ 660 classes) crossed the old 512 MB ceiling on CI. Two probes say WHERE it grows. (1) A per-test probe over one class (`LeadFormsTest`, 20 tests) shows memory alternating ±2 MB around a flat line — no per-test leak. (2) A per-class probe over 59 classes (585 tests) shows ≈ 1–2 MB added at EACH class boundary (62 MB total), nearly independent of what the class does, while PHP's declared-class count climbs. That is the signature of code loaded and static state built once per class (compiled test files — several are 1,000+ lines of fixtures and prose — plus application classes first touched by that class), NOT of objects retained per test; `gc_collect_cycles()` in `tearDown` changed nothing (113 MB vs 115 MB at 394 tests). So 1 GB is a sound ceiling for a suite this size, not a mask over a per-test leak. What is still unproven: how much of the per-class step is the test file's own opcodes versus static caches in the application (a boot-time static that is never reset would look the same). A bounded follow-up: record `memory_get_usage()` immediately before and after a class's FIRST test versus its second class-mate to separate the two, and split the largest test files. The limit change does not depend on it.
- **Gotchas learned:** a full backend run in one process exhausts 512 MB locally (CI passes; run guards with `-d memory_limit=-1`); never edit code during a full-suite run (RefreshDatabase schema is fixed at start); `Http::fake` called twice only appends (first match wins) — swap the factory; `withHeaders` is sticky on a test client; a Matrix cell containing `|` splits the row — escape it as `\|`.
**CHECKPOINT 2026-10-23 (delivery batches, Owner directive «complete all requirements autonomously»):** the open visible PRs were replayed into **integration batches** (one CI cycle each; branches `batch/*` are the sources of truth until merged, the old per-feature branches are kept and their PRs closed with a pointer). **Delivered and deployed:** #798 `5183d7b3` (TikTok covers — the Resano live link serves 43 TikTok ads with covers, 19 unavailable), #823 `ff0f47c1` (batch 1: email decision reports, dashboards, budget drill-down, saved report columns; mail:diagnose confirms «chart images : gd available» at Production RUNTIME; SMTP still fails authentication — Owner), #824 `839d8473` (batch 2: independent `/app|/agency/ad-groups` and `/ads` pages, campaigns table with presets/column chooser/saved views, bulk pause/resume, launch plans, operations bar, widget registry — served bundle carries `entity-workspace`, `campaign-row-name`, routes answer 200). **In CI / queued, serial, landed by `ch-scripts/deliver10.sh` and `deliver11.sh` (explicit drop commits; logs `deliver10.out`, `deliver11.out`):** #825 batch 3 (short links resume/QR/smart links/bio page, member visibility, share columns and account names, attribution presets), #826 (client portal movement pills, CP-PARITY-001), #827 (ledger corrections with dated Production evidence), #828 (platform logos on the report surfaces the real client link still printed bare; REPORT-LAYOUT-CONSISTENCY-001 VERIFIED on Production). **Owner-only blockers:** SMTP credentials (535); X Ads app authorisation (`UNAUTHORIZED_ACCESS`); one Salla sync run for store 793298857 (bound to Project 1, never synced); provider write scopes (Meta ads_management, TikTok, Snapchat, Google, LinkedIn); payment gateways; an authenticated Production session for the ~100 acceptance rows (reports 24, agents 20, portal 9). **Known recurring CI fault:** webkit engine error on rail walks (~1 in 300 navigations; GATE-WK-ENGINE-FAULT-001 — rerun the failed job only, no workaround). **Next executable batches:** re-measure the report logos on Production after #828; the remaining PARTIAL/IMPLEMENTED rows that a public surface can prove; saved views on the ad-groups/ads pages; anything new the Owner reports.
**Merged and deployed:** #789 tracking events (`ed49d791`), #790 navigation taxonomy (`efbbddec`, its gate failed on all three browsers because «إطلاق الحملات» leaves the builder dialog open and the rail walk clicked through the overlay; the walk now closes it with Escape, and the agency rail's team leaf is «الفريق»).
**Queue, in order, driven by `/Users/mohammedalharbimacbook/Developer/ch-scripts` (serial.sh → chain2.sh → restack-open.sh / after-opened.sh; every step reads GitHub's own state and prints MERGED only when gh says so):** #794 pause/resume shared links → #791 anomaly table → #792 task source links → #793 Google login hardening (another engineer's PR; merged in order, not edited) → #795 matrix integrity → `feat/advertiser-home` (ADV-HOME-001, Owner defect 108) → `feat/ops-hub` (OPS-HUB-001) → `feat/delivery-tasks` (DELIVERY-TASK-001) → `feat/evidence-chain-c1` → `feat/evidence-chain2` (widgets C2) → `feat/advertiser-campaign-tables` (ADV-CAMPAIGN-TABLES-001, this branch; open its PR by hand with `ch-scripts/body-tables.md` after the full Vitest run is green). A DIRTY step stops the script; resolve with `python3 ch-scripts/resolve_docs.py` in that worktree (doc-only conflicts), push, re-run. Each later branch is rebased onto main dropping its base commits (the drop hashes are in the script invocations: adv-home ed49d791, ops-hub caca93e0, delivery 1f5803a1, C1 ed49d791, C2 c7c61557, tables 379cb65e).
**Owner P0 — advertiser portal (defect 108):** the `/app` dashboard is the shared analysis page; agency-side work never reached it. Shipped on `feat/advertiser-home`: projects strip, data-sources strip (ads / store / GA4 states), portfolio home with no project chosen, portal-aware wording; e2e as the advertiser login 29/29. Tables (`feat/advertiser-campaign-tables`): /ad-groups and /ads with filters, column chooser, platform marks, per-row «إدارة» → the campaign's provider control panel. Still NOT what closes the defect: Production acceptance as an advertiser session on campaignshub.io after deploy (before/after screenshots, deployed SHA, role, project). Campaigns table (CAMPAIGNS-TABLE-001 on the same branch) has presets, a column chooser and saved views; `feat/campaigns-bulk-actions` (stacked on it, CAMPAIGNS-TABLE-002) adds row selection and a confirmed bulk pause/resume that reads each campaign's provider-write options first and reports only what the platform confirmed. Still remaining from the directive: Overview (daily monitoring), Projects table-first workspace.
**Owner P0 — real campaign launch (2026-10-21, rejected; LAUNCH-001 built on `feat/launch-plans`, stacked on the tables branch):** «إطلاق الحملات» used to open `CampaignFormModal`, an internal draft. Now `/launch` in both portals runs a plan — accounts (with each account's real write state) → objective per platform and budgets → ad group → ad → tracking → review → confirmation dialog → per-account provider results (ids, statuses, errors) with idempotent retry — through `LaunchPlanService` over the existing `CampaignWriteService::create/perform` (nothing talks to a provider directly). Created paused by default; running needs `campaigns.launch`; a step with a provider id is never sent again. `LaunchPlanTest` (6, Http::fake), `launchPage.test.tsx` (3), e2e `launch.spec.ts` (2). Still IMPLEMENTED_NOT_VERIFIED: no provider has a real publish round-trip (Meta token lacks ads_management; TikTok scopes unknown) — the first real publish needs an Owner-authorised account and explicit approval. Not in the launcher yet: creative upload, pixels/conversion events, schedule, Snapchat/TikTok placements.
**Test isolation:** every checkout's phpunit.xml names `mediabuying_test`; parallel suites corrupt each other (the AgentClientRulesTest QueryException). Run backend suites with `ch-scripts/ptest.sh <worktree> [args]` (own DB per worktree; an exported DB_DATABASE is ignored by phpunit.xml). Full Vitest in one worktree while Playwright runs in another is fine; two Playwright runs share 8100/5273/5373 and are not.
**Matrix integrity (#795):** five matrix rows and five defect rows had been split by a bare `|`; repaired with text kept; `MatrixTableIntegrityTest` now fails CI on a column-count or status-placement drift. Append rows with exactly nine cells and escape any `|` inside a cell as `\|`.
**Owner-only, unchanged:** SMTP password; SUBSCRIPTION_PROVIDER + Moyasar/Tap keys; X Ads API approval; SALLA_REVIEW_PASSWORD and the store→project binding; FX driver; real iOS evidence; an advertiser session on Production for defect 108; ads_management-level write scopes per provider for the launcher.
---
# START HERE — 2026-10-21 (evening) — three Production sync defects fixed on `feat/provider-sync-fixes`; queue and two Owner P0 batches in flight
**Owner defects 111–113 (X INVALID_TIME_WINDOW, TikTok posters, Salla `expanded`):** fixed with tests on `feat/provider-sync-fixes` (X-STATS-WINDOW-001, SALLA-ORDERS-EXPANDED-001, TIKTOK-MEDIA-001/-002). Proof after deploy: dispatch `production-diagnostics.yml` for provider x / tiktok / salla on the Owner's tenant ("Project 1") and read the sync logs; X also needs the X Ads API app. Cover caching needs a real queue worker in Production (the import hook is a no-op on a sync queue by design).
**Queue state:** #791 WebKit overflow on /agency/analytics was a grid without `grid-cols-1 … [&>*]:min-w-0` around the anomaly table (reproduced in Playwright WebKit locally; main is clean) — fix pushed; #792 WebKit rerun; #796 Firefox rerun (flaky short-links click); #797 merged with main. Scripts: `serial.sh` / `after-opened.sh` in ch-scripts.
# START HERE — 2026-10-20 — #770–#774 merged and deployed; #775 and #776 open; focus is Smart Code, X Ads, payments
**REPORT-CLIENT-ACCOUNT-NAMES-OFF-001 slice 5 (feat/client-account-names, 2026-10-22):** a detailed client link no longer publishes technical ad-account names («Joodtelecom0227» seen on the Resano link) — neutral «حساب {المنصة} N» unless the Owner switches `account_names` on in the edit dialog. Chained after share-edit-columns.
**REPORT-TABLES-OWNER-COLUMNS-001 slice 4 (feat/share-edit-columns, 2026-10-22):** a published link's columns are editable after creation (API + dialog); remaining: Saved-report configuration and builder Preview parity. Based on main; chained after member-visibility.
**MEMBER-VISIBILITY-001 batch 1 built (feat/member-visibility, 2026-10-22):** per-membership `denied` list, `money.view` capability, server-side money stripping on every project-scoped answer + export refusal, team-page toggle; backend 27/27, frontend projects 86/86. The same row ID exists as NOT_STARTED on feat/short-link-resume — keep THIS row. Batch 2: member-facing note, PII through the same toggle, effective-access preview.
**BIO-PAGE-001 built (feat/bio-page, stacked on feat/smart-links, 2026-10-22):** a bio page is a `bio`-kind short link on the same `/l/` hop (no edge change), buttons = the library's own links; backend 46/46, editor tests 3/3, preview verified. The same row ID exists as NOT_STARTED on feat/short-link-resume — keep THIS row. Next: ATTRIB-PRESETS-001 (after C1), MEMBER-VISIBILITY-001.
**SMART-LINK-001 built (feat/smart-links, 2026-10-22):** chosen slug, expiry, UTM — each optional, off by default, behind a closed disclosure; backend 44/44, frontend 23/23. Based on main; open its PR after the chain. The same row ID also exists on feat/short-link-resume as NOT_STARTED — keep THIS row when the two meet. BIO-PAGE-001 next, then ATTRIB-PRESETS-001 (after C1), MEMBER-VISIBILITY-001.
**Legal business disclosure (Owner 2026-10-21, corrected 2026-10-23):** `/business-disclosure` now describes the advertising-client relationship generically and names no one; the company's legal name «شركة حنكة الترويج للخدمات التسويقية شخص واحد» appears only in the homepage footer (`FooterLegalName`, #831). `/welcome` is retired: permanent 301 to `/` at the edge (`infrastructure/nginx/frontend.conf`, no query string) plus a router redirect. Real client data, reports and accounts are untouched.
**Short-link QR (feat/short-link-qr, SHORT-LINK-QR-001):** a QR code per link, drawn in the browser (`qrcode-generator`, zero dependencies), SVG/PNG download; based on main, independent of the resume branch. Open its PR after the queue; Production acceptance = scan a real code with a phone and see the click.
**Owner correction 2026-10-21 (late): nothing is dropped.** Custom slugs and expiry are required (the later tracking directive wins over SHORT-LINKS-001's exclusion) — SMART-LINK-001; link-in-bio — BIO-PAGE-001; Thunder-style presets — ATTRIB-PRESETS-001 (after C1); per-member show/hide — MEMBER-VISIBILITY-001. All NOT_STARTED, to be built after the current queue drains; the queue itself (#793 → #795 → #798 → adv-home → ops-hub → delivery → C1 → C2 → #796 → #797 → bulk → analytics-3 → resume → QR) is finished first.
**2026-10-21 late:** #791 (`6581b224`, DASH-ANOMALY-001) MERGED and DEPLOYED — served bundle `index-B1-8dEr1.js` carries `anomaly-sort-date`. serial chain now on 793 → 795 → 798.
**Short links (feat/short-link-resume, SHORT-LINK-RESUME-001):** a disabled link resumes at the same address; expiry and custom slugs were NOT added because SHORT-LINKS-001 records the Owner's explicit exclusion while the 2026-10-21 tracking directive asks for them — an Owner decision, recorded in the matrix row. Based on main; open its PR after the queue.
**2026-10-21 evening queue facts:** #794 (`dfa3335c`) and #792 (`ecc6732f`) are MERGED and DEPLOYED — the served bundle `assets/index-BBMlP7TG.js` carries `share-pause-` and `task-source-alert-`, API health ok. #791 and #798 were rebased onto main (docs-only conflicts) and carry fresh pull_request runs; the stale dispatch runs were cancelled. The scripted chain continues: 791 → 793 → 795 → 798 → adv-home → ops-hub → delivery → C1 → C2 → tables (#796) → launch (#797) → `feat/campaigns-bulk-actions` (CAMPAIGNS-TABLE-002, drop 56009360) → `feat/report-link-analytics-3` (drop ecc6732f). OPS-LINK-001 and REPORT-LINK-PAUSE-001 stay IMPLEMENTED_NOT_VERIFIED until a Production session exercises them.
**Report-link observability (2026-10-21, feat/report-link-analytics-3, REPORT-LINK-ANALYTICS-003):** the Owner-only link analytics now compare the drawn window with the equal window before it (opens, devices, downloads) and state the link's own state (active/paused/revoked/expired, since when); backend test on an isolated DB, strip tests +2. Nothing in it touches the public payload. Open its PR after the 2026-10-21 queue drains (it is based on main, not stacked).
**Ledger census 2026-10-22 (corrected):** Corrected census (headers and separators excluded; every real row canonical): **833 matrix rows** — VERIFIED 532, IMPLEMENTED_NOT_VERIFIED 113, PARTIAL 41, BLOCKED_EXTERNAL_CREDENTIALS 77, BLOCKED_OPERATIONAL_EVIDENCE 63, IN_PROGRESS 5, NOT_STARTED 2 (the earlier «866» counted 39 `Req ID`/`AREA` table-header rows). Defect ledger: 106 rows, 55 Production-verified.
**2026-10-22 — #799 (Owner defect 114) MERGED `f8f8597f`, DEPLOYED (run 39684227356 after an SSH-timeout rerun) and VERIFIED on the Resano link:** Snapchat results = purchases, ROAS-ranked sales leaders with the basis stated, weakest = weak sellers. Three rows VERIFIED; defect 114 Production-accepted except the TikTok cover (#798).
**READ FIRST, EVERY SESSION:** `docs/PERMANENT_REQUIREMENTS_AND_EXECUTION_GUARD_2026-10-22.md` — the Owner's permanent, cumulative execution guard (sections 3–17 are the completion gate; §18 is the session opener). It indexes requirements; the matrix stays the only status ledger.
**Ledger audit 2026-10-22 (Owner directive: audit every row).** Census on main: 866 matrix rows — VERIFIED 527, IMPLEMENTED_NOT_VERIFIED 112, PARTIAL 41, BLOCKED_EXTERNAL_CREDENTIALS 77, BLOCKED_OPERATIONAL_EVIDENCE 63, IN_PROGRESS 5, NOT_STARTED 2. Open work by module (INV/PARTIAL): Client portal 9/5, Integrations 3/10, AI Agents 11/0, Automation 10/0, Reports 9/0 (+ G REPORTS sub-rows), Weekly delivery 5/1, Client invoicing 6/0, Email 4/5, Commerce 4/0. Of the 112 INV rows, the gaps that are READ-ONLY verifiable on Production without an Owner session are few and were taken: AGENTS-REPORT-NOTES-BLOCK-001 → VERIFIED today; the rest need an Owner/agency session (automation rules, agents, client portal, delivery), Owner credentials (Salla install, GA4, X, SMTP, gateways) or a real link action (REPORT-LINK-PAUSE-001). Execution order after the queue: #795 matrix integrity → remaining PARTIAL slices with executable clauses (REPORT-TABLES-OWNER-COLUMNS-001, REPORT-TABLES-IDENTITY-001, REPORT-CHARTS-COMPLETE-001, BUDGET-HIERARCHY-001, NUMBER-PRESENTATION-001, CONTENT-BROWSER-PARITY-001, EMAIL-* per-message alignment) → ATTRIB-PRESETS-001 → MEMBER-VISIBILITY-001 → the 5 IN_PROGRESS closers (PRODUCTION-TRUTH-AUDIT-001 / PRODUCTION-ACCEPTANCE-001 close last, by Owner session evidence).
**2026-10-22 — #800 LEGAL-DISCLOSURE-001 MERGED (`33e33cab`), DEPLOYED (run 39675749718) and VERIFIED on Production** (HTTP 200, bundle `index-DSfk2eg_.js`, rendered legal name and client role, no login). Owner action left: publish the operator's legal identity in Production legal settings so the operator line names it. #799 (defect 114) webkit rerun in flight (npm ECONNRESET, Owner-verified); merges right after. Chain: #795 → #798 → restack chain.
**Legal business disclosure (Owner 2026-10-21, feat/business-disclosure, LEGAL-DISCLOSURE-001):** public /business-disclosure page names حنكة by exact legal name as an advertising client that authorised CampaignsHub as a partner on its connected ad accounts — never as owner/operator. Terms, Privacy and homepage untouched. Open its PR right after the report-truth PR; verify the public URL after deploy; the Production operator identity must be published for the operator line to name the operator.
**#793 (Google login hardening, another engineer) is BLOCKED by its own gate, not by a flake:** chromium run 39655961327 fails `auth-redesign` (1366×768 fit), two `auth-visual` baselines, `login-paths` «no social button» and `portal-distinctness` «no third-party button» — the PR adds a Google sign-in button that the product's own invariants forbid. Not edited (Owner: merged in order, not edited); removed from the serial order until the Owner decides whether the sign-in card may carry a third-party button. Queue now: report-truth → business-disclosure → #795 → #798 → restack chain.
**Owner defect 114 (2026-10-21, Resano client link):** `fix/report-content-truth` — creative-grain zero beside ad-grain count takes the ads' figure (CREATIVE-GRAIN-ZERO-001), ratio-basis ranking gated by materiality (CONTENT-RANKING-MATERIALITY-001), headline lists from the leading objective family with `ads_basis` (REPORT-BEST-NOT-SPEND-001). Priority over the queue: open its PR immediately on main; verify on /r/EY8MwApGnACyEubI5AiQ3S after deploy.
**Marketing-OS program (Owner directive 2026-10-20), Batch B started:** capability registry CAP-REGISTRY-001 on branch feat/capability-registry (config/capabilities.php, Capabilities::resolve, capability_switches, /settings/capabilities, `module:` middleware, Settings → Modules). Audit of what already exists (attribution comparison, short links, influencers, leads, GA4 layer, one Recharts layer): the real gaps are smart-link slugs/expiry/QR/UTM templates, linear/position/time-decay attribution, bio pages, tracking health, product/cohort analytics, waterfall/sankey. Open: #785 (docs), #786 (content exclusion).
**Salla onboarding + review (branch feat/salla-onboarding):** store-initiated installs provision a workspace and sign the owner in through a single-use link (`GET /api/v1/salla/open` → Salla authorize → `/api/v1/salla/enter?t=…`); uninstall revokes and purges after 30 days; `salla:review` builds the isolated reviewer workspace (needs SALLA_REVIEW_PASSWORD, optional REVIEW_EXPIRES_AT). Migration `2026_10_20_140000_provider_connection_uninstalled_at`. Not VERIFIED until a real install on store 793298857.
**Reconciliation 2026-10-20:** META-PARTNER-ACCOUNT-DISCOVERY-001 VERIFIED on Production (probe run 39438154237: 628943503215859 stored via a business client edge; ads_management not granted on the Meta token). Seven SNAP-OCT26 rows, AGENTS, REAL and CP-NO-CREDENTIALS rows moved from NOT_STARTED to BLOCKED_OPERATIONAL_EVIDENCE with their exact condition; CP-AGENCY-WS-001 is PARTIAL (mail). Open PRs: #783 (Salla, waiting on a WebKit rerun) and #784 (X error parsing), both chained to merge.
**Salla onboarding + review (#783 merged and deployed as 7b6590ab; migration ran; Production routes answer 302/302):** store-initiated installs provision a workspace and sign the owner in through a single-use link (`GET /api/v1/salla/open` → Salla authorize → `/api/v1/salla/enter?t=…`); uninstall revokes and purges after 30 days; `salla:review` builds the isolated reviewer workspace (needs SALLA_REVIEW_PASSWORD, optional REVIEW_EXPIRES_AT). Migration `2026_10_20_140000_provider_connection_uninstalled_at`. Not VERIFIED until a real install on store 793298857.
**Merged and deployed (main 3d09b23e):** #770 (client portal mobile/parity, campaigns N+1, crawler evidence), #771 (rules say what was observed, never "unsupported"), #772 (Meta probe), #773 (report footer card, full-frame reel preview, platform logos, share-card cover, content-table fix — defect 107), #774 (Smart Code agency provisioning, verified-owner invitation, per-agency role isolation).
**Production evidence:** defect 107 — content table VERIFIED on the Hanka link (15 rows with real figures); creative preview VERIFIED in the in-app Chromium at 375 and 1280 px (vertical 1081x1920, 1152x2048, 941x1672 and square 1080x1080 all show the whole frame); real iOS Safari = BLOCKED_OPERATIONAL_EVIDENCE. Meta probe: all 8 business-edge accounts stored, none undiscoverable. Smart Code: tenant `5a72eddd-e0c6-4e4b-95e9-919de37d17ae` (slug smart-code) CREATED on Production (workflow run 39358237249), empty; owner invitation for digital@smartcode.sa issued but its mail delivery reported «failed».
**Open PRs:** #775 (REPORT-TABLES-OWNER-COLUMNS-001: column choice reaches accounts, content, daily tables, CSV, XLSX, PDF) and #776 (Tap Payments adapter PAY-TAP-001 + read-only `mail:diagnose` and its workflow). Merge order: #775, then #776 (`gh pr update-branch` after each merge; strict protection).
**Next, in order:** after #776 deploys, dispatch `production-mail-diagnose.yml` and read why the invitation failed (config shape and the transport's own error; no secrets printed); fix the transport (an Owner credential if SMTP is missing), then re-run `provision-smart-code-agency.yml` (idempotent; an undelivered unexpired invitation blocks re-issue for 72 h). Acceptance by the holder of digital@smartcode.sa is a separate Owner action. If mail stays broken, a platform-admin «show the claim link once» path is the fallback — weaker proof of address ownership, so only with the Owner's say.
**Mail finding (2026-10-20, workflow run 39370084561):** production SMTP (smtp.hostinger.com:465, user info@campaignshub.io) answers 535 5.7.8 authentication failed — every invitation and verification email since 2026-08-30 has failed. Owner-only: fix the mailbox password in the Production environment and restart; then re-run `provision-smart-code-agency.yml`. #775 and #776 are merged and deployed (main 80ea01f4); #777 (X Ads OAuth 1.0a, Moyasar redirect fix, X credential probe) is in CI; `feat/client-invoice-payments` (PAY-INVOICE-001, agency invoice payments) is committed locally, stacked on #776/#777, to be opened after #777 merges.
**Production Readiness (run 39400383213, 2026-10-20):** FAIL subscription gateway is «sandbox» (inert in production: no paid checkout can open); WARN no FX rate source. No Moyasar/Tap/Stripe keys exist. #779 (mail health), #780 (runbook, client name cleanup, readiness workflow) merged and deployed; #781 (readiness names ad platforms awaiting credentials) in CI. Owner actions, exactly: (1) SMTP mailbox password for info@campaignshub.io; (2) SUBSCRIPTION_PROVIDER plus Moyasar or Tap keys; (3) X developer app with Ads API access; (4) FX_RATE_DRIVER or rates by hand.
**Runbook:** `docs/RUNBOOK_SMART_CODE_X_PAYMENTS.md` holds the exact recovery steps for Smart Code (mail fix, re-run workflow, acceptance, isolation checks), X Ads (developer app, Ads API Access Form, callback, keys, test, connect) and the gateways (credentials, webhooks, sandbox sequence), and says why PayTabs, HyperPay, Tabby and Tamara are not implemented. **Restart point after a session loss:** check #779 (mail health) merged and deployed; open the branch `docs/runbooks-smartcode-x-payments` (runbook + REPORT-CLIENT-TECHNICAL-NAMES-001) as a PR and merge it; then re-run `production-mail-diagnose.yml` after the Owner fixes the SMTP password, and `provision-smart-code-agency.yml`.
**X Ads (INTEGRATION-X-001, X-ADS-READY-001): BLOCKED_EXTERNAL_CREDENTIALS, nothing speculative added.** The connector (accounts, campaigns, line items, promoted tweets, insights) and OAuth 2.0 PKCE exist. Unconfirmed from public sources: whether the Ads API accepts OAuth 2.0 user context or still requires OAuth 1.0a — it can only be settled with a real X app that has Ads API access, so the first connection is the test; if X refuses the bearer token the adapter needs a signed OAuth 1.0a path. Needs the Owner's X developer app with Ads API access.
**Payments:** Moyasar (primary) and Stripe existed; Tap added (BLOCKED_EXTERNAL_CREDENTIALS: needs TAP_SECRET_KEY, sandbox first, webhook URL /api/v1/payments/webhook/tap). Further Saudi gateways (PayTabs, HyperPay, Tabby, Tamara) are NOT written: their request and signature details could not be confirmed from public documentation in this session and a guessed adapter would be fabrication. The port is ready for them once their docs and sandbox keys are in hand.
## 2026-11-02 evening — what is true now (Git + Production are the source; this is the pointer)
- **Deployed today, in order:** #923 docs `e78cc6f8` · #924 notifications reach `10ada30b` · #928 DB backup workflow `5b4c42b4` · #925 sync gate + counts `88db1720` · #926 zero-trust sweep `6f996b46` · #929 coverage N+1 `71df019b` · #931 observability + reconcile `d0e6d680`. Each has a successful Deploy Production run and health 200.
- **Isolation repair APPLIED (Owner approved):** backup first (996 MB dump, TOC listed, restore not rehearsed); quarantine batches `65f35749…` (Nasel 375.56 → 0) and `42c9f3af…`; the suspended link `6lpb…` stays off. Re-run dry runs after today's syncs: see the ACCOUNT-SCOPE-ISOLATION-003 row.
- **Snapchat spend (report y5i0…):** −99.43 USD explained and repaired through the ordinary sync (SPEND-ACCURACY-001). Reconcile tool now compares in the account currency (the −73% SAR reading was the tool, not the data).
- **Slow public report 7Ctk…:** measured on Production, database-bound (≈24 s of 25 s); the memo fix is in #932; not VERIFIED (PERF-RECOVERY-001).
- **In CI / queue (one lander, in order):** #932 batch (RESULT-PARITY-001, REPORT-DATA-FRESHNESS-001, SYNC-CENSUS-001, OWNER-HOLD-GATE-001, the availability memo, the CSRF first-login fix) → #927 integrations centre → `fix/frontend-code-split` → #916 → the pricing/tenancy chain → #905.
- **Parallel branches in progress (agents, own worktrees, not queued yet):** `feat/kpi-parity` (one KPI definition across surfaces + recorded «last confirmed against the source»), `feat/integrations-center-2` (wizard search/pagination, debounced manual sync, one control per action, unique jobs), `perf/frontend-2` (route split up to date, refetch audit, roster render).
- **HOLD:** #930 Meta multi-app (META-MULTI-APP-001) — draft, label `hold:owner-approval-meta`, lander guard refuses it; needs the Owner's secret, Meta Developer steps and recorded approval.
- **Next after #932 deploys:** re-measure 7Ctk… ×3; re-read y5i0… card vs detail (70 vs 1); run `scope_audit=all` for the census; add `meta-owner-approval` to the main ruleset; then the matrix rows above move from IMPLEMENTED_NOT_VERIFIED where Production shows it.
- **Resume point:** this file + `ch-scripts/lander/lander.sh status`; last docs commit on `docs/evidence-2026-11-02`.
## 2026-11-03 morning — what is true now (Git + Production are the source; `ch-scripts/lander/EXECUTION_STATE.md` is the resumable list)
- **Deployed:** #932 (`3a9e7b6c`: RESULT-PARITY-001 and REPORT-DATA-FRESHNESS-001 VERIFIED live), #933 docs (`b4f7b25f`), #935 (`aefce9d0`: SYNC-QUEUE-ISOLATION-001, REACH-STORM-001 VERIFIED by measurement; SYNC-RUNS-READS-001 implemented).
- **Measured:** load 12 → 1.99, backlog 193 → 0, report build 25.2 → 9.1 s, end-to-end 15 / 9 / 9 s during a sweep. Clean off-sweep ×3 at 07:45: 23.6 / 21.4 / 24.8 s — the quiet-minute request is NOT shorter than before #935 (19–35 s); only the sync-time spikes are gone. PERF-RECOVERY-001 stays PARTIAL; next lever is the ~13 s outside the 9.1 s build.
- **Proven:** census run 41572121232 — UNASSIGNED = 0 for every provider (SYNC-GATE-001, SYNC-CENSUS-001 VERIFIED). Repair recurrence checks for both owners: nothing to quarantine (ACCOUNT-SCOPE-ISOLATION-003 VERIFIED).
- **Blocked by customer credentials (BLOCKED_EXTERNAL_CREDENTIALS):** Meta «Project 1» (two accounts, session invalidated — reconnect), TikTok ReSano (no permission to operate advertiser), ChatGPT Ads Razzah and ReSano (incorrect API key). Their spend cannot be reconciled until re-authorised.
- **Queue (one lander, serial):** #937 deny-by-default (+ campaign list) → email layout (header rework, RTL/LTR) → kpi-parity (one KPI definition + recorded «last confirmed») → #934 GA4 → integrations-centre-2 (contains #927; close #927 after) → frontend-2 → #916 → pricing/tenancy chain → #905 → type-scale → webkit evidence.
- **Read-only counts, Production 2026-11-03 (run 41669394031):** active memberships: agency 2, app 2, portal 1; nobody holds more than one (run 41683527252, which corrects an earlier count that used the wrong portal value). The one client-scoped membership with no project membership is that portal member, role client_viewer, password set, unused in 90 days, 2 projects and 5 reports in scope (run 41682651662); the project RBAC fix changes agency-portal controllers, which that membership cannot reach, so it should not change what this member sees: read from the routes, not exercised. No `salla-review` tenant. No default portal tenant, no portal domain. No contact on a request, no live portal token. No user holding two portals. No user holding a closed workspace and a live one. Registration 904ac4d5: `approved_awaiting_payment`, no tenant, no users row.
- **Owner steps pending:** after #934 deploys, read the google-client verdict, then clear the stored GA4 client id/secret in /admin; Gmail check of the new email header (Android dark + light); the server plan (items 3–6); Meta #930 stays HOLD (secret, callback URLs, live test, recorded approval).

---

## The registered binding families

Every requirement family the Owner has registered, named here so that a session planning from this page knows it
exists (`GOVERNANCE-ANTILOSS-001`, asserted by `MatrixStatusVocabularyTest`). This is a roster, not a status: for a
family's current status, its commit and its tests, `grep` the one ledger —
`grep -n 'FAMILY-ID' docs/REQUIREMENTS_TRACEABILITY_MATRIX.md`. A family cannot leave this list without the
supersession that replaces it naming it.

`TABLE-PRESENTATION-CONTRACT-001` · `ADSET-METRICS-TRUTH-001` · `CONTENT-TERMINOLOGY-001` ·
`CONTENT-PREVIEW-SHAPES-001` · `CONTENT-DETAIL-MODAL-001` · `INSUFFICIENT-DATA-EXPLAINED-001` ·
`STORE-TABLE-PRESENTATION-001` · `ANALYTICS-DIFFERENTIATION-001` · `BUDGET-ALERT-EMAIL-001` ·
`MONEY-SCOPE-TRUTH-001` · `REPORT-PRODUCT-MODEL-001` · `REPORT-DETAIL-PARITY-001` · `REPORT-CREATION-UX-001` ·
`REPORT-INTERACTION-PARITY-001` · `BRANDING-RENDER-EVIDENCE-001` · `PRODUCTION-TRUTH-AUDIT-001` ·
`LEAD-OPERATIONS-001` · `TEAM-PROJECT-RBAC-001` · `EXECUTIVE-DAILY-DIGEST-001` · `LEAD-SOURCE-ATTRIBUTION-001` ·
`CAMPAIGN-OUTCOME-DIMENSION-001` · `LEAD-SLA-NOTIFICATION-001` · `EXECUTIVE-OPS-DASHBOARD-001` ·
`WHATSAPP-CONVERSATION-SOURCE-001` · `GOVERNANCE-ANTILOSS-001`

§57 — the client-facing presentation reset of 2026-09-01:
`CLIENT-FACING-PRESENTATION-001` · `CLIENT-DIAGNOSTIC-SEPARATION-001` · `TABLE-NUMERIC-ALIGNMENT-001` ·
`EMAIL-DASHBOARD-UX-001`

**The earlier record** — every checkpoint from `# CURRENT STATE — 2026-10-31 (morning)` downwards — is in
[`docs/RESUME_STATE_HISTORY.md`](RESUME_STATE_HISTORY.md), unedited. It was moved out of this file on 2026-11-06 so
that this file stays small enough to be loaded into every message; nothing was deleted. Read it when you need the
reasoning behind a decision that has already landed, or a requirement's state at a particular date.

A new checkpoint is added at the top of **this** file, as before (`docs/CHANGE_MANAGEMENT.md` §8). When this file grows
past roughly 400 lines, move the oldest checkpoints to the top of the history file rather than letting this one grow
back.
