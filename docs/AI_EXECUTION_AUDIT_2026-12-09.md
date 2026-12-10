# AI execution audit — read from `origin/main` b84cc1e23 (2026-12-09)

Method: the code only (adapters, `CapabilityMatrix`, `ExecutionGate`, `ProposalAction`, MCP tools, config). No Production call and no test
account was available to this session, so **nothing below is LIVE_VERIFIED**. `CapabilityMatrix::VERIFIED` is empty by design.

## 1. Platforms

| Platform | Write adapter | Read-back | Execution switched on (config default) | Status |
|---|---|---|---|---|
| Meta | yes | yes | yes (`meta,google` default; Production list set by `production-agent-execution.yml`) | TESTED (CI, Http::fake), not live |
| Google Ads | yes | yes | yes | TESTED; lifetime budget PROVIDER_RESTRICTED in the adapter; ad-group budget unsupported |
| TikTok | yes | yes | enabled on Production by workflow `enable` | TESTED; live read-back reported once, no ledger evidence in `VERIFIED` |
| Snapchat | yes | yes | NOT in Production list until a reversible test on a named account | TESTED; blocked by the Owner's gate |
| YouTube Ads | none (a Google Ads surface; no separate adapter) | no | no | MISSING |
| X Ads | none | no | no | MISSING (official write docs not yet read) |
| LinkedIn Ads | none | no | no | MISSING (official write docs not yet read) |
| ChatGPT Ads | none | no | no | MISSING; the official API documents pause and activate only |

## 2. Operations (ProposalAction vocabulary = 12)

| Operation | Backend | MCP | Automation | Frontend | Status |
|---|---|---|---|---|---|
| pause / resume | yes | yes | yes (`auto` runs direct) | yes | TESTED |
| daily budget | yes | yes | yes | yes | TESTED |
| lifetime budget (campaign / ad set) | yes (#1626) | yes | not a rule action | no UI | TESTED; Meta, TikTok, Snapchat only |
| rename, bid strategy, schedule | yes | yes | no | partial | TESTED |
| targeting, placements, creative binding | yes | yes | no | no | TESTED |
| create ad set / create ad (paused) | yes | yes | no | no | TESTED |
| archive, delete, duplicate, destination | adapters only | **no** | no | partial | PARTIAL (not in the proposal vocabulary) |
| restore a change | yes | yes | no | no | TESTED |
| standing owner mandate (#1627) | REST only | **no** | applies to all proposals | **no** | TESTED (CI), UI and MCP missing |
| project / platform / account spend caps | **none** | no | no | no | MISSING |
| cross-platform rebalance by performance | **none** | no | no | no | MISSING |
| one-command optimise / bulk plan | `preview_change_plan` for existing requests only | partial | no | no | PARTIAL |
| continuous analyse-execute-verify-measure loop | **none** | no | rules run on a schedule, no re-optimise on measured effect | no | MISSING |
| budget conservation across a rebalance | **none** | no | no | no | MISSING |

## 3. Restrictions read in the code

- `lowersSpend()` is true for `pause` only: every other action waits for a person unless an active mandate (#1627) covers it. With a mandate the wait is the owner's recorded grant.
- `ExecutionGate` stops everything for a platform missing from `agents.execute_providers` (Snapchat today). Intended, until a reversible test.
- Trust ladder (`TrustLadder`) still covers only pause and budget-decrease classes; a mandate sits beside it, not inside it.
- `CapabilityMatrix::CONVERSATION` is a closed map: an operation absent from `ProposalAction` is unreachable from MCP, agents and automation alike, which keeps them on one engine but also caps all of them at 12 actions.

## 4. Gaps, in the order they should be closed (each its own bounded PR)

1. Grant, read and revoke the mandate from MCP (owner-only, preview then confirm token).
2. Project, platform and account spend caps as records the rules and the proposal path read.
3. Cross-platform rebalance planner: pool = remaining budget only (never money already spent), decrease first, read the decrease back, only then raise; refuse a plan whose raises exceed the freed amount; use cost per result by objective, not ROAS alone, with each platform's own attribution window labelled.
4. One command that plans, then executes under the mandate, then verifies and records the plan for restore.
5. Continuous cycle: a scheduled job that re-measures after the platforms' learning period and re-plans, with a mismatch stopping it.
6. UI for the mandate and the plan; automation actions for lifetime budget and rebalance.
7. LinkedIn, X and ChatGPT Ads adapters from their official documentation (not guessed).
8. A reversible live test per platform on an account the Owner names, then `CapabilityMatrix::VERIFIED` lines with evidence.

## 5. Counts (from the tables above)

- Platforms with a write adapter: 4 of 8 listed (Meta, Google, TikTok, Snapchat). With execution switched on in Production: up to 3.
- Operations in the matrix reaching the end-to-end scenario: 0 of the 6 scenario steps that need a planner (rebalance, conservation, ordered decrease-then-increase, one-command, continuous loop, caps).
- LIVE_VERIFIED operations: **0**.

## 6. Status update, read from `origin/main` on 2026-12-10

Gaps 1 to 5 of section 4 were closed by pull requests merged after this audit was written. Sections 1 to 5 describe `b84cc1e23` and stay as the record of that moment. This update reads only the commit titles and numbers on `main`; nothing here is live-verified.

- Gap 1, mandate from MCP: #1635 (MANDATE-MCP-010).
- Gap 2, spend caps on project, platform, account and campaign budgets: #1638 (SPEND-CAPS-013).
- Gap 3, cross-platform rebalance: #1636 (REBALANCE-011), with #1637 (READBACK-META-012, REBALANCE-RECOVERY-012).
- Gap 4, one command that plans then executes: #1644 (OPTIMIZE-014, by its title).
- Gap 5, a mandate keeps the project's budgets balanced on its own: #1646 (CONTINUOUS-015).
- Gaps 6 to 8 (mandate and plan UI, LinkedIn/X/ChatGPT adapters, a reversible live test per platform) were not re-read here. Treat them as open until a session reads the code.
- LIVE_VERIFIED operations remain 0 until the Owner names a test account.


## 7. Status update, 2026-12-10 (late)

- **Gap 6, the UI:** mandate (#1654), spend caps (#1655, #1656) and the rebalance plans (#1658, read only) are on the Approvals page. The mandate card was read on Production in the Owner's browser (VERIFIED); the caps card was read in its empty state (PARTIAL: set and lift change real limits and were not exercised).
- **Emergency stop:** no separate switch was built, and that is a decision, not a gap. «سحب التفويض الآن» on the mandate card revokes the mandate at once; every change a rule, a rebalance step or the continuous cycle would make then waits for a person's approval, and `agents:optimize-continuously` starts nothing without an active mandate. A second kill switch over the same state would be a duplicate. What it does not do is cancel a request already waiting for a person: those expire after 24 hours or are rejected by hand.
- **Gap 7, write adapters for X, LinkedIn and ChatGPT Ads:** not built. They need each platform's official write API, credentials with write scope and a reversible live test on an account the Owner names. A guessed adapter would be fabrication, so these stay `BLOCKED_EXTERNAL_CREDENTIALS`. The capability matrix keeps showing «بلا ربط كتابة» for them on the live page.
- **Gap 8, the reversible live test:** needs an account and a test ad the Owner names; no real budget is changed for a test. `LIVE_VERIFIED` stays 0.
