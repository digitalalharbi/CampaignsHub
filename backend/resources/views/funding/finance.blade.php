@php
  /*
   * FINANCE-STATEMENT-001 — «البيان المالي» for the accountant (Owner 2026-12-01): how much was spent in the period, per client and
   * per platform, and each ad account's figure in the currency its platform invoices, to match against those invoices. Budgets,
   * remaining and delivery are the projects statement's (`funding.document`). Same identity header, same footer, same grid rules.
   */
  $ar = $lang === 'ar';
  $st = $statement;
  $t = $ar ? [
    'as_of' => 'حتى', 'org' => 'الجهة', 'subject' => 'العميل والمشروع', 'stmt_period' => 'فترة البيان', 'currency' => 'العملة', 'sar' => 'ر.س',
    'generated' => 'أُصدر', 'by' => 'بواسطة', 'riyadh' => 'بتوقيت الرياض', 'clients' => 'عملاء', 'projects' => 'مشاريع', 'mode' => 'الطريقة', 'period' => 'الفترة',
    'modes' => ['direct' => 'مباشر', 'credit' => 'بالأجل', 'performance' => 'على الأداء'],
    'k_total' => 'إجمالي الإنفاق', 'k_clients' => 'العملاء', 'k_platforms' => 'المنصات', 'k_accounts' => 'الحسابات الإعلانية',
    'matrix' => 'الإنفاق حسب العميل والمنصة', 'matrix_lead' => 'المبالغ بالريال السعودي (ر.س)، لكل منصة ما صرفته في الفترة.',
    'client' => 'العميل', 'total' => 'الإجمالي', 'share' => 'الحصة', 'empty' => 'ما فيه إنفاق في هذه الفترة',
    'recon' => 'المطابقة مع فواتير المنصات', 'recon_lead' => 'كل حساب إعلاني بعملة فاتورته كما تصدرها المنصة، وقيمته بالريال وسعر الصرف المستخدم.',
    'account' => 'الحساب الإعلاني', 'invoice_amount' => 'بعملة الفاتورة', 'rate' => 'سعر الصرف', 'in_sar' => 'بالريال', 'no_rate' => 'بدون سعر صرف',
    'providers' => ['snapchat' => 'سناب شات', 'meta' => 'ميتا', 'tiktok' => 'تيك توك', 'google_ads' => 'قوقل', 'x' => 'إكس', 'linkedin' => 'لينكدإن', 'openai_ads' => 'ChatGPT'],
  ] : [
    'as_of' => 'As of', 'org' => 'Organisation', 'subject' => 'Client and project', 'stmt_period' => 'Statement period', 'currency' => 'Currency', 'sar' => 'SAR',
    'generated' => 'Generated', 'by' => 'By', 'riyadh' => 'Riyadh time', 'clients' => 'clients', 'projects' => 'projects', 'mode' => 'Mode', 'period' => 'Period',
    'modes' => ['direct' => 'Direct', 'credit' => 'Credit', 'performance' => 'On performance'],
    'k_total' => 'Total spend', 'k_clients' => 'Clients', 'k_platforms' => 'Platforms', 'k_accounts' => 'Ad accounts',
    'matrix' => 'Spend by client and platform', 'matrix_lead' => 'Amounts in Saudi riyals (SAR); each platform\'s spend in the period.',
    'client' => 'Client', 'total' => 'Total', 'share' => 'Share', 'empty' => 'No spend in this period',
    'recon' => 'Matching the platform invoices', 'recon_lead' => 'Each ad account in the currency its platform invoices, with its riyal value and the rate used.',
    'account' => 'Ad account', 'invoice_amount' => 'Invoice currency', 'rate' => 'Rate', 'in_sar' => 'In SAR', 'no_rate' => 'No FX rate',
    'providers' => ['snapchat' => 'Snapchat', 'meta' => 'Meta', 'tiktok' => 'TikTok', 'google_ads' => 'Google', 'x' => 'X', 'linkedin' => 'LinkedIn', 'openai_ads' => 'ChatGPT Ads'],
  ];
  $money = fn ($v, string $cur = 'SAR') => $v === null ? '—' : new \Illuminate\Support\HtmlString('<bdi>'.e(\App\Domains\Funding\Support\FundingMoney::number($v)).'</bdi><span class="cur">'.e(\App\Domains\Funding\Support\FundingMoney::mark($cur)).'</span>');
  $pctf = fn ($v) => $v === null ? '—' : round((float) $v * 100).'%';
  // In the matrix the currency is said once, above the table, so a figure stays on one line in a narrow column.
  $num = fn ($v) => new \Illuminate\Support\HtmlString('<bdi>'.e(\App\Domains\Funding\Support\FundingMoney::number((float) $v)).'</bdi>');
  $pname = fn (string $p) => $t['providers'][$p] ?? $p;
  $subject = $st['client'] !== null ? $st['client'] : ($st['clients'].' '.$t['clients']);
  $subject .= ' · '.($st['project'] !== null ? $st['project'] : ($st['projects'].' '.$t['projects']));
  $cols = $data['platforms'];
  // One grid: client 22%, total 13%, share 7%, the rest shared by the platforms (whole percents that add up to 100).
  $fixed = 22 + 13 + 7;
  $per = count($cols) > 0 ? intdiv(100 - $fixed, count($cols)) : 0;
  $firstExtra = count($cols) > 0 ? (100 - $fixed) - $per * count($cols) : 0;
  $rateText = fn ($r) => $r === null ? '—' : (is_array($r) ? round((float) $r[0], 4).' – '.round((float) $r[1], 4) : (string) round((float) $r, 4));
