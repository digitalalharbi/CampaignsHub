@php
  /*
   * REPORT-STATEMENT-PDF-001 — the report's PDF drawn as «البيان المالي»: the green band, the identity boxes, the figure tiles, then
   * plain tables — summary and platforms, campaigns, content, the daily measure. Summaries only; nothing creative.
   * Every table is ONE grid (a <colgroup>, the same cells in the head, the rows and the totals row) and a figure nobody reported is «—», never 0.
   * The figures are the ones the CSV and the workbook carry: `ReportExporter::statementParts()` reads the same document.
   */
  $ar = $lang === 'ar';
  $T = $ar ? [
    'platform' => 'المنصة', 'spend' => 'الإنفاق', 'revenue' => 'الإيرادات', 'conversions' => 'التحويلات', 'roas' => 'العائد', 'share' => 'الحصة',
    'total' => 'الإجمالي', 'campaign' => 'الحملة', 'ad' => 'الإعلان', 'type' => 'النوع', 'impressions' => 'الظهور', 'clicks' => 'النقرات', 'date' => 'التاريخ',
    'platforms' => 'الأداء حسب المنصة', 'campaigns' => 'الحملات', 'content' => 'أفضل الإعلانات', 'daily' => 'القياس اليومي', 'indicators' => 'المؤشرات',
    'indicator' => 'المؤشر', 'value' => 'القيمة', 'period' => 'فترة التقرير', 'currency' => 'العملة', 'generated' => 'أُصدر', 'riyadh' => 'بتوقيت الرياض',
    'objective' => 'الهدف', 'subject' => 'التقرير', 'platforms_n' => 'المنصات', 'more' => 'وغيرها', 'org' => 'من إعداد',
  ] : [
    'platform' => 'Platform', 'spend' => 'Spend', 'revenue' => 'Revenue', 'conversions' => 'Conversions', 'roas' => 'ROAS', 'share' => 'Share',
    'total' => 'Total', 'campaign' => 'Campaign', 'ad' => 'Ad', 'type' => 'Type', 'impressions' => 'Impressions', 'clicks' => 'Clicks', 'date' => 'Date',
    'platforms' => 'Performance by platform', 'campaigns' => 'Campaigns', 'content' => 'Top ads', 'daily' => 'Daily measure', 'indicators' => 'Indicators',
    'indicator' => 'Indicator', 'value' => 'Value', 'period' => 'Report period', 'currency' => 'Currency', 'generated' => 'Generated', 'riyadh' => 'Riyadh time',
    'objective' => 'Objective', 'subject' => 'Report', 'platforms_n' => 'Platforms', 'more' => 'and more', 'org' => 'Prepared by',
  ];
  $num = fn ($v, int $d = 0) => $v === null || $v === '' || ! is_numeric($v) ? '—' : number_format((float) $v, $d, '.', ',');
  $money = fn ($v) => $v === null || $v === '' || ! is_numeric($v) ? '—' : new \Illuminate\Support\HtmlString('<bdi>'.e(\App\Domains\Funding\Support\FundingMoney::number((float) $v)).'</bdi><span class="cur">'.e(\App\Domains\Funding\Support\FundingMoney::mark($currency)).'</span>');
  $pct = fn ($v) => $v === null || $v === '' || ! is_numeric($v) ? '—' : round((float) $v).'%';
  $roasf = fn ($v) => $v === null || $v === '' || ! is_numeric($v) ? '—' : '×'.number_format((float) $v, 2, '.', ',');
