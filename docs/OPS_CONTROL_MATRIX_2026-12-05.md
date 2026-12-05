# Operations control matrix — 2026-12-05

**What this is.** The Owner's request of 2026-12-05 (run every advertising operation from one conversation, real execution and
read-back, seven platforms) read against the code on `origin/main` `ebc0360`. It extends
`docs/OPERATIONS_CONTROL_AUDIT_2026-12-03.md`; the matrix stays the only status ledger. Nothing here is VERIFIED by being
written: a cell says what the code does, and the evidence column says what has been seen on a platform.

**How it was read.** Write capability per platform from the adapters themselves (`WriteAdapterRegistry`, `refusal()` per level
and action, dumped by script), the proposal vocabulary (`ProposalAction`), the executor (`CampaignWriteExecutor`), the MCP tool
list (`McpController`), and the approval gate (`ProposalService`).

## 1. The cycle and where it stops today

`request → analysis → action → approval → execution → read-back → record → answer`

| Step | Over MCP today | Gap |
|---|---|---|
| Request, analysis | `list_projects`, `list_campaigns`, `list_creatives`, `analytics_*`, `get_history`, `compare_targets`, `get_store_sales`, `get_budget*`, `get_rules` | integration state, sync state and reports are not readable from the conversation |
| Action | `propose_change`: **three** actions only — `pause`, `resume`, `set_daily_budget` — on a campaign, ad set or ad | rename, bid strategy, schedule, targeting, placements, creative, create ad set / ad / campaign are written in the adapters but cannot be proposed (`ProposalAction` is a closed list) |
| Approval | `decide_proposal` behind the `mcp:decide` token tick; the gateway's own rules | none found |
| Execution | `CampaignWriteExecutor` through `CampaignWriteService::perform` | **only for providers in `AGENTS_EXECUTE_PROVIDERS`** (Production: `meta, google`) |
| Read-back | `ExecutionVerifier` (Meta, Snapchat, Google Ads, TikTok) → `verified` / `mismatch` / `unverifiable` | LinkedIn, X, ChatGPT Ads: no write, so none |
| Answer | `list_proposals` / `decide_proposal` carry the outcome and the verification | — |

### `execution_not_enabled_for_provider`

It is not a fault. An approved proposal for a platform that is not in `AGENTS_EXECUTE_PROVIDERS` is recorded approved and then
stopped `blocked`, with nothing sent. It was only discoverable **after** the person had approved. This PR
(**OPS-CONTROL-EXEC-VISIBLE-001**) says it before: `propose_change` and `list_proposals` now carry an `execution` object —
`enabled`, `not_enabled`, or `no_write_adapter`, with the reason.

Switching a platform on is deliberately not code: the Owner's rule (`config/agents.php`) is one reversible write test per
platform on a real account (pause a running test ad, resume it, both confirmed on the platform), then
`AGENTS_EXECUTE_PROVIDERS=meta,google,snapchat,tiktok` in the server's env file. LinkedIn, X and ChatGPT Ads cannot be listed:
they have no write adapter, and `ExecutionGate` says so even if they are listed.

## 2. Platform write capability — what the adapters implement

`✓` = the adapter carries it. `—` = refused (the platform forbids it, or it is not built). Read from the adapters, 2026-12-05.

