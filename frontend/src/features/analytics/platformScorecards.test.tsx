import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PlatformScorecards, type ScoreItem } from './PlatformScorecards'

const item = (provider: string, spend: number, cpa: number): ScoreItem => ({
  provider,
  share: spend / 100,
  headline: { key: 'spend', label: 'Spend', text: `$${spend}`, value: spend },
  figures: [{ key: 'cpa', label: 'Cost', text: `$${cpa}`, value: cpa, lowerIsBetter: true }],
})

describe('PlatformScorecards', () => {
  it('draws a card per platform and stars the LOWEST cost', () => {
    render(<PlatformScorecards ar={false} items={[item('snapchat', 70, 12), item('tiktok', 30, 5)]} />)
    expect(screen.getByTestId('platform-scorecard-snapchat')).toBeInTheDocument()
    expect(screen.getByTestId('platform-scorecard-tiktok')).toBeInTheDocument()
    expect(screen.getByTestId('score-tiktok-cpa').querySelector('svg')).not.toBeNull()
    expect(screen.getByTestId('score-snapchat-cpa').querySelector('svg')).toBeNull()
  })

  it('prints a withheld figure as the dash it arrived as, with no bar and no star', () => {
    const withheld: ScoreItem = { ...item('meta', 10, 0), figures: [{ key: 'cpa', label: 'Cost', text: '—', value: null, lowerIsBetter: true }] }
    render(<PlatformScorecards ar={false} items={[item('snapchat', 70, 12), withheld]} />)
    expect(screen.getByTestId('score-meta-cpa').textContent).toContain('—')
    expect(screen.getByTestId('score-meta-cpa').querySelector('svg')).toBeNull()
  })

  it('draws nothing for no platforms', () => {
    const { container } = render(<PlatformScorecards ar items={[]} />)
    expect(container.firstChild).toBeNull()
  })
})
