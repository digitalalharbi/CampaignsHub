# AGENTS.md — إلزامي لكل وكيل ومطوّر

1. **ابدأ من** `CLAUDE.md` ثم هذا الملف. ما يتعارض معهما يخسر.
2. **دستور التصميم والتجربة التفاعلية** (المالك، 2026-12-17، دائم): [`docs/rules/design-constitution.md`](docs/rules/design-constitution.md).
   كل صفحة أو مكوّن جديد أو معدَّل يلتزم به، في التحليلات الداخلية والتقارير اللحظية والمحفوظة معًا.
3. **الحماية:** سُمح (المالك 2026-12-17) بتطوير تصميم التقارير اللحظية والمحفوظة ومكوّناتها المشتركة وفق الدستور. تبقى محمية بلا استثناء: الأرقام والمقاييس والمعادلات والفلاتر ومصادر البيانات ونتائجها، وكل رابط `/r/` وكل تقرير محفوظ ونتيجته التاريخية، والبريد، والمزامنة. اقرأ `CLAUDE.md` §Additive only وتعديل 2026-12-17 تحته.
4. **مصدر واحد:** مؤشر أو منطق احتساب أو مكوّن يُعرَّف مرة واحدة ويُستعمل في كل الأسطح.
5. اختبار `frontend/src/styles/designConstitution.test.ts` يفشل إن اختفى هذا الملف أو الدستور أو إشارة `CLAUDE.md` إليه.

## Data integrity constitution — owner decision, 2026-12-18 (permanent, binding)

Data rules are enforced at the SOURCE (aggregators, API, cache keys, exports), never by the interface alone. They outrank visual work.

1. **A period lists only what spent in it.** Campaigns, ad sets and ads appear in a window only if they spent in it, whatever the amount (`MetricsAggregator::byCampaign`, `EntityMetricsAggregator::byEntity`; unconverted spend still counts). A stopped one that spent stays. Surfaces built for active work (budgets, operations) may narrow further by their own nature, never widen.
2. **One rule for every surface.** Internal analytics, live links, saved reports' live parts, digests, dashboards and exports read the same set and the same arithmetic. A saved report keeps its stored snapshot and its link.
3. **Date, project and workspace are filters at the query.** Strict window bounds (timezone and currency aware); strict isolation by workspace, agency, client, project and bound account, also across caches, aggregates and exports, even when an ad account is shared. Where a row cannot be attributed to a project reliably, it is not attributed to one.
4. **GA4, Salla and Zid follow the date, project and data-source filters only — NEVER an ad-spend condition.** Store orders, sales, customers, products, site visits, events and sources can exist with no ad spend (organic, direct, repeat customers); they are never dropped from totals because nothing was spent. Spend gates only the lists of campaigns, ad sets and ads. History and cumulative totals never mix into a period's figures.
5. Enforced by regression tests (`MetricsAggregatorResultTest`, `EntityMetricsAggregatorTest` and the isolation suites); a change that breaks a rule here is rejected, not worked around.

## Anti-fragmentation and layout constitution — owner decision, 2026-12-18 (permanent, binding)

1. **No separate development.** A component is never changed without listing EVERY place it is used and developing them in the same change. A change that does not reach every related surface — internal analytics, live links, saved reports, dashboards, exports — is incomplete.
2. **One shared component, not a lookalike.** What analytics and the live / saved reports both show is one component imported by both. `frontend/src/styles/constitutionGuards.test.ts` lists each shared component, requires a single definition and requires every surface to import it; add a row there when a component becomes shared.
3. **Cumulative requirements.** Every earlier order stays open until implemented AND verified on Production in every related place; the unified record is `docs/ANALYTICS_UNIFIED_EXECUTION_MATRIX_2026-12-17.md`. Writing a rule, opening a PR or a green CI is never completion.
4. **The page never scrolls sideways.** Root-cause any component that crosses the viewport; contain tables and charts in their own container; a table scrolls INSIDE itself only when it must. Never cure overflow by hiding or clipping content. RTL and every width from 360 px up. Enforced by `frontend/e2e/page-no-horizontal-overflow.spec.ts` (every view of a live link, three widths) beside the existing per-page fit specs.
5. **Dates, projects and workspaces** keep the data integrity constitution above; a duplicated component without a reason is a defect.


