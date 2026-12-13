import { Suspense, type ComponentProps } from 'react'
import { lazyWithReload } from '@/lib/chunkReload'
import type { StoreAnalyticsBlock as Block } from './StoreAnalyticsBlock'
import type { StoreReportTab as Tab } from './StoreReportTab'

/*
 * «تحليلات المتجر والزيارات» loads in a chunk of its own, only where it is drawn: inside the shared report's first download it put
 * `/r/` over its bundle budget (src/build/bundleBudget.ts). The print route awaits `loadStoreAnalytics` before it signals readiness.
 */
export const loadStoreAnalytics = () => Promise.all([import('./StoreAnalyticsBlock'), import('./StoreReportTab')]).then(([block]) => block)
const Lazy = lazyWithReload(() => import('./StoreAnalyticsBlock').then((m) => ({ default: m.StoreAnalyticsBlock })))
const LazyTab = lazyWithReload(() => import('./StoreReportTab').then((m) => ({ default: m.StoreReportTab })))

export function StoreAnalyticsBlock(props: ComponentProps<typeof Block>) {
  return <Suspense fallback={<div aria-hidden style={{ minHeight: 320 }} />}><Lazy {...props} /></Suspense>
}

/** STORE-REPORT-TAB-001 — the store's own tab, in a chunk of its own for the same reason. */
export function StoreReportTab(props: ComponentProps<typeof Tab>) {
  return <Suspense fallback={<div aria-hidden style={{ minHeight: 480 }} />}><LazyTab {...props} /></Suspense>
}
