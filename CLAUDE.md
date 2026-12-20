# CampaignsHub — session bootstrap

**`origin/main` on `https://github.com/digitalalharbi/CampaignsHub` is the single source of truth.**
Not a local branch, not a worktree, not anything said in an earlier conversation. Where memory and
Git disagree, Git is right and memory is stale.

## Start of every session

```bash
git fetch origin
git log --oneline -10 origin/main
git status
```

Then read, in this order — they are the project's own record and they outrank any recollection.

**Six of them are loaded automatically, and the rest are read on demand.** The difference is not a ranking of
importance; it is a budget, and §Context budget below says why it exists and what each one costs.

Loaded into every message (`@`):

- @docs/PERMANENT_REQUIREMENTS_AND_EXECUTION_GUARD_2026-10-22.md — **READ FIRST.** The Owner's permanent
  execution guard: §0 the product and the eight fundamental rules, §1 sources, precedence and the canonical
  statuses, §2 the acceptance mechanism, §17 the completion gate, §18 the session-start instruction
  (~2,700 tokens)
- @docs/RESUME_STATE.md — the live state, under the top **CURRENT STATE** block, and the roster of registered binding families (~3,700 tokens)
- @docs/PROJECT_STATE.md — the recovery checkpoint: last verified commit, open pull requests, the
  commands that verify, the safe next action (~1,600 tokens)
- @docs/MASTER_EXECUTION_CONTRACT.md — the standing contract for how work is accepted (~5,700 tokens)
- @docs/CHANGE_MANAGEMENT.md — how a change gets from an issue to production (~2,100 tokens)
- @docs/ENGINEERING_GUIDE.md — architecture, tenancy, security, frontend and the definition of done (~1,600 tokens)

Read on demand — **open these yourself, with a tool, at the point you need them.** Every one of them still binds;
what changed on 2026-11-06 is *when* it is read, never *whether* it applies. Each row carries its measured size
and why it is not `@`-loaded, and nobody should add an `@` here without reading §Context budget first:

| Document | What it is | Size | When to read it |
|---|---|---|---|
| `docs/PERMANENT_REQUIREMENTS_INDEX_2026-10-22.md` | §3–§16 of the guard: the per-module requirement index — portals and tenancy, navigation, campaigns, analytics, reports, stores, tracking, attribution, creatives, agency operations, budgets, integrations, client reports, production operations | 26 KB · ~6,600 tokens | **It binds exactly as it did when it was one file.** Whole, when planning a batch that spans modules; otherwise the sections for the modules you are touching. The guard's rules kept their `@`; this index is what moved |
| `docs/REQUIREMENTS_TRACEABILITY_MATRIX.md` | Every requirement, its status, its commit, its tests. The only status ledger | **2.3 MB · ~567,000 tokens** | **Never open whole.** `grep` it for the requirement you are working on — `grep -n 'REQUIREMENT-ID' docs/REQUIREMENTS_TRACEABILITY_MATRIX.md`, then read around the hit with `sed -n`. Opening it costs more than half the context window |
| `docs/OWNER_OBSERVED_DEFECTS.md` | The Owner's observed defects | 212 KB · ~53,000 tokens | `grep` it the same way. Never `@` it |
| `docs/RESUME_STATE_HISTORY.md` | Every earlier `RESUME_STATE` checkpoint, verbatim | 177 KB · ~44,000 tokens | When you need the reasoning behind something already landed, or a requirement's state at a date |
| `docs/INTEGRATION_CREDENTIALS_CHECKLIST.md` | Every provider, its variables, its URLs, its state | 28 KB · ~7,100 tokens | When you touch a provider, a credential or an integration |
| `HANDOFF_MANIFEST.md` | The map: architecture, portals, setup, integration readiness | 18 KB · ~4,400 tokens | When you need the shape of the system rather than its state |
| `docs/PRODUCTION_HANDOFF.md` | What exists, what does not, and the money rules | 10 KB · ~2,600 tokens | Before touching money, billing or a payment path |
| `docs/CampaignsHub_MASTER_EXECUTION_COMPLETE_v2.2_2026-11-13.md` | **The latest binding reference (Owner, v2.2, 2026-11-13).** It adds to the 2026-11-11 reference and the SaaS contract below and replaces only what it contradicts: AU-001, GEO-001, MEDIA-ALL-001, FIN-PLUS, GATE-ALL, MOBJ M01–M10, §1–§2 LinkedIn/X diagnosis, §6 gates, §7 batches B0–B9 | 163 KB · ~40,700 tokens | At the start of a batch: the header addendum, GATE-ALL and the section of the batch being worked. Never `@` it |
| `docs/CampaignsHub_MASTER_FINAL_COMPLETE_2026-11-11.md` | **The Owner's unified, cumulative reference for every change from 2026-11-11.** Sections أ–ط are the binding corrections and the batch order (one small batch per order, then stop); Appendix A is the 16 tasks and the style guide that applies to every new string; Appendix B is the security contract in the next row | 82 KB · ~20,500 tokens | At the start of a batch: sections أ–ط whole, then only the task being worked. Never `@` it |
| `docs/rules/approved-notes.md` | **Binding, permanent (Owner, 2026-12-01).** The exact notes under every figure that carries money, every operational message, every budget file and every report, and the one place each is read from | 4 KB · ~1,000 tokens | Before writing or changing any note, footer, mail, export or report text |
| `docs/OWNER_NOTIFICATIONS_RULES_2026-11-12.md` | **Binding for every notification, alert and digest (mail and in-app).** The Owner's consolidated checklist of 2026-11-12: naming, the measured period (yesterday / last 7 complete days / last complete month, dates stated), performance before linking, measurement by each campaign's real objective, who may be notified, causes only with evidence, external recipients, visual identity | 5 KB · ~1,300 tokens | Before touching any notification, alert, digest or their wording |
| `docs/CampaignsHub_SaaS_Structural_Security_And_Routing_Contract_2026-11-11.md` | The Owner's binding, cumulative structural and security contract (2026-11-11): layers, record types, «where does it go», P0 security 1–15, scenarios S01–S22, batches A–F. Its audit and per-scenario state: `docs/SAAS_STRUCTURE_AND_REQUEST_ROUTING_AUDIT.md` | 30 KB · ~7,500 tokens | Before touching a portal, a workspace boundary, a public intake, a registration, an invitation, the requests inbox or the influencer domain |
| `docs/DEPLOYMENT_CHECKLIST.md` | The deploy, the smoke tests in §6, and the two migrations in §7 that rewrite existing rows | 11 KB · ~2,800 tokens | Before every deploy, and before writing a migration. `docs/CHANGE_MANAGEMENT.md` §8 sends you here and that is unchanged |

