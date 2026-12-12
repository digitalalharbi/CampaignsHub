# AI campaign management — capability matrix and MCP tools

Generated from the adapters (`CapabilityMatrix`, `get_capabilities`); X, LinkedIn and ChatGPT Ads updated 2026-12-12 (MCP-PARITY-001). Do not edit by hand: change the adapter, regenerate.

Statuses: **verified** (a recorded real test), **restricted** (built; execution not switched on for the platform), **unsupported** (the platform does not offer it, or CampaignsHub has no write connection), **pending_review** (not built yet), **untested** (built and switched on, no recorded test). Nothing is `verified` today.

## meta

Execution: `enabled` · read-back: yes · create campaign: `untested` · asked from a conversation: pause, resume, set_daily_budget, rename, set_bid_strategy, set_schedule, set_targeting, set_placements, set_creative, create_ad_set, create_ad

| Action | Campaign | Ad set | Ad |
|---|---|---|---|
| pause | untested | untested | untested |
| resume | untested | untested | untested |
| rename | untested | untested | untested |
| budget | untested | untested | unsupported |
| schedule | pending_review | untested | unsupported |
| bid_strategy | untested | untested | unsupported |
| archive | untested | untested | untested |
| delete | untested | untested | untested |
| duplicate | untested | untested | untested |
| create_ad_set | untested | — | — |
| create_ad | — | untested | — |
| targeting | pending_review | untested | pending_review |
| placements | pending_review | untested | pending_review |
| creative | pending_review | pending_review | untested |
| destination | pending_review | pending_review | unsupported |

## google

Execution: `enabled` · read-back: yes · create campaign: `untested` · asked from a conversation: pause, resume, set_daily_budget, rename, set_bid_strategy, set_targeting, create_ad_set, create_ad

| Action | Campaign | Ad set | Ad |
|---|---|---|---|
| pause | untested | untested | untested |
| resume | untested | untested | untested |
| rename | untested | untested | pending_review |
| budget | untested | unsupported | unsupported |
| schedule | pending_review | pending_review | unsupported |
| bid_strategy | untested | pending_review | unsupported |
| archive | unsupported | unsupported | unsupported |
| delete | untested | untested | untested |
| duplicate | unsupported | unsupported | unsupported |
| create_ad_set | untested | — | — |
| create_ad | — | untested | — |
| targeting | pending_review | untested | pending_review |
| placements | pending_review | unsupported | pending_review |
| creative | pending_review | pending_review | unsupported |
| destination | pending_review | pending_review | untested |

## snapchat

Execution: `not_enabled` · read-back: yes · create campaign: `restricted` · asked from a conversation: pause, resume, set_daily_budget, rename, set_bid_strategy, set_schedule, set_targeting, set_placements, set_creative, create_ad_set, create_ad

| Action | Campaign | Ad set | Ad |
|---|---|---|---|
| pause | restricted | restricted | restricted |
| resume | restricted | restricted | restricted |
| rename | restricted | restricted | restricted |
| budget | restricted | restricted | unsupported |
| schedule | restricted | restricted | unsupported |
| bid_strategy | unsupported | restricted | unsupported |
| archive | unsupported | unsupported | unsupported |
| delete | restricted | restricted | restricted |
| duplicate | unsupported | unsupported | unsupported |
| create_ad_set | restricted | — | — |
| create_ad | — | restricted | — |
| targeting | pending_review | restricted | pending_review |
| placements | pending_review | restricted | pending_review |
| creative | pending_review | pending_review | restricted |
| destination | pending_review | pending_review | unsupported |

## tiktok

Execution: `not_enabled` · read-back: yes · create campaign: `restricted` · asked from a conversation: pause, resume, set_daily_budget, rename, set_bid_strategy, set_schedule, set_targeting, set_placements, create_ad_set, create_ad

| Action | Campaign | Ad set | Ad |
|---|---|---|---|
| pause | restricted | restricted | restricted |
| resume | restricted | restricted | restricted |
| rename | restricted | restricted | pending_review |
| budget | restricted | restricted | unsupported |
| schedule | unsupported | restricted | unsupported |
| bid_strategy | unsupported | restricted | unsupported |
| archive | unsupported | unsupported | unsupported |
| delete | restricted | restricted | restricted |
| duplicate | unsupported | unsupported | unsupported |
| create_ad_set | restricted | — | — |
| create_ad | — | restricted | — |
| targeting | pending_review | restricted | pending_review |
| placements | pending_review | restricted | pending_review |
| creative | pending_review | pending_review | pending_review |
| destination | pending_review | pending_review | pending_review |

