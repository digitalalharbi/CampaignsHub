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