@endphp
<!doctype html>
<html lang="{{ $lang }}" dir="{{ $dir }}">
<head>
<meta charset="utf-8">
<title>{{ $title }}</title>
<style>
  @page { size: A4 landscape; margin: 0; }
  :root { --ink:#0b1a16; --muted:#5b6b68; --line:#e4e0d6; --brand:#0d8a6f; --soft:#f7f5f0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: 'IBM Plex Sans Arabic','Noto Sans Arabic','Noto Naskh Arabic','Segoe UI',system-ui,sans-serif; color: var(--ink); font-size: 9.5pt; line-height: 1.4; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .page { width: 297mm; padding: 10mm 12mm 0; position: relative; }
  table.outer { width: 297mm; border-collapse: collapse; } table.outer > tfoot > tr > td { height: 16mm; padding: 0; }
  .band { height: 3mm; background: var(--brand); position: absolute; top: 0; left: 0; right: 0; }
  .muted { color: var(--muted); }
  .id { display: flex; gap: 6mm; align-items: stretch; margin-top: 2mm; }
  .id .box { flex: 1; border: 0.3mm solid var(--line); border-radius: 2mm; padding: 2.5mm 4mm; background: var(--soft); }
  .id .box .k { font-size: 7.5pt; color: var(--muted); } .id .box .v { font-size: 10pt; font-weight: 800; }
  .id .org { display: flex; gap: 3mm; align-items: center; } .id .org img { max-height: 12mm; max-width: 34mm; object-fit: contain; }
  .id h1 { margin: 0 0 1mm; font-size: 16pt; font-weight: 800; }
  .meta { display: flex; flex-wrap: wrap; gap: 1mm 6mm; margin-top: 1.5mm; font-size: 8pt; color: var(--muted); }
  .meta b { color: var(--ink); font-weight: 700; }
  bdi.pd { unicode-bidi: isolate; white-space: nowrap; }
  bdi.n, .n bdi { direction: ltr; unicode-bidi: isolate; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .tiles { display: flex; gap: 4mm; margin-top: 4mm; }
  .tile { flex: 1; border: 0.3mm solid var(--line); border-radius: 2mm; padding: 2.5mm 4mm; background: #fff; }
  .tile.dark { background: var(--ink); color: #fff; border-color: var(--ink); }
  .tile .k { font-size: 7.5pt; color: var(--muted); } .tile.dark .k { color: #b9c7c3; }
  .tile .v { font-size: 13pt; font-weight: 800; direction: ltr; unicode-bidi: isolate; text-align: start; }
  .tile .v .cur { font-size: 8.5pt; color: inherit; opacity: .75; margin-inline-start: 1mm; margin-inline-end: 0; }
  table.grid { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 3mm; }
  .grid th { background: var(--ink); color: #fff; font-size: 8.5pt; padding: 1.8mm 2.5mm; text-align: start; font-weight: 700; }
  .grid td { padding: 1.8mm 2.5mm; border-bottom: 0.2mm solid var(--line); vertical-align: middle; overflow-wrap: anywhere; }
  .grid tbody tr:nth-child(even) td { background: #faf8f3; }
  .grid th.n, .grid td.n { text-align: right; }
  .grid tfoot td { border-top: 0.5mm solid var(--ink); border-bottom: 0; font-weight: 800; background: var(--soft); }
  tr { break-inside: avoid; }
  thead { display: table-header-group; } tfoot { display: table-footer-group; }
  h2 { font-size: 10pt; margin: 6mm 0 0; break-after: avoid; page-break-after: avoid; }
  .cur { display: inline-block; min-width: 7mm; margin-inline-end: 1mm; text-align: start; font-size: 0.85em; color: var(--muted); font-weight: 600; }
  .note { margin-top: 6mm; font-size: 8.5pt; color: var(--muted); break-inside: avoid; }
  .note p { margin: 0 0 1mm; }
  .foot { position: fixed; bottom: 5mm; left: 12mm; right: 12mm; font-size: 7.5pt; color: var(--muted); border-top: 0.2mm solid var(--line); padding-top: 1.5mm; display: flex; justify-content: space-between; gap: 6mm; }
</style>
</head>
<body>
<div class="foot"><span>{{ $notes[0] ?? '' }}</span><span>{{ $title }} · <bdi class="n">{{ $generatedAt }}</bdi></span></div>
<table class="outer"><tbody><tr><td style="padding:0;vertical-align:top">
<div class="page">
  <div class="band"></div>

  <div class="id" data-block="report-identity">
    <div class="box" style="flex: 1.2">
      <h1>{{ $title }}</h1>
      <div class="org">
        @if ($logo !== null)<img src="{{ $logo }}" alt="">@endif
        <div><div class="k">{{ $T['org'] }}</div><div class="v">{{ $preparedBy }}</div></div>
      </div>
    </div>
    <div class="box">
      <div class="k">{{ $T['subject'] }}</div><div class="v">{{ $subject }}</div>
      @if ($objective !== '')<div class="meta"><span>{{ $T['objective'] }}: <b>{{ $objective }}</b></span></div>@endif
      @if ($platformNames !== [])<div class="meta"><span>{{ $T['platforms_n'] }}: <b>{{ implode($ar ? '، ' : ', ', $platformNames) }}</b></span></div>@endif
    </div>
    <div class="box">
      <div class="k">{{ $T['period'] }}</div><div class="v"><bdi dir="{{ $dir }}" class="pd">{{ $periodLabel }}</bdi></div>
      <div class="meta"><span>{{ $T['currency'] }}: <b>{{ $currencyMark }}</b></span></div>
    </div>
  </div>
  <div class="meta"><span>{{ $T['generated'] }}: <b><bdi class="n">{{ $generatedAt }}</bdi></b> {{ $T['riyadh'] }}</span></div>

  @if (count($tiles) > 0)
  <div class="tiles" data-block="figures">
    @foreach ($tiles as $i => $tile)
      <div class="tile {{ $i === 0 ? 'dark' : '' }}"><div class="k">{{ $tile['label'] }}</div><div class="v">{{ $tile['html'] }}</div></div>
    @endforeach
  </div>
  @endif

  {{-- 1 · the platforms --}}
  @if (count($platforms) > 0)
  <h2>{{ $T['platforms'] }}</h2>
  <table class="grid" data-grid="platforms">
    <colgroup><col style="width:24%"><col style="width:17%"><col style="width:17%"><col style="width:16%"><col style="width:13%"><col style="width:13%"></colgroup>
    <thead><tr><th>{{ $T['platform'] }}</th><th class="n">{{ $T['spend'] }}</th><th class="n">{{ $T['revenue'] }}</th><th class="n">{{ $T['conversions'] }}</th><th class="n">{{ $T['roas'] }}</th><th class="n">{{ $T['share'] }}</th></tr></thead>
    <tbody>
    @foreach ($platforms as $p)
      <tr><td>{{ $p['name'] }}</td><td class="n">{{ $money($p['spend']) }}</td><td class="n">{{ $money($p['revenue']) }}</td><td class="n"><bdi>{{ $num($p['conversions']) }}</bdi></td><td class="n"><bdi>{{ $roasf($p['roas']) }}</bdi></td><td class="n"><bdi>{{ $pct($p['share']) }}</bdi></td></tr>
    @endforeach
    </tbody>
    @if ($platformTotal !== null)
    <tfoot><tr><td>{{ $T['total'] }}</td><td class="n">{{ $money($platformTotal['spend']) }}</td><td class="n">{{ $money($platformTotal['revenue']) }}</td><td class="n"><bdi>{{ $num($platformTotal['conversions']) }}</bdi></td><td class="n"></td><td class="n"></td></tr></tfoot>
    @endif
  </table>
  @endif

  {{-- the other indicators the report carries, as one plain table --}}
  @if (count($indicators) > 0)
  <h2>{{ $T['indicators'] }}</h2>
  <table class="grid" data-grid="indicators">
    <colgroup><col style="width:60%"><col style="width:40%"></colgroup>
    <thead><tr><th>{{ $T['indicator'] }}</th><th class="n">{{ $T['value'] }}</th></tr></thead>
    <tbody>
    @foreach ($indicators as $row)<tr><td>{{ $row['label'] }}</td><td class="n"><bdi>{{ $row['value'] }}</bdi></td></tr>@endforeach
    </tbody>
  </table>
  @endif

  {{-- 2 · the campaigns --}}
  @if (count($campaigns) > 0)
  <h2>{{ $T['campaigns'] }}</h2>
  <table class="grid" data-grid="campaigns">
    <colgroup><col style="width:34%"><col style="width:14%"><col style="width:16%"><col style="width:16%"><col style="width:10%"><col style="width:10%"></colgroup>
    <thead><tr><th>{{ $T['campaign'] }}</th><th>{{ $T['platform'] }}</th><th class="n">{{ $T['spend'] }}</th><th class="n">{{ $T['revenue'] }}</th><th class="n">{{ $T['conversions'] }}</th><th class="n">{{ $T['roas'] }}</th></tr></thead>
    <tbody>
    @foreach ($campaigns as $c)
      <tr><td>{{ $c['name'] }}</td><td>{{ $c['platform'] }}</td><td class="n">{{ $money($c['spend']) }}</td><td class="n">{{ $money($c['revenue']) }}</td><td class="n"><bdi>{{ $num($c['conversions']) }}</bdi></td><td class="n"><bdi>{{ $roasf($c['roas']) }}</bdi></td></tr>
    @endforeach
    </tbody>
  </table>
  @endif

  {{-- 3 · the content (the ads) --}}
  @if (count($content) > 0)
  <h2>{{ $T['content'] }}</h2>
  <table class="grid" data-grid="content">
    <colgroup><col style="width:34%"><col style="width:12%"><col style="width:14%"><col style="width:12%"><col style="width:14%"><col style="width:14%"></colgroup>
    <thead><tr><th>{{ $T['ad'] }}</th><th>{{ $T['platform'] }}</th><th class="n">{{ $T['spend'] }}</th><th class="n">{{ $T['clicks'] }}</th><th class="n">{{ $T['impressions'] }}</th><th class="n">{{ $T['conversions'] }}</th></tr></thead>
    <tbody>
    @foreach ($content as $c)
      <tr><td>{{ $c['name'] }}</td><td>{{ $c['platform'] }}</td><td class="n">{{ $money($c['spend']) }}</td><td class="n"><bdi>{{ $num($c['clicks']) }}</bdi></td><td class="n"><bdi>{{ $num($c['impressions']) }}</bdi></td><td class="n"><bdi>{{ $num($c['conversions']) }}</bdi></td></tr>
    @endforeach
    </tbody>
  </table>
  @if ($contentMore > 0)<p class="muted" style="margin:1mm 0 0;font-size:8pt">+ {{ $contentMore }} {{ $T['more'] }}</p>@endif
  @endif

  {{-- 4 · the daily measure --}}
  @if (count($daily) > 0)
  <h2>{{ $T['daily'] }}</h2>
  <table class="grid" data-grid="daily">
    <colgroup><col style="width:28%"><col style="width:24%"><col style="width:24%"><col style="width:24%"></colgroup>
    <thead><tr><th>{{ $T['date'] }}</th><th class="n">{{ $T['impressions'] }}</th><th class="n">{{ $T['clicks'] }}</th><th class="n">{{ $T['spend'] }}</th></tr></thead>
    <tbody>
    @foreach ($daily as $d)
      <tr><td><bdi class="n">{{ $d['date'] }}</bdi></td><td class="n"><bdi>{{ $num($d['impressions']) }}</bdi></td><td class="n"><bdi>{{ $num($d['clicks']) }}</bdi></td><td class="n">{{ $money($d['spend']) }}</td></tr>
    @endforeach
    </tbody>
    @if ($dailyTotal !== null)
    <tfoot><tr><td>{{ $T['total'] }}</td><td class="n"><bdi>{{ $num($dailyTotal['impressions']) }}</bdi></td><td class="n"><bdi>{{ $num($dailyTotal['clicks']) }}</bdi></td><td class="n">{{ $money($dailyTotal['spend']) }}</td></tr></tfoot>
    @endif
  </table>
  @endif

  <div class="note" data-block="report-notes">@foreach ($notes as $line)<p>{{ $line }}</p>@endforeach</div>
</div>
</td></tr></tbody><tfoot><tr><td></td></tr></tfoot></table>
</body>
</html>