## Disclaimers and methodology notes — owner decision, 2026-12-19 (permanent, binding)

The «remove explanatory text» rule of the design constitution **does not reach** disclaimers, the measurement and attribution methodology, or the notes a reader needs to interpret a result. The approved sentence is:

> ملاحظة: تُدار الحملات وفق منهجية قائمة على الأداء، وقد تختلف النتائج بحسب الفترة والمنصة ومصدر البيانات ونموذج الإسناد ومرحلة تعلّم الحملة.

1. **Shown, in words.** On analytics, the dashboards, live links, saved reports and printed reports, at the foot of the page or in the report footer. Never behind an icon or a tooltip, never clamped to part of a line; the long form stays behind «معرفة المزيد».
2. **Secondary type, readable and in the product's identity** — not a heading, not a warning colour.
3. **Not an analytical component.** No report section stands for it, so no report setting, template, composition or «hide» control can switch it off; the stored `enabled.short` flag is ignored on the server and in the interface.
4. **Every earlier approved note stays** (`docs/rules/approved-notes.md`: money notes, operational notes, the accounting note, the measurement and attribution limits). A note is read from its one source, never retyped.
5. Guarded by `frontend/src/styles/disclaimerGuard.test.ts`, `backend/tests/Unit/ReportDisclaimerNotHideableTest.php` and `DisclaimerTest`; a design or shared-component change that removes or hides a note fails them.

## Detail and sub-pages follow the main components — owner decision, 2026-12-20 (permanent, binding)

Any development of a main component that is not reflected in the detail pages and sub-pages tied to it is **incomplete**. The product keeps the same creative, professional standard however deep a person goes into it: smart cards with sparklines and change marks, comparisons, trends and funnels, contribution and ranking boards, creative tables and content previews, balanced and auto-aligned sizes, no repeated blocks or explanatory text (the mandatory disclaimers stay), no horizontal scroll.

1. **The inventory is the router, not the side menu.** `scripts/subpageInventory.mjs` reads `frontend/src/app/router.tsx` and writes `docs/SUBPAGE_INVENTORY_2026-12-20.md` (every routed page, its routes, whether it is built from the shared analytics components).
2. **One shared component, many surfaces.** Main pages, detail pages, live links, saved reports and the internal analytics use the same shared boards and one calculation; the date, project and platform filters travel into the detail page; a detail page never shows data outside the period; the figure of one item reads the same on its page, on its detail page and in the report under the same filters; project, workspace and permission isolation stay.
3. **Guarded.** `frontend/src/app/subpageParity.test.ts` fails when a NEW routed detail page uses none of the shared components, and when a recorded page (`src/app/subpageBaseline.json`) has since been brought up to the standard, so the list of old pages only shrinks.


## Measures by their nature — owner decision, 2026-12-20 (permanent, binding)

A rate read from the wrong base misleads: impressions → purchase reads 0.01% for a campaign that returns well. Every surface (analytics, dashboards, live and saved reports, store tabs, exports) states each measure from its own base:

| Measure | Formula |
|---|---|
| Click-through rate | clicks ÷ impressions |
| Ad conversion rate | conversions ÷ the comparable clicks |
| Store conversion rate | purchasing sessions ÷ all sessions |
| Checkout completion rate | purchases ÷ the comparable checkout starts |
| Ad return (ROAS) | attributed revenue ÷ ad spend |

1. Purchases ÷ impressions is never the headline success measure. The funnel's conversion rate starts at the first stage that is a visit or later (a click, a landing view, a cart, a checkout), never at the impression.
2. A drop between impressions and clicks is the click-through rate, not a leak: the funnel's «biggest leak» is looked for only between the stages after the impression.
3. A campaign is never called weak from one rate; its reading is tied to its objective, its cost per result, its return and its actual results.
4. A change against the previous period carries an arrow and a direction, and tells a relative change from a change in percentage points.
5. Guarded by `frontend/src/features/analytics/funnelMeasureRates.test.tsx`.

