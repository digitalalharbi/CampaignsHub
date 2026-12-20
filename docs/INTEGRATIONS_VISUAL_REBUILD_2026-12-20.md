# Integration experience — 2026-12-20

Owner reference: the six-page integrations proposal supplied with this task. No changes to sidebar, routes, authorization, OAuth, the server or metric contracts.

## Existing production baseline (before this branch)
- Agency sources: existing scoped source list, separate catalog and audit, separate source drawer.
- Agency platforms: ad, store, measurement, social and creator rows scattered in three-column cards.
- Audit: existing project-scoped findings and paged actor log.
- Project detail: five large KPIs, a three-column source grid and a long recent sync log (13,201 total attempts in the inspected project, a capped response).

## Changes
- Shared scoped connection network with actual source nodes, action distribution and clickable source details. A node represents a returned source, not proof of delivery to analytics/reporting. No unsupported delivery or grant states inferred.
- Compact platform category browsing with the five existing categories, retaining links and data panels; all categories remain the default.
- Compact project KPIs, top link actions, filter/search on linked accounts, same scoped queries and sync/authorization actions.
- Audit action distribution and existing paged table. Sync history distribution reflects the whole server summary; filtering and paging operate only on returned recent rows, with the existing cap disclosure.
- Source drawers retain the factual fields and original actions and errors. Arabic and English controls.
- New unit coverage for source selection, source filtering and sync pagination. Full CI and authenticated post-deploy checks remain required; the exact production design has not yet been verified after these edits.

The agency map includes only project-assigned stores and selected properties plus the project's social profiles; provider duplicates between catalog bindings and authorisations are kept out of the map. Non-ad nodes open the relevant existing platform category. Partial source reads are explicitly labelled. The project detail's Manage data sources action now selects its route project (and its authorised client in the agency) before navigating, rather than silently using the previous selection. Existing sidebar components remain unchanged. Added phone-width category browser coverage.

At 1440px and above, source selection opens the actual shared-details inspector next to the source list, without a modal overlay. Smaller viewports retain the existing dismissible drawer. The list, actions, query scope and settings remain the same.