Work from what those say. If a document contradicts the code, the code is the fact and the document
is a defect worth fixing.

## Context budget — measured 2026-11-06

An `@` reference does not point at a document. **It loads the whole file into the context of every message of every
session**, so its cost is its size multiplied by the length of the conversation, and almost all of that is the same
bytes read again on every turn.

This file used to `@` ten documents. Measured from disk on `origin/main` that morning:

| Document | Bytes | ~tokens, on every message |
|---|---|---|
| `docs/REQUIREMENTS_TRACEABILITY_MATRIX.md` | 2,268,883 | ~567,200 |
| `docs/RESUME_STATE.md` | 188,349 | ~47,100 |
| `docs/PERMANENT_REQUIREMENTS_AND_EXECUTION_GUARD_2026-10-22.md` | 34,725 | ~8,700 |
| `docs/INTEGRATION_CREDENTIALS_CHECKLIST.md` | 28,298 | ~7,100 |
| `docs/MASTER_EXECUTION_CONTRACT.md` | 22,863 | ~5,700 |
| `HANDOFF_MANIFEST.md` | 17,619 | ~4,400 |
| `docs/PRODUCTION_HANDOFF.md` | 10,258 | ~2,600 |
| `docs/CHANGE_MANAGEMENT.md` | 8,223 | ~2,100 |
| `docs/PROJECT_STATE.md` | 6,291 | ~1,600 |
| `docs/ENGINEERING_GUIDE.md` | 6,222 | ~1,600 |
| **Total `@` autoload** | **2,591,731** | **~648,000** |

**That is 65% of a one-million-token context window spent before anybody types a word** — and spent again on every
message after it. The matrix alone was 87% of it: 2.3 MB of historical record, re-read on every turn, to answer
questions that a `grep` answers in a few hundred tokens.

The rule, and it is the owner's policy in `~/.claude/CLAUDE.md` §7 as well as this file's:

- **Total `@` autoload stays under ~15,000 tokens**, unless keeping a safeguard in front of every message costs
  more — and then the safeguard wins and the excess is named. It is now **~17,300**, and the ~2,700 of that
  which is the execution guard is the deliberate overrun: unhooking it would have put the total at ~14,600 and
  left the eight fundamental rules, the canonical statuses and the acceptance mechanism dependent on a session
  remembering to open a file. The guard was split instead, so the rules kept their `@` and the ~6,600-token
  requirement index did not. **The next lever, if this has to come down further, is
  `docs/MASTER_EXECUTION_CONTRACT.md` (~5,700):** its first eleven sections are the binding contract and its
  three addenda are product specification, so it splits along the same line. That is a separate change.
- **Never `@` a changelog, a traceability matrix, a requirements index, a defect log or any file over ~20 KB.** Name
  it in the read-on-demand table above instead, with its size, so the next session knows what restoring the `@` would
  cost.
