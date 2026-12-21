import { Suspense, type ComponentProps } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Skeleton } from '@/components/ui/States'
import type { ReportAdDetail } from './ReportAdDetail'
import { lazyWithReload } from '@/lib/chunkReload'

// The full media player and deep metrics are needed only when an ad is opened.
// Keep them outside the public report's initial route budget, on every opener.
const Detail = lazyWithReload(() => import('./ReportAdDetail').then((m) => ({ default: m.ReportAdDetail })))

export function LazyReportAdDetail(props: ComponentProps<typeof ReportAdDetail>) {
  return (
    <Suspense fallback={
      <Modal open onClose={props.onClose} title={props.ad.name ?? (props.locale === 'ar' ? 'تفاصيل الإعلان' : 'Ad details')}>
        <Skeleton className="h-48 w-full" />
      </Modal>
    }>
      <Detail {...props} />
    </Suspense>
  )
}
