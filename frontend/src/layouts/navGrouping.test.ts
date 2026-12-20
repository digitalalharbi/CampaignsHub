import { describe, expect, it } from 'vitest'
import { appFoldedPaths, appNavGroups, appNavLeafPaths } from './appNav'
import { agencyFoldedPaths, agencyNavGroups, agencyNavLeafPaths } from './agencyNav'
import { navLeaves, type NavGroup } from './SidebarNav'

/**
 * Two things have to stay true at once, and they pull in opposite directions.
 *
 * Nothing may DISAPPEAR: grouping a rail is where a section quietly gets left out, nobody notices,
 * and a working feature becomes unreachable while its route still exists.
 *
 * But sections may MOVE: REG-001 took the multi-client tooling — a client roster, an inbound
 * requests inbox, client invoices, client conversations — out of the advertiser rail, because each
 * of them presumes you run campaigns for other people. While they were listed under `/app` an
 * advertiser signing in met an agency console, which is what made all five portals feel like one
 * product wearing different labels.
 *
 * So the guard below is not "the advertiser rail still has every path it used to". It is: every path
 * it used to have is still SOMEWHERE, in the portal whose purpose it serves. A section that vanishes
 * from both rails fails here, naming itself.
 */

/** `/app` as it was before REG-001: sixteen flat entries. */
const APP_BEFORE = [
  // ANALYTICS-ONE-BOARD-001 (Owner, 2026-11-19): `/app/dashboard` («لوحة التحليلات») is retired on purpose — its address redirects to
  // `/app/analytics` (pinned in `src/app/analyticsBoardRedirect.test.tsx`), so it is not «lost», it is one board now.
  '/app/dashboard', '/app/requests', '/app/clients', '/app/projects', '/app/campaigns',
  '/app/content', '/app/analytics', '/app/reports', '/app/tasks', '/app/integrations',
  '/app/files', '/app/alerts', '/app/messages', '/app/billing', '/app/subscriptions',
  '/app/settings',
]

/**
 * `/agency` as it was, plus its own subscription.
 *
 * An agency is itself a paying tenant of CampaignsHub, so it has both kinds of money: `billing` is
 * what its clients pay IT, `subscriptions` is what it pays US. The advertiser portal has only the
 * second — which is the distinction, rather than "the agency has no plan".
 */
