{{--
  ENGINE-MAIL-VISUAL-001 — one engine notification as a card (rules §9: every notice carries a graphic, never a text-only card).

  The ring in the event's severity with the window the fact was read over, the sentence, the project and the workspace as chips,
  the next step with WHO takes it, and one button to the exact page the event is about, in the reader's own portal and workspace.
  No reference number: it lives in the headers (`X-CH-Reference`) and the delivery log, not in front of the reader.

  Needs: $title, $body, $project, $workspace, $step, $url (nullable), $action, $state (bad|watch|ok), $ar, $dir, $startSide, $font,
  $window (nullable ['from','to']), $archive (nullable — BUDGET-ARCHIVE-NOTICE-001: a stopped-and-archived budget: chip, note, figures),
  $decision (nullable — PROPOSAL-MAIL-DETAIL-001: a request waiting for a person: what happened → what is asked, then its facts).
--}}
@php($S = \App\Domains\Notifications\Support\DigestStatus::class)
@php($archive = $archive ?? null)
@php($decision = $decision ?? null)
<div dir="{{ $dir }}" style="font-family:{!! $font !!}; color:#0b1a16; text-align:{{ $startSide }};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="engine-card" data-state="{{ $state }}" style="background-color:#faf8f3; border:1px solid #e4e0d6; border-{{ $startSide }}:4px solid {{ $S::INK[$state] }}; border-radius:12px; margin-bottom:8px;">
        <tr><td style="padding:12px 14px;">
            <div style="font-size:16px; font-weight:800; color:#0b1a16; line-height:1.5;">{{ $title }}</div>
            @include('mail.partials.visual', ['viz' => null, 'state' => $state, 'size' => 34, 'timeline' => $window, 'dir' => $dir, 'startSide' => $startSide])
            @if ($archive !== null)
                {{-- BUDGET-ARCHIVE-NOTICE-001 — Owner 2026-12-08: «إيقاف وأرشفة» with its reason, drawn: the chip names the kind of reason, the note is the person's own words in a quote, the figures are what the budget held. Flat — no shadow. --}}
                <div data-block="archive-lead" style="font-size:14px; color:#3d4742; line-height:1.8; padding-top:8px;">{{ $archive['lead'] }}</div>
                <div style="padding-top:8px;"><span data-block="archive-chip" data-kind="{{ $archive['kind'] }}" style="display:inline-block; padding:3px 12px; border-radius:999px; font-size:12px; font-weight:800; background-color:{{ $archive['chipBg'] }}; color:{{ $archive['chipInk'] }};">{{ $archive['chip'] }}</span></div>
                @if ($archive['note'] !== '')
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="archive-note" style="margin-top:8px;"><tr><td style="background-color:#ffffff; border:1px solid #e4e0d6; border-{{ $startSide }}:3px solid {{ $archive['chipInk'] }}; border-radius:8px; padding:8px 12px;">
                        <div style="font-size:11px; font-weight:800; color:#5b6b68; padding-bottom:2px;">{{ $archive['noteLabel'] }}</div>
                        <div style="font-size:14px; color:#0b1a16; line-height:1.8;">{{ $archive['note'] }}</div>
                    </td></tr></table>
                @endif
                @if (count($archive['figures']) > 0)
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="archive-figures" style="margin-top:8px; table-layout:fixed;"><tr>
                        @foreach ($archive['figures'] as $i => $f)
                            <td style="width:{{ intdiv(100, count($archive['figures'])) }}%; padding-{{ $startSide === 'right' ? 'left' : 'right' }}:{{ $i < count($archive['figures']) - 1 ? '6' : '0' }}px;">
                                <div style="background-color:#ffffff; border:1px solid #e4e0d6; border-radius:8px; padding:8px 10px;">
                                    <div style="font-size:11px; font-weight:700; color:#5b6b68;">{{ $f['label'] }}</div>
                                    <div style="font-size:15px; font-weight:800; color:#0b1a16; padding-top:2px;">{{ $f['value'] }}</div>
                                </div>
                            </td>
                        @endforeach
                    </tr></table>
                @endif
            @elseif ($body !== '')
                <div data-block="engine-body" style="font-size:14px; color:#3d4742; line-height:1.8; padding-top:8px;">{{ $body }}</div>
            @endif
            @if ($decision !== null)
                @include('mail.partials.decision', ['decision' => $decision, 'state' => $state, 'ar' => $ar, 'startSide' => $startSide, 'font' => $font])
            @endif
            @if ($project !== '' || $workspace !== '')
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" data-block="engine-chips" style="margin-top:8px;"><tr>
                    @if ($project !== '')<td style="padding-{{ $startSide === 'right' ? 'left' : 'right' }}:6px;"><span style="display:inline-block; padding:2px 10px; border-radius:999px; font-size:11px; font-weight:800; background-color:#e8f5f1; color:#0a6b57;">{{ $project }}</span></td>@endif
                    @if ($workspace !== '')<td><span style="display:inline-block; padding:2px 10px; border-radius:999px; font-size:11px; font-weight:700; background-color:#e6e2d6; color:#5b6b68;">{{ $workspace }}</span></td>@endif
                </tr></table>
            @endif
            @if ($archive !== null && $archive['notes'] !== '')
                <div data-block="archive-notes" style="font-size:11px; color:#5b6b68; line-height:1.7; padding-top:8px;">{{ $archive['notes'] }}</div>
            @endif
            @if ($step !== '')
                <div data-block="engine-step" style="font-size:12px; font-weight:700; color:{{ $S::INK[$state] }}; padding-top:8px;">{{ $ar ? '←' : '→' }} {{ $step }}</div>
            @endif
        </td></tr>
    </table>
    @if ($url !== null)
        @include('mail.partials.button', ['href' => $url, 'label' => $action, 'font' => $font])
    @endif
</div>
