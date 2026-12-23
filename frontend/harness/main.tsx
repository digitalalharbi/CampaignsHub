import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '@fontsource/ibm-plex-sans-arabic/400.css'
import '@fontsource/ibm-plex-sans-arabic/700.css'
import '../src/index.css'
import { useUi } from '@/stores/ui'
import SiteSourcesBoard from '@/features/analytics/ga4/SiteSourcesBoard'
import type { MatchPayload } from '@/features/analytics/ga4/matchTypes'

const theme = new URLSearchParams(location.search).get('theme') ?? 'dark'
document.documentElement.dataset.theme = theme
useUi.setState({ locale: 'ar' })
const row = (key: string, kind: string, purchases: number, label: string | null = null) => ({ key, kind, label, sessions: purchases * 20, purchases, revenue: purchases * 330, revenue_usd: null })
const data = {
  state: 'ready', basis: 'ga4', order_level: false, property: { currency: 'SAR' },
  platforms: [
    { platform: 'snapchat', claimed: { conversions: 1794 }, ga4: { purchases: 221, revenue: 54204 } },
    { platform: 'google', claimed: { conversions: 818 }, ga4: { purchases: 500, revenue: 147257 } },
    { platform: 'tiktok', claimed: { conversions: 365 }, ga4: { purchases: 50, revenue: 13015 } },
    { platform: 'meta', claimed: { conversions: 113 }, ga4: { purchases: 8, revenue: 2658 } },
    { platform: 'openai', claimed: { conversions: 4 }, ga4: { purchases: 1, revenue: 69 } },
  ],
  sources: {
    total: { sessions: 105754, purchases: 3793, revenue: 1248321, revenue_usd: null },
    groups: [
      { key: 'ads', sessions: 51288, purchases: 780, revenue: 217203, revenue_usd: null, rows: [row('google', 'platform', 500), row('snapchat', 'platform', 221), row('tiktok', 'platform', 50), row('meta', 'platform', 8), row('other_paid', 'other_paid', 1)] },
      { key: 'others', sessions: 20000, purchases: 1646, revenue: 600000, revenue_usd: null, rows: [row('snapchat', 'social', 1376, 'snapchat'), row('google', 'search', 103, 'google'), row('الرمث', 'utm', 84, 'الرمث'), row('poplme', 'referral', 16, 'poplme.co'), row('ig', 'social', 6, 'ig'), row('rest', 'rest', 61)] },
      { key: 'unknown', sessions: 32448, purchases: 1367, revenue: 431118, revenue_usd: null, rows: [row('direct', 'direct', 1308), row('not_set', 'not_set', 59)] },
    ],
  },
} as unknown as MatchPayload
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <div dir="rtl" className="min-h-screen bg-page p-4 text-text-primary"><SiteSourcesBoard data={data} ar onToggle={() => {}} /></div>
  </QueryClientProvider>,
)
