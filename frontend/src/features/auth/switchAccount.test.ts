import { afterEach, describe, expect, it } from 'vitest'
import { switchAccountPath } from './switchAccount'

describe('switchAccountPath (LOGIN-ACCOUNT-CHOOSER-001)', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('opens sign-in in switching mode and returns to the refused page', () => {
    window.history.replaceState(null, '', '/agency/budgets?tab=x')
    expect(switchAccountPath()).toBe('/login?switch=1&redirect=%2Fagency%2Fbudgets%3Ftab%3Dx')
  })

  it('never returns to the sign-in or switcher pages', () => {
    window.history.replaceState(null, '', '/switch')
    expect(switchAccountPath()).toBe('/login?switch=1')
  })
})
