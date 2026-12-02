import { Bell } from 'lucide-react'
import { NotificationsTab } from '@/features/settings/tabs/NotificationsTab'
import { useUi } from '@/stores/ui'

/**
 * Personal notification preferences — the page every email's «إدارة التفضيلات» link opens.
 *
 * NOTIF-ONE-PAGE-001 (Owner, 2026-12-02): one card with four tabs and one save, instead of three cards stacked over eleven
 * screens. Sound, devices, the morning brief and the muted types are inside it, each once.
 */
export function PersonalNotificationsPage() {
  const ar = useUi((s) => s.locale) === 'ar'

  return (
    <div className="flex flex-col gap-3">
      <h1 className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-text-primary">
        <Bell size={20} /> {ar ? 'الإشعارات الشخصية' : 'Personal notifications'}
      </h1>
      <NotificationsTab />
    </div>
  )
}
