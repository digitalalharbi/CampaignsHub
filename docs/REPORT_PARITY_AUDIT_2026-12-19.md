# Report parity audit — 2026-12-19 (Owner order «توحيد التقارير والتحكم الكامل»)

What is shared, what is not, read from the code on `main` after #1834 and #1835. Evidence, not a claim of completion.

## Shared boards: where each is drawn
| Board | Surfaces that draw it | Gap |
|---|---|---|
| `FunnelBoard` | live summary + platforms, saved report (`ReportBoard`), website funnel, store, campaign page, dashboard, creative detail, saved interactive slide | Trend input (`funnelTrendInput`) wired on live and `ReportBoard`; saved interactive slide now passes its stored daily series (this PR). Not yet: dashboard (`WatchBoard`) and campaign page — their payloads carry no daily series for the funnel's own stages |
| `ContentExplorerToolbar` (search, order by, direction) | live link content tab only | Saved report and analytics content tabs have no search or ordering toolbar |
| `AttributionBoard` | analytics site tab, live and saved website tab | none found |
| `ContributionBoard` / `TrendsBoard` | analytics, live, saved | none found |

## Report settings control (what exists)
Server-side section registry (25 components, `ReportSectionRegistry`), grouped by main view, hidden components are absent from the payload (not blanked), composition tree + compose controls in the builder and the edit dialog, auto-compose.

## Order items with no implementation yet (honest list)
1. Reordering sections and components.
2. Reusable report templates (save settings, apply to another report).
3. Live preview of the composition before saving or sharing.
4. Control below the component level (the funnel's rate card, leak card and cost card are one switch with the funnel).
5. Spend / revenue / return / comparison visibility as one explicit control set across live and saved (money withholding exists per link; a single consolidated panel does not).
6. Automatic registration of a new component into settings (today a new component is added to the registry by hand; a guard test that fails when a shared board is not registered would enforce it).
7. Content toolbar on the saved report and analytics content tabs.

Each of 1–7 is its own PR with tests; none is started by this document.


## Update 2026-12-19 (later) — what this branch built
- **Item 4 (control below the component level), first slice:** the attribution board's two parts are now their own switches in the report settings (the GA4 visibility catalogue, applied on the server, mirrored in the settings UI): `attr.technical` (the click-id evidence, the indirect path and the unmatched campaigns) and `attr.table` (the platform match table and its drill rows). A hidden part is absent from the payload (`evidence`, `unattributed`, `other_paid`, `unmatched` set to null; `platforms[].campaigns` emptied; `table_hidden: true`), not blanked on the page, and the page leaves no empty heading behind. Both are in the marketing family: the «sales» preset cuts them, the «marketing» preset keeps them; nothing is hidden by default, so existing reports and links read as before.
- The saved-report funnel slide draws the stored daily rate line (history kept; no previous window invented).
- Backend tests (`Ga4VisibilityTest`, three new cases) were written but not run here (no PHP vendor); CI runs them.

## Still not built (items 1, 2, 3, 5, 6, 7 above)
Reordering, reusable templates, live preview before saving, one consolidated spend/revenue/return/comparison panel, automatic registration of new components (a guard that fails when a shared board is not in the registry), and the content toolbar on the saved report and analytics content tabs.