- When a document must be read every session *and* is large, **the document is the defect**: split the live part out
  and `@` that. `docs/RESUME_STATE.md` was split that way on 2026-11-06 — the live checkpoints stayed, the earlier
  record moved verbatim to `docs/RESUME_STATE_HISTORY.md`, and nothing was edited or deleted.

**What this change does and does not claim.** The figures above and below are the measured weight of what loads
on every message, before and after — `wc -c` on the files themselves. They are not a claim about consumption:
**what this actually returns can only be measured on later sessions**, because the realised cost of context is
its weight multiplied by how long a conversation runs, and neither that nor the cache behaviour is measured
here. Do not restate the before/after as a percentage saved on a bill.

**Honest limit of these figures.** The token counts are derived from file size at roughly four bytes to the token, so
they carry about ±15%. The exact tokenisation is not measured here, and the point does not depend on it: the error bar
is a few per cent of a number that is two orders of magnitude too large.

## The owner's global policy, and what this repository overrides

`~/.claude/CLAUDE.md` carries the owner's operating policy for every project. **This file outranks it
on anything it addresses** — it fills gaps, it never overrides a decision made here. Two differences
are deliberate and binding:

- The global policy prefers a Claude Code cloud/remote session for long unattended work. **Not
  here.** The execution policy above is the decision: GitHub never invokes Claude or Anthropic for
  development, so the long-running path in this repository is the container plus CI/CD.
- The global policy asks for durable progress in `docs/PROJECT_STATE.md`. Here that file is the
  mechanical checkpoint only, and it sits *below* the matrix and `RESUME_STATE` in the order above.

One part of it is **adopted here rather than overridden**: §7, the context budget. §Context budget above is this
repository's own statement of it, with the measurement that made it necessary.

## Execution policy — owner decision, 2026-08-20

**ALL PRODUCT DEVELOPMENT EXECUTION HAPPENS DIRECTLY FROM THE CLAUDE CODE CONTAINER.**

**GitHub is source control, CI and deployment only. GitHub must never invoke Claude or Anthropic for
development.**

`AUTOPILOT-001` and `AUTOPILOT-CONTINUOUS-CHAIN-001` are cancelled and are no longer product
requirements. Do not build a replacement.

Both model-invoking workflows are disabled in the tree rather than deleted, so the decision is
visible where somebody would otherwise re-add it by accident:

- `.github/workflows/campaignshub-autopilot.yml` — the scheduled path. No `schedule`, no `develop`
  job.
- `.github/workflows/claude.yml` — the `@claude` mention path. Its four event triggers are gone, so
  writing `@claude` on an issue or a review does nothing.

Neither file contains `anthropics/claude-code-action`, `ANTHROPIC_API_KEY`, any `secrets.`
reference, or any `uses:` at all. Each keeps a manually dispatched no-op that states the position.

`scripts/autopilot/test-autopilot.sh` fails the build if either workflow regains an automatic
trigger, the action, the key, a secret reference or any action invocation — and separately asserts
that `ci.yml`, `deploy-production.yml` and `production-diagnostics.yml` still have jobs, so the
cancellation cannot be achieved by breaking the workflows that do real work.

The cycle is: change real product code in the container, test locally, commit, push, CI, merge,
deploy, verify, continue to the next unit.

Everything else in this document remains binding: Git outranks the matrix, which outranks
`RESUME_STATE`; VERIFIED work is never redone without a proven fail-first defect; nothing is claimed
LIVE_VERIFIED without real operational evidence; no change reaches `main` except through a branch, a
pull request and green CI; and backend rows or green API tests are never completion on their own — a
data feature is done when the chain reaches the rendered UI and, where possible, live evidence.

## Fast and economical execution — owner decision, 2026-11-13

Goal: the least time and tokens to a published, verified fix, without dropping a requirement or lowering quality or security. Nothing here weakens a gate, the matrix or the status vocabulary.

- **Model:** Sonnet by default, Opus only for proven complexity. No automatic subagents, no open-ended sessions. A new agent only to fix a proven stall.
- **Read less:** Git state and the files of the task only. Do not re-read long references or redo VERIFIED work without a reproduced defect.
- **Batch:** superseded by the 2026-12-10 decision below — compatible low-risk changes ride together in one consolidated branch and PR. Security, finance, results, alerts, sensitive migrations and any high-risk change still stay separate PRs.
- **Test:** targeted local tests for the touched files, then the full required CI. Never skip a gate; never re-run green tests without a reason; use safe parallelism and caches where supported, without weakening a test.
- **CI failure:** diagnose the specific cause, fix it, do not re-run at random.
- **Merge and deploy** through the Lander when conditions and permissions are met; never deploy twice, never wait for checks that are not required.
- **Monitoring:** alert only on a stalled queue, a failed deploy or real risk. Successes go to the progress panel, not to messages.
- **Docs:** matrix and `docs/RESUME_STATE.md` with the smallest necessary diff, evidence kept.
- **After each batch:** a short report (done, tests, PR/merge, deploy and verification, remaining). Superseded for ordinary in-scope work by the 2026-12-10 decision below: do not stop after a batch while independent executable work remains.
- **Measure, never estimate as fact:** record wait time, CI time, run count and tokens per batch before and after any speed change. 2026-11-13 baseline: serial landing averaged 49 min per PR (7 landings: 81, 44, 78, 44, 10, 40, 47); 26 PRs were queued.

