import { describe, expect, it } from 'vitest'

/**
 * TABLE-PRESENTATION-CONTRACT-001 — one analytical table, and a list of the surfaces still outside it.
 *
 * ## What the product looked like without this
 *
 * `MetricTable` was defined inside `AnalyticsPage`, a three-thousand-line page module, so a surface
 * that wanted it had to import the page. None did. They wrote their own instead — seventeen files
 * across analytics, reports, content and campaigns, each with its own answer to where a number sits
 * in its cell, whether a column can be ordered, what an unreported figure looks like, and whether
 * the table or the page scrolls sideways on a phone.
 *
 * The worst of them was in the document a CLIENT keeps: the shared creative comparison left-aligned
 * every figure and could not be sorted at all.
 *
 * ## TABLE-NUMERIC-ALIGNMENT-001 raised the bar this guard holds
 *
 * The owner has now reported the same presentation defect five times, and the instruction is that it
 * is not to be patched a sixth. So two things changed here. The two client-facing report surfaces —
 * the deck a client reads and the funnel inside their creative detail — came OFF this list, because
 * the document the client keeps is where the defect was doing its damage. And every remaining
 * «pending» was replaced with the actual obstacle, because a list of reasons is a plan and a list of
 * «pending» is a list nobody can act on.
 *
 * ## Why an exemption list rather than a clean rule
 *
 * Seventeen surfaces cannot be migrated in one change without a rewrite nobody could review. So the
 * guard does the one thing that matters immediately: it stops the list GROWING. A new analytical
 * table has to justify itself by being added here, in front of somebody, rather than appearing.
 *
 * Each exemption is asserted to still contain a table, so the list cannot be satisfied by deleting
 * an entry that has already been migrated — the same rule the typography guard follows. Migrating a
 * surface means removing its line, and the count below going down is the only direction this list
 * is allowed to move.
 */
const TREE: Record<string, string> = import.meta.glob('/src/features/{analytics,reports,content,campaigns}/**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/**
 * Comments are stripped first: the files that MIGRATED describe the table they used to hand-roll,
 * and a scan that reads prose reports the explanation as the offence — which teaches the next author
 * to delete the explanation.
 */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1')
}

/** Surfaces that still render their own analytical table, and why each is still waiting. */
const EXEMPT: Record<string, string> = {
  'src/features/analytics/StoreCustomerBoard.tsx': 'STORE-CUSTOMER-INTELLIGENCE-001 — a cohort retention heat map: one shaded cell per cohort and month, an unelapsed month an empty cell. '
    + 'There is nothing to sort, and `MetricTable` lays entities out as rows with one unit per column. Out of scope by kind',
  'src/features/reports/FormatComparisonStrip.tsx': 'REPORT-FORMAT-COMPARE-TABLE-001 — a transposed comparison: the COLUMNS are the entities (content types) and the rows are KPIs, '
    + 'each row with its own unit and its own winner. `MetricTable` lays entities out as rows with one unit per column, and the same table prints '
    + 'on a PDF page, which has no sort, hover or scroller. Out of scope by kind',
  'src/features/reports/ReportLibrary.tsx': 'REPORTS-BY-CLIENT-001 — the list of reports (Owner 2026-12-24: a table, not cards): a selection checkbox, a name, a period, links and controls per row, '
    + 'with one figure (opens) drawn as a bar against the busiest row. Rows stack on a phone (`.stack-rows`) and a report\'s links open under its row. Out of scope by KIND, like the report list it replaces',
  'src/features/reports/ReportsPage.tsx': 'a list of reports and a share access log — identifiers, times and controls, with nothing a reader compares across rows. Out of scope by KIND, not waiting to be migrated',
  'src/features/reports/PrintDocument.tsx': 'a printed page has no sort control, no hover and no scroller, and those three are most of what the primitive is. Out of scope by kind',
  'src/features/content/CreativesPage.tsx': 'the list view of a grid: selection checkboxes and media previews per row',
  'src/features/content/library/CreativesTable.tsx': 'CONTENT-LIBRARY-SNAP-001 — a creative list, not an analytical table: a selection checkbox and a cover per row, and only identifiers (name, format, platform, status, campaign, date) with no figure a reader compares across rows. Out of scope by kind',
  'src/features/campaigns/CampaignsPage.tsx': 'the campaigns table orders by PRIORITY BAND before any column sort, '
    + 'drives that sort from the page rather than from the table, and navigates on a row press. The objective-mix '
    + 'table that used to sit beside it is a consumer now — it needed none of the three. The recorded reason used '
    + 'to be «row selection and bulk actions live inside the table», and neither table on this page has ever had a '
    + 'checkbox: a false reason sends the next reader to build selection support nobody is waiting for',
  'src/features/campaigns/overview/UnifiedCampaignOverview.tsx': 'renders at TWO SCALES with its own palette — '
    + 'the same table at `text-xs` on a panel and `text-sm` on a wall display, with border and muted tones taken '
    + 'from the surrounding theme rather than the app\'s. `MetricTable` offers no scale and no palette, which is '
    + 'a real gap and the one to close before this migrates. The recorded reason used to be «per-row sparklines '
    + 'and a drag handle»: the file contains neither — no sparkline at all, and its only «drag» is a comment '
    + 'about a past layout bug',
}