| Platform | Campaign | Ad set / group / squad | Ad | Create (paused) | Carried out from a conversation |
|---|---|---|---|---|---|
| Meta | pause, resume, rename, budget, bid strategy, archive, delete, duplicate, create ad set | pause, resume, rename, budget, schedule, bid strategy, archive, delete, duplicate, create ad, targeting, placements | pause, resume, rename, archive, delete, duplicate, creative | ✓ | pause / resume / budget — **enabled** |
| Google Ads | pause, resume, rename, budget, bid strategy, delete, create ad set | pause, resume, rename, delete, create ad, targeting | pause, resume, delete, landing URL | ✓ | pause / resume / budget — **enabled** |
| Snapchat | pause, resume, rename, budget, schedule, delete, create ad set | pause, resume, rename, budget, schedule, bid strategy, delete, create ad, targeting, placements | pause, resume, rename, delete, creative | ✓ | pause / resume / budget — **not enabled** (Owner's reversible test) |
| TikTok | pause, resume, rename, budget, delete, create ad set | pause, resume, rename, budget, schedule, bid strategy, delete, create ad, targeting, placements | pause, resume, delete | ✓ | pause / resume / budget — **not enabled** (Owner's reversible test) |
| LinkedIn | — | — | — | — | no write adapter |
| X | — | — | — | — | no write, by standing Owner rule |
| ChatGPT Ads | — | — | — | — | no write adapter |

Every cell above is `IMPLEMENTED_NOT_VERIFIED`: no Production write round-trip is on record for any platform
(`WriteCapabilityRegistry` derives the status from the platform's own id of a real write).

## 3. Functions the brief names, against what exists

| Brief | State | Where it stops |
|---|---|---|
| Accounts, campaigns, ad sets, ads — read | complete for the five platforms that sync them | LinkedIn, X, ChatGPT Ads read only |
| Pause, resume, budget — from the conversation | complete on Meta and Google; built, switched off on Snapchat and TikTok | Owner gate |
| Rename, bid strategy, schedule, targeting, placements, creative, landing URL | adapters complete; **not proposable** | `ProposalAction` is closed; each needs its own validated payload, permission and read-back — next batch |
| Create and launch a campaign | `LaunchPlanService` exists (paused by default, one claim per step) | not reachable from MCP; launching needs the Owner's explicit authorisation per account |
| Redistribute budget between platforms | possible as several `set_daily_budget` proposals | no single «plan» that is approved once and carries a cap; the no-raise-without-a-lifetime-cap rule is the Owner's |
| Targets, rules, approvals, alerts | rules: `save_rule`, `set_rule_enabled`, `list_automation_rules` ✓; approvals ✓; alerts not readable over MCP | alerts and tasks over MCP |
| Integrations: state, reconnect, sync, diagnose | not over MCP | needs a read tool; a reconnect needs the person's own platform sign-in and is never done by a tool |
| Reports, live links | not over MCP | read tool |
| Stores, KPIs, budgets | `get_store_sales`, `analytics_store`, `get_budget*` ✓ | — |
| Bulk operations | one proposal per target | a batch proposal with one approval and one row per target |
| No duplicates, no budget overrun | idempotency key on open proposals ✓; `ProposalRules` caps raises ✓ | — |
| Isolation of projects and clients | token confined to the person's projects (`ConfineMcpTokens`, `ProjectAbilities`); platform-owner tokens go workspace by workspace and are audited ✓ | no gap found |

## 4. What is built, in order

1. **This PR — OPS-CONTROL-EXEC-VISIBLE-001.** `ExecutionGate`; `execution` on `propose_change` and `list_proposals`; this matrix.
2. **Next — MCP-ACTIONS-002.** Extend the closed proposal vocabulary with `rename`, `set_bid_strategy`, `set_schedule`; each with a payload validated against the adapter, the capability's permission, and read-back. Targeting, placements, creative and create follow, one PR each, because each changes who is reached or what a person sees.
3. **MCP-OPS-READ-003.** Integration state, sync log and report links readable from the conversation.
4. **MCP-BATCH-004.** One approval over several targets, one result row each.

## 5. What only the Owner can do

- The reversible write test on a real Snapchat and TikTok account, then `AGENTS_EXECUTE_PROVIDERS` in the server's env file.
- Which real account and which test ad: a pause of a running ad is a change to a client's live spend, so it is never picked by this work alone.
- Launching a real campaign or raising a budget on a live account.
- Platform sign-ins: reconnecting `act_628943503215859`, and the work account's Page task for the Pages Meta does not list.

## MCP-PARITY-001 — coverage matrix (batch 5, 2026-12-05)

Acceptance standard: every row below has a tool, a test and, after deploy, a Production read. Status stays IMPLEMENTED_NOT_VERIFIED until that read.

| Function | MCP tool | Meta | Google | TikTok | Snapchat | LinkedIn / X / ChatGPT Ads |
|---|---|---|---|---|---|---|
| Read write options per entity | `get_campaign_write_options` | yes | yes | yes | yes | read only (no write adapter) |
| Pause / resume | `change_campaign`, `propose_change` | yes | yes | yes (enabled 2026-12-05) | gated: execution off | no adapter |
| Rename, budget, schedule | `change_campaign` | yes | yes | yes | gated | no adapter |
| Bid strategy, targeting, placements | `change_campaign` | per adapter | per adapter | per adapter | per adapter | no adapter |
| Creative bind, landing page | `change_campaign` | per adapter | per adapter | per adapter | per adapter | no adapter |
| New ad set / ad, duplicate | `change_campaign` | per adapter | per adapter | per adapter | per adapter | no adapter |
| New campaign (paused) | `create_provider_campaign` | per adapter | per adapter | per adapter | per adapter | no adapter |
| Launch plan (draft, publish) | `draft_launch_plan`, `publish_launch_plan` | yes | yes | yes | yes | no adapter |
| Integrations state, sync log | `list_integrations`, `list_sync_runs` | read | read | read | read | read |
| Sync now | `change_integration` | yes | yes | yes | yes | yes |
| Alerts: read, resolve, snooze, note, assign | `list_alerts`, `change_alert` | all | all | all | all | all |
| Budgets, clients, projects, team, reports | `change_budget`, `change_workspace`, `change_report` | all | all | all | all | all |
| Rules, proposals, approvals | `save_rule`, `decide_proposal(s)` | all | all | all | all | all |

Removing (archive, delete) is deliberately not offered. Not yet covered, next batches: platform console (subscriptions, plans, AI providers, FX rates, feature switches, health and failed jobs), connect and disconnect of accounts (a sign-in is the person's own), batch proposals across platforms (MCP-BATCH-004).

### MCP-PLATFORM-CONSOLE-001 (batch 6)

`platform_read` (23 console resources: workspaces, subscription, limits, add-ons, feature switches, tax, usage meters, plan migration, platform alerts, scheduled work, sync dead letters, mail, service requests, registrations, review accounts) and `change_platform` (11 previewed actions: workspace status, subscription, limits, feature switches at platform, plan and workspace level, add-ons, sync redrive, platform alerts, mail controls, service requests). Offered only to the platform owner's connection; secrets, payment collection and permanent deletion are not offered. IMPLEMENTED_NOT_VERIFIED. Still open: AI providers and keys settings (secrets), FX rates, account connect/disconnect, cross-platform batch.
