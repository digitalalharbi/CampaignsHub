import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * STORE-NUMBERS-DIRECTION-001 (Owner 2026-12-23 12:36, «تحرى الدقة بالارقام وتنسيقها بمعنى ما يطلع الرقم مقلوب!»).
 *
 * `<Num>` lays its content out left to right so a figure, a money amount or a percentage never flips. An Arabic sentence put inside it
 * is laid out left to right too and reads backwards: «425 طلب بكوبون من 5,651» showed as «طلب بكوبون من 5,651 425». In the store
 * category only the figure goes in `<Num>`; the words around it stay in the page's direction.
 */
const ARABIC = /[\u0600-\u06FF]/
const dirs = ['src/features/analytics', 'src/features/reports']
const files = dirs.flatMap((d) => readdirSync(d).filter((f) => /^(Store|Journey).*\.tsx$/.test(f)).map((f) => join(d, f)))

describe('store numbers never read backwards', () => {
  it('covers the store category', () => {
    expect(files.length).toBeGreaterThan(10)
  })

  it('no Arabic word is put inside <Num>', () => {
    const offenders: string[] = []
    for (const f of files) {
      const src = readFileSync(f, 'utf8')
      for (const m of src.matchAll(/<Num>([\s\S]*?)<\/Num>/g)) {
        if (ARABIC.test(m[1])) offenders.push(`${f}:${src.slice(0, m.index).split('\n').length}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
