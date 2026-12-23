import { useState, type ReactNode } from 'react'
import { Globe, ShoppingBag } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { RIVAL_VIEW, type ViewKey } from './CompositionTree'

/**
 * SITE-AND-STORE-001 (Owner 2026-12-23 14:48, «اضيف تنبيه … وبعد الموافقة ينضاف … الموقع او المتجر واحد منهم باختلاف المصدر») — the
 * website and the store stay one choice by default (SITE-OR-STORE-001). Switching the second one on now asks first: show both, each
 * read from its own source, or replace the one that is on. Nothing changes until the person presses one of the two.
 */
export function useSiteStoreChoice(ar: boolean): (isOn: (v: ViewKey) => boolean, apply: (v: ViewKey, on: boolean, keepRival: boolean) => void) => [(v: ViewKey, on: boolean) => void, ReactNode] {
  // The question's state is the only hook, so a component may call this before an early return and bind its handlers after it.
  const [asked, setAsked] = useState<ViewKey | null>(null)

  return (isOn, apply) => bound(ar, asked, setAsked, isOn, apply)
}

function bound(ar: boolean, asked: ViewKey | null, setAsked: (v: ViewKey | null) => void, isOn: (v: ViewKey) => boolean, apply: (v: ViewKey, on: boolean, keepRival: boolean) => void): [(v: ViewKey, on: boolean) => void, ReactNode] {
  const t = (a: string, e: string) => (ar ? a : e)
  const name = (v: ViewKey) => (v === 'website' ? t('الموقع', 'the website') : t('المتجر', 'the store'))

  const onView = (v: ViewKey, on: boolean) => {
    const rival = RIVAL_VIEW[v]
    if (on && rival !== undefined && isOn(rival)) {
      setAsked(v)

      return
    }
    apply(v, on, false)
  }
  const rival = asked === null ? undefined : RIVAL_VIEW[asked]
  const close = () => setAsked(null)
  const dialog = (
    <Modal open={asked !== null} onClose={close} title={t('إظهار الموقع والمتجر معًا؟', 'Show the website and the store together?')} size="sm"
      footer={asked !== null && rival !== undefined && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" data-testid="site-store-cancel" onClick={close}>{t('إلغاء', 'Cancel')}</Button>
          <Button variant="secondary" data-testid="site-store-replace" onClick={() => { apply(asked, true, false); close() }}>{t(`استبدال ${name(rival)}`, `Replace ${name(rival)}`)}</Button>
          <Button data-testid="site-store-both" onClick={() => { apply(asked, true, true); close() }}>{t('إظهار الاثنين', 'Show both')}</Button>
        </div>
      )}>
      <div data-testid="site-store-confirm" className="grid gap-3">
        <div className="grid grid-cols-2 gap-2">
          {([['website', <Globe key="g" size={18} aria-hidden />, t('تحليلات الزيارات', 'Visit analytics')], ['store', <ShoppingBag key="s" size={18} aria-hidden />, t('سلة / زد', 'Salla / Zid')]] as const).map(([k, icon, src]) => (
            <div key={k} className="grid justify-items-center gap-1 rounded-xl border border-border bg-surface-secondary p-3 text-center">
              <span className="text-brand-600">{icon}</span>
              <span className="text-sm font-bold text-text-primary">{name(k)}</span>
              <span className="rounded-full bg-surface px-2 py-0.5 text-2xs font-semibold text-text-secondary">{t('المصدر', 'Source')}: {src}</span>
            </div>
          ))}
        </div>
        <p className="text-xs text-text-secondary">{t('لكل واحد مصدره؛ أرقام الطلبات والمبيعات بينهما تختلف بطبيعة المصدر ولا تُجمع.', 'Each reads its own source; their orders and sales differ by nature and are never added together.')}</p>
      </div>
    </Modal>
  )

  return [onView, dialog]
}