## Direct execution and consolidated delivery — owner decision, 2026-12-10

Owner instruction: execute the whole approved scope from the current Claude Code session without stopping after each feature, PR or merge.
This changes **only** the repeated stop after every batch, the size of low-risk batches and the merge route when the Lander is unreachable.
Every test, security, permission, tenancy, report-preservation and production-protection requirement stays binding.

- **No stop after each batch.** Review `origin/main`, pick the next independent executable work yourself, and continue until none remains within the session's permissions and resources. Do not ask which page or feature is next; ask only for a real blocker, a risk to production or a mandatory approval.
- **Consolidated delivery (Single Execution Session).** Compatible low-risk changes — shared components, UX work, their tests and their documentation — go in one branch and one PR. The earlier 4–5-change cap is lifted, provided the PR stays reviewable, testable and restorable. Security, finance, report-figure and sensitive-migration changes stay separate PRs, but are worked in the same run, not after a new order.
- **Docs ride with code.** No docs-only PR when the same branch ships code; record the ledger rows in that PR.
- **Backend without a local PHP/PostgreSQL.** Develop the code and tests on the branch and run them in GitHub Actions (`ci.yml`, `backend-full-suite.yml`: PHP 8.4, PostgreSQL 16, Redis). Read the real logs and fix; never claim a test passed that did not run.
- **Merging when the Lander is unreachable.** Use GitHub's protected path — a regular merge, auto-merge or the merge queue — only after: no conflicting Lander run or merge, the branch updated with `main`, every required CI check green, review requirements met, and no unmet Owner Approval Gate. **Never** an admin bypass, a force merge, a direct push to `main`, or a weakened branch protection, check or security control. If the environment's permissions stop the merge, prepare the PR and name the real blocker; keep working on the rest.
- **CI time is work time.** While checks run, do independent work; do not push to the branch while a CI run is in flight unless it must be restarted anyway; do not re-run green checks.
- **External blockers** (a platform approval, an API scope, a missing credential): build every part that does not depend on it, state exactly what waits, never present it as complete, and carry on.
- **Messages.** No long recurring reports; report a blocker, a production risk or a mandatory approval.
- Still forbidden: re-enabling Claude Autopilot or any GitHub Action that calls Anthropic (see the execution policy below).

## How work reaches main

Every change — human or agent — takes the same path:

```
issue / change request → branch → implementation → tests → PR → CI green → review → merge
```

- Branch naming for agent work: `claude/<issue-number>-<short-slug>`, or a plain
  `fix/…` · `feat/…` · `chore/…` when the change did not start from an issue.
- **`git fetch origin` first, always**, and branch from the freshest `origin/main`. A local checkout
  that disagrees with GitHub is stale, not authoritative.
- After every merge, fetch again and take that as the state for the next piece of work.
- **Merges go through the Lander, one at a time; do not merge a PR yourself.** Every branch must be up to date with `main`, so a merge outside the queue sends the PR in progress through about an hour of CI again. Add the branch with `~/Developer/ch-scripts/lander/lander.sh add <branch> "<title>"`; `lander.sh status` shows the queue. `ch-scripts/` lives beside the repository and is not tracked in it. If you cannot reach it, the 2026-12-10 decision below applies.
- **No direct push to `main`.** The branch is protected. An emergency override is possible for the
  owner and must be documented afterwards in `docs/CHANGE_MANAGEMENT.md` §Emergency.
- A PR fills in the template honestly: root cause, scope, tests, security, tenant isolation,
  migrations, integrations, deployment, rollback, evidence.
- After a merge that changes a requirement's status, update `docs/RESUME_STATE.md` and
  `docs/REQUIREMENTS_TRACEABILITY_MATRIX.md` in the same PR.

## Status vocabulary — use it exactly

