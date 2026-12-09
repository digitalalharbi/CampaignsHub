import { afterEach, describe, expect, it, vi } from 'vitest'
import { canAnimateNavigation, withViewTransition } from './viewTransition'

const setApi = (present: boolean) => {
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: present ? () => ({}) : undefined })
}
const setReduced = (reduced: boolean) => {
  window.matchMedia = ((q: string) => ({ matches: reduced && q.includes('reduce') })) as unknown as typeof window.matchMedia
}

afterEach(() => {
  setApi(false)
})

describe('UX-VIEW-TRANSITIONS-001', () => {
  it('animates only where the API exists and motion is not reduced', () => {
    setApi(true); setReduced(false)
    expect(canAnimateNavigation()).toBe(true)
    setApi(false)
    expect(canAnimateNavigation()).toBe(false)
    setApi(true); setReduced(true)
    expect(canAnimateNavigation()).toBe(false)
  })

  it('turns viewTransition on for a path navigation and keeps the other options', async () => {
    setApi(true); setReduced(false)
    const navigate = vi.fn().mockResolvedValue(undefined)
    const router = withViewTransition({ navigate })
    await router.navigate('/agency/campaigns', { replace: true })
    expect(navigate).toHaveBeenCalledWith('/agency/campaigns', { replace: true, viewTransition: true })
  })

  it('leaves history steps, reduced motion, missing API and explicit choices untouched', async () => {
    setApi(true); setReduced(false)
    const navigate = vi.fn().mockResolvedValue(undefined)
    const router = withViewTransition({ navigate })
    await router.navigate(-1)
    expect(navigate).toHaveBeenLastCalledWith(-1, undefined)
    await router.navigate('/x', { viewTransition: false })
    expect(navigate).toHaveBeenLastCalledWith('/x', { viewTransition: false })
    setReduced(true)
    await router.navigate('/y')
    expect(navigate).toHaveBeenLastCalledWith('/y', undefined)
    setReduced(false); setApi(false)
    await router.navigate('/z')
    expect(navigate).toHaveBeenLastCalledWith('/z', undefined)
  })
})
