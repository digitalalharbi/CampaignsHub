{{--
  PROPOSAL-MAIL-DETAIL-001 — a request waiting for a person, drawn in the automation board's card logic (Owner 2026-12-21):
  «ماذا حدث» → «المطلوب» in the state's colour, then the facts that place it. Owner 2026-12-22: «اكتب تفاصيلها وش اللي بانتظار
  موافقتي … والا من الأساس ليش الإشعار».

  Tables only (mail clients drop flex and grid); flat, no shadow; figures `dir="ltr"` in their cell so a number and its mark keep
  their order beside Arabic, names `dir="auto"`.

  Needs: $decision (CatalogMessageComposer::decision), $state, $ar, $startSide, $font.
--}}
@php($S = \App\Domains\Notifications\Support\DigestStatus::class)
@php($endSide = $startSide === 'right' ? 'left' : 'right')
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="decision-flow" style="margin-top:10px; table-layout:fixed;">
    <tr>
        <td valign="top" style="width:47%; background-color:#ffffff; border:1px solid #e4e0d6; border-radius:10px; padding:10px 12px;">
            <div style="font-size:11px; font-weight:800; color:#5b6b68; padding-bottom:4px;">{{ $ar ? 'ماذا حدث' : 'What happened' }}</div>
            <div data-block="decision-happened" style="font-size:13px; font-weight:700; color:#0b1a16; line-height:1.6;">{{ $decision['happened'] }}</div>
            @foreach ($decision['figures'] as $f)
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="decision-figure" style="margin-top:4px;"><tr>
                    <td style="font-size:12px; color:#5b6b68; line-height:1.6;">{{ $f['label'] }}</td>
                    <td align="{{ $endSide }}" dir="ltr" style="font-size:13px; font-weight:800; color:#0b1a16; white-space:nowrap; padding-{{ $startSide }}:6px;">{{ $f['value'] }}</td>
                </tr></table>
            @endforeach
            @if ($decision['why'] !== '')
                <div data-block="decision-why" style="font-size:12px; color:#3d4742; line-height:1.7; padding-top:4px;">{{ $decision['why'] }}</div>
            @endif
        </td>
        <td valign="middle" align="center" style="width:6%; font-size:18px; font-weight:800; color:{{ $S::INK[$state] }};">{{ $ar ? '←' : '→' }}</td>
        <td valign="top" style="width:47%; background-color:{{ $S::SOFT[$state] }}; border:1px solid {{ $S::CELL[$state] }}; border-{{ $startSide }}:3px solid {{ $S::INK[$state] }}; border-radius:10px; padding:10px 12px;">
            <div style="font-size:11px; font-weight:800; color:{{ $S::INK[$state] }}; padding-bottom:4px;">{{ $ar ? 'المطلوب' : 'Asked of you' }}</div>
            <div data-block="decision-ask" style="font-size:14px; font-weight:800; color:#0b1a16; line-height:1.6;">{{ $decision['decision'] }}</div>
            @if ($decision['expires'] !== '')
                <div style="font-size:11px; color:#5b6b68; padding-top:4px;">{{ $ar ? 'يُلغى إن لم يُقرَّر قبل' : 'Lapses if undecided by' }} <span dir="auto" style="font-weight:700; color:#0b1a16;">{{ $decision['expires'] }}</span></div>
            @endif
        </td>
    </tr>
</table>
@if ($decision['facts'] !== [])
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="decision-facts" style="margin-top:8px; border:1px solid #e4e0d6; border-radius:10px; background-color:#ffffff;">
        @foreach ($decision['facts'] as $fact)
            <tr>
                <td style="padding:7px 12px; font-size:12px; color:#5b6b68; {{ ! $loop->last ? 'border-bottom:1px solid #eeeae0;' : '' }} width:34%;">{{ $fact['label'] }}</td>
                <td align="{{ $endSide }}" dir="auto" style="padding:7px 12px; font-size:13px; font-weight:700; color:#0b1a16; {{ ! $loop->last ? 'border-bottom:1px solid #eeeae0;' : '' }}">{{ $fact['value'] }}</td>
            </tr>
        @endforeach
    </table>
@endif
