{{--
  SALLA-EASY-LINK-001 — the code a store owner reads when a workspace asks to link their Salla store to a project.

  A message of its own inside the shared layout; it changes no existing template. Order: what was asked → the code
  (left-to-right, spaced, in the tabular face, so its digits never reorder) → who asked, from where, for what → the one
  warning → «if you did not expect this». Tables and inline styles only, like every other message here.

  Needs: $dir, $font, $numericFont, $startSide, $title, $intro, $code, $validity, $facts, $neverShare, $notYouTitle, $notYou.
--}}
<div dir="{{ $dir }}" style="font-family:{!! $font !!}; color:#0b1a16; text-align:{{ $startSide }};">

    <div style="font-size:20px; font-weight:800; color:#0b1a16; line-height:1.3;">{{ $title }}</div>
    <div style="font-size:14px; color:#3d4742; line-height:1.9; padding-top:8px;">{{ $intro }}</div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
           style="background-color:#faf8f3; border:1px solid #e4e0d6; border-radius:12px; margin:18px 0;">
        <tr>
            <td align="center" style="padding:20px 16px;">
                <div dir="ltr" style="font-family:{!! $numericFont !!}; font-size:26px; font-weight:800; color:#0b1a16; letter-spacing:8px; line-height:1.3;">{{ $code }}</div>
                <div style="font-size:12px; color:#5b6b68; padding-top:10px; line-height:1.7;">{{ $validity }}</div>
            </td>
        </tr>
    </table>

    {{-- Who asked, from where, for what: the facts that let the owner tell an expected request from one they did not ask for. --}}
    @if (count($facts) > 0)
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #eeeae0;">
            @foreach ($facts as $f)
                <tr>
                    <td style="padding:10px 0; border-bottom:1px solid #eeeae0; font-size:13px; color:#5b6b68; width:120px;">{{ $f['label'] }}</td>
                    <td dir="auto" style="padding:10px 0; border-bottom:1px solid #eeeae0; font-size:13px; font-weight:700; color:#0b1a16;">{{ $f['value'] }}</td>
                </tr>
            @endforeach
        </table>
    @endif

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
           style="background-color:#fffbeb; border-radius:12px; margin-top:18px;">
        <tr>
            <td style="padding:14px 16px; border-{{ $startSide }}:4px solid #b45309; border-radius:12px;">
                <div style="font-size:13px; color:#3d4742; line-height:1.8;">{{ $neverShare }}</div>
            </td>
        </tr>
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #eeeae0; margin-top:22px;">
        <tr>
            <td style="padding-top:14px;">
                <div style="font-size:13px; font-weight:700; color:#0b1a16; line-height:1.3;">{{ $notYouTitle }}</div>
                <div style="font-size:13px; color:#5b6b68; line-height:1.8; padding-top:6px;">{{ $notYou }}</div>
            </td>
        </tr>
    </table>
</div>
