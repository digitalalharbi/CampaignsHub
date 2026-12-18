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