| Status | Meaning |
|---|---|
| `VERIFIED` | Built, tested and proven here, with the evidence named |
| `IMPLEMENTED_NOT_VERIFIED` | Written, not yet proven. Not done |
| `READY_FOR_CREDENTIALS` | Complete. Supply the credential and it runs |
| `READY_FOR_CONFIGURATION` | Complete. Awaiting a decision, not a credential |
| `BLOCKED_EXTERNAL_CREDENTIALS` | Waiting on a credential only the operator can obtain |
| `BLOCKED_OPERATIONAL_EVIDENCE` | Code ready; missing evidence from a real environment |
| `LIVE_VERIFIED` | Real credentials **and** a real auth round trip **and** account discovery **and** a first live sync or payment **and** a real webhook **and** the result visible in the product |

**Never write `LIVE_VERIFIED` without that external evidence.** Nothing in this system holds it
today, for any provider, including the payment gateway — that is a statement about credentials, not
about completeness.

## Standing rules

- **Do not redo VERIFIED work** without a defect proven first. Prove it fail-first, then fix it.
- Passing tests are not proof of completeness; documentation is not a substitute for code. Do not
  report a task complete that has not been run.
- Honest states everywhere: nothing is recorded as sent, connected or paid without a real verified
  provider response.
- Never commit a secret. Never put a credential in the repository. `.env.example` carries variable
  names and safe placeholders only.
- Development-only affordances (dev OTP codes, portal dev tokens, `/dev/status`) stay hard-gated off
  in production.

## Project lifecycle — permanent rules (Owner, 2026-11-15)

Read `docs/rules/project-lifecycle.md` (10 rules, binding) before touching projects, clients, aggregation, alerts,
notifications, digests, syncs or pickers. In short: project status changes only through
`ProjectLifecycle::transition()`; everything that selects projects uses the one «live projects» source
(`LiveProjects` / `Project::live()` / `live_projects` view = active + paused); client state never affects spend;
data-changing ops are id-scoped, dry-run first, reversible, with before/after snapshots.

## Language and page standard — owner decision, 2026-12-12 (permanent)

Owner: «لهجة سعودية بيضاء، مهنية وتسويقية، بنفس أسلوب النظام الحالي». It binds every new or changed
string in every portal, page, report, mail and notification.

- One dictionary: `frontend/src/lib/voice/glossary.json` (`approved` to use, `retired` never on screen;
  guarded by `lib/noForbiddenTerms.test.ts` and `tests/Unit/VoiceGlossaryTest.php`). Add words there.
- No heavy colloquial, no literal translation, no unneeded technical terms.
- A page has a clear header, a short title, understandable detail, visual indicators and a direct action.
- Present in this order: result, comparison, note, required action.
- Statuses: «تم التنفيذ» · «يحتاج إجراء» · «بانتظار الموافقة» · «جارٍ التحديث» · «تعذّر التنفيذ» · «عرض التفاصيل».
- Keep every existing feature and report; wording changes never rename variables, API keys, columns or metrics.
- Navigation (NAV-SECTIONS-001): the rail holds main categories; a category's pages are tabs in the page.

## Additive only — owner decision, 2026-12-12 (permanent, binding)

**Develop the system and add to it. Never change what was already approved.** This outranks the language standard above
and every improvement brief.

Never modify, redesign or change the behaviour of:

- **Email:** templates, design, content, sending, scheduling.
- **Reports:** saved reports, report links, design, figures, metrics, filters, data sources.
- **The approved visual identity and components** of reports and email.
- **Historical data, integrations, permissions and existing functions.**

New work is added beside the existing services, never in place of them, and without affecting customers. A wording,
component or style change that reaches a report or an email is a change to it, however small. A shared component used by
a report counts as part of that report. Before merging, list the report and email files the change touches (the answer
should be none, or a purely additive hook); verify functional, numeric and visual parity before and after deploy, and say
which of the three was not verified. Routine steps need no confirmation; the safety and test gates still apply.
`backend/tests/Unit/ApprovedSurfacesGuardTest.php` fails when an approved email template or client report view changes.

### Amendment — owner decision, 2026-12-17 (permanent, binding; narrows «Additive only», never removes the protection)

The Owner explicitly authorised, in chat, **developing the live-link reports, the saved reports and the shared components they use**
under the design constitution (`docs/rules/design-constitution.md`). So the two sentences above that forbid altering a report or a
shared component «however small» now read: **a report surface may be redesigned and extended; its data may not change.**

What stays absolutely protected, with no exception and no chat instruction short of the Owner naming it:

- **Figures, metrics, formulas, filters, data sources and their results** — a report shows the same numbers before and after; compare
  them before and after deploy and say which of functional, numeric and visual parity was not verified.
- **Every existing `/r/` link, saved report and its historical result** — a link keeps opening, keeps its period and its scope; a saved
  report keeps the figures it was saved with.
- **Email** — templates, content, sending, scheduling stay approved as they are (the amendment covers report surfaces, not email).
- **Sync, integrations, permissions, ids, routes and historical data.**

