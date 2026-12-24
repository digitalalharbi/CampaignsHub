import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { API_HEADERS, AUTH, openReportExports } from './helpers'
import { buildGeneratedClientReport } from './report-builder'

/**
 * The other two export formats a person can actually click.
 *
 * The PDF was downloaded and audited byte-for-byte; XLSX and CSV were proved only where nobody
 * clicks — `ReportExportParityTest` renders them through `ReportExporter` directly and compares
 * them to the snapshot. That proves the renderer and says nothing about the chain the owner
 * described: button → queue → storage → token → download → a file that opens.
 *
 * So this drives both formats end to end and then opens what the browser received. The division of
 * labour between the two assertions is deliberate: CSV is plain text, so its FIGURES are read and
 * reconciled against the report's own API; XLSX is a zip, so its STRUCTURE is asserted here and its
 * figures stay where they are already proved — against the snapshot, in the parity test. Claiming
 * to have read numbers out of a deflated stream would be the more impressive sentence and the less
 * true one.
 */
test.use({ storageState: AUTH.owner })

test('export → download → the XLSX and CSV a person receives are real files carrying the real figures', async ({ page, browserName }) => {
  /*
   * Two complete export cycles — build, queue, poll, reload, click, read the bytes — twice over.
   */
  test.setTimeout(420_000)

  /*
   * The all-sales demo store, by name — the columns asserted below are the SALES template's.
   *
   * Taking «the first project» also reaches Q3 Launch, which spans awareness, traffic and sales and is
   * therefore a mixed report (spend, CTR, share — no revenue, no ROAS) by design. Which one came first
   * was the order of equal `created_at` rows, i.e. luck; see `buildGeneratedClientReport`.
   */
  const { projectId, reportId } = await buildGeneratedClientReport(page, `E2E TABULAR ${Date.now()}`, { project: /متجر تجريبي|Demo Store/ })

  const reportUrl = `/api/v1/projects/${projectId}/reports/${reportId}`
  type ExportRow = { format: string; status: string; token: string | null; is_demo?: boolean; error?: string | null }

  /** Click a format's export button, wait for the queue, and download through the UI link. */
  const downloadThrough = async (format: 'xlsx' | 'csv'): Promise<Buffer> => {
    await page.reload()
    // REPORTS-BY-CLIENT-001 — the formats sit in the row's «تصدير» menu.
    await openReportExports(page, reportId)
    const exportBtn = page.getByTestId(`export-${format}-${reportId}`)
    await expect(exportBtn, `the ${format} export button`).toBeVisible({ timeout: 20_000 })
    const [exportReq] = await Promise.all([
      page.waitForRequest((r) => r.url().includes(`/reports/${reportId}/export`) && r.method() === 'POST'),
      exportBtn.click(),
    ])
    expect(JSON.parse(exportReq.postData() || '{}')).toMatchObject({ format })

    // Carry the row's own status and error into the failure message: an export that never rendered
    // and one whose queue never ran look identical from a null token, and that is the diagnosis.
    let token = ''
    let lastSeen = 'no export row was created'
    await expect.poll(async () => {
      const r = await page.request.get(reportUrl, { headers: API_HEADERS })
      if (!r.ok()) return null
      const rows = ((await r.json()).data.exports as ExportRow[]).filter((e) => e.format === format)
      if (rows.length > 0) lastSeen = rows.map((e) => `${e.status}${e.error ? `: ${e.error}` : ''}`).join(' | ')
      token = rows.find((e) => e.status === 'completed' && e.token)?.token ?? ''
      return token || null
      // `message` is a string, not a callback: Playwright prints a function here verbatim, so the
      // first version of this reported its own source instead of the export's last known state.
    }, { timeout: 90_000, intervals: [2000] }).not.toBeNull().catch((e: Error) => {
      throw new Error(`the ${format} export never produced a token — last seen ${lastSeen}\n${e.message}`)
    })

    await page.reload()
    await openReportExports(page, reportId)
    const link = page.getByTestId(`download-${format}-${reportId}`)
    await expect(link).toBeVisible({ timeout: 20_000 })
    await expect(link).toHaveAttribute('href', new RegExp(`${token}$`))   // fresh token, this export
    const href = (await link.getAttribute('href'))!

    /*
     * The click, on the engines whose download event the gate actually surfaces.
     *
     * WebKit here is the exception and it is an environment one, not Safari's: the gate's webkit
     * downloads the PDF from the same controller through the same kind of link, and this machine's
     * webkit downloads these two formats fine in 54 seconds — but on the runner the event for the
     * xlsx and csv responses never arrives at all. Two budgets were spent establishing that: 420
     * seconds, then 900, both reaching the timeout rather than a slow success. It is a hang, not
     * latency, and waiting longer was the wrong reading of it.
     *
     * So the browser download is proved where it can be, and webkit proves the thing that actually
     * decides whether a person gets a FILE: the same href, fetched from the same session, answering
     * with `Content-Disposition: attachment` and the report's own name on it. An engine that renders
     * a response inline instead of saving it fails that assertion — which is the defect worth
     * catching, rather than the event's absence on one runner.
     */
    if (browserName === 'webkit') {
      const response = await page.request.get(href, { headers: API_HEADERS })
      expect(response.status(), `the ${format} link did not serve a file`).toBe(200)

      const disposition = response.headers()['content-disposition'] ?? ''
      expect(disposition, `the ${format} response would open in the browser rather than be saved`).toContain('attachment')
      /*
       * «Named after its blob» means a UUID, and the pattern now says UUID.
       *
       * It used to be `[0-9a-f-]{36}` — any thirty-six characters drawn from hex and hyphen. That
       * is a proxy, and REPORT-TITLE-METADATA-001 tripped it the moment export filenames started
       * carrying their period: `…-1791530024942-2026-09-10-2026-10-09-541b586e.xlsx` is a run of
       * forty-four such characters and not a blob name at all. The filename was right and the
       * guard called it wrong — a false accusation against the product, which this suite has
       * recorded before and which costs more than the defect it was watching for.
       *
       * The canonical 8-4-4-4-12 shape cannot be produced by dates, timestamps or a short id, so
       * the assertion now fails on what it was always about and on nothing else. The positive half
       * below is what actually holds the requirement: the file carries the report's own words.
       */
      expect(disposition, `the ${format} download is named after its blob, not its report`)
        .not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.\w+/)
      /*
       * REPORT-TITLE-METADATA-001 — and it is named after the REPORT, which the negative cannot say.
       *
       * A filename of `x.xlsx` passes every «is not a uuid» check ever written. REPORT-TITLE-EXACT-001:
       * the file is named after exactly the title that was entered (ASCII-folded), so the positive
       * half asserts that title's own words — «E2E TABULAR <stamp>» becomes `e2e-tabular-<stamp>`.
       */
      expect(disposition, `the ${format} download does not carry the report's own name`)
        .toMatch(/e2e-tabular-\d+/)
      expect(disposition).toContain(`.${format}`)

      return Buffer.from(await response.body())
    }

    const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
    const path = await download.path()
    expect(path, `the browser saved no ${format} file`).toBeTruthy()

    // The download names the REPORT, not the uuid blob underneath it (REPORT-TITLE-METADATA-001).
    expect(download.suggestedFilename()).toMatch(new RegExp(`\\.${format}$`))
    expect(download.suggestedFilename()).not.toMatch(/^[0-9a-f-]{36}\./)

    return readFileSync(path!)
  }

  // ---- XLSX: a real OOXML package, not an HTML table with a spreadsheet extension. ----
  const xlsx = await downloadThrough('xlsx')
  expect(xlsx.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]))   // PK.. — a zip
  const xlsxRaw = xlsx.toString('latin1')
  // Zip entry names live uncompressed in each local file header, so they are readable without
  // inflating anything — which is exactly as far as this assertion is entitled to go.
  expect(xlsxRaw).toContain('xl/workbook.xml')
  expect(xlsxRaw).toContain('xl/worksheets/sheet1.xml')
  expect(xlsx.length).toBeGreaterThan(4_000)

  // ---- CSV: plain text, so the figures themselves are read back. ----
  const csv = (await downloadThrough('csv')).toString('utf8')
  const lines = csv.split(/\r?\n/)

  const cells = (line: string): string[] =>
    (line.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? [])
      .map((c) => c.replace(/,$/, '').trim())
      .map((c) => (c.startsWith('"') ? c.slice(1, -1).replace(/""/g, '"') : c))
      .slice(0, -1)

  const headerAt = lines.findIndex((l) => l.startsWith('Platforms,'))
  expect(headerAt, 'the CSV has no platform header row').toBeGreaterThan(-1)
  // REPORT-KPI-CONTRACT-001 — a client file's metric columns are the report's visible-KPI allowlist (the Sales template here:
  // spend, impressions, clicks, add to cart, purchases, revenue, ROAS), so the cost-per and CTR columns are absent.
  // RESULT-EVENTS-001 — a platform's generic `conversions` is no client column: it is never a Lead or a Result unless configured.
  // FX-APPLY-001 (builder G, by Owner spec) — every platform row also names the currency its platform reported in, as the
  // LAST column, so the file reconciles with the screen. The metric columns before it are exactly the allowlist above.
  expect(cells(lines[headerAt])).toEqual(['Platforms', 'spend', 'revenue', 'roas', 'share', 'Original currency / العملة الأصلية'])

  const platformRows: string[][] = []
  for (let i = headerAt + 1; i < lines.length && lines[i].trim() !== ''; i++) platformRows.push(cells(lines[i]))
  // REPORT-CSV-LIKE-BUDGETS-001 — the block ends in a total row where two or more platforms reported; it is not a platform,
  // and its spend is the platforms' own sum.
  const totalAt = platformRows.findIndex((r) => r[0] === 'Total / الإجمالي')
  const totalRow = totalAt === -1 ? null : platformRows.splice(totalAt, 1)[0]!
  if (totalRow !== null && totalRow[1] !== '') {
    expect(Number(totalRow[1]), 'the total row is the platforms\' spend added up')
      .toBeCloseTo(platformRows.reduce((sum, r) => sum + (Number(r[1]) || 0), 0), 2)
  }
  // «Codes only — never an amount, never a name» (ReportExporter::withOriginalCurrency).
  for (const r of platformRows) expect(r[5] ?? '', `the original-currency cell of ${r[0]}`).toMatch(/^([A-Z]{3}(, [A-Z]{3})*)?$/)

  /*
   * The figures in the file are the figures the product reports.
   *
   * Reconciled against the report's OWN api rather than against a fixture: a fixture would prove the
   * exporter agrees with the test, and the question is whether the exporter agrees with the product.
   */
  const data = (await (await page.request.get(reportUrl, { headers: API_HEADERS })).json()).data as {
    is_demo?: boolean
    exports: ExportRow[]
    data?: { platforms?: Array<{ provider?: string; spend?: number | string }> }
  }
  /*
   * Reconciled in BOTH directions, which is why there is no «and there must be at least one».
   *
   * The first version required a platform row outright, and the gate's freshly seeded project does
   * not always have spend in the window the builder picks — so the test failed on three browsers
   * for a report that was entirely correct and empty. Requiring rows asserts the seed, not the
   * product.
   *
   * Dropping the requirement without replacing it would leave a test that passes on an empty file,
   * which is the worse failure. So the file and the API are held to the SAME answer: every provider
   * the API reports appears in the CSV, no provider appears that the API does not, and the money
   * adds up. An empty report then passes only if the CSV is empty too, and a report with figures
   * cannot pass unless the file carries them.
   */
  /*
   * `show()` puts the generated payload under `data`, the same key the report model uses. The first
   * version of this read `snapshot`, which does not exist — so the list was always empty and the
   * comparison guarded by it never ran at all. A reconciliation against an always-empty array is
   * the vacuous pass this file exists to avoid.
   */
  const apiPlatforms = data.data?.platforms ?? []
  const round = (n: number) => Math.round(n * 100) / 100

  expect(platformRows.map((r) => r[0]).sort(), 'the CSV and the API disagree about which platforms ran')
    .toEqual(apiPlatforms.map((p) => String(p.provider ?? '')).sort())

  expect(
    round(platformRows.reduce((sum, r) => sum + (Number(r[1]) || 0), 0)),
    'the CSV spend does not reconcile with the report the API serves',
  ).toBeCloseTo(round(apiPlatforms.reduce((sum, p) => sum + (Number(p.spend) || 0), 0)), 2)

  /*
   * And the file is not a demo file.
   *
   * An export inherits `is_demo` from the report it renders, so a demo report can produce a perfectly
   * valid spreadsheet full of invented money. A downloaded file that opens is not the same claim as a
   * downloaded file that is true.
   */
  for (const format of ['xlsx', 'csv']) {
    const row = data.exports.filter((e) => e.format === format).at(-1)
    expect(row, `a ${format} export row`).toBeTruthy()
    expect(row!.is_demo ?? false, `the ${format} export is a demo artefact`).toBe(false)
  }
  expect(data.is_demo ?? false).toBe(false)
})
