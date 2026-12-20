# Live agency review — 2026-12-20

Scope: read-only Production review with the current signed-in agency membership, Arabic, viewport approximately 1363×936 (1353 content width with a vertical scrollbar). No customer, report, financial or campaign state was changed. Requested client f882cc95-53b0-46aa-b125-69c65abb68e7 correctly returned outside-access; reviewed the authorized Razzah Avenue client instead. The sidebar is live, Analytics directly precedes Campaigns, and its six destinations appear in the flyout.

## 32 sidebar destinations checked

Lengths below are document height samples after loading, not a visual acceptance test. Zero document horizontal overflow in all sampled desktop destinations. No claim of functional or mobile acceptance, nor of verifying every route, record, report switch or permission.

| Destination | Height px / observed |
|---|---:|
| /agency/dashboard | 4308 |
| /agency/automation | 1348 |
| /agency/agents | 936 |
| /agency/agents/approvals | 8227 |
| /agency/goals | 936 |
| /agency/influencers | 936, empty creator collection |
| /agency/integrations | 936 |
| /agency/clients | 936, nine accessible clients |
| /agency/requests | 936 |
| /agency/messages | 936, no conversations |
| /agency/analytics | 5695 |
| /agency/analytics?tab=objective | 3683 |
| /agency/analytics?tab=platforms | 5521 |
| /agency/analytics?tab=creative | 6730 |
| /agency/analytics?tab=site | 2851 |
| /agency/analytics?tab=store | 5827 |
| /agency/campaigns | 3367 |
| /agency/ad-groups | 2228 (redirect to campaigns level) |
| /agency/ads | 10917 (redirect to campaigns level) |
| /agency/forms | 936 |
| /agency/short-links | 1275 |
| /agency/content | 3201 |
| /agency/files | 936, empty file collection |
| /agency/reports | 3229 |
| /agency/delivery | 936 |
| /agency/budgets | 936, no figures displayed; not a financial reconciliation |
| /agency/billing | 936 |
| /agency/planner | 936 |
| /agency/alerts | 936 |
| /agency/tasks | 1882 |
| /agency/failed-actions | 936 |
| /agency/recommendations | 936 |

## Client detail

Opened all 14 permitted tabs on Razzah Avenue. Analytics and reports explicitly inspected after loading. Others are navigation smoke checks, not transaction tests. Analytics was 1704px, with two always-present large daily charts, eight large KPI cards, raw platform keys, no visible period picker and divergent delta colours; reports had 25 unpaged rows with raw types. Client detail changes in this PR use the shared period, compact StatGrid and Delta, one interchangeable trend, ContributionBoard, scoped disclaimer for single-project client, compact wrapped tab navigation, and the existing report builders/share manager with a searchable, paginated MetricTable. Operational linked campaigns are explicitly distinguished from period results. Objective composition, currency and attribution windows now use the measured date window and account scope at the source; prior money comparison is suppressed unless its currency matches. Existing report snapshots and URLs are not recalculated.

## Acceptance backlog (not marked complete)

1. Approval queue and campaign manager ad level are the two largest sampled documents; reorganize/paginate with the original selection, permission and action contracts. 
2. Consolidate redundant top-level analytical blocks, without removing mandatory notices or changing report snapshots. Recheck all six views and report mirrors.
3. Follow the router inventory (docs/SUBPAGE_INVENTORY_2026-12-20.md), not shared-component counts: all authenticated details, dialogs, settings, advertiser and customer portal routes, integration and administration screens. Each needs loaded data, mobile and desktop geometry, long labels, empty/loading/error states, live navigation, permission and period checks.
4. Run parity tests for project and bound-account isolation, hidden sections and hidden money, live/saved rendering and print. One campaign detail review previously found ad inventory alongside zero-spend rows; confirm and resolve at the source, not by hiding them in React.
5. This PR must pass static checks, unit tests, backend tests, browser gates and deployment. Revisit the client detail in Production after deployment. Repository checkout and local test dependencies are unavailable in this session; no CI results are asserted here.


## Follow-up: client navigation and operational lists — Owner observed fragmentation

On Production, the permitted client page showed 14 unrelated buttons in one strip, and linked campaigns used a text-only list with the same green badge for paused and active states. This follow-up groups the existing permitted sections into performance, reports and delivery, work and follow-up, and administration. The active group's sections alone occupy the secondary row. Groups derive from the existing capability-filtered tabs, not a second permission map. The linked-campaign list uses the shared `MetricTable`, status filter and text search; counts refer only to the loaded operational records, not measured-period performance. Campaign links retain the existing from/to parameters. No metric, API, saved report, permission, share URL, or provider operation changes. Empty requests are named rather than rendered as a bare dash. This is a bounded client-navigation/list change; styling and workflows in the remaining child tabs still need separate loaded-state verification. Local dependency/checkout unavailable; CI and authenticated post-deployment checks remain necessary.