How a report surface changes now: in the same PR as the shared component it uses, re-record that file's fingerprint in
`backend/tests/Unit/fixtures/approved-surfaces.json` (the guard still fails an unrecorded change), list the report files the change
touches, and keep `LiveReportPayloadIdentityTest` / `ReportExistingSettingsUnchangedTest` green — they are what proves the data did not move.

## Comprehensive execution brief — owner, 2026-12-12 (permanent; adds to the rules above, removes none)

**Audit, build, fix, test, merge, deploy, verify — without coming back for routine decisions.** A feature is complete only
when it works for a user on Production; a screen, an endpoint or green CI is not completion.

- **Side menu, in this order; sub-features live inside pages:** الرئيسية · الوكلاء · العملاء · الحملات · المحتويات ·
  المؤثرون · التقارير · المالية · العمليات · التكاملات. «المؤثرون» is still withdrawn by INFL-OFF-001; showing it again is
  the Owner's explicit call.
- **Build what was already agreed**, with real create / edit / execute (not read-only), through the platforms' official
  API and MCP within granted permissions; agents and automation act inside approved mandates and limits. No new ideas, no
  duplicate services, no empty pages or fake data.
- **Keep** every existing feature, datum, id, route, integration, delegation, permission, subscription, portal, account
  menu and platform-admin capability. Verify workspace isolation and backups before sensitive changes. No ad spend and no
  change to a client's campaigns for testing.
- **Every browser and screen:** Chrome, Safari, Firefox, Edge; iOS and Android phones — no overlap, no sideways scroll, no
  lost function. Verify on Production.
- **ChatGPT and Claude parity (target):** every capability a person has in the app is reachable over MCP — read, analyse,
  create, edit, optimise, execute, manage — never beyond that user's workspace, project, subscription, mandate and spend
  limits, enforced in the backend. Document any official platform limit that prevents parity.
- **Integrations:** every officially offered API/MCP capability, one account and authorisation per platform, no duplicate data.
  **Correction, owner 2026-12-12 — one Integrations centre, not a tools page.** No screen asks a person to paste a server
  address and key. API, MCP client and webhooks stay behind the scenes; the MCP server stays for ChatGPT, Claude and agents.
- **The comprehensive product reference is binding:** `docs/PRODUCT_REFERENCE_2026-12-12.md` (the ten categories item by
  item, protection rules and the review method). Read the section you work on before building; record each item's status
  in the traceability matrix.
- **Reports and email are the highest protection:** every `/r/` link is in use by clients. Never alter a link, figure, metric, filter,
  data source, formula, id, a saved report's result, or the email system. A report's design and components may be developed under the
  2026-12-17 amendment above, with its data unchanged.
- **Delivery:** existing GitHub Actions, auto-merge and server only; no paid extra services, Codespaces or Anthropic API.
  Batch compatible changes; separate high-risk ones; record an external blocker and continue with the rest.

## Design constitution — owner decision, 2026-12-17 (permanent, binding)

Every page and component follows `docs/rules/design-constitution.md` (summarised in `AGENTS.md`): the four design principles
(daily measure, performance by objective, smart cards, visual intelligence) and their mandatory standards. It adds to the
rules above and removes none; «Additive only» still protects approved reports and email. One definition of every metric and
one shared component for analytics, live reports and saved reports. Guarded by `frontend/src/styles/designConstitution.test.ts`.

## Stack, in one line

Laravel 12 · PHP 8.4 · PostgreSQL 16 · Redis · Sanctum SPA cookie auth · DDD under `app/Domains/*`
— and React 19 · TypeScript strict · Vite · TanStack Query · Tailwind v4, Arabic-first RTL with a
complete English mirror. Four portals behind one `/login`. Details: `HANDOFF_MANIFEST.md` (read on demand).

## Running and verifying

```bash
cd backend  && php artisan test && vendor/bin/pint
cd frontend && npm run typecheck && npm test && npm run lint && npm run build
cd frontend && npm run gate > gate.log 2>&1; REAL_GATE_EXIT=$?
```

`REAL_GATE_EXIT` must be captured on its own line. Piping the gate into `tail` gives you `tail`'s
exit code, which is always 0, and that has produced a false green in this repository before.

## Permanent execution guard — read FIRST, every session

**This document keeps its `@`, and that is deliberate.** It is the one file whose rules decide whether work counts
as done, so it is in front of a session on every message rather than depending on somebody remembering to open it.
What it cost to keep is written in §Context budget above: it is ~2,700 tokens of a ~17,300-token autoload, which is
over the ~15,000 target, and the safeguard was ranked above the number.

