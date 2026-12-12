# CURRENT STATE — 2026-12-13 — a connection's tier can be raised on the same connection, on `feat/mcp-connection-tier`

- **Owner 2026-12-13 00:13:** ChatGPT shows 23 tools after the deploy (scope `mcp`, «Allow all actions»). #1712 and the pending deploy of `83d4d6c3` are now live; the first deploy attempt hit an SSH dial timeout twice and the runner queue was full of CI runs of already merged PRs (cancelled, mine).
- **Cause read in the code:** a connection keeps the tier it was granted with; `tools/list` is built from it, so a read-only or propose-only grant never lists the decide, rules and execution tools. ChatGPT's toggle is on its side only.
- **Built (MCP-TIER-001):** `PUT /me/mcp-tokens/{id}/access` and a per-connection button on «ربط MCP». IMPLEMENTED_NOT_VERIFIED.
- **Not done:** reading the tier of ChatGPT's real connection; the person pressing «تحكم كامل», refreshing the connector in ChatGPT and a real execution.
- **Local evidence:** `php -l`, pint only; CI runs `McpOAuthTest`.
