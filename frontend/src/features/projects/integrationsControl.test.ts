import { describe, expect, it } from 'vitest'
import { hours } from '@/lib/counted'
import { buildIssues, latestSuccess, relativeTime, relativeUntil, sourceKind, type SourceAccount } from './integrationsControl'

const acc = (over: Partial<SourceAccount>): SourceAccount => ({
  id: 'a', provider: 'meta', account_type: 'ad_account', name: 'A', external_id: '1', last_synced_at: null, ...over,
})

describe('sourceKind', () => {
  it('tells ads, stores and the website apart', () => {
    expect(sourceKind(acc({}))).toBe('ads')
    expect(sourceKind(acc({ provider: 'salla', account_type: 'store' }))).toBe('store')
    expect(sourceKind(acc({ provider: 'zid', account_type: 'store' }))).toBe('store')
    expect(sourceKind(acc({ provider: 'ga4', account_type: 'property' }))).toBe('site')
  })
})

describe('buildIssues', () => {
  it('orders by what is lost, not by count, and ignores healthy and starting sources', () => {
    const issues = buildIssues([
      acc({ id: '1', name: 'late', health: 'delayed' }),
      acc({ id: '2', name: 'ok', health: 'healthy' }),
      acc({ id: '3', name: 'new', health: 'pending_first_sync' }),
      acc({ id: '4', name: 'gone', health: 'revoked' }),
      acc({ id: '5', name: 'failed', health: 'failed' }),
    ])
    expect(issues.map((i) => i.accountId)).toEqual(['4', '5', '1'])
    expect(issues[0].action).toBe('relink')
    expect(issues[1].action).toBe('sync')
  })

  it('flags an account behind a broken connection even when its own health has not caught up', () => {
    const issues = buildIssues([acc({ id: '1', provider: 'meta', health: 'healthy' })], new Set(['meta']))
    expect(issues[0]).toMatchObject({ health: 'connection', action: 'relink' })
    // Another platform's broken connection says nothing about this account.
    expect(buildIssues([acc({ id: '2', provider: 'tiktok' })], new Set(['meta']))).toHaveLength(0)
  })

  it('is stable for equal weight', () => {
    const issues = buildIssues([acc({ id: '1', name: 'b', health: 'failed' }), acc({ id: '2', name: 'a', health: 'failed' })])
    expect(issues.map((i) => i.name)).toEqual(['a', 'b'])
  })
})

describe('relativeTime', () => {
  const now = new Date('2026-12-10T12:00:00Z')
  it('speaks plainly, with Latin digits', () => {
    expect(relativeTime('2026-12-10T11:58:00Z', now, true)).toBe('قبل دقيقتين')
    expect(relativeTime('2026-12-10T11:00:00Z', now, true)).toBe('قبل ساعة')
    expect(relativeTime('2026-12-10T07:00:00Z', now, true)).toBe(`قبل ${hours(5, 'ar')}`)
    expect(relativeTime('2026-12-10T09:00:00Z', now, false)).toBe('3h ago')
    expect(relativeTime('2026-12-08T12:00:00Z', now, true)).toBe('قبل يومين')
    expect(relativeTime('2026-12-10T11:59:50Z', now, false)).toBe('just now')
  })
  it('returns null for empty or unreadable values, never a guess', () => {
    expect(relativeTime(null, now, true)).toBeNull()
    expect(relativeTime('nonsense', now, true)).toBeNull()
  })
})

describe('latestSuccess', () => {
  it('is the newest, or null when nothing ever succeeded', () => {
    expect(latestSuccess([acc({ last_synced_at: '2026-12-01T00:00:00Z' }), acc({ last_synced_at: '2026-12-05T00:00:00Z' })])).toBe('2026-12-05T00:00:00Z')
    expect(latestSuccess([acc({})])).toBeNull()
  })
})

describe('syncableIssues', () => {
  it('keeps only the accounts whose next step is a sync — a relink needs a person', async () => {
    const { syncableIssues } = await import('./integrationsControl')
    const issue = (accountId: string, action: 'sync' | 'relink' | 'details') => ({ accountId, provider: 'meta', name: accountId, health: 'x', weight: 1, action, ar: '', en: '' })
    expect(syncableIssues([issue('a', 'sync'), issue('b', 'relink'), issue('c', 'details'), issue('d', 'sync')]).map((i) => i.accountId)).toEqual(['a', 'd'])
  })
})

describe('TIME-COUNTED-001 — «ago» and «in» counted the Arabic way', () => {
  const now = new Date('2026-12-29T00:00:00Z')
  const at = (ms: number) => new Date(now.getTime() + ms).toISOString()

  it('says two minutes, an hour and two days in words, never «2 دقيقتان» or «1 ساعة»', () => {
    expect(relativeTime(at(-2 * 60_000), now, true)).toBe('قبل دقيقتين')
    expect(relativeUntil(at(2 * 60_000), now, true)).toBe('بعد دقيقتين')
    expect(relativeUntil(at(60 * 60_000), now, true)).toBe('بعد ساعة')
    expect(relativeUntil(at(2 * 86_400_000), now, true)).toBe('بعد يومين')
    expect(relativeUntil(at(3 * 60_000), now, true)).toBe('بعد 3 دقائق')
  })

  it('reads a time already due as now, and the database\'s own offset form', () => {
    expect(relativeUntil(at(-5000), now, true)).toBe('الآن')
    expect(relativeTime('2026-12-28 23:58:00+00', now, true)).toBe('قبل دقيقتين')
  })
})