const AGENCY_BEFORE = [
  // ANALYTICS-ONE-BOARD-001 — `/agency/dashboard` redirects to `/agency/analytics`; see the note above.
  '/agency/dashboard', '/agency/clients', '/agency/requests',
  '/agency/campaigns', '/agency/content', '/agency/reports', '/agency/tasks',
  '/agency/files', '/agency/alerts', '/agency/messages', '/agency/billing',
  '/agency/subscriptions', '/agency/team', '/agency/settings',
  /*
   * ADDED by CONNECT-001, deliberately, and pinned here so the next addition is also deliberate.
   *
   * This list is a guard against sections being LOST; growing it is a decision, and relaxing the
   * assertion into a subset check would be the thing decision 20 forbids. See the reversal recorded
   * in «the portals stay distinct» below for why an agency now has this entry.
   */
  /*
   * ADDED by SHORT-LINKS-001, deliberately.
   *
   * A short link belongs to whoever is sending the message, and an agency sends them on behalf of
   * five clients — the backend route is workspace-level and `portal:app,agency` like the rest, so
   * leaving the entry out of one portal would hide a working feature from the reader who uses it
   * most. Pinned here, like the two below, so the NEXT addition is also a decision.
   */
  '/agency/short-links',
  // FORMS-HUB-001 — the project's lead forms, beside the links that lead to them.
  '/agency/forms',
  '/agency/integrations',
  /*
   * ADDED by AGENCY-DECISION-SURFACES-001, deliberately.
   *
   * Recommendations and Spend limits were advertiser-only pages; `/agency/recommendations` answered
   * the not-found page while the API accepted agency operators on both routes. The same pages are
   * mounted under `/agency` and the rail says so.
   */
  '/agency/recommendations',
  '/agency/spend-limits',
  /*
   * ADDED by FIN-LOOP-001, deliberately: the approved budget of each project, beside the spend limits it must not be
   * confused with (the limits are now labelled «حدود الإنفاق», the style guide's word).
   */
  '/agency/budgets',
  // BUDGET-PLANNER-001 (Owner 2026-12-03) — the budget planner, under «روابط التتبع».
  '/agency/planner',
  /*
   * ADDED by DELIV-DASH-001, deliberately.
   *
   * The weekly delivery is the agency's own work (preparing, approving and sending a client's report and
   * watching their invoice), so it has no advertiser counterpart; the route is agency-only.
   */
  '/agency/delivery',
  /*
   * ADDED by AGENTS-CENTER-001, deliberately: the Agent Center sits beside Recommendations in both
   * portals, because an agent's proposal and a recommendation are read by the same operator.
   */
  '/agency/agents',
  // ADDED by OPS-V2-AGENTS-001 (Owner, 2026-12-20), deliberately: the named agents as a department, beside the rules.
  '/agency/agents/team',
  /*
   * ADDED by AUTO-RULES-UI-010 (Owner correction 2026-10-19), deliberately and FIRST in the AI agents area:
   * automated rules are the product, the conversation is secondary.
   */
  '/agency/automation',
  /*
   * ADDED by PORTFOLIO-SCOPE-001 §36, deliberately.
   *
   * «جميع المشاريع» is an agency-level scope, and an agency is the reader it was built for: how many
   * clients are running, which need somebody today, what is being spent. The route exists in both
   * portals; reachable only by typing the URL would leave «all projects» as something people arrive
   * at by clearing a filter, which is the state that unit removes. Pinned here so the next addition
   * is also a decision rather than a drift.
   */
  '/agency/portfolio',
  /*
   * ADDED for the same reason, and just as deliberately.
   *
   * Every metrics route on the server is `portal:app,agency` and always has been — the API has never
   * refused an agency operator. Only the link and the URL were missing, so `/agency/analytics`
   * answered 404 for the reader who runs media across five clients and is therefore the one who most
   * needs it. Mounted, not copied: the same `AnalyticsPage` component, per ADR 0002.
   */
  '/agency/analytics',
  /*
   * ADDED by NAV-ANALYTICS-001 (Owner, 2026-12-20), deliberately: «التحليلات» is a category of its own and its views are the analytics
   * page's own sections (`?tab=`) — five more ADDRESSES onto the same page, no new page; the summary is `/agency/analytics` above.
   */
  '/agency/analytics?tab=objective', '/agency/analytics?tab=platforms', '/agency/analytics?tab=creative', '/agency/analytics?tab=site', '/agency/analytics?tab=store',
  /*
   * ADDED by NAV-TAXONOMY-001 (Owner, 2026-10-21), deliberately. Four new ADDRESSES onto pages that already exist:
   * the campaign builder on the Campaigns page, the Analytics ad-set and ad tabs (where those rungs are read today),
   * and Approvals, which had a page and no entry.
   */
  /* LAUNCH-001 — «حملة جديدة» is its own page now, a real launch on the platforms' APIs; the campaigns page keeps `?launch=1` for the internal draft form. */
  '/agency/launch',
  /*
   * MOVED by ADV-CAMPAIGN-TABLES-001: «المجموعات» and «الإعلانات» open operational tables of their own now. The
   * Analytics ad-set and ad tabs still exist inside Analytics; the rail no longer points at them.
   */
  '/agency/ad-groups',
  '/agency/ads',
  '/agency/agents/approvals',
  '/agency/goals',
  '/agency/failed-actions',
]

/** The sections REG-001 moved out of the advertiser rail, and the portal each landed in. */
const MOVED_TO_AGENCY = ['requests', 'clients', 'messages', 'billing']

describe('no section is lost — moved is not the same as deleted', () => {
  it('keeps every advertiser section, in one portal or the other', () => {
    const everywhere = new Set([...appNavLeafPaths, ...agencyNavLeafPaths, ...appFoldedPaths, ...agencyFoldedPaths].map((p) => p.split('/')[2]))

    for (const path of APP_BEFORE) {
      expect(everywhere.has(path.split('/')[2]), `${path} exists in no rail`).toBe(true)
    }
  })

  it('lands each moved section in the agency rail specifically', () => {
    for (const section of MOVED_TO_AGENCY) {
      expect(agencyNavLeafPaths).toContain(`/agency/${section}`)
      expect(appNavLeafPaths).not.toContain(`/app/${section}`)
    }
  })

  it('keeps every agency section — in the rail, the settings menu, or folded into a page on purpose', () => {
    expect([...agencyNavLeafPaths, ...agencyFoldedPaths].sort()).toEqual([...AGENCY_BEFORE].sort())
  })

  it('names exactly what left the rail (NAV-HOME-PLANS-001)', () => {
    // NAV-SECTIONS-001 — the assistant, approvals and recommendations are tabs of their categories again.
    expect([...agencyFoldedPaths].sort()).toEqual(['/agency/launch', '/agency/portfolio', '/agency/spend-limits'])
    expect([...appFoldedPaths].sort()).toEqual(['/app/launch', '/app/portfolio'])
  })

  it('lists no section twice', () => {
    for (const paths of [[...appNavLeafPaths, ...appFoldedPaths], [...agencyNavLeafPaths, ...agencyFoldedPaths]]) {
      expect(new Set(paths).size).toBe(paths.length)
    }
  })
})