## x

Execution: `not_enabled` · read-back: yes · create campaign: `pending_review` · asked from a conversation: pause, resume, set_daily_budget, set_lifetime_budget, rename, set_schedule

| Action | Campaign | Ad set | Ad |
|---|---|---|---|
| pause | restricted | restricted | unsupported |
| resume | restricted | restricted | unsupported |
| rename | restricted | restricted | unsupported |
| budget | restricted | pending_review | unsupported |
| schedule | restricted | pending_review | unsupported |
| bid_strategy | pending_review | pending_review | pending_review |
| archive | unsupported | unsupported | unsupported |
| delete | pending_review | pending_review | pending_review |
| duplicate | unsupported | unsupported | unsupported |
| create_ad_set | pending_review | — | — |
| create_ad | — | pending_review | — |
| targeting | pending_review | pending_review | pending_review |
| placements | pending_review | pending_review | pending_review |
| creative | pending_review | pending_review | pending_review |
| destination | pending_review | pending_review | pending_review |

## linkedin

Execution: `not_enabled` · read-back: yes · create campaign: `pending_review` · asked from a conversation: pause, resume, set_daily_budget, set_lifetime_budget, rename, set_schedule

| Action | Campaign | Ad set | Ad |
|---|---|---|---|
| pause | restricted | unsupported | restricted |
| resume | restricted | unsupported | restricted |
| rename | restricted | unsupported | unsupported |
| budget | restricted | unsupported | unsupported |
| schedule | restricted | unsupported | unsupported |
| bid_strategy | pending_review | unsupported | unsupported |
| archive | restricted | unsupported | restricted |
| delete | pending_review | pending_review | pending_review |
| duplicate | unsupported | unsupported | unsupported |
| create_ad_set | pending_review | — | — |
| create_ad | — | pending_review | — |
| targeting | pending_review | unsupported | pending_review |
| placements | pending_review | unsupported | pending_review |
| creative | pending_review | pending_review | pending_review |
| destination | pending_review | pending_review | pending_review |

## openai_ads

Execution: `not_enabled` · read-back: yes · create campaign: `pending_review` · asked from a conversation: pause, resume, set_daily_budget, set_lifetime_budget, rename, set_schedule

| Action | Campaign | Ad set | Ad |
|---|---|---|---|
| pause | restricted | restricted | restricted |
| resume | restricted | restricted | restricted |
| rename | restricted | restricted | restricted |
| budget | restricted | unsupported | unsupported |
| schedule | restricted | unsupported | unsupported |
| bid_strategy | pending_review | pending_review | unsupported |
| archive | restricted | restricted | restricted |
| delete | unsupported | unsupported | unsupported |
| duplicate | unsupported | unsupported | unsupported |
| create_ad_set | pending_review | — | — |
| create_ad | — | pending_review | — |
| targeting | pending_review | pending_review | pending_review |
| placements | pending_review | pending_review | pending_review |
| creative | pending_review | pending_review | pending_review |
| destination | pending_review | pending_review | pending_review |

## MCP tools

Every tool is offered only to a token whose person holds its permission; writes never reach a read-only token; deciding needs the token's `mcp:decide`.

