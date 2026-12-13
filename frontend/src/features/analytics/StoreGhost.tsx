import { Banknote, CreditCard, MapPin, Package, Receipt, Route, ShoppingCart, Store, Tag, Users } from 'lucide-react'
import { ProviderMark } from '@/components/ProviderMark'
import { Badge } from '@/components/ui/Badge'
import { ChartCard } from './charts'

/**
 * STORE-GHOST-001 (Owner 2026-12-13) — «التنسيق الحالي للمتجر كان إبداعي لكنه مخفي لأنه لا يوجد بيانات … ابعد كل البعد عن النص».
 *
 * The store tab keeps its whole creative layout when there is nothing to draw yet: every part is on the page, drawn as a
 * quiet outline of what it will hold (tiles with a curve, the orders line, circles, the week's heat map, the best sellers,
 * the bars of platform against store). It carries no figure, so nothing here can be read as a result — and no sentence
 * beyond a part's title and one chip. When orders arrive the real parts take these places.
 */
const MUTED = 'text-text-muted/40'

function GhostCurve({ className = 'h-9 w-full' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={`${className} ${MUTED}`} aria-hidden>
      <path d="M0 24 C12 22 18 10 30 14 S52 26 64 16 S88 4 100 8" fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      <path d="M0 24 C12 22 18 10 30 14 S52 26 64 16 S88 4 100 8 L100 30 L0 30 Z" fill="currentColor" opacity="0.18" />
    </svg>
  )
}

function GhostDonut({ size = 112 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 42 42" className={MUTED} aria-hidden>
      <circle cx="21" cy="21" r="15.9" fill="none" stroke="currentColor" strokeWidth="5" opacity="0.25" />
      <circle cx="21" cy="21" r="15.9" fill="none" stroke="currentColor" strokeWidth="5" strokeDasharray="38 62" strokeDashoffset="25" />
      <circle cx="21" cy="21" r="15.9" fill="none" stroke="currentColor" strokeWidth="5" strokeDasharray="22 78" strokeDashoffset="-13" opacity="0.6" />
    </svg>
  )
}

function Tile({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-dashed border-border bg-surface p-3">
      <span className="inline-flex items-center gap-1.5 truncate text-xs font-semibold text-text-muted">{icon}{title}</span>
      <span className="h-6 w-20 rounded-md bg-surface-secondary" aria-hidden />
      <GhostCurve />
    </div>
  )
}

function Part({ title, children, testId }: { title: string; children: React.ReactNode; testId: string }) {
  return (
    <ChartCard title={title}>
      <div data-testid={testId} className="flex min-h-[140px] items-center justify-center">{children}</div>
    </ChartCard>
  )
}

export function StoreGhost({ ar, chip, testId = 'store-ghost', stores }: { ar: boolean; chip: string; testId?: string; stores?: Array<'salla' | 'zid'> }) {
  const t = (a: string, e: string) => (ar ? a : e)
  const heat = Array.from({ length: 7 * 16 }, (_, i) => (i * 7 + (i % 5) * 3) % 10)

  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-4" aria-label={chip}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="info">{chip}</Badge>
        {(stores ?? ['salla', 'zid']).map((p) => <ProviderMark key={p} provider={p} size={22} />)}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile icon={<Banknote size={14} aria-hidden />} title={t('صافي المبيعات', 'Net sales')} />
        <Tile icon={<Receipt size={14} aria-hidden />} title={t('الطلبات', 'Orders')} />
        <Tile icon={<ShoppingCart size={14} aria-hidden />} title={t('متوسط الطلب', 'Average order')} />
        <Tile icon={<Users size={14} aria-hidden />} title={t('العملاء', 'Customers')} />
      </div>

      <Part testId="store-ghost-series" title={t('الطلبات والمبيعات', 'Orders & sales')}>
        <GhostCurve className="h-40 w-full" />
      </Part>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Part testId="store-ghost-sources" title={t('مصادر الطلبات', 'Order sources')}><GhostDonut /></Part>
        <Part testId="store-ghost-payments" title={t('طرق الدفع', 'Payment methods')}><GhostDonut /></Part>
        <Part testId="store-ghost-funnel" title={t('قمع المتجر', 'Store funnel')}>
          <div className={`flex w-full flex-col items-center gap-1.5 ${MUTED}`} aria-hidden>
            {[100, 76, 54, 36].map((w) => <span key={w} className="h-4 rounded-md bg-current" style={{ width: `${w}%`, opacity: 0.2 + w / 200 }} />)}
          </div>
        </Part>
      </div>

      <Part testId="store-ghost-vs" title={t('المنصة مقابل المتجر', 'Platform vs store')}>
        <div className={`flex w-full flex-col gap-3 ${MUTED}`} aria-hidden>
          {[['86%', '52%'], ['64%', '40%'], ['38%', '30%']].map(([a, b], i) => (
            <div key={i} className="flex flex-col gap-1">
              <span className="h-3 rounded-full bg-current" style={{ width: a }} />
              <span className="h-3 rounded-full bg-current opacity-60" style={{ width: b }} />
            </div>
          ))}
        </div>
      </Part>

      <Part testId="store-ghost-heat" title={t('متى يشتري عملاؤك', 'When your customers buy')}>
        <div className={`grid w-full gap-[3px] ${MUTED}`} style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }} aria-hidden>
          {heat.map((n, i) => <span key={i} className="h-3 rounded-sm bg-current" style={{ opacity: 0.08 + n / 14 }} />)}
        </div>
      </Part>

      <Part testId="store-ghost-products" title={t('الأكثر مبيعًا', 'Best sellers')}>
        <div className="grid w-full grid-cols-3 gap-2 sm:grid-cols-6" aria-hidden>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex flex-col gap-1.5 rounded-xl border border-dashed border-border p-2">
              <span className="grid aspect-[4/3] place-items-center rounded-lg bg-surface-secondary text-text-muted/50"><Package size={22} /></span>
              <span className="h-2 w-3/4 rounded bg-surface-secondary" />
            </div>
          ))}
        </div>
      </Part>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Part testId="store-ghost-cities" title={t('المدن', 'Cities')}><GhostDonut size={96} /></Part>
        <Part testId="store-ghost-customers" title={t('جديد مقابل عائد', 'New vs returning')}><GhostDonut size={96} /></Part>
        <Part testId="store-ghost-coupons" title={t('الكوبونات', 'Coupons')}><Tag className={MUTED} size={40} aria-hidden /></Part>
        <Part testId="store-ghost-abandoned" title={t('سلات متروكة', 'Abandoned carts')}><ShoppingCart className={MUTED} size={40} aria-hidden /></Part>
      </div>

      <div className="hidden" aria-hidden><Store /><CreditCard /><MapPin /><Route /></div>
    </div>
  )
}