It fits because it was **split, not shortened** (2026-11-06): §3–§16, the per-module requirement index, moved
verbatim to `docs/PERMANENT_REQUIREMENTS_INDEX_2026-10-22.md` and are read when you work on the module they
describe. **They bind exactly as they did when it was one file.** What stayed here is the part that has to be read on
every message — §0 and its eight fundamental rules, §1 precedence and the canonical statuses, §2 the acceptance
mechanism, §17 the completion gate, §18 the session-start instruction. Nothing was edited, and reassembling the two
files reproduces the original byte for byte.

`docs/PERMANENT_REQUIREMENTS_AND_EXECUTION_GUARD_2026-10-22.md` is the Owner's cumulative requirements index and completion gate. Every session: `git fetch`; read the guard, `docs/REQUIREMENTS_TRACEABILITY_MATRIX.md` (the only status ledger — `grep` it for the rows you are reconciling, never open it whole: it is 2.3 MB), `docs/OWNER_OBSERVED_DEFECTS.md` (212 KB — `grep` it the same way) and `docs/RESUME_STATE.md`; reconcile ALL open rows and PRs, not only the latest message; then execute the next highest-value bounded batch (code → tests → CI → merge → deploy → real Production verification → update the EXISTING ledger rows). A later explicit Owner correction overrides only the precise part it contradicts. Never mark VERIFIED without Production evidence; never redo VERIFIED work.

## Merging — owner decision, 2026-12-12 (permanent; replaces the Lander as the normal merge path)

**Build → test → GitHub auto-merge → deploy, while the next work continues.** No local worktree and no waiting for the Owner.

1. Open the PR with the full gate: `gh pr create … --label full-gate` (all three browsers run).
2. Enable it at once: `gh pr merge <n> --auto --squash`. The required checks are `backend`, `frontend` (which fails unless
   the browser gates passed) and `meta-owner-approval`; never merge past them, never use an admin bypass.
3. Start the next batch on its own branch. Batch compatible changes; keep high-risk ones in their own PR.
4. A conflict: merge `main` into the branch, resolve without dropping `main`'s lines, push; auto-merge stays armed.
5. After the merge confirm `Deploy Production` succeeded and Production answers; rerun a deploy that failed to connect.

## Owner authorization — continuous execution and Auto-merge (2026-12-11)

The owner authorised, in chat, continuous execution of the comprehensive development brief without stopping for ordinary decisions, and the use of GitHub Auto-merge for ordinary PRs that meet every protection. This does not widen any control:

- Auto-merge is enabled per PR only after the PR body follows the template; it merges only when CI is green and the Owner Approval Gate has passed. No admin bypass, no direct push to main, no weakened branch protection or CI.
- A PR that needs a mandatory owner approval (security, finance figures, migrations) waits for it; work moves on to independent items.
- Before a sensitive deploy the latest Production DB Backup must be green; a failed run is diagnosed and re-run first.
- Nothing is called verified without evidence from Production; the status vocabulary in the traceability matrix still applies.

## Data integrity constitution — owner decision, 2026-12-18 (permanent, binding)

Data rules are enforced at the SOURCE (aggregators, API, cache keys, exports), never by the interface alone. They outrank visual work.

1. **A period lists only what spent in it.** Campaigns, ad sets and ads appear in a window only if they spent in it, whatever the amount (`MetricsAggregator::byCampaign`, `EntityMetricsAggregator::byEntity`; unconverted spend still counts). A stopped one that spent stays. Surfaces built for active work (budgets, operations) may narrow further by their own nature, never widen.
2. **One rule for every surface.** Internal analytics, live links, saved reports' live parts, digests, dashboards and exports read the same set and the same arithmetic. A saved report keeps its stored snapshot and its link.
3. **Date, project and workspace are filters at the query.** Strict window bounds (timezone and currency aware); strict isolation by workspace, agency, client, project and bound account, also across caches, aggregates and exports, even when an ad account is shared. Where a row cannot be attributed to a project reliably, it is not attributed to one.
4. **GA4, Salla and Zid follow the date, project and data-source filters only — NEVER an ad-spend condition.** Store orders, sales, customers, products, site visits, events and sources can exist with no ad spend (organic, direct, repeat customers); they are never dropped from totals because nothing was spent. Spend gates only the lists of campaigns, ad sets and ads. History and cumulative totals never mix into a period's figures.
5. Enforced by regression tests (`MetricsAggregatorResultTest`, `EntityMetricsAggregatorTest` and the isolation suites); a change that breaks a rule here is rejected, not worked around.

## Anti-fragmentation and layout constitution — owner decision, 2026-12-18 (permanent, binding)

