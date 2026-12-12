# Reference audit — 2026-12-12 (static code reading; nothing here was checked on Production)

Against `docs/PRODUCT_REFERENCE_2026-12-12.md`. §07 (reports) is protected and was not audited.

## Built (code and tests present, live use not verified)
Home summary/comparisons/journey · campaign run, pause, edit, tracking links, continuous rebalance · content library,
studio, paid analysis, fatigue · client portal, approvals, requests · budgets, spend limits, FX, calculator, platform vs
store return · alerts, tasks, rules, approvals, execution log · OAuth ad accounts, discovery, periodic sync, webhooks,
Salla, Zid, GA4 · MCP server, workspace isolation.

## Gaps, by priority
1. **One integrations centre** (§10): two pages for a project's sources; a platform repeated across tabs and panels; Google
   in three places; `ConversionsPanel` and `ConnectionFlow` still ask for typed tokens/keys. No brand social accounts and no
   creator profile connector (both need platform approval).
2. **One-command optimisation** (§04): campaigns only (no ad set/ad), daily budgets only, no tracking-health gate, no button
   in the app.
3. **Upload once, reuse everywhere** (§05): no media upload to any ad platform.
4. **Goals** (§02/§03): `agent-rules` API exists, no screen.
5. **Platform leads are never imported** (§04/§02): keeps the Leads agent off.
6. **Keywords and search terms** (§04): none.
7. **Google Drive** (§05): no real adapter (needs Google credentials).
8. **Finance** (§08): no content/service cost ledger, no profit or per-project/client profitability; returns are not filled
   by Salla/Zid yet the funnel shows **0** — the figure appears in client reports, so changing it needs the Owner's approval.
9. **Influencers** (§06): built parts are behind two switches (`FEATURE_INFLUENCERS_UGC`, `VITE_INFLUENCERS_UGC`). Turning
   them on changes a method name on existing client report links (approval + before/after check), then run the portal and
   isolation tests. Missing: profile API, refresh, audience, usage rights, partnership ads, payouts.
10. **Operations** (§09): one finding can raise two alerts; no user queue of failed actions.
