import { describe, expect, it } from 'vitest'
import { topCampaigns } from './performance'
import type { CampaignRow } from './api'

const row = (over: Partial<CampaignRow>): CampaignRow => ({
  id: 'c', project_id: 'p', name: 'c', status: 'active', family: 'awareness', platform: 'tiktok',
  spend: 0, result: null, result_label: null, cost_per_result: null, cost_label: null, roas: null, ...over,
} as CampaignRow)

describe('DASH-PERIOD-STRICT-001 — best campaigns', () => {
  it('never lists a campaign that neither spent nor produced anything in the period', () => {
    const live = row({ id: 'live', spend: 347, result: 651000, cost_per_result: 0.53 })
    const dark = row({ id: 'x-dark', platform: 'x', spend: 0, result: 0 })
    const unknown = row({ id: 'x-null', platform: 'x', spend: null, result: null })
    expect(topCampaigns([dark, unknown, live], 'awareness').map((r) => r.id)).toEqual(['live'])
  })

  it('returns nothing when the whole period is dark', () => {
    expect(topCampaigns([row({ id: 'a' }), row({ id: 'b', spend: null })], 'awareness')).toEqual([])
  })
})
