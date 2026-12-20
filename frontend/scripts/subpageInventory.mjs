// SUBPAGE-PARITY-001 (Owner 2026-12-20) — the inventory of every routed page, read from the router itself (not from the side menu),
// and whether it is built from the shared analytics components. Used by `src/app/subpageParity.test.ts` and, run directly, writes
// docs/SUBPAGE_INVENTORY_2026-12-20.md and the baseline the test holds.
import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'src')

/** What counts as «built from the shared analytics components»: the boards, cards, charts and tiles every surface is meant to share. */
export const SHARED_MARKERS = [
  /@\/features\/analytics\//, /ui\/StatCard/, /ui\/MetricTable/, /ui\/ChartCard/, /\bKpiSparkline\b/, /\bFunnelBoard\b/, /\bContentTile\b/, /\bAdPoster\b/,
  /ConversionFunnelChart/, /\bStoreOrdersBoard\b/, /\bTrendsBoard\b/, /\bContributionBoard\b/, /\bAttributionBoard\b/, /\bStatGrid\b/,
]

const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '')
const resolveFile = (spec, from) => {
  const base = spec.startsWith('@/') ? join(src, spec.slice(2)) : resolve(dirname(from), spec)
  for (const ext of ['.tsx', '.ts', '/index.tsx', '/index.ts']) if (existsSync(base + ext)) return base + ext

  return null
}

/** The page's own file plus what it imports from its own feature folder, two levels deep. */
function reachable(file) {
  const seen = new Set()
  const walk = (f, depth) => {
    if (!f || seen.has(f)) return
    seen.add(f)
    if (depth === 0) return
    for (const m of read(f).matchAll(/from\s+'(\.[^']*|@\/features\/[^']*)'/g)) {
      const next = resolveFile(m[1], f)
      if (next && dirname(next) === dirname(file) && !/\.test\./.test(next)) walk(next, depth - 1)
    }
  }
  walk(file, 2)

  return [...seen]
}

export function inventory() {
  const router = read(join(src, 'app', 'router.tsx'))
  const files = new Map()
  for (const m of router.matchAll(/const\s+(\w+)\s*=\s*lazyPage\(\(\)\s*=>\s*import\('([^']+)'\)/g)) files.set(m[1], resolveFile(m[2], join(src, 'app', 'router.tsx')))
  const pages = new Map()
  for (const m of router.matchAll(/path:\s*'([^']*)'\s*,\s*element:\s*<(\w+)/g)) {
    const [, path, name] = m
    const entry = pages.get(name) ?? { name, routes: [], file: files.get(name) ?? null }
    entry.routes.push(path)
    pages.set(name, entry)
  }

  return [...pages.values()].map((p) => {
    const set = p.file ? reachable(p.file) : []
    const shared = set.some((f) => SHARED_MARKERS.some((r) => r.test(read(f))))
    const detail = p.routes.some((r) => r.includes(':'))

    return { ...p, detail, shared, lines: p.file ? read(p.file).split('\n').length : 0, file: p.file ? p.file.slice(root.length + 1) : null }
  }).sort((a, b) => a.name.localeCompare(b.name))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const all = inventory()
  const plain = all.filter((p) => p.detail && !p.shared)
  writeFileSync(join(root, 'src', 'app', 'subpageBaseline.json'), JSON.stringify({ plainDetailPages: plain.map((p) => p.name) }, null, 2) + '\n')
  const rows = all.map((p) => `| ${p.name} | ${p.routes.map((r) => `\`${r}\``).join('<br>')} | ${p.detail ? 'تفاصيل' : 'صفحة'} | ${p.shared ? 'مكونات مشتركة' : (p.detail ? '**قديم — يحتاج تطوير**' : 'يحتاج مراجعة')} | ${p.lines} |`)
  const md = `# جرد الصفحات الفرعية — SUBPAGE-PARITY-001 (2026-12-20)

مستخرج من مسارات الراوتر البرمجية نفسها (\`frontend/src/app/router.tsx\`)، لا من القائمة الجانبية. «مكونات مشتركة» = الصفحة أو ما تستورده من مجلد ميزتها يستخدم المكونات التحليلية المشتركة (لوحات التحليلات والبطاقات والرسوم والبلاطات). الحالة آلية وتقريبية: تُظهر ما لا يستخدم أي مكوّن مشترك، ولا تحكم بجودة تصميم صفحة تستخدمها.

- صفحات التفاصيل (مسار فيه \`:param\`): ${all.filter((p) => p.detail).length}، منها قديمة: ${plain.length}
- إجمالي الصفحات الموجّهة: ${all.length}

| الصفحة | المسارات | النوع | الحالة | الأسطر |
|---|---|---|---|---|
${rows.join('\n')}
`
  writeFileSync(join(root, '..', 'docs', 'SUBPAGE_INVENTORY_2026-12-20.md'), md)
  console.log(`pages ${all.length}, detail ${all.filter((p) => p.detail).length}, plain detail ${plain.length}`)
}
