{{-- FINANCE-STATEMENT-001 — the one identity header of «البيان المالي», shared by the projects and the finance statements. --}}
  {{-- The identity of «البيان المالي»: who issued it, about whom, for which period, when and by whom. Only what exists. --}}
  <div class="id" data-block="statement-identity">
    <div class="box" style="flex: 1.2">
      <h1>{{ $st['title'] }}</h1>
      <div class="org">
        @if (! empty($st['agency']['logo']))<img src="{{ $st['agency']['logo'] }}" alt="">@endif
        <div><div class="k">{{ $t['org'] }}</div><div class="v">{{ $st['agency']['name'] }}</div></div>
      </div>
    </div>
    <div class="box">
      <div class="k">{{ $t['subject'] }}</div><div class="v">{{ $subject }}</div>
      @if (! empty($st['mode']))<div class="meta"><span>{{ $t['mode'] }}: <b>{{ $t['modes'][$st['mode']] ?? $st['mode'] }}</b></span>
        @if (! empty($st['budget_period']))<span>{{ $t['period'] }}: <b><bdi dir="{{ $dir }}" class="pd">{{ ! empty($st['budget_period'][0]) ? \App\Support\PeriodLabel::bounds($st['budget_period'][0], $st['budget_period'][1] ?? null, $lang) : '—' }}</bdi></b></span>@endif</div>@endif
    </div>
    <div class="box">
      <div class="k">{{ $t['stmt_period'] }}</div><div class="v"><bdi dir="{{ $dir }}" class="pd">{{ $st['period'] }}</bdi></div>
      <div class="meta"><span>{{ $t['currency'] }}: <b>{{ $t['sar'] }}</b></span></div>
      <div class="meta">{{ $st['fx_note'] }}</div>
    </div>
  </div>
  <div class="meta"><span>{{ $t['generated'] }}: <b><bdi class="n">{{ $st['generated_at'] }}</bdi></b> {{ $t['riyadh'] }}</span>
    @if ($st['generated_by'] !== '')<span>{{ $t['by'] }}: <b>{{ $st['generated_by'] }}</b></span>@endif
    <span>{{ $t['as_of'] }}: <b><bdi class="n">{{ $asOf }}</bdi></b></span></div>
