import type { ReactNode } from 'react'
import { CirclePause, MessagesSquare, Pencil, Play, Repeat, TrendingDown, TrendingUp } from 'lucide-react'
import { withMark } from '@/lib/money/mark'
import type { AgentTally, WorkKind } from './agentActivity'

/** OPS-V2-AGENTS-PERF-001 — the words and marks of an agent's work, shared by «إنجاز الوكلاء» and an agent's file. */
const num = (n: number) => n.toLocaleString('en-US')

export const KIND_WORDS: Record<WorkKind, { ar: string; en: string; icon: ReactNode; tone: string }> = {
  stop: { ar: 'إيقاف', en: 'Pause', icon: <CirclePause size={14} />, tone: 'bg-danger-soft text-danger' },
  resume: { ar: 'تشغيل', en: 'Resume', icon: <Play size={14} />, tone: 'bg-success-soft text-success' },
  cut: { ar: 'خفض', en: 'Cut', icon: <TrendingDown size={14} />, tone: 'bg-warning-soft text-warning' },
  raise: { ar: 'رفع', en: 'Raise', icon: <TrendingUp size={14} />, tone: 'bg-success-soft text-success' },
  change: { ar: 'تعديل', en: 'Change', icon: <Pencil size={14} />, tone: 'bg-surface-secondary text-text-secondary' },
  talk: { ar: 'محادثة', en: 'Conversation', icon: <MessagesSquare size={14} />, tone: 'bg-info/10 text-info' },
  run: { ar: 'جولة مجدولة', en: 'Scheduled round', icon: <Repeat size={14} />, tone: 'bg-brand-50 text-brand-700' },
}

/** The effect a tally states, in words: lowered daily budgets, else pauses carried out, else nothing claimed. */
export function effectOf(t: AgentTally, ar: boolean): { value: string; label: string } {
  if (t.dailyCut && t.dailyCut.amount > 0) return { value: `−${withMark(num(Math.round(t.dailyCut.amount)), t.dailyCut.currency)}`, label: ar ? 'خفض يومي نُفّذ' : 'Daily cut carried out' }
  if (t.stops > 0) return { value: num(t.stops), label: ar ? 'إيقاف نُفّذ' : 'Pauses carried out' }

  return { value: '—', label: ar ? 'لا أثر مسجّل' : 'No recorded effect' }
}

