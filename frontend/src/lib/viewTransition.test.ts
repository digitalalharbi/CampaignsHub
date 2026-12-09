import { afterEach, describe, expect, it, vi } from 'vitest'
import { canAnimateNavigation, isSkippedTransition, staysOnPage, withViewTransition } from './viewTransition'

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
    await router.navigate('/agency/campaigns', { state: { from: 'rail' } })
    expect(navigate).toHaveBeenCalledWith('/agency/campaigns', { state: { from: 'rail' }, viewTransition: true })
  })

  it('VIEW-TRANSITION-REDIRECT-001: a replace (a redirect inside the click\'s transition) is not animated a second time', async () => {
    setApi(true); setReduced(false)
    const navigate = vi.fn().mockResolvedValue(undefined)
    const router = withViewTransition({ navigate, state: { location: { pathname: '/agency/ad-groups' } } })
    await router.navigate('/agency/campaigns?level=ad_sets', { replace: true })
    expect(navigate).toHaveBeenLastCalledWith('/agency/campaigns?level=ad_sets', { replace: true })
  })

  it('a skipped transition is not reported as a failure; anything else still is', () => {
    const skipped = new DOMException('Transition was skipped. skipTransition() called', 'AbortError')
    expect(isSkippedTransition(skipped)).toBe(true)
    expect(isSkippedTransition(new DOMException('The user aborted a request.', 'AbortError'))).toBe(false)
    expect(isSkippedTransition(new Error('Transition was skipped'))).toBe(false)
  })

  it('VIEW-TRANSITION-SAME-PAGE-001: a query or hash change on the same page is not animated, a page change is', async () => {
    setApi(true); setReduced(false)
    const navigate = vi.fn().mockResolvedValue(undefined)
    const router = withViewTransition({ navigate, state: { location: { pathname: '/agency/dashboard' } } })

    await router.navigate('?from=2026-12-01&to=2026-12-09', { replace: true })
    expect(navigate).toHaveBeenLastCalledWith('?from=2026-12-01&to=2026-12-09', { replace: true })
    await router.navigate({ search: '?project=p1' })
    expect(navigate).toHaveBeenLastCalledWith({ search: '?project=p1' }, undefined)
    await router.navigate('/agency/dashboard/?tab=x')
    expect(navigate).toHaveBeenLastCalledWith('/agency/dashboard/?tab=x', undefined)
    await router.navigate('#top')
    expect(navigate).toHaveBeenLastCalledWith('#top', undefined)

    await router.navigate('/agency/campaigns?from=1')
    expect(navigate).toHaveBeenLastCalledWith('/agency/campaigns?from=1', { viewTransition: true })
    await router.navigate({ pathname: '/agency/tasks' })
    expect(navigate).toHaveBeenLastCalledWith({ pathname: '/agency/tasks' }, { viewTransition: true })
  })

  it('reads a relative target from the current page', () => {
    expect(staysOnPage('?a=1', '/agency')).toBe(true)
    expect(staysOnPage('.', '/agency')).toBe(true)
    expect(staysOnPage('campaigns', '/agency')).toBe(false)
    expect(staysOnPage('..', '/agency/tasks')).toBe(false)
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
