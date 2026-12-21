# Integrations — owner reference and verification
Issue #1871. The supplied six-page design is the layout reference for the content area, not for the global application sidebar. Do not change navigation, sidebar, route contracts, auth, OAuth or server writes in this change.

## Acceptance
- Desktop: selected-source inspector beside the complete workspace (not below the map). Shared curved source topology, ring, flat source figures, category pills, compact row lists with selected/attention/unlinked treatment.
- Sources, platforms and audit use the same project-scoped map and health facts. Separate source grants remain separate, even when they share a platform. Store and measurement counts exclude unassigned items. A missing source read is not evidence of a healthy state.
- Project page uses the shared graph/inspector/workspace/flat figures and retains its own account scope, bindings, synchronisation, task and sync history controls.
- Small screens retain the original dismissible source-detail interaction, with no document-wide horizontal overflow.
- The source rail is paged (seven per page) rather than truncated. The drawing is topology, not a measured flow or a Sankey. The downstream nodes state the known project and health facts; no example spend, destination totals, grants, or traffic numbers from the mock-up are invented.
- Verify the four agency/project paths in authenticated Arabic and English at desktop and phone sizes; compare against the reference, check each five-category switch and actual source selection; audit count matches the map; no changes to sidebar dimensions, items, or routes. Current implementation is not a verified pixel match until those live checks pass.
- Run the existing full gate and the added layout, paging, selection, scope and audit assertions on the same commit before merging.

## 2026-12-21 regression follow-up (IMPLEMENTED_NOT_VERIFIED)
- Deploy 50678762924 succeeded. Live project-page observation before this change: six copies of the platform KPI and two copies of the network/control. At desktop width 1353px the document did not overflow horizontally. Other three integration views were observed; full reference parity has not been established.
- Fail-first CI 50677982996: unit job 156377058740 reports duplicate project KPI/source-card elements; Firefox job 156377004667 reports four control centres; WebKit job 156377004461 reports two empty states; first-viewport sweeps report a missing original KPI anchor.
- Keep a stable host through loading/error/ready; the network alone receives the summary when data is available. Defer fallback binding rows until the platform response settles; preserve them if it fails. Keep the original first-screen KPI anchor. Isolate numerical fractions inline with Num, keep the scope visibly named, and preserve category selection and scope assertions in the shared centre tests.
- The full required gate, deployment and authenticated four-view visual check on this revision remain pending. No sidebar, backend, sync endpoints, report, email, permission or stored data change. Do not close the design acceptance until the production check passes.