1. **No separate development.** A component is never changed without listing EVERY place it is used and developing them in the same change. A change that does not reach every related surface — internal analytics, live links, saved reports, dashboards, exports — is incomplete.
2. **One shared component, not a lookalike.** What analytics and the live / saved reports both show is one component imported by both. `frontend/src/styles/constitutionGuards.test.ts` lists each shared component, requires a single definition and requires every surface to import it; add a row there when a component becomes shared.
3. **Cumulative requirements.** Every earlier order stays open until implemented AND verified on Production in every related place; the unified record is `docs/ANALYTICS_UNIFIED_EXECUTION_MATRIX_2026-12-17.md`. Writing a rule, opening a PR or a green CI is never completion.
4. **The page never scrolls sideways.** Root-cause any component that crosses the viewport; contain tables and charts in their own container; a table scrolls INSIDE itself only when it must. Never cure overflow by hiding or clipping content. RTL and every width from 360 px up. Enforced by `frontend/e2e/page-no-horizontal-overflow.spec.ts` (every view of a live link, three widths) beside the existing per-page fit specs.
5. **Dates, projects and workspaces** keep the data integrity constitution above; a duplicated component without a reason is a defect.


## Disclaimers and methodology notes — owner decision, 2026-12-19 (permanent, binding)

The «remove explanatory text» rule of the design constitution **does not reach** disclaimers, the measurement and attribution methodology, or the notes a reader needs to interpret a result. The approved sentence is:

> ملاحظة: تُدار الحملات وفق منهجية قائمة على الأداء، وقد تختلف النتائج بحسب الفترة والمنصة ومصدر البيانات ونموذج الإسناد ومرحلة تعلّم الحملة.

1. **Shown, in words.** On analytics, the dashboards, live links, saved reports and printed reports, at the foot of the page or in the report footer. Never behind an icon or a tooltip, never clamped to part of a line; the long form stays behind «معرفة المزيد».
2. **Secondary type, readable and in the product's identity** — not a heading, not a warning colour.
3. **Not an analytical component.** No report section stands for it, so no report setting, template, composition or «hide» control can switch it off; the stored `enabled.short` flag is ignored on the server and in the interface.
4. **Every earlier approved note stays** (`docs/rules/approved-notes.md`: money notes, operational notes, the accounting note, the measurement and attribution limits). A note is read from its one source, never retyped.
5. Guarded by `frontend/src/styles/disclaimerGuard.test.ts`, `backend/tests/Unit/ReportDisclaimerNotHideableTest.php` and `DisclaimerTest`; a design or shared-component change that removes or hides a note fails them.

## Detail and sub-pages follow the main components — owner decision, 2026-12-20 (permanent, binding)

Any development of a main component that is not reflected in the detail pages and sub-pages tied to it is **incomplete**. The product keeps the same creative, professional standard however deep a person goes into it: smart cards with sparklines and change marks, comparisons, trends and funnels, contribution and ranking boards, creative tables and content previews, balanced and auto-aligned sizes, no repeated blocks or explanatory text (the mandatory disclaimers stay), no horizontal scroll.

1. **The inventory is the router, not the side menu.** `scripts/subpageInventory.mjs` reads `frontend/src/app/router.tsx` and writes `docs/SUBPAGE_INVENTORY_2026-12-20.md` (every routed page, its routes, whether it is built from the shared analytics components).
2. **One shared component, many surfaces.** Main pages, detail pages, live links, saved reports and the internal analytics use the same shared boards and one calculation; the date, project and platform filters travel into the detail page; a detail page never shows data outside the period; the figure of one item reads the same on its page, on its detail page and in the report under the same filters; project, workspace and permission isolation stay.
3. **Guarded.** `frontend/src/app/subpageParity.test.ts` fails when a NEW routed detail page uses none of the shared components, and when a recorded page (`src/app/subpageBaseline.json`) has since been brought up to the standard, so the list of old pages only shrinks.


## Measures by their nature — owner decision, 2026-12-20 (permanent, binding)

A rate read from the wrong base misleads: impressions → purchase reads 0.01% for a campaign that returns well. Every surface (analytics, dashboards, live and saved reports, store tabs, exports) states each measure from its own base:

| Measure | Formula |
|---|---|
| Click-through rate | clicks ÷ impressions |
| Ad conversion rate | conversions ÷ the comparable clicks |
| Store conversion rate | purchasing sessions ÷ all sessions |
| Checkout completion rate | purchases ÷ the comparable checkout starts |
| Ad return (ROAS) | attributed revenue ÷ ad spend |

1. Purchases ÷ impressions is never the headline success measure. The funnel's conversion rate starts at the first stage that is a visit or later (a click, a landing view, a cart, a checkout), never at the impression.
2. A drop between impressions and clicks is the click-through rate, not a leak: the funnel's «biggest leak» is looked for only between the stages after the impression.
3. A campaign is never called weak from one rate; its reading is tied to its objective, its cost per result, its return and its actual results.
4. A change against the previous period carries an arrow and a direction, and tells a relative change from a change in percentage points.
5. Guarded by `frontend/src/features/analytics/funnelMeasureRates.test.tsx`.

