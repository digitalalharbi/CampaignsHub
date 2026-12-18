import { FormatBoard } from '@/features/content/FormatBoard'
import type { FormatComparisonPayload } from '@/features/content/api'

/**
 * FORMAT-COMPARE-INTERACTIVE-001 → FORMAT-BOARD-001: the live and saved report's «مقارنة أنواع المحتوى» is the SAME board Analytics draws
 * (`FormatBoard`, built on the one contribution board). Kept as a name so the report blocks that import it need not change.
 */
export function FormatComparisonInteractive({ data, ar, client, heading = true, framed = true }: { data: FormatComparisonPayload; ar: boolean; client: boolean; heading?: boolean; framed?: boolean }) {
  return <FormatBoard data={data} ar={ar} client={client} heading={heading} framed={framed} />
}
