import type { SpecialistKey } from './api'

/**
 * OPS-V2-AGENTS-001 — the six specialists as named colleagues (Owner, 2026-12-20: «الأسماء ممتازة», the section is «الوكلاء»).
 *
 * One registry for every surface that names an agent: the team board, an agent's profile, the agents' performance page and any
 * chip that says who filed a request. The server keeps its codes (`campaign`, `analyst` …); these are only their faces.
 *
 * Requests filed by the engines a specialist runs are his: the automation rules, the budget guard, the rebalance and a restore are
 * the paid-campaigns desk (راشد). A request filed by a person or by the assistant itself belongs to nobody here.
 */
export type TeamKey = 'performance' | 'content'

export interface Persona {
  key: SpecialistKey
  ar: string
  en: string
  titleAr: string
  titleEn: string
  team: TeamKey
  /** Token classes only (no painted brand colour): the avatar disc, the accent text, a soft fill. */
  disc: string
  text: string
  soft: string
  look: { gender: 'm' | 'f'; skin: string; veil?: string }
}

export const PERSONAS: readonly Persona[] = [
  { key: 'campaign', ar: 'راشد', en: 'Rashid', titleAr: 'أخصائي الحملات المدفوعة', titleEn: 'Paid campaigns specialist', team: 'performance', disc: 'bg-brand-600', text: 'text-brand-600', soft: 'bg-brand-50', look: { gender: 'm', skin: '#d9a77c' } },
  { key: 'analyst', ar: 'بدر', en: 'Badr', titleAr: 'محلل الأداء والبيانات', titleEn: 'Performance analyst', team: 'performance', disc: 'bg-info', text: 'text-info', soft: 'bg-info/10', look: { gender: 'm', skin: '#c99069' } },
  { key: 'builder', ar: 'فيصل', en: 'Faisal', titleAr: 'مخطط الحملات', titleEn: 'Campaign planner', team: 'performance', disc: 'bg-text-secondary', text: 'text-text-secondary', soft: 'bg-surface-secondary', look: { gender: 'm', skin: '#d29f74' } },
  { key: 'creative', ar: 'لمى', en: 'Lama', titleAr: 'صانعة المحتوى الإعلاني', titleEn: 'Ad content creator', team: 'content', disc: 'bg-purple', text: 'text-purple', soft: 'bg-purple/10', look: { gender: 'f', skin: '#e8bd98', veil: '#1e293b' } },
  { key: 'leads', ar: 'نواف', en: 'Nawaf', titleAr: 'مسؤول العملاء المحتملين', titleEn: 'Leads officer', team: 'content', disc: 'bg-teal', text: 'text-teal', soft: 'bg-teal/10', look: { gender: 'm', skin: '#b9825c' } },
  { key: 'reports', ar: 'ريم', en: 'Reem', titleAr: 'أخصائية التقارير', titleEn: 'Reports specialist', team: 'content', disc: 'bg-brand-gold', text: 'text-brand-gold', soft: 'bg-brand-gold/15', look: { gender: 'f', skin: '#e0b08a', veil: '#3b0764' } },
]

export const TEAMS: Record<TeamKey, { ar: string; en: string; jobsAr: string; jobsEn: string }> = {
  performance: { ar: 'فريق الأداء', en: 'Performance team', jobsAr: 'حملات · تحليل · تخطيط', jobsEn: 'Campaigns · analysis · planning' },
  content: { ar: 'فريق المحتوى والعملاء', en: 'Content & customers team', jobsAr: 'محتوى · عملاء · تقارير', jobsEn: 'Content · leads · reports' },
}

const OWNED_BY: Record<string, SpecialistKey> = { rules: 'campaign', budget_guard: 'campaign', rebalance: 'campaign', restore: 'campaign' }

/** Whose desk a request or a conversation belongs to; null for a person, the assistant or an unknown code. */
export function personaKeyOf(agent: string | null | undefined): SpecialistKey | null {
  if (!agent) return null
  if (PERSONAS.some((p) => p.key === agent)) return agent as SpecialistKey
  return OWNED_BY[agent] ?? null
}

export function personaOf(agent: string | null | undefined): Persona | null {
  const key = personaKeyOf(agent)
  return key ? PERSONAS.find((p) => p.key === key) ?? null : null
}

export const personaName = (p: Persona, ar: boolean) => (ar ? p.ar : p.en)
export const personaTitle = (p: Persona, ar: boolean) => (ar ? p.titleAr : p.titleEn)
