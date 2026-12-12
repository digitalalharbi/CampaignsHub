import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Circle } from 'lucide-react'
import { getData } from '@/lib/api/client'
import { Num } from '@/components/ui/Num'
import { formatDate } from './portalAccountApi'

/** CLIENT-PORTAL-TASKS-001 — the tasks the agency chose to show this client: title, state and date. */
export interface PortalTask { id: string; title: string; done: boolean; due_date: string | null; overdue: boolean }

export const listPortalTasks = () => getData<{ tasks: PortalTask[] }>('/client/tasks')

/** Draws nothing until the agency shares a task — no empty box on a client's home. */
export function PortalTasks({ ar }: { ar: boolean }) {
  const q = useQuery({ queryKey: ['client', 'tasks'], queryFn: listPortalTasks, retry: false })
  const tasks = q.data?.tasks ?? []
  if (tasks.length === 0) return null
  const done = tasks.filter((t) => t.done).length

  return (
    <section data-testid="portal-tasks" className="mt-3 rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-text-primary">{ar ? 'المهام' : 'Tasks'}</h2>
        <span className="text-xs font-semibold text-text-muted">{ar ? 'تم التنفيذ' : 'Done'} <span className="tnum" dir="ltr">{done}/{tasks.length}</span></span>
      </div>
      <ul className="divide-y divide-border">
        {tasks.map((task) => (
          <li key={task.id} className="flex items-center gap-2 py-2.5">
            {task.done ? <CheckCircle2 size={16} className="shrink-0 text-success" aria-label={ar ? 'تم التنفيذ' : 'Done'} /> : <Circle size={16} className="shrink-0 text-text-muted" aria-label={ar ? 'قيد العمل' : 'Open'} />}
            <span className={`min-w-0 flex-1 text-sm ${task.done ? 'text-text-muted line-through' : 'text-text-primary'}`}>{task.title}</span>
            {task.due_date && <span className={`text-xs ${task.overdue ? 'font-semibold text-danger' : 'text-text-muted'}`}><Num>{formatDate(task.due_date)}</Num></span>}
          </li>
        ))}
      </ul>
    </section>
  )
}
