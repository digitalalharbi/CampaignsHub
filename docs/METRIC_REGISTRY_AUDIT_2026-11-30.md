# Metric registry and sync audit — 2026-11-30 (METRIC-REGISTRY-001, batch 1)

Owner request 2026-11-30: audit every platform's metric sync end to end (API → sync → storage → aggregation → display →
reports → exports), build one registry that maps each platform's names to one meaning without merging different
meanings, fix root causes, re-sync what was affected, and add automated guards. This file is the record of batch 1 and
the plan for the batches after it. Nothing here is VERIFIED until it is read against the platform's own UI on a real
account with the same settings.

## What batch 1 delivers

- `backend/app/Domains/Metrics/Support/MetricRegistry.php` — the 19 canonical keys `daily_metrics` stores (exactly
  `MetricsAggregator::PIVOT`), each with one meaning, unit and additivity. It also records the source field per
  platform, with a status (`doc_verified`, `prod_observed`, `unverified`, `known_gap`), the pairs that may be added
  (`leads` + `form_leads`) and the pairs that must never be added.
- `backend/tests/Unit/MetricRegistryTest.php` — the drift guard. It fails CI when:
  - `SnapchatConnector::METRICS`, `TikTokConnector::METRICS` or `MetaConnector::ACTIONS` change without the registry;
  - the aggregator gains a key the registry does not define, or the reverse.

  Google, LinkedIn, X and ChatGPT Ads map inline in code, so the registry records them but the guard cannot read them
  yet (batch 3 moves them to constants).
- Run locally through a bare harness, because composer could not reach GitHub here: every assertion passed. CI runs the
  real test.

Fixed in the companion PR #1384 (same day):

- LEADS-ALL-SOURCES-001 — «العملاء المحتملون» read 0 for Snapchat and TikTok native forms on analytics and campaigns.
- CONTENT-FORMAT-SNAP-MEDIA-001 — Snapchat lead-generation ads were «غير مصنّف», and image snap ads were filed as video.

## Source check (this batch)

| Platform | Field | Confirmed | Status |
|---|---|---|---|
| Snapchat | `native_leads` (on-Snapchat Lead Form submits), `conversion_purchases`, `conversion_sign_ups`, `swipes`, `uniques`, `landing_page_views` | Snap Marketing API › Measurement (fields list, additional metrics) | doc_verified / prod_observed |
| TikTok | `complete_payment`, `total_complete_payment_rate` (= Payment completion value (page); old name `time_attr_total_shopping_value`), `onsite_form` | TikTok page-event metric definitions; Instant Form read 2026-10-28 | doc_verified / prod_observed |
| LinkedIn | `oneClickLeads`, `externalWebsiteConversions` (pixel conversions), `landingPageClicks`, `totalEngagements`, `approximateMemberReach` | LinkedIn adAnalytics field reference | doc_verified |
| Meta | `actions` types per `MetaConnector::ACTIONS`, `action_values:purchase` | read in code comments with dated Production evidence | doc_verified (names), see findings |
| Google Ads | `metrics.cost_micros`, `conversions`, `conversions_value`, `video_views`, `engagements` | GAQL field names in use and syncing | doc_verified |
| X | every field | — X Ads access not granted | unverified (BLOCKED_EXTERNAL_CREDENTIALS) |
| ChatGPT Ads | `conversions`, `order_created_attributed_sales` | spend/impressions/clicks seen live; conversion meaning not confirmed | unverified |

## Findings — root causes, by severity

| ID | Platform | What is wrong | Effect | Batch |
|---|---|---|---|---|
| F1 | LinkedIn | `conversions` (the product's ORDER, KPI-PARITY-001) is written from the campaign's objective result: impressions for awareness, engagements, landing-page clicks, one-click leads, video views (LINKEDIN-RESULTS-001) | An awareness campaign adds thousands of «orders» to totals, CPA, conversion rate and sales cards of every LinkedIn client (Experts Live Saudi, UJ fair, Saudi Surfing) | 2 |
| F2 | Meta | `conversions = purchases ?? messaging`: a messaging campaign's conversations are stored as orders | Orders and CPA inflated on messaging campaigns; the same figure is also `leads` | 2 |
| F3 | Meta / TikTok / Snapchat | The website (pixel) lead is not read at campaign grain: Meta `offsite_conversion.fb_pixel_lead` / `lead`, TikTok `form` (website form), Snapchat `conversion_sign_ups` (read at ad grain only) | Landing-page lead campaigns read 0 leads unless the report maps them to `conversions` by hand | 2 |
| F4 | Google | `conversions` is every primary conversion action (calls, forms, sales) by the Owner's decision; no purchase-only figure | Google «orders» can include leads; stated, not hidden | decision kept, label in reports (3) |
| F5 | LinkedIn | Traffic result is `landingPageClicks`; the traffic family reads `landing_page_views` then `clicks` | LinkedIn website-visit results read all clicks, above Campaign Manager | 2 |
| F6 | TikTok | `video_views = video_play_actions` (plays), not 2s/6s views | Matches TikTok's «Video views»; thresholds differ by platform and must not be compared as equal | registry note only |
| F7 | X, ChatGPT Ads | Conversion fields unconfirmed | Not trusted until confirmed | blocked / 4 |

## Batches

1. **This PR**: registry, drift guard, audit, findings.
2. **Root fixes F1, F2, F3, F5**, with fail-first tests:
   - `conversions` becomes the purchase only on LinkedIn (`externalWebsiteConversions`) and Meta.
   - Report Results resolve through `ObjectiveResult` before `conversions`, so the Saudi Surfing results do not go back
     to 0.
   - New canonical `website_leads` key read from each platform's pixel lead.
   - Then a re-sync of the affected accounts from 2026-09-01, preceded by a dry run and an Owner-approved apply.
3. **Guard coverage**: Google, LinkedIn, X and ChatGPT Ads mappings move from inline code to constants the test reads.
   Each report's Results label names the event behind it (Google: «تحويلات المنصة»).
4. **Periodic reconciliation**: a scheduled read-only job compares yesterday's spend, impressions, clicks and the
   objective result per account with the platform's own totals at the same attribution window. It raises an alert on a
   gap above a set tolerance, or on a field the platform stops returning (definition or API change). It uses the
   existing reconcile tooling rather than a new one.
5. **Production acceptance**: one account per platform, read against Ads Manager on the same period, window and level
   (account → campaign → ad set → ad). Each registry status moves only on that evidence.

## Not claimed

- No metric is called matched at 100% to a platform UI in this batch. That needs batch 5 on real accounts.
- X and ChatGPT Ads conversions stay unverified.
