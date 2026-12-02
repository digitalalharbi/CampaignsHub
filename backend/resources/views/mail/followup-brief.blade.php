{{--
  FOLLOWUP-BRIEF-VISUAL-001 — the morning brief as a picture, not a sentence (Owner 2026-12-02: «ابداعي جدًا بنفس افكار الملخص»).

  The same facts as the page, drawn email-safe (tables, inline colours, no images, no SVG — Gmail drops SVG):
  · the state of every follow-up as one stacked bar with the closed share as the big figure;
  · one tile per non-empty count (to follow, budgets nearing their end, no budget, recommendations, data problems), a big figure
    and one pip per item;
  · each budget nearing its end as a 7-cell runway (filled = days left);
  · what needs follow-up today: one row per task, its kind, its project and how many days it is late;
  · one button to the day's brief.
  A section with nothing in it is not drawn. No shadow (NO-SHADOW-001).

  Needs: $s (the brief's sections), $counts (open/snoozed/done), $date (Y-m-d, the workspace day), $ar, $dir, $startSide, $font,
  $url (nullable), $action, $workspace, $kinds (kind => label).
--}}
@php($S = \App\Domains\Notifications\Support\DigestStatus::class)
@php($endSide = $startSide === 'right' ? 'left' : 'right')
@php($day = \Illuminate\Support\Carbon::parse($date))
@php($fmt = fn (?string $d): string => $d === null ? '' : \Illuminate\Support\Carbon::parse($d)->locale($ar ? 'ar' : 'en')->translatedFormat('j F'))
@php($late = fn (?string $d): int => $d === null ? 0 : max(0, (int) \Illuminate\Support\Carbon::parse($d)->startOfDay()->diffInDays($day->copy()->startOfDay(), false)))
@php($total = (int) ($counts['open'] ?? 0) + (int) ($counts['snoozed'] ?? 0) + (int) ($counts['done'] ?? 0))
@php($closedPct = $total > 0 ? (int) round(100 * (int) ($counts['done'] ?? 0) / $total) : null)
@php($tiles = array_values(array_filter([
    ['n' => (int) ($s['tasks']['count'] ?? 0), 'label' => $ar ? 'للمتابعة' : 'To follow up', 'state' => 'bad'],
    ['n' => count($s['budgets_ending'] ?? []), 'label' => $ar ? 'ميزانيات قاربت نهايتها' : 'Budgets nearing their end', 'state' => 'watch'],
    ['n' => count($s['no_budget'] ?? []), 'label' => $ar ? 'مشاريع بلا ميزانية' : 'Projects with no budget', 'state' => 'bad'],
    ['n' => (int) ($s['recommendations'] ?? 0), 'label' => $ar ? 'فرص تحسين بانتظار الاعتماد' : 'Recommendations to approve', 'state' => 'ok'],
    ['n' => count($s['problems'] ?? []), 'label' => $ar ? 'مشاكل بيانات أو ربط' : 'Data or link problems', 'state' => 'watch'],
], static fn (array $t): bool => $t['n'] > 0)))
<div dir="{{ $dir }}" data-block="brief" style="font-family:{!! $font !!}; color:#0b1a16; text-align:{{ $startSide }};">

    {{-- The day, and the closed share of every follow-up. --}}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="brief-head" style="margin-bottom:12px;">
        <tr>
            <td valign="middle" style="padding:0;">
                <div style="font-size:12px; color:#5b6b68;">{{ \Illuminate\Support\Carbon::parse($date)->locale($ar ? 'ar' : 'en')->translatedFormat('l · j F Y') }}</div>
                <div style="font-size:22px; font-weight:800; line-height:1.4; color:#0b1a16;">{{ $ar ? 'موجز الصباح' : 'Morning brief' }}</div>
                @if ($workspace !== '')
                    <span style="display:inline-block; margin-top:4px; padding:2px 10px; border-radius:999px; font-size:11px; font-weight:700; background-color:#e6e2d6; color:#5b6b68;">{{ $workspace }}</span>
                @endif
            </td>
            @if ($closedPct !== null)
                <td valign="middle" width="150" style="width:150px; padding:0; text-align:{{ $endSide }};" data-block="brief-closed">
                    <div style="font-size:30px; font-weight:800; line-height:1; color:{{ $S::INK['ok'] }};" dir="ltr">{{ $closedPct }}%</div>
                    <div style="font-size:11px; color:#5b6b68; padding-top:2px;">{{ $ar ? 'من المتابعات مغلقة' : 'of follow-ups closed' }}</div>
                </td>
            @endif
        </tr>
    </table>

    @if ($total > 0)
        {{-- One stacked bar: closed · open · snoozed, each part its share. --}}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="brief-status-bar" style="table-layout:fixed; margin-bottom:6px;"><tr>
            @foreach ([['done', 'ok'], ['open', 'bad'], ['snoozed', 'none']] as [$k, $st])
                @php($n = (int) ($counts[$k] ?? 0))
                @if ($n > 0)
                    <td width="{{ max(2, (int) round(100 * $n / $total)) }}%" height="12" bgcolor="{{ $S::INK[$st] }}" style="height:12px; background-color:{{ $S::INK[$st] }}; font-size:1px; line-height:12px; mso-line-height-rule:exactly;">&nbsp;</td>
                @endif
            @endforeach
        </tr></table>
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:14px;"><tr>
            @foreach ([['done', 'ok', $ar ? 'مغلقة' : 'Closed'], ['open', 'bad', $ar ? 'مفتوحة' : 'Open'], ['snoozed', 'none', $ar ? 'مؤجلة' : 'Snoozed']] as [$k, $st, $label])
                <td style="padding-{{ $endSide }}:14px; font-size:12px; color:#3d4742; white-space:nowrap;">
                    <span style="display:inline-block; width:9px; height:9px; border-radius:2px; background-color:{{ $S::INK[$st] }};">&nbsp;</span>
                    {{ $label }} <b dir="ltr">{{ (int) ($counts[$k] ?? 0) }}</b>
                </td>
            @endforeach
        </tr></table>
    @endif

    @if ($tiles !== [])
        {{-- The counts, two to a row: a big figure and one pip per item. --}}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="brief-tiles" style="table-layout:fixed; margin-bottom:8px;">
            @foreach (array_chunk($tiles, 2) as $row)
                <tr>
                    @foreach ($row as $i => $t)
                        <td width="50%" valign="top" style="padding:0 0 8px; padding-{{ $i === 0 ? $endSide : $startSide }}:4px;">
                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="brief-tile" style="background-color:{{ $S::CELL[$t['state']] }}; border-radius:12px;">
                                <tr><td style="padding:12px 14px;">
                                    <div style="font-size:12px; font-weight:700; color:{{ $S::INK[$t['state']] }};">{{ $t['label'] }}</div>
                                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:6px;"><tr>
                                        <td valign="bottom" style="font-size:32px; font-weight:800; line-height:1; color:{{ $S::INK[$t['state']] }};" dir="ltr" align="{{ $startSide }}">{{ $t['n'] }}</td>
                                        <td valign="bottom" align="{{ $endSide }}">
                                            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                                                @for ($p = 0; $p < min(8, $t['n']); $p++)
                                                    <td style="padding-{{ $startSide }}:3px;"><table role="presentation" width="8" height="20" cellpadding="0" cellspacing="0" border="0"><tr><td width="8" height="20" bgcolor="{{ $S::INK[$t['state']] }}" style="width:8px; height:20px; border-radius:2px; background-color:{{ $S::INK[$t['state']] }}; font-size:1px; line-height:20px;">&nbsp;</td></tr></table></td>
                                                @endfor
                                            </tr></table>
                                        </td>
                                    </tr></table>
                                </td></tr>
                            </table>
                        </td>
                    @endforeach
                    @if (count($row) === 1)<td width="50%">&nbsp;</td>@endif
                </tr>
            @endforeach
        </table>
    @endif

    @if (! empty($s['budgets_ending']))
        {{-- Each budget's runway: seven cells, the filled ones are the days it still covers. --}}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="brief-runway" style="border:1px solid #e4e0d6; border-radius:12px; margin-bottom:10px;">
            <tr><td style="padding:12px 14px;">
                <div style="font-size:14px; font-weight:800; padding-bottom:4px;">{{ $ar ? 'ميزانيات قاربت نهايتها' : 'Budgets nearing their end' }}</div>
                @foreach ($s['budgets_ending'] as $b)
                    @php($d = max(0, (int) ($b['days'] ?? 0)))
                    @php($st = $d <= 1 ? 'bad' : 'watch')
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;"><tr>
                        <td style="font-size:13px; font-weight:700;">{{ $b['project_name'] }}</td>
                        <td align="{{ $endSide }}" style="font-size:12px; font-weight:800; color:{{ $S::INK[$st] }}; white-space:nowrap;">{{ $d === 0 ? ($ar ? 'تنتهي اليوم' : 'Ends today') : ($ar ? $d.' أيام' : $d.' days') }}@if (($b['until'] ?? null) !== null && $d > 0) · {{ $fmt($b['until']) }}@endif</td>
                    </tr></table>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed; margin-top:4px;"><tr>
                        @for ($c = 0; $c < 7; $c++)
                            @php($on = $c < max(1, $d))
                            <td height="10" style="padding-{{ $endSide }}:3px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="10" bgcolor="{{ $on ? $S::INK[$st] : '#e6e2d6' }}" style="height:10px; border-radius:2px; background-color:{{ $on ? $S::INK[$st] : '#e6e2d6' }}; font-size:1px; line-height:10px;">&nbsp;</td></tr></table></td>
                        @endfor
                    </tr></table>
                @endforeach
            </td></tr>
        </table>
    @endif

    @if (! empty($s['tasks']['items']))
        {{-- What needs follow-up today: kind, project, days late. --}}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="brief-tasks" style="border:1px solid #e4e0d6; border-radius:12px; margin-bottom:6px;">
            <tr><td style="padding:12px 14px;">
                <div style="font-size:14px; font-weight:800; padding-bottom:2px;">{{ $ar ? 'المطلوب منك اليوم' : 'Needs you today' }}</div>
                @foreach ($s['tasks']['items'] as $t)
                    @php($l = $late($t['due_on'] ?? null))
                    @php($st = $l > 14 ? 'bad' : ($l > 0 ? 'watch' : 'ok'))
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px; background-color:#faf8f3; border-radius:10px;"><tr>
                        <td width="6" bgcolor="{{ $S::INK[$st] }}" style="width:6px; background-color:{{ $S::INK[$st] }}; border-radius:3px; font-size:1px;">&nbsp;</td>
                        <td style="padding:8px 10px;">
                            <div style="font-size:13px; font-weight:800; color:#0b1a16;">{{ $t['project_name'] ?? '' }}</div>
                            <div style="font-size:12px; color:#5b6b68;">{{ $kinds[$t['kind']] ?? '' }}</div>
                        </td>
                        @if ($l > 0)
                            <td align="{{ $endSide }}" style="padding:8px 10px; white-space:nowrap;"><span style="display:inline-block; padding:2px 10px; border-radius:999px; font-size:12px; font-weight:800; background-color:{{ $S::CELL[$st] }}; color:{{ $S::INK[$st] }};">{{ $ar ? '+'.$l.' يوم' : '+'.$l.'d' }}</span></td>
                        @endif
                    </tr></table>
                @endforeach
            </td></tr>
        </table>
    @endif

    @if ($url !== null)
        @include('mail.partials.button', ['href' => $url, 'label' => $action, 'font' => $font])
    @endif
</div>