describe('the structure rules hold', () => {
  const rails: [string, readonly NavGroup[]][] = [
    ['app', appNavGroups],
    ['agency', agencyNavGroups],
  ]

  /**
   * Two levels: a group, and the sections in it. A third would turn the rail into a filing system,
   * and the type makes it unrepresentable — this asserts the data matches the intent as well.
   */
  it.each(rails)('%s stays two levels deep', (_name, groups) => {
    for (const group of groups) {
      expect(Array.isArray(group.leaves)).toBe(true)
      for (const leaf of group.leaves) {
        expect(leaf).not.toHaveProperty('leaves')
      }
    }
  })

  /**
   * A rail with more top-level entries than the flat one it replaced has simplified nothing.
   *
   * The bound counts DISCLOSURES — groups that actually expand — rather than rows, because the cost
   * this guards against is «how many things must I open before I find it», and a group of one
   * renders as a plain link (see `SidebarNav`). Counting those made a structural improvement look
   * like drift: NAV-IA-001 turned the sibling pair «المشاريع» / «جميع المشاريع» into one parent with
   * two short children, which REMOVED an ambiguous choice and added a row.
   */
  it.each(rails)('%s has fewer top-level entries than sections', (_name, groups) => {
    expect(groups.length).toBeLessThanOrEqual(navLeaves(groups).length)
    // NAV-SECTIONS-001 — a category is one link in the open rail, so nothing has to be opened; the Owner's list is ten.
    expect(groups.length).toBeLessThanOrEqual(10)
  })

  /** Every leaf points inside its own portal — grouping must not move a section to another one. */
  it('never points a section at another portal', () => {
    for (const leaf of navLeaves(appNavGroups)) expect(leaf.to.startsWith('/app/')).toBe(true)
    for (const leaf of navLeaves(agencyNavGroups)) expect(leaf.to.startsWith('/agency/')).toBe(true)
    for (const p of [...appFoldedPaths]) expect(p.startsWith('/app/')).toBe(true)
  })
})

/**
 * The portals must not become the same product with different colours. This is the regression guard
 * REG-001 exists for: if the advertiser rail ever grows the agency's sections again, this fails.
 */
describe('the portals stay distinct', () => {
  it('gives each portal sections the other does not have', () => {
    const app = new Set(appNavLeafPaths.map((p) => p.replace('/app', '')))
    const agency = new Set(agencyNavLeafPaths.map((p) => p.replace('/agency', '')))

    /*
     * REVERSED by CONNECT-001, and the reason it was written is worth keeping.
     *
     * It used to say: an agency connects accounts inside the client or project they belong to, so an
     * agency-wide screen would invite connecting an account to nothing in particular. The concern was
     * right and the conclusion was wrong — an agency operator simply had NO page on which to press
     * connect, in the portal they work in, while the API had accepted them all along
     * (`portal:app,agency` is on every integrations route). The concern is now answered where it
     * belongs: the page asks which client the discovered accounts belong to before it starts the
     * authorisation, and that choice travels inside the single-use state.
     *
     * Both portals therefore have it, and this entry stops distinguishing them.
     */
    expect(app.has('/integrations')).toBe(true)
    expect(agency.has('/integrations')).toBe(true)

    // Only the agency invoices anyone. Both pay for a plan, so `/subscriptions` is not the
    // distinguishing entry — `/billing` is.
    expect(agency.has('/billing')).toBe(true)
    expect(app.has('/billing')).toBe(false)

    // The agency decides who on its team may reach which client. The advertiser has no such question.
    expect(agency.has('/team')).toBe(true)
    expect(app.has('/team')).toBe(false)
  })

  /**
   * Clients is the agency's axis and is not the advertiser's anything.
   *
   * This assertion used to require the OPPOSITE of its second half — that `/app/clients` appear
   * under the advertiser's Work group, "nested rather than promoted". That framing is what the
   * regression looked like from inside: a multi-client roster in the advertiser portal, demoted a
   * level and therefore assumed to be a difference in emphasis rather than a difference in kind.
   */
  it('gives clients to the agency portal and to no other', () => {
    /*
     * Asserted on the DESTINATION, not on how many links share its heading.
     *
     * This used to require the agency's clients group to hold exactly one leaf, which had nothing to
     * do with what the test is named for and broke the moment Clients and Projects were grouped
     * together (SIMPLIFY-002). What matters is that `/agency/clients` exists and that no advertiser
     * link points at a client roster.
     */
    expect(agencyNavLeafPaths).toContain('/agency/clients')
    expect(navLeaves(appNavGroups).some((l) => l.to.includes('/clients'))).toBe(false)
  })

  /** The two rails must never be substitutable — a portal is not a colour scheme. */
  it('does not let one rail stand in for the other', () => {
    const app = navLeaves(appNavGroups).map((l) => l.to.replace('/app', '')).sort()
    const agency = navLeaves(agencyNavGroups).map((l) => l.to.replace('/agency', '')).sort()

    expect(app).not.toEqual(agency)
  })
})
