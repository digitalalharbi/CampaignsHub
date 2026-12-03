# Operations control audit — 2026-12-03

**What this is.** A read of where CampaignsHub stands against the Owner's brief «CampaignsHub — Full Advertising Control &
AI Operations» (2026-12-03): what is coded, what is switched on, and what has been seen working on Production. It is a
snapshot that points at matrix rows; the matrix stays the only status ledger. Nothing here is VERIFIED by being written.

**How it was read.** Code on `origin/main` `7e300fe`. Production, read-only, through the Owner's signed-in session and the
CampaignsHub MCP server on 2026-12-03 (20:25–20:40 Riyadh): `GET …/automation/catalog`, `…/automation/actions`,
`…/agent-proposals` and `list_automation_rules` on Karam Alnakhil, Fursato, Bardisi and 1kcoffee. No write was made.

## 1. Platform writes — what each platform can be asked to do from CampaignsHub

Every cell below is `IMPLEMENTED_NOT_VERIFIED`: the adapter exists and is tested against fixtures, and **no Production
write round-trip is on record for any platform** (`WriteCapabilityRegistry` derives the status; VERIFIED needs the
platform's own id of a real write). «Rules/assistant» is whether an approved proposal is carried out for that platform
(`AGENTS_EXECUTE_PROVIDERS`; Production answers `meta, google`).

| Platform | Campaign | Ad set / ad group / ad squad | Ad | Create (paused) | Rules/assistant execute |
|---|---|---|---|---|---|
| Meta | pause, resume, rename, budget, bid strategy, archive, delete, duplicate | + schedule, targeting, placements | pause, resume, rename, archive, delete, duplicate, creative | campaign, ad set, ad | yes |
| Google Ads | pause, resume, rename, budget, bid strategy, delete | pause, resume, rename, delete, targeting | pause, resume, delete, landing URL | campaign, ad group, RSA | yes |
| Snapchat | pause, resume, rename, budget, schedule, delete | + bid, targeting, placements | pause, resume, rename, delete, creative | campaign, squad, ad | **no** — Owner gate |
| TikTok | pause, resume, rename, budget, delete | + schedule, bid, targeting, placements | pause, resume, delete | campaign, ad group, ad | **no** — Owner gate |
| X | — (no write by standing Owner rule) | — | — | — | — |
| LinkedIn | — (no write adapter) | — | — | — | — |
| ChatGPT Ads | — (no write adapter) | — | — | — | — |

Not built for any platform: custom audiences and retargeting lists, pixel and conversion-event management on the
platform's side (CampaignsHub's own conversion destinations exist), account spend caps and billing on the platform
(CampaignsHub's spend limits are its own), partner access and permissions inside the platform.

## 2. Automation — why the rules did not act (Production evidence)

| Finding | Evidence (Production, 2026-12-03) | Cause | Batch |
|---|---|---|---|
| Every «إيقاف إعلان» rule matched and never acted | Karam: 83 ad-level pause matches since 29 Nov (Snapchat 49, Meta 34), all `unsupported_level`; Fursato: 57 since 18 Nov (Snapchat); the four ad rules end `matched_not_acted` | `RuleEvaluator` refused every ad target, and `CampaignWriteExecutor` carried campaigns and ad groups only — although all four write adapters pause an ad | **AUTO-RULES-AD-EXEC-001** (this batch) |
| `auto` rules wait for a person | `autonomy.pause = false` and `budget_decrease = false` on every project read; 4 Karam proposals pending since 2 Dec 23:40 UTC; 0 executed on the four projects | By design: autonomy is earned (record) and then granted by the Owner (`TrustLadder`). No grant exists | Owner decision |
| Snapchat and TikTok changes cannot be carried out | catalog: `execution_enabled` false for snapchat and tiktok | `AGENTS_EXECUTE_PROVIDERS = meta,google` until a reversible write test is done on a real account (AGENTS-EXEC-SNAPCHAT-001) | Owner — one paused-and-resumed test ad per platform |
| Campaign budget rules do nothing on Snapchat | Karam: 19 `budget_decrease` → `skipped_no_budget` | The budget sits on the ad squads; the engine reads it (`budget_source = ad_sets`) but does not spread the change over the squads | **AUTO-RULES-SQUAD-BUDGET-001** (built: one request per active ad squad, by the rule's percent) |
| ChatGPT Ads campaigns cannot be paused | Karam: 20 `unsupported_for_provider` | No write adapter | needs the platform's write API |

## 3. MCP — what a conversation can do today

Listed: `list_projects`, `list_campaigns`, `get_history`, `compare_targets`, `get_store_sales`, `list_creatives`, `get_rules`,
`list_automation_rules`, `propose_change`, `get_budget`, `get_budget_breakdown`, the `analytics_*` readings. A change is
proposed and waits for a person inside CampaignsHub.

Missing for the cycle «request → analysis → proposal → approval → execution → verification → record»:

1. Reading the proposals and their outcome, and deciding them from the conversation (MCP-DECIDE-001, next batch; needs
   an explicit token ability, so an existing read/propose token never gains it).
2. A re-read of the platform after an execution (today the mirror follows the platform's write answer; nothing reads the
   object back) — MCP-VERIFY-001.
3. Rule management from the conversation (create, switch on/off, dry run) — the assistant can draft a rule in the app, MCP
   cannot.
4. Reports and live links, integration state and reconnect links, launch plans.

This batch adds ad-level `propose_change` and the platform ad ids under each creative in `list_creatives`, so a
conversation can name one ad.

## 4. Data accuracy

Not re-audited here; the open rows stand: METRIC-REGISTRY-001 findings F1–F5 (LinkedIn objective result written into
orders, Meta messaging stored as orders, pixel website leads not read, LinkedIn traffic result), and the event mappings
found on 2026-12-03 (TikTok Fursato conversions against purchases, LinkedIn conversions equal to clicks, Meta clicks on
Bardisi at 0.03 USD).

## 5. Order of the next batches

1. **AUTO-RULES-AD-EXEC-001** — ad-level pause/resume reaches the ad (this PR).
2. **MCP-DECIDE-001** — proposals listed and decided over MCP behind an explicit token ability, same gateway rules.
3. **AUTO-RULES-SQUAD-BUDGET-001** — a campaign budget change spreads over its active ad sets when the budget lives there.
4. **MCP-VERIFY-001** — after an execution, the object is read back from the platform and the outcome says what it reads.
5. Rule management over MCP; then the platform-side gaps of §1 per platform, each behind its own registry entry.

## 6. What only the Owner can do

- Turn on Snapchat and TikTok execution after one reversible test per platform (pause a running test ad, resume it,
  both confirmed on the platform): `AGENTS_EXECUTE_PROVIDERS=meta,google,snapchat,tiktok` in the server's env file.
- Grant autonomy per project (`/agents` → autonomy) once a record exists, if `auto` rules are to act without a click.
- Decide the four pending Karam proposals.
