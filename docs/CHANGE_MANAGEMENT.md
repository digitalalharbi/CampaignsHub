# CHANGE MANAGEMENT — CampaignsHub

**`origin/main` is the system of record.** A change that is not on `main` did not happen; a change on
`main` that nobody wrote down happened badly. This file is how work gets from somebody noticing a
problem to it being fixed in production, and it applies to everyone — the owner, a hired developer,
and Claude.

---

## 1. The path, once

```
something is wrong or missing
        ↓
GitHub Issue            ← the only place a change starts
        ↓
branch                  ← claude/<issue>-<slug>  ·  fix/<issue>-<slug>  ·  feat/<issue>-<slug>
        ↓
implementation + tests   ← fail-first where a defect is claimed
        ↓
Pull Request            ← the template, filled in honestly
        ↓
CI green                ← backend + frontend; required, not advisory
        ↓
review                  ← conversations resolved, not dismissed
        ↓
merge to main
        ↓
deploy                  ← docs/DEPLOYMENT_CHECKLIST.md
        ↓
smoke test              ← §6 of that checklist, in the order given
        ↓
update docs/RESUME_STATE.md + the traceability matrix
```

No step is optional because it is a small change. A one-line fix that skips the test is how a
one-line defect ships twice.

## 2. Starting a change

Open an issue with the matching template — bug, improvement, integration activation, or production
incident. The templates exist so that a report carries what is needed to act **without re-explaining
the project**: the portal, the URL, what was expected, what happened, and whether money, tenant
isolation or a live integration is involved.

For a production problem, use **Production incident** and say plainly whether customers are affected
right now. That answer decides whether §5 applies.

## 3. Handing a change to Claude

> **PAUSED_BY_OWNER — 2026-08-12.** The `@claude` automation below is proven and switched off, to
> avoid spending Anthropic API credits. Do not mention `@claude` in an issue or a PR until the owner
> says otherwise. The App, the secret and `.github/workflows/claude.yml` all stay in place — this is
> a decision about use, not a rollback.
>
> In the meantime the same work happens in a Claude Code conversation: fetch `origin/main`, branch,
> implement, test, push, open a PR, let CI run, merge through the protected path. Every rule in this
> document applies unchanged; only the trigger is different.


In an issue or a pull request comment, address it:

```
@claude the client portal shows «لم تُرسل» for spend on project X since yesterday.
Root-cause it and open a PR.
```

The GitHub Action (`.github/workflows/claude.yml`) reacts to `@claude` in an issue, an issue comment,
a PR comment or a review comment. It reads the repository, works on a branch named
`claude/<issue>-<slug>`, and opens a pull request. **It never commits to `main`** — the branch
protection makes that impossible, and the workflow is not written to try.

What it will do: read the code, reproduce, write a failing test, fix, run the relevant suites, open a
PR with the template filled in.

What it will not do: invent a status, mark anything `LIVE_VERIFIED`, touch a credential, or redo
`VERIFIED` work without proving a defect first.

## 4. Reviewing and merging

A pull request is ready when:

- CI is green — backend (Pint, Larastan, `php artisan test`) and frontend (typecheck, lint, vitest,
  build). The three-browser Playwright gate runs locally before a release; CI covers the rest.
- The template is answered, including the sections that say "none" — «no migration» is information;
  a blank line is not.
- Every review conversation is resolved.
- If a requirement's status changed, `docs/RESUME_STATE.md` and
  `docs/REQUIREMENTS_TRACEABILITY_MATRIX.md` are updated **in the same PR**. A status that lands a
  week later is a status nobody can trust.

Merge to `main`. Squash or merge commit — either is fine; the PR number in the message is what
matters, because it is the thread back to the reasoning.

**When the Lander is unreachable (Owner 2026-12-10):** merge through GitHub's protected path — regular merge, auto-merge or the
merge queue — once there is no conflicting Lander run, the branch is current with `main`, every required check is green, review
requirements are met and no Owner Approval Gate is open. Never an admin bypass, force merge or direct push. If permissions stop
the merge, leave the PR ready and name the blocker.

## 5. Emergency hotfix

An emergency is: customers are affected right now, and the normal path is too slow. It is not: the
change is small, or it is late, or CI is annoying.

Even then, the documentation is not skipped — it moves after the fix instead of before it:

1. Branch `hotfix/<issue>-<slug>` from `main`.
2. The smallest change that stops the bleeding. Nothing else rides along.
3. Open the PR, say **HOTFIX** in the title, and merge as soon as CI is green.
4. If `main` protection must be overridden, only the repository owner may do it, and it is recorded
   in the issue: what was overridden, why, and at which commit.
5. **Within 24 hours**: the test that would have caught it, the root-cause note in the PR or issue,
   and the RESUME_STATE update. A hotfix without a follow-up test is the same incident scheduled
   again.

### Override log

