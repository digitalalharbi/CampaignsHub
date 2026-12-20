# Creative detail density — 2026-12-20

Owner reference: creative details had a large 3-column KPI block, blank space below the preview, and an ambiguous conversion rate. This patch changes the screen layout, not the dated API queries or stored report data.

- Full-width compact objective KPI grid; charts only when measured; all existing values, deltas and missing states retained.
- Asset and ad copy share a compact container; peer comparisons use the same row. Media retains preview/zoom and permitted download. The verdict no longer duplicates the download action.
- Compact funnel board with click-based creative conversion and a separately labelled video completion rate; daily/weekly metric trend selector uses actual data. Report ad dialog uses a responsive two-column layout on large screens and retains the mobile view.
- Mandatory methodology footer and monetary visibility rules remain intact. Public report approved-surface fingerprint updated only for the explicitly requested compact visual change.

Verification pending: GitHub CI (typecheck, build/bundle guards, unit and browser tests), live agency/advertiser detail and public saved/live report, phone and desktop. No claim of production verification or all-page redesign is made.

## Deployment follow-up

The first production build for the compact detail exceeded the public report's existing route budget by 2,093 bytes. The full report ad modal is now loaded only when opened, with the existing dismissible modal as its loading state. The five openers continue to render the same canonical detail, including all permissions and metrics. The bundle budget is not increased. Build and live verification remain pending.