@endphp
<!doctype html>
<html lang="{{ $lang }}" dir="{{ $dir }}">
<head>
<meta charset="utf-8">
<title>{{ $st['title'] }}</title>
<style>
  @page { size: A4 landscape; margin: 0; }
  :root { --ink:#0b1a16; --muted:#5b6b68; --line:#e4e0d6; --brand:#0d8a6f; --soft:#f7f5f0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: 'IBM Plex Sans Arabic','Noto Sans Arabic','Noto Naskh Arabic','Segoe UI',system-ui,sans-serif; color: var(--ink); font-size: 9.5pt; line-height: 1.4; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .page { width: 297mm; padding: 10mm 12mm 0; position: relative; }
  /* The outer table's repeating footer reserves the room of the fixed page footer on EVERY page, so content never runs under it. */
  table.outer { width: 297mm; border-collapse: collapse; } table.outer > tfoot > tr > td { height: 16mm; padding: 0; }
  .band { height: 3mm; background: var(--brand); position: absolute; top: 0; left: 0; right: 0; }
  .muted { color: var(--muted); }
  /* identity block */
  .id { display: flex; gap: 6mm; align-items: stretch; margin-top: 2mm; }
  .id .box { flex: 1; border: 0.3mm solid var(--line); border-radius: 2mm; padding: 2.5mm 4mm; background: var(--soft); }
  .id .box .k { font-size: 7.5pt; color: var(--muted); } .id .box .v { font-size: 10pt; font-weight: 800; }
  .id .org { display: flex; gap: 3mm; align-items: center; } .id .org img { max-height: 12mm; max-width: 28mm; object-fit: contain; }
  .id h1 { margin: 0 0 1mm; font-size: 17pt; font-weight: 800; }
  .meta { display: flex; flex-wrap: wrap; gap: 1mm 6mm; margin-top: 1.5mm; font-size: 8pt; color: var(--muted); }
  .meta b { color: var(--ink); font-weight: 700; }
  /* PERIOD-RTL-001 — a period is words in the document's own direction, never a left-to-right number island. */
  bdi.pd { unicode-bidi: isolate; white-space: nowrap; }
  bdi.n, .n bdi { direction: ltr; unicode-bidi: isolate; white-space: nowrap; font-variant-numeric: tabular-nums; }
  /* ONE grid per table */
  table.grid { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 4mm; }
  .grid th { background: var(--ink); color: #fff; font-size: 8.5pt; padding: 1.8mm 2.5mm; text-align: start; font-weight: 700; }
  .grid td { padding: 1.8mm 2.5mm; border-bottom: 0.2mm solid var(--line); vertical-align: middle; }
  .grid tbody tr:nth-child(even) td { background: #faf8f3; }
  .grid th.n, .grid td.n { text-align: right; }
  .grid tfoot td { border-top: 0.5mm solid var(--ink); border-bottom: 0; font-weight: 800; background: var(--soft); }
  tr { break-inside: avoid; }
  /* Owner 2026-12-01: no table or note split between two pages where it can be helped — a project's platforms stay together,
     a heading stays with what follows it, the header row repeats on every page. */
  thead { display: table-header-group; } tfoot { display: table-footer-group; }
  tbody.group { break-inside: avoid; page-break-inside: avoid; }
  h2 { break-after: avoid; page-break-after: avoid; }
  .id, .meta, p { break-inside: avoid; page-break-inside: avoid; }
  .grid tr.gh td { background: var(--soft) !important; font-weight: 800; border-top: 0.4mm solid var(--brand); }
  .own { font-size: 0.9em; color: var(--muted); }
  .cur { display: inline-block; min-width: 7mm; margin-inline-end: 1mm; text-align: start; font-size: 0.85em; color: var(--muted); font-weight: 600; }
  .chip { display: inline-block; padding: .3mm 2.2mm; border-radius: 10mm; color: #fff; font-size: 7.5pt; font-weight: 700; white-space: nowrap; }
  .chip.soft { background: #ece8dd; color: var(--ink); }
  .proj { font-weight: 800; } .client { font-size: 8pt; color: var(--muted); }
  .bar { height: 1.8mm; background: #ece8dd; border-radius: 2mm; overflow: hidden; direction: ltr; margin-top: 0.8mm; }
  .bar > i { display: block; height: 100%; }
  h2 { font-size: 10pt; margin: 6mm 0 0; }
  .foot { position: fixed; bottom: 5mm; left: 12mm; right: 12mm; font-size: 7.5pt; color: var(--muted); border-top: 0.2mm solid var(--line); padding-top: 1.5mm; display: flex; justify-content: space-between; gap: 6mm; }
  /* FINANCE-STATEMENT-001 — the accountant's statement: the month's spend, nothing else. */
  .kpis { display: flex; gap: 4mm; margin-top: 4mm; }
  .kpi { flex: 1; border: 0.3mm solid var(--line); border-radius: 2mm; padding: 2.5mm 4mm; }
  .kpi .k { font-size: 7.5pt; color: var(--muted); } .kpi .v { font-size: 14pt; font-weight: 800; margin-top: .5mm; }
  .kpi.main { background: var(--ink); color: #fff; border-color: var(--ink); } .kpi.main .k, .kpi.main .cur { color: #c9d6d2; }
  .grid td.z { color: #b7b2a6; }
  .grid td.tot { font-weight: 800; background: #f1eee6 !important; }
  [data-grid="finance-matrix"] td { padding: 1.4mm 2mm; white-space: nowrap; }
  [data-grid="finance-matrix"] th { padding: 1.6mm 2mm; }
  [data-grid="finance-matrix"] td.proj { white-space: normal; }
  .grid tr.sum td { border-top: 0.5mm solid var(--ink); font-weight: 800; background: var(--soft) !important; }
  .lead { font-size: 8.5pt; color: var(--muted); margin: 1mm 0 0; }
</style>
</head>
<body>
<div class="foot"><span>{{ $st['disclaimer'] }}</span><span>{{ $st['title'] }} · <bdi class="n">{{ $st['generated_at'] }}</bdi></span></div>
<table class="outer"><tbody><tr><td style="padding:0;vertical-align:top">
<div class="page">
  <div class="band"></div>

  @include('funding._identity')

  {{-- 1 · the four figures the accountant reads first --}}
  <div class="kpis" data-block="finance-kpis">
    <div class="kpi main"><div class="k">{{ $t['k_total'] }}</div><div class="v n">{{ $money($data['total']) }}</div></div>
    <div class="kpi"><div class="k">{{ $t['k_clients'] }}</div><div class="v"><bdi class="n">{{ count($data['clients']) }}</bdi></div></div>
    <div class="kpi"><div class="k">{{ $t['k_platforms'] }}</div><div class="v"><bdi class="n">{{ count($cols) }}</bdi></div></div>
    <div class="kpi"><div class="k">{{ $t['k_accounts'] }}</div><div class="v"><bdi class="n">{{ $data['account_count'] }}</bdi></div></div>
  </div>

  @if (count($data['clients']) === 0)
    <p class="muted">{{ $t['empty'] }}</p>
  @else
  {{-- 2 · client × platform, in riyals --}}
  <h2>{{ $t['matrix'] }}</h2>
  <p class="lead">{{ $t['matrix_lead'] }}</p>
  <table class="grid" data-grid="finance-matrix">
    <colgroup><col style="width:22%">@foreach ($cols as $i => $p)<col style="width:{{ $per + ($i === 0 ? $firstExtra : 0) }}%">@endforeach<col style="width:13%"><col style="width:7%"></colgroup>
    <thead><tr><th>{{ $t['client'] }}</th>@foreach ($cols as $p)<th class="n">{{ $pname($p) }}</th>@endforeach<th class="n">{{ $t['total'] }}</th><th class="n">{{ $t['share'] }}</th></tr></thead>
    <tbody>
    @foreach ($data['clients'] as $c)
      <tr>
        <td class="proj">{{ $c['name'] }}</td>
        @foreach ($cols as $p)
          @php $v = $c['platforms'][$p] ?? 0.0; @endphp
          @if (abs($v) < 0.005)<td class="n z">—</td>@else<td class="n">{{ $num($v) }}</td>@endif
        @endforeach
        <td class="n tot">{{ $num($c['total']) }}</td>
        <td class="n"><bdi>{{ $pctf($c['share']) }}</bdi></td>
      </tr>
    @endforeach
      <tr class="sum"><td>{{ $t['total'] }}</td>@foreach ($cols as $p)<td class="n">{{ $num($data['columns'][$p]) }}</td>@endforeach<td class="n">{{ $num($data['total']) }}</td><td class="n"><bdi>100%</bdi></td></tr>
    </tbody>
  </table>

  {{-- 3 · each ad account as its platform invoices it --}}
  @if (count($data['accounts']) > 0)
  {{-- The reconciliation starts its own page: page 1 is the month at a glance, the account lines follow. --}}
  <h2 style="break-before: page; page-break-before: always; margin-top: 0; padding-top: 4mm">{{ $t['recon'] }}</h2>
  <p class="lead">{{ $t['recon_lead'] }}</p>
  <table class="grid" data-grid="finance-reconciliation">
    <colgroup><col style="width:30%"><col style="width:24%"><col style="width:16%"><col style="width:14%"><col style="width:16%"></colgroup>
    <thead><tr><th>{{ $t['account'] }}</th><th>{{ $t['client'] }}</th><th class="n">{{ $t['invoice_amount'] }}</th><th class="n">{{ $t['rate'] }}</th><th class="n">{{ $t['in_sar'] }}</th></tr></thead>
    @foreach ($data['accounts'] as $g)
    <tbody class="group">
      <tr class="gh">
        <td>{{ $pname($g['provider']) }}</td><td></td>
        <td class="n">{!! implode('<br>', array_map(fn ($cur) => (string) $money($g['own'][$cur], $cur ?: 'USD'), array_keys($g['own']))) !!}</td>
        <td class="n"></td><td class="n">{{ $money($g['sar']) }}</td>
      </tr>
      @foreach ($g['rows'] as $a)
      <tr>
        <td>{{ $a['account'] }}</td><td>{{ $a['client'] }}</td>
        <td class="n">{{ $money($a['own'], $a['currency'] ?: 'USD') }}</td>
        <td class="n"><bdi>{{ $rateText($a['rate']) }}</bdi></td>
        <td class="n">@if ($a['sar'] === null)<span class="chip" style="background:#d98a1c">{{ $t['no_rate'] }}</span>@else{{ $money($a['sar']) }}@endif</td>
      </tr>
      @endforeach
    </tbody>
    @endforeach
    <tbody><tr class="sum"><td>{{ $t['total'] }}</td><td></td><td class="n"></td><td class="n"></td><td class="n">{{ $money($data['total']) }}</td></tr></tbody>
  </table>
  @endif
  @endif

  {{-- APPROVED-NOTES-001 — the Owner's notes, as in every money file, then the disclaimer (the footer repeats it on every page). --}}
  <div data-block="financial-notes" style="margin-top:6mm; font-size:8.5pt;" class="muted">
    @foreach ($notes as $n)<p style="margin:0 0 1mm">— {{ $n }}</p>@endforeach
  </div>
  <p class="muted" data-block="financial-disclaimer" style="margin-top:2mm; font-size:8.5pt;">{{ $st['disclaimer'] }}</p>
</div>
</td></tr></tbody><tfoot><tr><td></td></tr></tfoot></table>
</body>
</html>
