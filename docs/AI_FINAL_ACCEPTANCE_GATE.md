# Final acceptance gate — full management from ChatGPT and Claude

Owner 2026-12-12 23:32. This is the acceptance standard for «manage everything from ChatGPT and Claude». It is not the standard for «the code is built».

## Statuses (per feature, per platform)

`NOT_IMPLEMENTED` · `IMPLEMENTED_NOT_VERIFIED` · `DEPLOYED_NOT_VERIFIED` · `VERIFIED_API` · `VERIFIED_MCP` · `VERIFIED_CHATGPT` · `VERIFIED_CLAUDE` · `VERIFIED_END_TO_END` · `EXTERNAL_LIMITATION`

A feature is complete only at `VERIFIED_END_TO_END`: request from the conversation → action found → permissions → approval where needed → execution → read-back → sync → final check, on ChatGPT and on Claude separately.

## Where the register lives

`get_tool_catalog` → `page_actions.register` (one line per feature area, from the route table) and `page_actions.summary`, which keeps three numbers apart:

| Number | Meaning | Today |
|---|---|---|
| `code_coverage_pct` | page actions `run_action` offers, over those that may be offered (delete, secrets, sign-in, money, files and the platform console are a standing policy and leave the denominator) | read it from the tool |
| `operational_coverage_pct` | actions with a recorded real execution | 0 — none recorded in code |
| `verified_end_to_end_pct` | actions verified end to end on both clients | 0 — none recorded |

The register's status column can only read `NOT_IMPLEMENTED` or `IMPLEMENTED_NOT_VERIFIED` until a recorded test exists; `McpToolCatalogTest` fails if it ever claims a `VERIFIED_*` without one.

## Gate criteria and the state of each (2026-12-12)

| Criterion | State |
|---|---|
| 100% of executable features covered | NOT MET — code coverage is a figure, operational and verified are 0; X, LinkedIn and ChatGPT Ads have no write adapter (EXTERNAL_LIMITATION: official write APIs and write-scope credentials); campaign duplicate/archive, catalogues and pixel/conversion events are not built |
| 100% of mandatory acceptance tests pass | NOT MET — tests run on CI only; the new tools have not been exercised from either client |
| zero permission overruns | no overrun known; no test from a conversation |
| zero spend-cap overruns | no overrun known; caps enforced in the backend, not exercised live |
| zero unintended changes to protected reports | `ApprovedSurfacesGuardTest` fingerprints 79 files; no PR of this batch touched a report or email file |
| zero duplicate operations on retry | designed (one-use tokens, operation token, idempotency); not exercised live |
| no open critical errors | none known |
| ChatGPT and Claude verified separately | NOT MET — neither client has listed the new tools; ChatGPT shows 23 |

## What blocks the rest (not code)

1. Re-adding the connector with full access in ChatGPT and in Claude, then reading `get_tool_catalog` from inside each.
2. A test account for any operation that spends or cannot be undone (a platform account and a named test ad, the Owner's to choose).
3. Write-scope credentials and official write APIs for X, LinkedIn and ChatGPT Ads.