| Tool | What it does |
|---|---|
| `preview_change_plan` | Read several pending change requests (up to 20) as ONE plan: every change, the total budget it adds and removes, anything that cannot be part of it, and a plan_hash. Changes nothing. Show the person the whole plan, then  |
| `approve_change_plan` | Approve the plan the person was shown, as this person: only when plan_hash still matches what preview_change_plan returned (an amended budget, a changed target or a request added, removed or already decided makes it refu |
| `restore_change` | Put forward the request that PUTS BACK what an executed change replaced (the old name, budget, bid strategy, dates, targeting, placements, creative, or the opposite of a pause or resume). It only files a request: a perso |
| `get_capabilities` | What each ad platform can be asked to do from here, per action (pause, resume, budget, rename, bid strategy, schedule, targeting, placements, creative, creating ad sets and ads) and per level (campaign, ad set, ad): veri |
| `list_proposals` | The change requests of a project (pause, resume, daily budget) and what became of them: pending ones wait for a person; executed ones were carried out on the platform; failed ones carry the platform's own refusal; blocke |
| `decide_proposal` | Approve or reject ONE pending change request, as this person. Approving carries the change out on the ad platform at once, through the same checks as the approvals page; the answer says whether the platform confirmed it. |
| `decide_proposals` | Approve or reject SEVERAL pending change requests at once (up to 20), as this person — e.g. the requests propose_changes returned. Each one goes through the same checks as decide_proposal and is carried out on its own; t |
| `get_launch_options` | What a new campaign can be launched with in this project: each ad account (id, platform, name, currency, whether it can be written to now, the objectives it accepts, how ready its measurement is), each platform's objecti |
| `get_launch_meta_pages` | The Facebook Pages a new Meta ad can be published under, read live from Meta for one Meta ad account of this project. Needed when the Meta ad is a new link ad (no synced creative chosen). |
| `get_launch_strategy` | For a business goal, the objective each ad account of this project has earned from what it was seen to measure: stage, objective, the event to optimise for, and what is still missing. A proposal only; changes nothing. |
| `draft_launch_plan` | Create or change a DRAFT launch plan: one campaign on one or more ad accounts, with its ad set and ad. Saves the plan (the same one the launch wizard opens) and sends NOTHING to any platform. Answers with every account's |
| `list_launch_plans` | The project's launch plans, newest first: status (draft, publishing, published, partial, failed) and, per account, what each step became (campaign, ad set, ad, run) with the platform's id or its refusal. |
| `publish_launch_plan` | Publish ONE launch plan to the ad platforms, as this person: creates the campaign, ad set and ad on every account and, when the plan says launch, switches them on. Real money is spent from then on. Only after the person  |
| `list_budget_entries` | A project's budget as the budgets page shows it: approved, spent, remaining (SAR), status, period, payment mode, the platform plan, and every ledger entry newest first (kind, amount, currency, day, reference, note, who a |
| `change_budget` | Change a project's budget as finance does on the budgets page. action add: record an amount (a first budget or more money); adjust: a new approved total, period, payment mode or plan; reallocate: re-divide it among the p |
| `list_clients` | The workspace's clients (an agency's roster) with their id, mode and state. Projects are read with list_projects. |
| `list_team` | The workspace's team: members (id, name, email, category, state, areas, sections, client scope), pending invitations, the categories that can be given and the client ids a member can be scoped to. |
| `change_workspace` | Change one thing in the workspace through the product's own page logic: create, edit, archive or restore a client; create, edit, pause, resume, archive or restore a project; invite a member, edit a member's category, are |
| `list_reports` | A project's reports: id, name, type, form, state, period and currency. |
| `list_report_links` | A report's client links: id, whether it answers now, paused or expiring, what it hides, views and last view. |
| `get_report_link` | The address of one client link, to send to the client. |
| `change_google_keywords` | Change a project's Google Ads search keywords one operation at a time: add_keyword (created paused unless enable), set_keyword_status, set_keyword_bid (manual CPC only, at most +50% per step), add_negative (campaign or ad group). Nothing removed. Previewed first, sent once with the preview's token, read back from Google. |
| `get_tool_catalog` | What this connection is offered: the token's tier, the tools offered, the tools NOT offered with the reason for each, and a version id of the list. Read only; listed for every token. |
| `run_operation` | Several page actions as one operation (up to 10 steps): one preview of every change, one operation_token, steps run in order as the person, stop at the first failure, never twice. Listed for every token; a change needs a token made to decide. |
| `get_operation` | What an operation did, by its execution_id: each step executed, failed or not run. Read only. |
| `get_google_search` | A project's Google Ads search account read live: keywords, search terms (what people typed, apart from keywords), negative keywords, bidding strategies and where the spend sits; a read too thin to judge offers no suggestion. Read only. |
| `read_report_link` | Read a published report from its address as the client sees it, without counting a view: period, totals, platforms, campaigns, ads, funnel, the parts that hold no data, and what the automatic composition would show or hide. |
| `get_report_options` | What a new link can cover in this project: its ad accounts (account_ids), campaigns with their objective, platforms and the metric keys. |
| `change_report` | Change a project's reports and client links through the report pages' own logic: create_live_link (a live link over chosen ad accounts, through the link builder), update_report (name, description, prepared for/by), dupli |
| `save_rule` | Create an automation rule, or change one when rule_id is given, exactly as the automation page does: same fields, same checks. Read list_automation_rules first so a new rule does not repeat an existing one, and show the  |
| `set_rule_enabled` | Switch ONE automation rule on or off. Only when the person asked for it in this conversation. |
