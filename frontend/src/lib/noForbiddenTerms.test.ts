import { describe, expect, it } from 'vitest'
import glossary from './voice/glossary.json'

/**
 * WORDING-001 — the Owner's style guide (MASTER 2026-11-11, Appendix A task 4) retired these words.
 *
 * The acceptance rule: searching the displayed text for them returns zero. Money is «الميزانية، الإنفاق،
 * المتبقي»; the limit is «الحد», never «العتبة»; usage in a subscription is «الاستخدام»; and the client list is
 * not a «محفظة». Comments may still name a retired word to explain why it is gone, so they are stripped first.
 *
 * DEFERRED lists files another batch owns; it is empty since ALERT-RULES-MANAGE-001 cleaned the alert rules,
 * registrations and payments screens.
 */
const TREE: Record<string, string> = import.meta.glob('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

/*
 * VOICE-UNIFY-002 — the retired words now live in lib/voice/glossary.json, the one dictionary the backend guard
 * (tests/Unit/VoiceGlossaryTest.php) reads too. The earlier batches' reasons are kept in the git history of this file:
 * WORDING-001, ALERT-RULES-MANAGE-001, AD-GROUP-TERM-001 and SAUDI-VOICE-001.
 */
const FORBIDDEN: string[] = glossary.retired

const DEFERRED: string[] = []

function code(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
}

describe('retired words never reach the screen', () => {
  const files = Object.entries(TREE).filter(([path]) =>
    !/\.test\.(ts|tsx)$/.test(path) && !path.includes('/src/test/') && !path.includes('noForbiddenTerms') && !path.includes('/lib/voice/') && !DEFERRED.some((d) => path.includes(d)))

  it.each(FORBIDDEN)('«%s» appears in no interface string', (word) => {
    const offenders = files.filter(([, source]) => code(source).includes(word)).map(([path]) => path)
    expect(offenders).toEqual([])
  })

  it('does not call the money «consumed» or «spent» in the Arabic budget columns', () => {
    const all = files.map(([, s]) => code(s)).join('\n')
    expect(all).not.toMatch(/['"`]المنصرف|['"`]المصروف/)
  })
})
