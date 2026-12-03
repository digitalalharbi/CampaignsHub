/**
 * TOOLS-QUICK-001 — the small calculators of /tools: two or three inputs, one big answer, computed in the browser.
 *
 * Only arithmetic the visitor owns. No platform fee, tax table or gateway rate is written here: those change and a wrong
 * one would be printed under CampaignsHub's name, so a fee is always something the visitor types.
 */
export type ToolCategory = 'marketing' | 'ecommerce'

export interface QuickInput { key: string; ar: string; en: string; suffix?: '%' | 'money' | 'x'; value: number }
export interface QuickTool {
  slug: string
  category: ToolCategory
  ar: string
  en: string
  inputs: QuickInput[]
  /** The answer, or null when the inputs cannot give one (a zero divisor). */
  compute: (v: Record<string, number>) => number | null
  unit: 'money' | '%' | 'x' | 'count'
  /** A usual range to colour the answer against: below `low` is weak, above `high` is strong (or the reverse). */
  band?: { low: number; high: number; higherIsBetter: boolean }
  /** The planner can open with these values. */
  toPlanner?: (v: Record<string, number>) => Record<string, string>
}

const div = (a: number, b: number) => (b > 0 ? a / b : null)

export const QUICK_TOOLS: readonly QuickTool[] = [
  {
    slug: 'roas', category: 'marketing', ar: 'معدل العائد', en: 'ROAS', unit: 'x',
    inputs: [{ key: 'revenue', ar: 'المبيعات', en: 'Revenue', suffix: 'money', value: 20000 }, { key: 'spend', ar: 'الإنفاق', en: 'Spend', suffix: 'money', value: 5000 }],
    compute: (v) => div(v.revenue, v.spend), band: { low: 2, high: 4, higherIsBetter: true },
  },
  {
    slug: 'cac', category: 'marketing', ar: 'تكلفة اكتساب العميل', en: 'Customer acquisition cost', unit: 'money',
    inputs: [{ key: 'spend', ar: 'الإنفاق', en: 'Spend', suffix: 'money', value: 5000 }, { key: 'customers', ar: 'العملاء الجدد', en: 'New customers', value: 100 }],
    compute: (v) => div(v.spend, v.customers),
  },
  {
    slug: 'ltv', category: 'marketing', ar: 'قيمة العميل', en: 'Customer lifetime value', unit: 'money',
    inputs: [
      { key: 'aov', ar: 'متوسط السلة', en: 'Average order', suffix: 'money', value: 250 },
      { key: 'orders', ar: 'طلبات في السنة', en: 'Orders a year', value: 3 },
      { key: 'years', ar: 'سنوات البقاء', en: 'Years retained', value: 2 },
    ],
    compute: (v) => v.aov * v.orders * v.years,
  },
  {
    slug: 'conversion-rate', category: 'marketing', ar: 'معدل التحويل', en: 'Conversion rate', unit: '%',
    inputs: [{ key: 'orders', ar: 'الطلبات', en: 'Orders', value: 60 }, { key: 'visits', ar: 'الزيارات', en: 'Visits', value: 4000 }],
    compute: (v) => { const r = div(v.orders, v.visits); return r === null ? null : r * 100 },
    band: { low: 1, high: 3, higherIsBetter: true },
  },
  {
    slug: 'cpc', category: 'marketing', ar: 'تكلفة النقرة', en: 'Cost per click', unit: 'money',
    inputs: [{ key: 'spend', ar: 'الإنفاق', en: 'Spend', suffix: 'money', value: 3000 }, { key: 'clicks', ar: 'النقرات', en: 'Clicks', value: 5000 }],
    compute: (v) => div(v.spend, v.clicks),
  },
  {
    slug: 'cpm', category: 'marketing', ar: 'تكلفة الألف ظهور', en: 'Cost per 1,000 impressions', unit: 'money',
    inputs: [{ key: 'spend', ar: 'الإنفاق', en: 'Spend', suffix: 'money', value: 3000 }, { key: 'impressions', ar: 'الظهور', en: 'Impressions', value: 400000 }],
    compute: (v) => { const r = div(v.spend, v.impressions); return r === null ? null : r * 1000 },
  },
  {
    slug: 'ctr', category: 'marketing', ar: 'معدل النقر', en: 'Click-through rate', unit: '%',
    inputs: [{ key: 'clicks', ar: 'النقرات', en: 'Clicks', value: 5000 }, { key: 'impressions', ar: 'الظهور', en: 'Impressions', value: 400000 }],
    compute: (v) => { const r = div(v.clicks, v.impressions); return r === null ? null : r * 100 },
    band: { low: 0.5, high: 1.5, higherIsBetter: true },
  },
  {
    slug: 'breakeven-roas', category: 'marketing', ar: 'عائد التعادل', en: 'Break-even ROAS', unit: 'x',
    inputs: [{ key: 'margin', ar: 'هامش الربح', en: 'Margin', suffix: '%', value: 30 }],
    compute: (v) => div(100, v.margin),
    toPlanner: (v) => ({ objective: 'sales', margin: String(v.margin) }),
  },
  {
    slug: 'order-profit', category: 'ecommerce', ar: 'ربحية الطلب', en: 'Profit per order', unit: 'money',
    inputs: [
      { key: 'price', ar: 'سعر البيع', en: 'Price', suffix: 'money', value: 250 },
      { key: 'cost', ar: 'تكلفة المنتج', en: 'Product cost', suffix: 'money', value: 110 },
      { key: 'shipping', ar: 'الشحن والتغليف', en: 'Shipping & packing', suffix: 'money', value: 25 },
      { key: 'fees', ar: 'رسوم المنصة والدفع', en: 'Platform & payment fees', suffix: '%', value: 3 },
      { key: 'returns', ar: 'نسبة المرتجعات', en: 'Returns', suffix: '%', value: 5 },
    ],
    compute: (v) => v.price * (1 - v.fees / 100) - v.cost - v.shipping - (v.returns / 100) * (v.price - v.cost),
    toPlanner: (v) => {
      const profit = v.price * (1 - v.fees / 100) - v.cost - v.shipping - (v.returns / 100) * (v.price - v.cost)
      return { objective: 'sales', aov: String(Math.round(v.price)), margin: String(Math.max(0, Math.round((profit / Math.max(v.price, 1)) * 100))) }
    },
  },
  {
    slug: 'product-pricing', category: 'ecommerce', ar: 'تسعير المنتج', en: 'Product pricing', unit: 'money',
    inputs: [{ key: 'cost', ar: 'التكلفة الكاملة', en: 'Full cost', suffix: 'money', value: 120 }, { key: 'margin', ar: 'الهامش المطلوب', en: 'Target margin', suffix: '%', value: 40 }],
    compute: (v) => (v.margin < 100 ? v.cost / (1 - v.margin / 100) : null),
  },
  {
    slug: 'profit-margin', category: 'ecommerce', ar: 'هامش الربح', en: 'Profit margin', unit: '%',
    inputs: [{ key: 'price', ar: 'سعر البيع', en: 'Price', suffix: 'money', value: 250 }, { key: 'cost', ar: 'التكلفة', en: 'Cost', suffix: 'money', value: 150 }],
    compute: (v) => { const r = div(v.price - v.cost, v.price); return r === null ? null : r * 100 },
  },
  {
    slug: 'breakeven', category: 'ecommerce', ar: 'نقطة التعادل', en: 'Break-even units', unit: 'count',
    inputs: [
      { key: 'fixed', ar: 'التكاليف الثابتة', en: 'Fixed costs', suffix: 'money', value: 20000 },
      { key: 'price', ar: 'سعر البيع', en: 'Price', suffix: 'money', value: 250 },
      { key: 'cost', ar: 'تكلفة الوحدة', en: 'Unit cost', suffix: 'money', value: 150 },
    ],
    compute: (v) => { const r = div(v.fixed, v.price - v.cost); return r === null ? null : Math.ceil(r) },
  },
  {
    slug: 'discount', category: 'ecommerce', ar: 'الخصم', en: 'Discount', unit: 'money',
    inputs: [{ key: 'price', ar: 'السعر', en: 'Price', suffix: 'money', value: 300 }, { key: 'off', ar: 'الخصم', en: 'Discount', suffix: '%', value: 20 }],
    compute: (v) => v.price * (1 - v.off / 100),
  },
  {
    slug: 'stacked-discounts', category: 'ecommerce', ar: 'الخصومات المتتالية', en: 'Stacked discounts', unit: '%',
    inputs: [{ key: 'a', ar: 'الخصم الأول', en: 'First', suffix: '%', value: 20 }, { key: 'b', ar: 'الخصم الثاني', en: 'Second', suffix: '%', value: 10 }],
    compute: (v) => (1 - (1 - v.a / 100) * (1 - v.b / 100)) * 100,
  },
  {
    slug: 'aov', category: 'ecommerce', ar: 'متوسط قيمة الطلب', en: 'Average order value', unit: 'money',
    inputs: [{ key: 'revenue', ar: 'المبيعات', en: 'Revenue', suffix: 'money', value: 60000 }, { key: 'orders', ar: 'الطلبات', en: 'Orders', value: 240 }],
    compute: (v) => div(v.revenue, v.orders),
    toPlanner: (v) => ({ objective: 'sales', aov: String(Math.round(v.revenue / Math.max(v.orders, 1))) }),
  },
  {
    slug: 'returns', category: 'ecommerce', ar: 'تكلفة المرتجعات', en: 'Cost of returns', unit: 'money',
    inputs: [
      { key: 'orders', ar: 'الطلبات', en: 'Orders', value: 500 },
      { key: 'rate', ar: 'نسبة المرتجعات', en: 'Return rate', suffix: '%', value: 6 },
      { key: 'each', ar: 'تكلفة المرتجع الواحد', en: 'Cost per return', suffix: 'money', value: 45 },
    ],
    compute: (v) => v.orders * (v.rate / 100) * v.each,
  },
  {
    slug: 'commission', category: 'ecommerce', ar: 'العمولة', en: 'Commission', unit: 'money',
    inputs: [{ key: 'sales', ar: 'المبيعات', en: 'Sales', suffix: 'money', value: 50000 }, { key: 'rate', ar: 'نسبة العمولة', en: 'Rate', suffix: '%', value: 8 }],
    compute: (v) => v.sales * (v.rate / 100),
  },
]

export const quickTool = (slug: string | undefined) => QUICK_TOOLS.find((t) => t.slug === slug) ?? null