/**
 * TABLE-NUMERIC-ALIGNMENT-001 — the transposed shape is the primitive's now, and three exemptions are gone.
 *
 * They were exempt for one reason — «the primitive has no shape for that yet» — and an obstacle in the
 * PRIMITIVE is the kind an exemption list is supposed to retire rather than record forever. Each of the
 * three had made its own alignment decision in the meantime: the pulse table centred its figures, the
 * campaign comparison ended them, and the creative comparison started them behind a hard `dir="ltr"`
 * per cell. Three tables, three answers, one product.
 *
 * This pins the direction the way the store tab's test does: a later change that hand-rolls one of them
 * again has to delete this test to do it.
 */
describe('the transposed surfaces are consumers', () => {
  for (const path of [
    '/src/features/content/CreativeCompare.tsx',
    '/src/features/campaigns/CampaignComparison.tsx',
  ]) {
    it(`${path} reads its numbers through the primitive`, () => {
      const source = TREE[path] ?? ''

      expect(source, 'the file is not in the tree — has it moved?').not.toBe('')
      expect(source).toContain('TransposedMetricTable')
      expect(withoutComments(source), 'a hand-rolled table came back').not.toMatch(/<table[\s>]/)
    })
  }
})

/**
 * TABLE-PRESENTATION-CONTRACT-001 — the groups page is a consumer, and its exemption was never true.
 *
 * It was exempt for «grouped rows with a media thumbnail column». The file's one table has no
 * thumbnail column and never did: it is platform, member count and metrics — plain values, all of
 * them. The thumbnails in that file are in the member LIST below the table. An exemption whose reason
 * does not describe the code is worse than none, because it reads as considered.
 *
 * Migrating it found something the primitive was missing, which is the other reason exemptions have
 * to be retired rather than trusted — see `MetricTable`'s row-header note.
 */
describe('the groups page reads its numbers through the primitive', () => {
  it('draws its platform breakdown with the shared table', () => {
    const source = TREE['/src/features/content/CreativeGroupsPage.tsx'] ?? ''

    expect(source, 'the file moved — this guard is watching nothing').not.toBe('')
    expect(source).toContain('DataMetricTable')
    expect(withoutComments(source), 'a hand-rolled table came back').not.toMatch(/<table[\s>]/)
  })
})

const handRolled = () =>
  Object.entries(TREE)
    .map(([path, source]) => [path.replace(/^\/+/, ''), source] as const)
    .filter(([path]) => !/\.test\.tsx?$/.test(path))
    .filter(([, source]) => /<table[\s>]/.test(withoutComments(source)))
    .map(([path]) => path)

/**
 * TABLE-NUMERIC-ALIGNMENT-001 §58 — one convention for a numeric column, across every table.
 *
 * ## Why the owner has reported this six times
 *
 * The product had three answers at once. `CampaignsPage`, `CampaignDepthTabs` and
 * `UnifiedCampaignOverview` ended their figures; `CreativesPage` and `CreativeDetailPage` started
 * them; `CampaignCommandCenter` centred them; and `MetricTable` — the primitive all of them are
 * supposed to become — centres them and states the reason: under `dir="rtl"` an end-aligned figure
 * sits against the LEFT edge of its own column, which reads as belonging to the column beside it.
 *
 * ## Why this is a source rule and not a measurement
 *
 * The obvious guard is geometric: measure the header's text and the column's text and require one
 * edge. It was written, and `CreativesPage`'s own comment records what it found — «the centre-to-
 * centre sweep read zero throughout, because a `th` and its cells share one column BOX however the
 * text inside them sits». A header and its cells that are BOTH `text-end` are perfectly aligned in
 * the DOM and still wrong, because the complaint is about which edge, and no measurement can call
 * an edge wrong. So the rule is the convention itself.
 *
 * ## `data-col="actions"` instead of a list of allowed tables
 *
 * A control column SHOULD end-align: buttons belong on the trailing edge, away from what somebody
 * is reading. Recording that as «these three tables may use `text-end`» would be a second exemption
 * list, which is the thing §58 exists to retire. So the column declares what it is, once, where it
 * is written — and a numeric column cannot acquire the exception by being added to a list.
 */