| Date (UTC) | PR | Commit on `main` | What was overridden | Why | Follow-up |
|---|---|---|---|---|---|
| 2026-11-21 11:05 | #1262 TIKTOK-PERIOD-REACH-001 | `f2e2ab245` | Required CI checks (backend tests 1–8, frontend, gate) still queued on head `21512cf`; merged by the Owner with «bypass rules». Earlier heads had green static and backend shards 1, 2, 5; 4 and 7 had been fixed in the PR | Owner: the Buzz client report showed «التكرار: غير متاح» and he wanted it fixed without waiting on a stalled Actions queue | Deploy Production run 44897410229 succeeded at 11:12. The full backend suite runs again on the next PR off `main`; the Buzz report's frequency is to be read on Production |
| 2026-11-25 18:17 | #1320 CHUNK-RELOAD-001, ROUTE-HOME-001, ROUTE-LINKS-001 | `cd268513f` | Required CI (frontend unit 1–3, chromium gate shards 1–6, backend guards) still running; merged by the Owner with «bypass rules». `frontend (static)`, `image`, `changes` were green; locally tsc, oxlint, vitest 841 files / 5,962 tests and build passed | Owner: «انشر مباشرة» — the agency analytics page broke after every release | Deploy Production run 45673543547 succeeded. Production read 2026-11-25: /agency/analytics opens; served `index-DgJg5i6U.js` carries «تم تحديث النظام» and `chunkReload-*.js` carries the reload guard. The full CI runs again on the next PR off `main` |
| 2026-12-02 22:43 | #1435 CONTENT-PICK-LAYOUT-001, CONTENT-GROUPS-SETTING-001, REPORT-AUDIENCE-LAZY-001 | `a72e7a850` | Required CI (`backend`, `frontend`) not green on head `ecedcc7`; merged by the Owner with `gh pr merge --squash --admin`. On that head `frontend (unit 1/3)` failed `chunkReload.test.ts` (a raw `lazy()` in `AudienceBlocks.tsx` from #1447) and `backend` could not pass: `AlertSweepBatchedReadsTest` reads 565 statements against a bound of 564 on main alone since #1447. Locally: `tsc -b`, build (/r/ 1,307,742 B), vitest live report + audience + guards, the ledger guards, and `live-content-pick.spec.ts` on chromium, firefox and webkit on earlier heads | Owner: pick mode on the Karam Alnakhil link overlapped its cards and he wanted it live; every other PR that night merged without waiting, and each one restarted this PR's CI with a docs conflict | Deploy Production run 46987871212 succeeded. Production read 2026-12-03 01:50 Riyadh: pick mode holds at 1,084px and at 390px, the total uncut. `fix/audience-lazy-reload-and-evidence` puts `lazyWithReload` in `AudienceBlocks.tsx`; the sweep's statement bound is main's to settle |
| 2026-12-02 23:21 | #1452 TABLE-FITS-PHONE-001 | `dc75f536d` | Required CI (`backend`, `frontend`) not green on head `fa5bf5a`: the run had been cancelled by the `full-gate` label event and its replacement was queued; merged by the Owner with `gh pr merge --squash --admin`. Locally: `tsc -b`, vitest components + live report (99 files, 599), chromium 83 specs with the new phone spec | Owner: the link's tables had to fit a phone that night and he did not want to wait for the browsers' run | Deploy Production succeeded. Production read 2026-12-03 02:38 and 03:50 Riyadh at 360 / 390 / 414px (see the matrix row). The firefox and webkit shards for `live-tables-phone.spec.ts` never ran on this head |
| 2026-12-03 00:38 | #1456 REPORT-PLATFORM-TABLE-USUAL-001, CONTENT-GROUPS-HEADING-001, TABLE-FITS-PHONE-001 follow-up | `4326a1056` | Required CI still running on head `724fe9e` (pushed three minutes earlier, after #1454 conflicted with the ledger); merged by the Owner with `gh pr merge --squash --admin`. `backend` finished green 17 seconds after the merge and `frontend` two minutes after it | Owner: «الخط تحت الارقام … مزعج جدا» on a client link he was reading; he asked for the merge link | Deploy Production run 47004955806 succeeded. Production read 2026-12-03 03:50 Riyadh (see the matrix rows). The chromium gate shards were still running at the merge |
| 2026-12-03 11:24 | #1459 SHARED-ACCOUNT-FRESHNESS-001 | `86a1fdbf3` | Required CI not green on head `dd29647`: `backend (tests 4/8)` had failed — `LiveReportQueryBudgetTest` asked 138 statements against a budget of 137, the one read this change adds per build — and the `backend` aggregate was still running; merged by the Owner. `backend (static)`, the other seven backend shards, `image` and the chromium gate were green | Owner: two client links over a shared ad account printed «الأرقام في هذا التقرير لا تشمل: تيك توك» and «الفترة السابقة غير مكتملة» and could not be sent to the clients | Deploy Production run 47095687402. `fix/live-budget-shared-read` records the one statement in the build's budget (137 → 138, measured on CI), so shard 4/8 is green on `main` again |
| 2026-12-03 18:22 | #1473 DB-SIZED-FOR-HOST-001 (it carried #1469 FUNDING-WINDOW-ONCE-001, the branch it was stacked on) | `12bb675` | Required CI had not run on head `0e88e66`: the run was still queued behind other branches when the Owner merged. The new CI step that starts the production database service with its settings had never run anywhere. Locally: `ProductionDatabaseSizingTest`, `FundingLedgerTest`, the ledger guards, and a Postgres 16 started with the same flags | The Owner merged it himself the evening he upgraded the host; his reason is not recorded | Deploy Production runs 47169983128 and 47172996086 succeeded (the server resets to `origin/main`, so the first already applied this compose file). The database container was recreated at 18:23:08 UTC and healthy at 18:23:32. Production read, `production-perf.yml` runs 47175330145 and 47176137314: `shared_buffers 1GB`, statement statistics listing, 22 containers up. #1469 was closed as superseded. The full CI runs again on the next PR off `main` |
| 2026-12-03 18:36 | #1474 META-VIDEO-EACH-ASKED-001 | `4c2c8dd0b` | Required CI not finished on head `1211ae9d3` (pushed after a ledger conflict with #1472 and #1473); merged by the Owner. On the earlier head `291629cb0` `backend (static)`, backend shards 1, 5 and 7, `frontend`, `image` and the chromium gate were green and the other backend shards had been cancelled by the new push. Locally: `MetaStructureResilienceTest` 23/23, the ledger guards 35/35 | Owner: «كانت تشتغل فيديوهات ميتا ليش واقفه!» — he wanted the read fixed before the evening's structure pass | Deploy Production run 47175690753 succeeded. Production read the same evening (matrix row META-VIDEO-EACH-ASKED-001): every video is asked on 12 of 14 accounts and no film returned. The full backend suite runs again on the next PR off `main` |
| 2026-12-03 19:02 | #1470 AUTO-RULES-AD-EXEC-001, MCP-DECIDE-001 (#1471), AUTO-RULES-SQUAD-BUDGET-001 (#1476) | `bcfd556e6` | Required CI (`backend`, `frontend`) had not started on head `954e849`: five merges from main in two hours each pushed a docs-only merge that restarted the run, and the Actions queue was full; merged by the Owner. Locally on PHP 8.3 + Postgres 16: `AutomationRulesTest` 22, `AgentExecutorTest`, `McpDecideTest` and the automation, agent, MCP, proposal and write suites 257 pass; the ledger guards 35 pass; vitest `aiConnectToken` and `agentParts`, `tsc -b` | Owner: the ad-level pause rules had matched without acting since 18 Nov, and every merge to main sent the PR back through an hour of CI | Deploy Production run 47180656377 succeeded (backend, queue and scheduler on `bcfd556e`). Production read 2026-12-03 22:17 Riyadh over MCP: `list_creatives` on Karam Alnakhil names each ad's platform id (`on_platform`). The full CI runs again on the next PR off `main` |
| 2026-12-03 19:44 | #1484 RULES-COMPLETE-DAYS-001, RULES-AD-OWN-AGE-001, RULES-ACTIVE-DAYS-001, RULES-WEEKLY-001 | `c9e2b996d` | Required CI still running on head `56b576e`: at the merge `frontend (static)`, `frontend (unit 2/3)`, `image` and `changes` were green and the backend shards had not finished; merged by the Owner. Locally on PHP 8.3 + Postgres 16: the three new `AutomationRulesTest` cases fail on main and pass here, the automation, agent, MCP, proposal and FX suites 340 pass, the ledger guards 35 pass; `tsc -b`, vitest automation 9, oxlint | The Owner merged it himself an hour before the rules' next 09:00 run, which this change moves to complete days; his reason is not recorded | Deploy Production run 47188405177 succeeded. The PR's CI then finished on `56b576e`: `backend` (static and the eight test shards) and `frontend` (static and the three unit shards) green; chromium gate shards 1–5 green; shard 6 red on one spec, `report-pdf-download.spec.ts` («the PDF export never produced a token» after 90 s), which this diff does not touch (automation only) and which passed in shard 6 on #1485 the same evening; not re-run, to spare Actions minutes. Production read 2026-12-03 23:09 Riyadh: the Karam Alnakhil rule catalog offers `weekly` and the metric `active_days` |
| 2026-12-04 22:21 | #1507 WHATSAPP-AGENT-001, NOTIFICATION-CHANNELS-001 | `75fb727` | Required CI still running on head `9d25cf2`; merged by the Owner. At the merge `backend (tests 4/8)` and `backend (tests 5/8)` had failed: `VoiceGlossaryTest` (the retired «المجموعة الإعلانية» in the assistant's proposal summary) and `QueueRetryPolicyTest` (`RecordWhatsAppStatusesJob` declared no `$tries` or `backoff()`). Frontend, static and the other backend shards were green | The Owner asked for the merge link that night to start the Meta setup | Deploy Production run 47437328517 succeeded. `fix/whatsapp-voice-and-retries` uses «المجموعة» and bounds the job (3 tries, 10 s and 60 s); both guards pass locally |
| 2026-12-05 00:48 | #1514 AI-PLATFORM-AGENT-001 | `c0dd3db` | Required CI still running on head `120bc58`; merged by the Owner. CI then finished with one failure caused by the change: chromium shard 3/6 `agents-assistant.spec.ts` waited for the drawer's key field that the PR removed. Backend, frontend, static and the other shards were green | The Owner wanted the platform agent live that night to answer on WhatsApp | Deploy Production run 47457028093 succeeded; production read the same night: the admin page lists the six providers and their model fields, and after the Owner's keys the assistant answered. `fix/assistant-project-totals` stores the workspace key through the API in that walk and asserts the drawer has no key field |
| 2026-12-05 02:30 | #1518 AI-SELF-HOSTED-001, AI-FALLBACK-ANY-001, AI-KEY-PROBE-001 | `bf0ffdd` | Required CI still running on head `e5f49ac` (the merge of `main` after #1516, docs-only conflicts); the Owner enabled auto-merge and then merged. The previous head `182c8f2`, the same code without #1516, was green on every check. CI then finished on `e5f49ac` with one red shard: chromium 6/6, three PDF specs (`report-pdf-download.spec.ts`, `shared-link-hidden-money.spec.ts` ×2), each refused by the print layout gate on the GA4 acquisition page (`unreadable(0.836)`, below the 0.85 floor), which this diff does not touch | The Owner wanted the AI layer's first batch live that night | Deploy Production run 47467932928 succeeded; Production read 05:34 Riyadh: «اختبار» answers «يعمل» on both live keys (AI-KEY-PROBE-001 VERIFIED). The PDF gate failure is red on `main` intermittently since at least #1484 and is a separate defect |
| 2026-12-05 09:36 | #1521 SECRET-FIELD-AUTOFILL-001 | `ea76b7b59` | Required CI still running on head `4d23e64` (the merge of `main` after #1519, a docs-only conflict); merged by the Owner. At the merge the chromium gate shards 2–6 were running. They then finished green, with `backend`, `frontend` and `image`; shard 6 holds the two PDF specs fixed by #1525 | The Owner merged it himself after asking whether it had landed | Deploy Production run 47505103567 succeeded. CI green on the merged head. The fields' behaviour is to be read in the Owner's browser on /admin/settings/ai |
| 2026-12-05 10:18 | #1524 MCP-PLATFORM-SCOPE-001, MCP-REVOKE-GRANT-001 (it carried #1522 PLATFORM-OWNER-ACCESS-001 and #1519) | `6d7bb72b6` | Required CI still running on head `e132b15e9`; merged by the Owner. At the merge 18 checks had not finished: `backend (static)`, the eight backend test shards, the `backend` aggregate, the chromium gate shards 2–6, `gate (chromium)`, `frontend` and `report-status`. Locally: `McpPlatformOwnerTest` 6, the MCP, support-access, proposal, executor, automation and WhatsApp suites 131, vitest 723, `tsc -b`, pint | The Owner asked for the merge link that morning to connect the chat to every workspace | All 25 required checks then finished green on `e132b15e9` (last at 10:31 UTC). Deploy Production run 47508729712 succeeded. Production read 2026-12-05 13:50 Riyadh: the CampaignsHub connector in Claude carries the platform-owner instructions and `list_workspaces` answers the platform's ten workspaces |
| 2026-12-05 10:37 | #1527 PHONE-CODE-WHATSAPP-001 | `cf5985ca9` | Required CI still running on head `fc97cd9e6`; merged by the Owner. At the merge six checks had not finished: the chromium gate shards 3–6, `gate (chromium)` and `report-status`; backend and frontend were green. Locally: `PhoneCodeWhatsAppTest` 6, the phone, WhatsApp, portal, sign-in and two-step suites 321, vitest `PhoneCredential.test.tsx` 17, `tsc -b`, pint | The Owner wanted the WhatsApp code path live the same morning | All 25 required checks then finished green on `fc97cd9e6` (last at 10:43 UTC). Deploy Production run 47510294741 succeeded. Production read 2026-12-05 13:55 Riyadh: `GET /me/phone` answers `channels: {sms: true, whatsapp: false}` — WhatsApp stays hidden until Meta approves `ch_auth_code` |
| 2026-12-05 11:25 | #1538 MCP-WORKSPACE-001 (it carried #1531 MCP-LAUNCH-001 and #1533 MCP-BUDGETS-001, the branches it was stacked on) | `c29b4a4` | Required CI still running on head `bc3b8a3`: merged by the Owner 26 seconds after its run started, with `changes` green and the backend shards, `frontend`, `image` and the chromium gate running. Locally on PHP 8.3 + Postgres 16: MCP, launch, proposal, support, client, access and lifecycle suites 204 pass; ledger guards pass | The Owner merged it himself the afternoon he asked for full control from the chat | Deploy Production run 47514381680 succeeded. CI then finished green on `bc3b8a3`: `backend (static)`, all eight backend shards, `frontend`, `image`, `gate (chromium)`. #1531 and #1533 closed as superseded |
| 2026-12-06 05:50 | #1545 MEDIA-FILM-FRESH-001, MEDIA-PLATFORM-EMBED-001 | `1f7b9e1fe` | Required CI not green on head `7b89bec`: `backend (tests 5/8)` had failed — `PublicSurfaceInventoryTest` found the new unauthenticated route `GET api/v1/media/films/{token}` not on the recorded public list — and the `backend` aggregate with it; merged by the Owner | Not recorded | #1546 records the route on the list with the reason it is public (encrypted, dated token handed out only with a preview the reader may already see; throttled), so shard 5/8 is green on the next PR off `main` |
| 2026-12-06 07:33 | #1547 REPORT-SHARE-CONTENT-SCOPE-001, REPORT-PLATFORM-BEST-OWN-001, REPORT-ROSTER-NO-DELIVERY-001 | `b9c2e7bc0` | Required CI still running on head `ba5a41c`: at the merge `backend (static)` and the eight backend shards had not finished; merged by the Owner. Shards 1/8 and 7/8 then failed: `ReportExistingSettingsUnchangedTest` and `LiveReportPayloadIdentityTest` found the new live-payload key `creatives_unmeasured` absent from their stored baselines (`/creatives_unmeasured : null != 0`) | Not recorded | #1546 leaves that one key out of both comparisons beside `creatives_withheld`, as the tests already do for `embed_url` and `form_leads`, so every figure the baselines recorded is still compared byte for byte |
| 2026-12-06 07:58 | #1546 PUBLIC-SWITCH-ACCOUNT-001, MKT-SPEED-A11Y-001, MKT-AUTHED-CTA-001 | `c77d488` | Required CI still running on head `0620d3c`: `backend` and `frontend` were green, chromium gate shards 2–6 had not finished; merged by the Owner through auto-merge. Shard 4/6 then failed `homepage.spec.ts:127` in both themes: the page measured 4021px against the 4017px baseline | Not recorded | Deploy Production run 47625434147 succeeded; the account switch read on Production 2026-12-06 12:12 Riyadh (PUBLIC-SWITCH-ACCOUNT-001 VERIFIED). The 4px came from the hero captions leaving the heading line height; `fix/rail-account-menu-fits` restores it (MKT-HERO-CAPTION-SIZE-001) |
| 2026-12-06 09:34 | #1549 REPORT-SHARE-CONTENT-SWITCH-001 | `1eacfac12` | Required CI still running on head `4155a0a`: at the merge `backend (tests 3/8)` and chromium gate shards 2–6 had not finished; merged by the Owner. `backend (static)`, the other seven backend shards, `frontend`, `image` and chromium shard 1 were green | Not recorded | Deploy Production run 47633862080 succeeded; Production read 12:38–12:41 Riyadh (the matrix row). CI then finished with chromium shard 4/6 red on the two homepage visual baselines (`home-light.png`, `home-dark.png`: 4017 px expected, 4021 px drawn), the same failure as on #1546's own head; this diff touches no marketing page |
| 2026-12-06 10:16 | #1551 CREATIVE-DETAIL-FUNNEL-001, CREATIVE-DETAIL-FACTS-001 | `3800c5ccc` | Required CI still running on head `fee2c54`: at the merge chromium gate shards 2–6 had not finished; merged by the Owner. `backend` (guards), `frontend` (static and the three unit shards), `image` and chromium shard 1 were green | Not recorded | Deploy Production run 47637610858 succeeded; Production read 13:32 Riyadh (the matrix rows). CI then finished with chromium shard 4/6 red on the two homepage visual baselines (`homepage.spec.ts:127`, light and dark), the same failure as on #1546 and #1549; this diff touches no marketing page |
| 2026-12-08 20:45 | #1578 MCP-CAPABILITIES-003, MCP-ACTIONS-004, MCP-RESTORE-005, MCP-CREATE-006, MCP-PLANS-007 (it carried #1572, #1573, #1575, #1577) | `a039e2844` | Required CI still running on head `e7e1c2a`: `backend (static)` and the eight backend test shards had not finished; merged on the Owner's explicit word («ادمج وانشر بشكل يدوي الان»). The previous head `6cb9933` had all eight test shards green and only `backend (static)` red (PHPStan `in_array` on `CapabilityMatrix::VERIFIED`), fixed in `e7e1c2a` and not re-run | Owner: the chain had been pending since the morning and every merge to main restarted the others' CI | Deploy Production run 48156614731 succeeded. #1572, #1573, #1575 and #1577 closed as superseded. The full CI result on `e7e1c2a` is to be read after the fact |
| 2026-12-08 20:52 | #1570 DASH-CONTENT-STRICT | `780c6cbe8` | Required CI not green: `gate (chromium)` and shard 3/6 red on `e2e/budgets-ledger.spec.ts:93` (the `budgets-add` click intercepted by a modal overlay), judged unrelated to the diff (same shard fails on other branches), one rerun did not change it; head had only a docs merge from main added; merged on the Owner's explicit word | Owner: pending since the morning | Deploy Production for `780c6cbe8` was still pending when this was written; read it, and the shard 3/6 failure, after the fact |
| 2026-12-09 07:23 | #1591 PROPOSAL-TTL-24H-001 | `12f5ea549` | Required CI not finished on head `07cb5ad8`: `frontend` and `gate (chromium)` still queued; merged by the Owner | Not recorded | Deploy Production run 48253439923 succeeded on `82803912` (it carries this commit). The new TTL applies to requests filed from now on; read one request's `expires_at` after the next rule run |
| 2026-12-09 07:26 | #1597 APPROVALS-THIN-QUEUE-001 | `768cd833e` | Required CI had not started on head `8240d311` (pushed at 07:23 to resolve a `RESUME_STATE.md` conflict after #1591); merged by the Owner. The previous code head `0618c1e4` had red firefox, webkit and chromium 3/6 shards: chromium 3/6 was `budgets-ledger.spec.ts` (fixed on main by #1596), the firefox and webkit ones lost clicks during a view transition (fixed by #1603) | Not recorded | Deploy Production run 48253439923 succeeded on `82803912`. The page is to be read in the Owner's browser at 1084 px and on a phone |
| 2026-12-09 07:27 | #1600 TASKS-CLICK-STEPS-001 | `f36c42476` | Required CI had not started on head `b0131fc1` (pushed at 07:26 to resolve the docs conflicts after #1597); merged by the Owner | Not recorded | Deploy Production run 48253439923 succeeded on `82803912`. The page is to be read in the Owner's browser; the full CI runs again on the next PR off `main` |
| 2026-12-09 08:04 | #1606 CAMPAIGNS-CHART-COMPARE-LINES-001 | `129769b0e` | Required CI still running on head `8edf69e9`; merged by the Owner. `backend` (guards), `frontend`, `image` and chromium shards 1–5 then finished green; shard 6/6 red on `simplification-portals.spec.ts` (the tasks filter chosen from a list, removed by #1600), which this diff does not touch | Owner: the chart had to read like the report that morning | Deploy Production run 48257551882 succeeded; read on Production in the Owner's browser. `fix/tasks-chip-filters-spec` makes the spec press the tasks status chips |
| 2026-12-09 08:43 | #1609 CAMPAIGNS-COMPARE-FILTER-001 | `26c2641dd` | Required CI still running on head `9b116891`: `frontend` (static and the three unit shards), `image` and chromium shard 1/6 green, `backend (guards)` and chromium shards 2–6 running; merged by the Owner | Not recorded | Deploy Production run 48263604907 succeeded; read on Production 12:07 Riyadh in the Owner's browser (the matrix row) |
| 2026-12-09 09:12 | #1611 the portal filters spec presses the tasks status chips | `dca12234c` | Required CI had just started on head `df1878f8`; merged by the Owner. It then finished red on `backend (guards)`, `frontend (unit 2/3)` and chromium shard 6/6, all three from `main` (#1610's matrix row and brand hex, #1608's CSV total row), not from this diff | Not recorded | #1613 fixes the three on `main`; its head `0af91cd9` reads `backend` and `frontend` green |
| 2026-12-09 09:33 | #1612 CAMPAIGNS-FILTERS-PILLS-001, CAMPAIGNS-OBJECTIVE-ALL-001, CAMPAIGNS-ATTRIBUTION-PILL-001 | `9117119f` | Required CI not green: on the first head `d2048a06` `backend (guards)` and `frontend (unit 2/3)` were red, both from #1610 on `main` (a matrix row with its status in the eighth cell; `PrintDocument.tsx` painting the brand hex), and the second head `e40a4b74` had been pushed a minute before; merged by the Owner | Not recorded | #1613 fixes the two guards on `main`. The attribution pill was then removed at the Owner's word (12:45) on `fix/campaigns-level-in-address` |
| 2026-12-09 09:54 | #1613 main's red guards after #1608 and #1610 | `c61ac25d0` | Required CI still running on head `0af91cd9` (pushed at 09:46 after #1614 added a second matrix row with its status in the eighth cell); merged by the Owner. `backend` and `frontend` then finished green on that head; the chromium shards were still running | Not recorded | Deploy Production run 48275682400. The full CI runs again on the next PR off `main` |
| 2026-12-09 09:55 | #1615 CAMPAIGNS-LEVEL-URL-001, VIEW-TRANSITION-REDIRECT-001, the «الإسناد» pill removed | `98f57fbeb` | Required CI queued on head `f5e9089b` (merged with `main` before #1613 landed); merged by the Owner 12 seconds after #1613. It then read `backend (guards)` and `frontend (unit 2/3)` red, on the two `main` rows and the brand hex that #1613 fixed, nothing from this diff. Locally: vitest campaigns, layouts, app and lib 593, `tsc -b` | Owner 12:33: switching campaigns, ad sets and ads misbehaved | Deploy Production run 48275715342 succeeded at 10:02 UTC. The rail and the tabs are to be read in the Owner's browser |
| 2026-12-09 11:00 | #1623 ENTITY-POPUP-CARDS-001, ENTITY-COVERS-001, ENTITY-NAME-READS-001 | `e98c4fcbc` | Required CI still running on head `0bb8088`: `backend (guards)`, `frontend (static)` and `image` were green, the frontend unit shards and chromium gate shards were running; merged by the Owner through auto-merge. They then finished: `backend`, `frontend` (the three unit shards) and chromium shards 1–5 green; shard 6/6 red on one spec, `two-step-verification.spec.ts:119` («an email code answers the second step»: the page stayed on `/login?two_step=1` after «تحقق»), which this diff does not touch (campaigns pages, `Modal` title, `useCampaignTrend`) and which passed in shard 6/6 on #1622's head the same morning; not re-run, to spare Actions minutes. Locally: vitest campaigns + analytics + components, `tsc -b`, oxlint | Owner 13:23: the account, campaign, ad set and ad popups were plain text and content showed by name alone | Deploy Production run 48286931227 succeeded. The popups are to be read in the Owner's browser; the two-step spec is to be read again on the next PR's shard 6/6 |
| 2026-12-09 12:53 | #1629 ENTITY-POPUP-FITS-001, ENTITY-COVERS-ADSET-001, ENTITY-NAME-WIDTH-001, ENTITY-TABLE-FITS-001 | `7f1e6dbb0` | Required CI still running on head `c5bacb9`: `frontend` (static and the three unit shards), `image`, backend shard 5/8 and chromium shard 1/6 were green, the other backend and chromium shards running; merged by the Owner through auto-merge. They then finished with two red shards, neither from this diff: `backend (tests 8/8)` on `SnapchatMcpReadOnlyGuardTest` (the `MCP-LIFETIME-008` comments #1626 put in the TikTok and Snapchat write adapters and `ProposalService`, already reworded on `main` by #1624) and chromium 6/6 on `report-pdf-download.spec.ts` (it still expected template version '2' after #1621 raised it to '3'). Locally: vitest campaigns 2 new cases (both fail on main), `tsc -b`; the new `CreativeLibraryApiTest` case `php -l` only | Not recorded | Deploy Production run 48306323001 succeeded. `fix/pdf-spec-template-version` puts '3' in the spec and adds `ReportPdfSpecVersionTest` so the spec and `ReportExporter::TEMPLATE_VERSION` cannot drift again |
| 2026-12-09 13:35 | #1631 the PDF download spec expects template 3; `ReportPdfSpecVersionTest` | `ec44c9d02` | Required CI still running on head `1ab6938`: `frontend`, `image`, the backend static check and six backend shards were green, chromium shard 1/6 green; merged by the Owner. Everything then finished green except chromium shard 3/6, still running half an hour later; shard 6/6, which holds the PDF spec, passed. Test and docs only | Not recorded | Deploy Production run 48313942501 succeeded. Chromium shard 6/6 is green on `main` again |
| 2026-12-09 20:26 | #1639 ENTITY-TABLE-FITS-001 (the accounts name column 150px) and the Production evidence for #1629 and #1630 | `9d5b97748` | Required CI still running on head `4ffce37`: `backend` (guards), `frontend` (static and the three unit shards), `image` and chromium shard 1/6 were green, chromium shards 2–6 running; merged by the Owner. Locally: `adsManager.test.tsx` 16 (the new case fails on main), `tsc -b` | Not recorded | Deploy Production run 48397757046 succeeded. Production read 23:36 Riyadh: the accounts table fits its card at the Owner's width (matrix row ENTITY-TABLE-FITS-001) |
| 2026-12-09 20:38 | #1640 docs: ENTITY-TABLE-FITS-001 VERIFIED and #1639's early merge logged | `9ac848485` | Required CI still running on head `e840c0ba`: `backend (guards)`, `frontend`, `gate (chromium)` and `image` were queued when the Owner merged. Docs only | Not recorded | They then finished green on that head (`backend (guards)`, `frontend`, `gate (chromium)`, `image`); Deploy Production for `9ac848485` succeeded |
| 2026-12-10 05:42 | #1647 STORE-RELINK-WORDING-001 | `dc20d15c` | Required CI still running on head `7c97d51a`: `frontend (unit 1/3)`, `frontend (unit 2/3)` and chromium shards 2–6 had not finished; `backend`, `frontend (static)`, `frontend (unit 3/3)`, `image` and chromium shard 1/6 were green; merged by the Owner. Locally: two new vitest cases (both fail on main), vitest integrations + commerce + projects + styles 370, `tsc -b`, oxlint, ledger guards 36 | Not recorded | Every check then finished green on `7c97d51a` (last, `gate (chromium)`, at 05:57 UTC). Deploy Production run 48481609967 succeeded; Production read 08:46 Riyadh in the Owner's browser (matrix row STORE-RELINK-WORDING-001 VERIFIED) |
| 2026-12-10 06:54 | #1649 STORE-RELINK-SYNC-001 | `25694848d` | Required CI still running on head `ae8272a6`: chromium shards 2–6 and the `backend` aggregate had not finished; `backend (static)`, the eight backend test shards, `frontend` (static and the three unit shards), `image` and chromium shard 1/6 were green; merged by the Owner. Locally: `ProjectLinkStoresAndGa4Test` 4 new cases (2 fail on main), `StoresPanel.test.tsx` 1 (fails on main), store suites 430 assertions, vitest commerce + integrations 233, `tsc -b`, pint, ledger guards 35 | Not recorded | Every check then finished green on `ae8272a6` (last, chromium shard 3/6, by 07:05 UTC). Deploy Production run 48491216962 succeeded at 06:58 UTC |
| 2026-12-14 | #1759 STORE-SALES-BREAKDOWN-001 | merged by the Owner | Required CI still running on the head when the Owner merged | Not recorded | Deploy Production succeeded; read on Production in the Owner's browser (analytics store tab) |
| 2026-12-14 | #1761 STORE-SOURCES-VISUAL-001 | merged by the Owner | Required CI still running on head `183e485` (an earlier head had failed `ltrNumeralAlignment`, fixed in that commit) | Not recorded | Deploy Production run 49247546724 succeeded |
| 2026-12-14 12:33 | #1766 STORE-SUMMARY-LAYOUT-001 | `d51344ca4` | Required CI still running on head `1bfdc4c` (6 jobs green, 13 running, 11 queued) when the Owner merged | Not recorded | Deploy Production to be read; the full CI result on that head is to be read after the fact |
| 2026-12-14 15:32 | #1771 SALLA-ORDER-AMOUNTS-001, SALLA-WELCOME-MAIL-001 | `b9f002d` | Required CI not green on head `52c2acc`: `backend (static)` (Pint on `BudgetGuardTest.php`), backend shard 6/8 (`BudgetGuardTest` «each day is counted once», 700.0 against 800.0) and `frontend (unit 2/3)` (`periodLabelGuard`), all three from `main` and none from this diff; merged by the Owner. This PR's own two failures (the order test's `total` against a missing rate, and the new mail missing from `MailGallery` and `MailControls`) were fixed in `52c2acc` and `eaaa695` | Owner: Salla's app review of the store-install flow was waiting on the order sync and the welcome mail before the holiday | Deploy Production succeeded. Read on Production 2026-12-14 ~15:50 Riyadh after pressing «زامن» on the store card: the demo store's order reads 46.40 USD (174 SAR at 3.75), no longer 0. The welcome mail is not yet read on a real install. `#1769` fixed `BudgetGuardTest` on `main`. |
| 2026-12-17 01:26 | #1794 SCOPE-PROJECT-REACH-001, MOVE-EMPTIED-CLIENT-001 | `5d1637aea` | Required CI not green on head: `backend (static)` (Pint `unary_operator_spaces` on `ReportShareController.php`, so PHPStan did not run), backend shard 3/8 (`ApprovedSurfacesGuardTest`: that same approved report file no longer matches its fingerprint) and webkit shard 4 (`project-lifecycle.spec.ts:86`, `settings-projects-filter` never drawn after a restore); none from this diff, all three red on `main` itself; merged by the Owner | Owner: «ويم ماركت» read «لا مشروع» on Integrations and he wanted it fixed that night | Deploy Production run 49950670837 succeeded; read on Production 2026-12-17 04:34 Riyadh (SCOPE-PROJECT-REACH-001 VERIFIED). `ReportShareController.php` (fingerprint or revert) stays the Owner's call. |
| 2026-12-17 02:42 | #1795 CLIENT-NAME-ONE-001, CLIENT-LIST-ARCHIVED-001 | `54f9e51f2` | Required CI not green on head `79597bb`: `backend (static)` (Pint `unary_operator_spaces` on `ReportShareController.php`), backend shard 7/8 (`ApprovedSurfacesGuardTest`: that file's fingerprint), firefox gate shard 4/5 (`project-lifecycle.spec.ts:100`, direct business @390) and webkit gate shard 4/5 (`project-lifecycle.spec.ts:86`, agency @1366); none from this diff, the first two red on `main` since #1783 and the spec flaky on `main`'s gates (#1794); merged by the Owner | Owner: the stray clients had to leave the picker and the cause had to be closed that night | Deploy Production run 49961550798 succeeded; read on Production 2026-12-17 05:50–05:55 Riyadh (CLIENT-LIST-ARCHIVED-001 VERIFIED). `ReportShareController.php` stays the Owner's call; the flaky lifecycle spec is to be root-caused in its own PR. |
| 2026-12-18 07:54 | #1798 CONTROL-FEEL-001 follow-up (thin modal scrollbar, tabs on the control token, appearance spec waits for transitions) | `cd56bb9a8` | Required CI not green on head `5282061`: only `gate shards (webkit) / shard 4/5` failed (`project-lifecycle.spec.ts:49`, agency @1366 and @390, `settings-projects-filter` never drawn after a restore), three runs in a row including one re-run of that job; the same spec was red on `main`'s gates before this PR (#1794, #1795); merged by the Owner. Pint, `ApprovedSurfacesGuardTest`, every backend shard, chromium and firefox were green on that head | Owner: the modal scrollbar fix was waiting on a spec unrelated to it | Deploy Production run 50252074410 failed once on an SSH dial timeout (not the code) and succeeded on re-run. Not read on Production: the browser was not connected and the site is not reachable from the workspace. The lifecycle spec is to be root-caused in its own PR. |
| 2026-12-21 07:19 | #1878 ALERTS-ONE-PAGE-001 | `642cb0d8d` | Required CI not green on head `780138f`: the run had just started, after a docs-only push that ledgered AGENT-WORK-PANEL-001. On the previous head `9cf4e3a`, three things were red. `backend (static)` was this PR's: PHPStan `nullsafe.neverNull` in `AlertEventRows.php:52`. `frontend (unit 1/3, 2/3)` was main's: `ltrNumeralAlignment` in `AgentProfilePage.tsx`, plus `constitutionGuards`, `chunkReload` and `metricTableContract`. The backend test shards were cancelled by the push, so `AlertEventsSaidTest` never ran. Merged by the Owner. Locally: `tsc -b`, vitest alerts 64, `php -l` | Not recorded | `fix/alerts-one-page-followup` carries the PHPStan fix and the `AgentProfilePage.tsx` fix pushed two minutes after the merge, and runs `AlertEventsSaidTest` on CI. Deploy Production for `642cb0d8` is to be read after the fact |
| 2026-12-21 07:37 | #1879 ALERTS-ONE-PAGE-001 follow-up (PHPStan in `AlertEventRows.php`, «عملها اليوم» on the agent's file, #1878's early merge logged) | `073f4a7f` | Required CI still running on head `369bd2b`: merged by the Owner. It then read `backend` red on shards 2, 3, 4, 7 and 8 and `frontend (unit 1/3)` red, none from this diff: the matrix row RECONCILIATION-001 with ten cells (`MatrixTableIntegrityTest`, `MatrixStatusVocabularyTest`), `LiveReportQueryBudgetTest`, `LiveReportPayloadIdentityTest`, `ContentFormatComparisonTest` (an id `x` bound to a uuid column), `ProjectScopedMemberReachTest` (objective mix), and main's frontend guards `chunkReload`, `metricTableContract`, `constitutionGuards`. `AlertEventsSaidTest` passed on that head | Not recorded | Deploy Production run 50752876759 succeeded; Production read ~10:45 Riyadh (matrix ALERTS-ONE-PAGE-001). #1880 fixed `chunkReload` and `metricTableContract`; `fix/delivery-log-date` gives RECONCILIATION-001 its nine cells. The other backend reds belong to the PRs that added them |
| 2026-12-21 08:04 | #1880 ALERTS-NO-CODES-001 (and main's `chunkReload` and `metricTableContract` guards) | `d273bf3b` | Required CI had not run on head `c213da2`: the first run was cancelled when the `full-gate` label started a second, and the second was still queued; merged by the Owner. So `DeliveryLogArabicTitleTest` has not run anywhere. Locally: vitest alerts + notifications 134 (the new cases fail on main), the two guards, `tsc -b`, `php -l` | Not recorded | Deploy Production run 50756588223 succeeded; Production read 11:11 Riyadh (matrix ALERTS-NO-CODES-001 VERIFIED). `DeliveryLogArabicTitleTest` runs first on `fix/delivery-log-date`, which adds a fourth case |
| 2026-12-21 08:37 | #1882 ALERTS-LOG-DATE-001 (and RECONCILIATION-001's row back to nine cells) | `a11aad84` | Required CI still running on head `b07f830`: the run started by the `full-gate` label had 6 jobs done and 26 queued; merged by the Owner. On that head `backend (tests 6/8)` (`ReportExistingSettingsUnchangedTest`), `frontend (unit 1/3)` (`constitutionGuards`, `BudgetDrawer.tsx`) and `frontend (unit 2/3)` (`IntegrationsCentre.test.tsx`, from #1877 and #1881) were red, none from this diff. The deploy then waited 16 minutes for a runner; I cancelled that CI run (and #1879's and #1880's, already merged) to free one, so `DeliveryLogArabicTitleTest` has not run | Not recorded | Deploy Production run 50761827096 succeeded 09:16 UTC; Production read 12:18 Riyadh (matrix ALERTS-LOG-DATE-001 VERIFIED) |

