import { describe, expect, it } from 'vitest'
import { byPlatform } from './ConnectionHub'
import type { HubConnection } from './api'

const row = (id: string, provider: string) => ({ id, provider }) as unknown as HubConnection

describe('each platform once (INTEG-CENTRE-001)', () => {
  it('gathers a platform’s authorisations together and keeps the sort’s order', () => {
    const grouped = byPlatform([row('1', 'snapchat'), row('2', 'meta'), row('3', 'snapchat')])

    expect(grouped.map(([provider, rows]) => [provider, rows.map((r) => r.id)])).toEqual([['snapchat', ['1', '3']], ['meta', ['2']]])
  })
})
