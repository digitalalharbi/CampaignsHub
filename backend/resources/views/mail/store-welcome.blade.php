{{--
  SALLA-WELCOME-MAIL-002 — the welcome a merchant reads after installing the app from a store marketplace.

  A message of its own, drawn inside the shared layout: it is not `credential.blade.php` (no code, no
  «never share» panel) and it changes no existing template. Order: what is ready → the one button → what
  the app gives → what happens next → the plain statement of what it never touches → the fallback link and
  «if this was not you». Tables and inline styles only, like every other message here.

  Needs: $dir, $font, $startSide, $title, $intro, $actionUrl, $actionLabel, $validity, $benefits, $steps, $note,
  $noteTitle, $stepsTitle, $notYou, $t.
--}}
<div dir="{{ $dir }}" style="font-family:{!! $font !!}; color:#0b1a16; text-align:{{ $startSide }};">

    <div style="font-size:20px; font-weight:800; color:#0b1a16; line-height:1.3;">{{ $title }}</div>
    <div style="font-size:14px; color:#3d4742; line-height:1.9; padding-top:8px;">{{ $intro }}</div>

    @include('mail.partials.button', ['href' => $actionUrl, 'label' => $actionLabel])

    <div style="font-size:12px; color:#5b6b68; line-height:1.7; margin-bottom:6px; text-align:center;">{{ $validity }}</div>

    {{-- What the app gives, one row each: a numbered mark, a short head, one line. --}}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px; border-top:1px solid #eeeae0;">
        @foreach ($benefits as $i => $b)
            <tr>
                <td style="padding:14px 0; border-bottom:1px solid #eeeae0;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                            <td width="36" valign="top" style="width:36px;">
                                <div dir="ltr" style="width:28px; height:28px; line-height:28px; border-radius:14px; background-color:#e8f5f1; color:#0b7a62; font-size:13px; font-weight:800; text-align:center;">{{ $i + 1 }}</div>
                            </td>
                            <td valign="top" style="text-align:{{ $startSide }};">
                                <div style="font-size:14px; font-weight:700; color:#0b1a16; line-height:1.5;">{{ $b['head'] }}</div>
                                <div style="font-size:13px; color:#5b6b68; line-height:1.8; padding-top:2px;">{{ $b['text'] }}</div>
                            </td>
                        </tr>
                    </table>
                </td>
            </tr>
        @endforeach
    </table>

    {{-- What happens after the button. --}}
    <div style="font-size:13px; font-weight:700; color:#0b1a16; line-height:1.3; padding-top:20px;">{{ $stepsTitle }}</div>
    <div style="font-size:13px; color:#3d4742; line-height:2; padding-top:6px;">
        @foreach ($steps as $s)
            <div>{{ $s }}</div>
        @endforeach
    </div>

    {{-- The plain statement of scope: what the app reads and what it never does. --}}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#faf8f3; border-radius:12px; margin-top:18px;">
        <tr>
            <td style="padding:14px 16px; border-{{ $startSide }}:4px solid #0b7a62; border-radius:12px;">
                <div style="font-size:13px; font-weight:700; color:#0b1a16; line-height:1.4;">{{ $noteTitle }}</div>
                <div style="font-size:13px; color:#3d4742; line-height:1.8; padding-top:4px;">{{ $note }}</div>
            </td>
        </tr>
    </table>

    <div style="padding-top:18px;">
        @include('mail.partials.raw-link', ['url' => $actionUrl])
    </div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #eeeae0; margin-top:22px;">
        <tr>
            <td style="padding-top:14px;">
                <div style="font-size:13px; font-weight:700; color:#0b1a16; line-height:1.3;">{{ $t['not_you_title'] }}</div>
                <div style="font-size:13px; color:#5b6b68; line-height:1.8; padding-top:6px;">{{ $notYou }}</div>
            </td>
        </tr>
    </table>
</div>