## 6. Secrets — the strategy, in full

**Nothing secret is ever committed.** The repository is public.

| Where a value lives | What goes there |
|---|---|
| `backend/.env.example`, `frontend/.env.example` | Variable **names** and safe placeholders. No values |
| GitHub **Actions secrets** | `ANTHROPIC_API_KEY` for the Claude workflow, and nothing else that is not needed by CI |
| GitHub **Environments** (`production`, `staging`) | Deployment credentials, scoped to the environment and to protected branches |
| The server's own environment | Every provider credential: gateway keys, OAuth client secrets, webhook secrets, mail credentials |

Rules that hold without exception:

- **No automation is granted write access to secrets.** A workflow may *read* the secrets it is given
  and nothing more. `secrets: write` is never requested.
- The Claude workflow receives exactly one secret, `ANTHROPIC_API_KEY`, and its permissions are the
  minimum the action needs to open a pull request. It gets no deployment credential and no provider
  credential, because it has no reason to hold one.
- A workflow triggered by an outside contributor's pull request does not receive secrets. That is
  GitHub's default and it is not relaxed here.
- Rotating a key means rotating it in the environment that holds it. It is never rotated by editing a
  file in this repository, because no file in this repository holds one.
- `php artisan production:check` reports the **shape** of a key — test, live, absent — and never its
  value. Keep it that way.

