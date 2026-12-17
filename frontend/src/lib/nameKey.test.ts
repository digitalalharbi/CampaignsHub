import { describe, expect, it } from 'vitest'
import { nameKey, sameName } from './nameKey'

describe('nameKey (CLIENT-NAME-ONE-001)', () => {
  it('reads one name the way people type it, like the server', () => {
    expect(sameName('أفق', 'افق')).toBe(true)
    expect(sameName(' جمعية  افق ', 'جمعية أفق')).toBe(true)
    expect(sameName('ديوان القهوة 1K', 'ديوان القهوه 1k')).toBe(true)
    expect(sameName('\u200Fويم ماركت\u200E', 'ويم ماركت')).toBe(true)
    expect(sameName('مكة ١', 'مكة 1')).toBe(true)
  })

  it('keeps different names apart and never matches empty ones', () => {
    expect(sameName('ويب ماركت', 'ويم ماركت')).toBe(false)
    expect(sameName('', '')).toBe(false)
    expect(nameKey('  Wim  Market ')).toBe('wim market')
  })
})
