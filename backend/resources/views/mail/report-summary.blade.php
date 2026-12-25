{{--
  REPORT-MAIL-SUMMARY-001 — a report sent by email, in the summaries' layout (Owner 2026-12-25 08:02).

  The same blocks, in the same order and from the same approved partials as «ملخص المشروع» (`mail.digest.project`, unchanged): the
  head, the project's tiles and their shape over the period, the share of each objective, one block per objective with its platforms
  and funnel, then the content. What is the report's own: its title and period in the head, only its objective(s), and one button
  that opens its link. Nothing routes back into the product — no budget, no decisions, no connections, no follow-up — because the
  reader may hold no account. Every figure is `OperationalDigestModel`'s string; nothing here turns a missing figure into a zero.
--}}
@php($ar = $dir === 'rtl')
@php($S = \App\Domains\Notifications\Support\DigestStatus::class)
@php($h = $m['headline'])
<div dir="{{ $dir }}" style="font-family:{!! $font !!}; color:#0b1a16; text-align:{{ $startSide }};">
    @include('mail.digest._head', ['title' => $title, 'sub' => $periodLabel])

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="report-head" style="background-color:#faf8f3; border:1px solid #e4e0d6; border-radius:12px; margin-bottom:8px;">
        <tr>
            <td style="padding:12px 14px; vertical-align:middle;">
                <div style="font-size:18px; font-weight:800; color:#0b1a16;">{{ $m['name'] }}</div>
                <div style="font-size:12px; color:#5b6b68; padding-top:2px;">{{ $m['mixed'] ? ($ar ? 'كل الأهداف' : 'All objectives') : $m['objective_label'] }} · {{ $t['kind_note'] }}</div>
            </td>
            @unless ($h['missing'])
            <td width="116" style="padding:12px 10px; vertical-align:middle; text-align:center; background-color:#e6e2d6; border-radius:{{ $startSide === 'right' ? '12px 0 0 12px' : '0 12px 12px 0' }};">
                <div class="ch-kpi-lead" style="font-size:24px; line-height:1.15; font-weight:800; color:#0b1a16;" dir="ltr">{{ $h['value'] }}</div>
                <div style="font-size:11px; color:#5b6b68;">{{ $h['label'] }}</div>
                @if ($h['change'])<div style="font-size:12px; font-weight:800; color:{{ $h['colour'] }};" dir="ltr">{{ $h['change'] }}</div>@endif
            </td>
            @endunless
        </tr>
    </table>

    @if ($m['kpis'])
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="kpis" style="background-color:#faf8f3; border:1px solid #e4e0d6; border-radius:12px; margin:6px 0 10px;">
        <tr><td style="padding:2px 12px 10px;">
            @include('mail.digest._figures', ['figures' => $m['kpis'], 'per' => 3, 'big' => true])
            @include('mail.digest._spark', ['bars' => $m['spark'], 'colour' => '#0d8a6f', 'height' => 32, 'labels' => false])
        </td></tr>
    </table>
    @endif

    @if ($m['objective_paths'] ?? null)
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="objective-paths" style="border:1px solid #e4e0d6; border-radius:12px; margin:0 0 10px;">
            <tr><td style="padding:10px 12px;">
                <div style="font-size:11px; color:#8b9a97;">{{ $ar ? 'إجمالي الإنفاق' : 'Total spend' }}</div>
                <div style="font-size:18px; font-weight:800; color:#0b1a16;" dir="ltr" data-total>{{ $m['objective_paths']['total'] }}</div>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:6px;">
                    @foreach ($m['objective_paths']['paths'] as $op)
                        <tr data-path="{{ $op['family'] }}">
                            <td width="30%" style="padding:3px 0; font-size:12px; font-weight:800; color:#0b1a16;">{{ $op['label'] }} <span style="color:#8b9a97; font-weight:700;" dir="ltr">{{ $op['share'] }}%</span></td>
                            <td width="22%" style="padding:3px 4px; font-size:12px;" dir="ltr">{{ $op['spend'] }}</td>
                            <td style="padding:3px 4px; font-size:12px;">{{ $op['result'] }}</td>
                            <td width="16%" style="padding:3px 0; font-size:12px; text-align:{{ $endSide }};" dir="ltr">{{ $op['roas'] ?? '' }}</td>
                        </tr>
                    @endforeach
                </table>
            </td></tr>
        </table>
    @endif

    @foreach ($m['groups'] as $g)
        @include('mail.digest._group', ['g' => $g])
    @endforeach
    @if (! $m['groups'])
        @forelse ($m['platforms'] as $pf)
            <div style="font-size:12px; font-weight:800; margin:4px 0;">{{ $pf['name'] }}</div>
            @include('mail.digest._figures', ['figures' => $pf['figures'], 'per' => 3, 'big' => false])
        @empty
            <div style="font-size:13px; color:#5b6b68; margin-bottom:10px;">{{ $t['no_platforms'] }}</div>
        @endforelse
    @endif

    @if (! empty($m['content']) && (! empty($m['content']['top']) || ! empty($m['content']['weak'])))
        @php($cards = array_merge(
            array_map(static fn (array $c): array => $c + ['tag' => $ar ? 'الأفضل أداءً' : 'Best performing', 'tone' => 'ok', 'line' => (string) ($c['reason'] ?? '')], $m['content']['top']),
            array_map(static fn (array $c): array => $c + ['tag' => $ar ? 'يحتاج تجديدًا' : 'Needs a refresh', 'tone' => 'watch', 'line' => (string) ($c['why'] ?? '')], $m['content']['weak']),
        ))
        <div style="font-size:13px; font-weight:800; color:#0b1a16; margin:6px 0 6px;">{{ $ar ? 'المحتوى' : 'Content' }}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="content" style="table-layout:fixed; margin-bottom:6px;">
            @foreach (array_chunk($cards, 3) as $row)
                <tr>
                    @foreach ($row as $c)
                        <td width="33%" valign="top" style="padding:0 2px 4px;">
                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-content="{{ $c['tone'] }}" style="border:1px solid #e4e0d6; border-top:3px solid {{ $S::INK[$c['tone']] }}; border-radius:10px;"><tr><td style="padding:6px 8px;">
                                @if (! empty($c['cover']))<img src="{{ $c['cover'] }}" alt="" width="100%" style="display:block; width:100%; max-height:120px; object-fit:cover; border-radius:6px; margin-bottom:4px;">@endif
                                <div style="font-size:11px; font-weight:800; color:{{ $S::INK[$c['tone']] }};">{{ $c['tag'] }}</div>
                                @if ($c['line'] !== '')<div style="font-size:11px; color:#3d4742;">{{ $c['line'] }}</div>@endif
                                <div style="font-size:11px; color:#5b6b68; word-break:break-word;">{{ \Illuminate\Support\Str::limit((string) $c['name'], 60, '…') }}</div>
                            </td></tr></table>
                        </td>
                    @endforeach
                    @for ($i = count($row); $i < 3; $i++)<td width="33%">&nbsp;</td>@endfor
                </tr>
            @endforeach
        </table>
    @endif

    {{-- The one way into the report: its link, the creative view a client keeps. A reader with no account opens it as anyone the link was sent to. --}}
    @if (! empty($url))
        @include('mail.partials.button', ['href' => $url, 'label' => $t['open_report']])
    @endif

    <div style="font-size:12px; color:#5b6b68; margin-top:6px;">{{ $t['why'] }}</div>
    @include('mail.digest._notes', ['ar' => $ar, 'sources' => $m['source_names'] ?? []])
</div>