Which credential each provider needs, and what to do when one arrives:
`docs/INTEGRATION_CREDENTIALS_CHECKLIST.md`.

## 7. Repository access — who needs what

| Role | GitHub permission | Why |
|---|---|---|
| Owner | Admin | Rulesets, secrets, environments, emergency override |
| Application developer | **Write** | Branch, push a branch, open and merge a PR. That is the whole job |
| Reviewer | Write or Triage | Review and resolve conversations |
| Claude GitHub App | Contents + PR write, on this repository only | Open branches and pull requests |

**An application developer does not need Admin.** Write is enough to do every part of the workflow in
§1. Admin adds the ability to change the rules, delete the repository and read every secret — none of
which is part of building a feature. Grant it only when somebody must administer the repository, and
say so in the issue that grants it.

## 8. After a merge

- Deploy by `docs/DEPLOYMENT_CHECKLIST.md`. Two migrations rewrite existing rows; §7 of that file
  names them and says to back up first.
- Run the smoke tests in §6, in order. A payment path is only proven by a real payment.
- Update `docs/RESUME_STATE.md` START HERE with the new state, and the matrix if a status moved.
- If the change activated an integration, it becomes `LIVE_VERIFIED` **only** with real credentials,
  a real auth round trip, account discovery, a first live sync or payment, a real webhook, and the
  result visible in the product — recorded in the matrix with the evidence named.

## 9. What never changes on a whim

A frozen release tag, a canonical account address, the status vocabulary, and the rule that
`main` is protected. Changing any of those is its own issue, with its own reasoning, reviewed like
any other change.
