import { describe, expect, it } from 'vitest'
import { cadenceWords, commandArea, commandName } from './scheduledWords'

/** ADMIN-SCHEDULED-BOARD-001 — the shapes the schedule really uses (`php artisan schedule:list`, 2026-12-28), in words. */
describe('cadence in words', () => {
  it.each([
    ['* * * * *', 'كل دقيقة', 'Every minute'],
    ['*/5 * * * *', 'كل 5 دقائق', 'Every 5 minutes'],
    ['7,22,37,52 * * * *', 'كل 15 دقيقة', 'Every 15 minutes'],
    ['5,15,25,35,45,55 * * * *', 'كل 10 دقائق', 'Every 10 minutes'],
    ['20,50 * * * *', 'كل 30 دقيقة', 'Every 30 minutes'],
    ['40 * * * *', 'كل ساعة', 'Hourly'],
    ['50 */4 * * *', 'كل 4 ساعات', 'Every 4 hours'],
    ['40 6,10,14,18 * * *', '4 مرات يوميًا', '4 times a day'],
    ['30 2 * * *', 'يوميًا', 'Daily'],
  ])('%s', (expr, ar, en) => {
    expect(cadenceWords(expr, true)).toBe(ar)
    expect(cadenceWords(expr, false)).toBe(en)
  })

  it('leaves a shape it does not know as written rather than misreading it', () => {
    expect(cadenceWords('0 0 1-7 * 1', true)).toBe('0 0 1-7 * 1')
  })

  it('names a known command and keeps an unknown one visible by its signature', () => {
    expect(commandName('funding:refresh', true)).toBe('تحديث صرف الميزانيات')
    expect(commandArea('funding:refresh')).toBe('money')
    expect(commandName('new:command', true)).toBe('new:command')
  })
})