describe('a numeric column is centred, in every table', () => {
  const offenders: string[] = []

  for (const [path, raw] of Object.entries(TREE)) {
    if (/\.test\.tsx?$/.test(path)) continue

    const code = withoutComments(raw)

    for (const match of code.matchAll(/<(th|td)\b[^>]{0,600}?>/gs)) {
      const [tag] = match

      if (!/\btext-end\b/.test(tag)) continue
      /* A control column, declaring itself — see the note above. */
      if (/data-col="actions"/.test(tag)) continue

      offenders.push(`${path}: ${tag.slice(0, 100).replace(/\s+/g, ' ')}`)
    }
  }

  it('read the source it claims to guard', () => {
    expect(Object.keys(TREE).length).toBeGreaterThan(20)
  })

  it('end-aligns no cell that is not a declared control column', () => {
    expect(
      offenders,
      'A table cell is end-aligned. Under dir="rtl" that puts a figure against the LEFT edge of its\n'
      + 'own column, which reads as the column beside it — `MetricTable` centres every numeric column\n'
      + 'for exactly this reason. If this is a controls column, add data-col="actions" to say so:\n  '
      + offenders.join('\n  '),
    ).toEqual([])
  })
})

describe('the analytical table contract', () => {
  it('has no surface outside the primitive that is not written down', () => {
    const offenders = handRolled().filter((path) => !(path in EXEMPT))

    expect(
      offenders,
      'A new analytical table appeared. Use `MetricTable` from `@/components/ui/MetricTable`, or add\n'
      + 'the surface to EXEMPT with the reason it cannot use it:\n  ' + offenders.join('\n  '),
    ).toEqual([])
  })

  it('lists no surface that has already been migrated', () => {
    const stale = Object.keys(EXEMPT).filter((path) => !handRolled().includes(path))

    expect(
      stale,
      'these are exempted from a rule they no longer break — remove them, so the list keeps shrinking:\n  ' + stale.join('\n  '),
    ).toEqual([])
  })

  /**
   * The client's comparison table is the one that had to move first.
   *
   * It is the most scrutinised table in the product — a client reads it in a document they keep —
   * and it was the furthest from the product's conventions.
   */
  it('has migrated the client-facing creative comparison', () => {
    const source = TREE['/src/features/reports/SharedCreativeSection.tsx'] ?? ''

    expect(source).toContain("from '@/components/ui/MetricTable'")
    expect(source).toContain('<MetricTable head={head} rows={rows} values={values} />')
  })
})

/**
 * STORE-TABLE-PRESENTATION-001 — the store tab is a consumer now, and the list is one shorter.
 *
 * The exemption list is only meaningful if it shrinks. This pins the direction: the store tab must
 * stay migrated, so a later change that hand-rolls a table there again has to remove this test in
 * front of somebody rather than quietly adding a line to EXEMPT.
 */
describe('the analytics tabs use the product’s table', () => {
  /*
   * STORE-TAB-STORE-ONLY-001 (#1326) — the store tab now draws no table at all (chips, cards and donuts), so it cannot
   * «render through the primitive». It must still never hand-roll one, and it must not reappear in EXEMPT.
   */
  it('src/features/analytics/StoreFunnelTab.tsx draws no hand-rolled table and is not exempt', () => {
    const source = TREE['/src/features/analytics/StoreFunnelTab.tsx'] ?? ''

    expect(source, 'the file moved — this guard is watching nothing').not.toBe('')
    expect(withoutComments(source), 'a hand-rolled table came back').not.toMatch(/<table[\s>]/)
    expect(Object.keys(EXEMPT)).not.toContain('src/features/analytics/StoreFunnelTab.tsx')
  })

  it.each([
    'src/features/analytics/AttributionPanel.tsx',
  ])('%s renders through the primitive and is no longer exempt', (path) => {
    const source = TREE['/' + path] ?? ''

    expect(source).toContain("from '@/components/ui/MetricTable'")
    expect(source).toContain('<MetricTable')
    expect(Object.keys(EXEMPT)).not.toContain(path)
  })

  /**
   * The debt is a number, and it is only allowed to fall.
   *
   * `has no surface outside the primitive that is not written down` stops the list growing by
   * accident; this stops it growing on purpose without somebody editing the ceiling and being asked
   * why.
   */
  it('has not grown', () => {
    expect(Object.keys(EXEMPT).length).toBeLessThanOrEqual(12)
  })
})
