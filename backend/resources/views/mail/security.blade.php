{{--
  Something happened to this account — MAIL-009.

  A new sign-in, a changed password, a new device. Its shape is a claim plus the FACTS behind the
  claim, because a security message the reader cannot check is one they either ignore or panic at,
  and both are the wrong response.

  ## The facts table is the message

  «تم تسجيل دخول جديد» on its own tells somebody nothing they can act on. The time, the device and
  the approximate place are what let them say «that was me, on my phone, this morning» in two seconds
  — or notice that it was not. So the table comes before the button, and every row that is unknown is
  omitted rather than filled with «غير معروف»: a column of «unknown» reads as a broken feature and
  teaches the reader to skip the table entirely.

  ## What is not here

  No IP-derived street, no map, no device fingerprint, no session token. An approximate city is enough
  to recognise yourself; anything finer is data that has to be protected in an unencrypted mailbox
  without helping the reader decide anything.
--}}
<div dir="{{ $dir }}" style="font-family:{!! $font !!}; color:#0b1a16; text-align:{{ $startSide }};">

    <div style="font-size:15px; color:#5b6b68; margin:0 0 16px;">{{ $greeting }}</div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
           style="background-color:{{ $toneBg }}; border-radius:12px; margin-bottom:18px;">
        <tr>
            <td style="padding:16px 18px; border-{{ $startSide }}:4px solid {{ $toneInk }}; border-radius:12px;">
                <div style="font-size:18px; font-weight:800; color:#0b1a16; line-height:1.3;">{{ $title }}</div>
                <div style="font-size:14px; color:#3d4742; line-height:1.8; padding-top:8px;">{{ $detail }}</div>
            </td>
        </tr>
    </table>

    @if ($facts !== [])
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
               style="border:1px solid #e4e0d6; border-radius:12px; margin-bottom:20px;">
            @foreach ($facts as $fact)
                <tr>
                    <td style="padding:11px 16px; {{ ! $loop->last ? 'border-bottom:1px solid #eeeae0;' : '' }}">
                        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                            <tr>
                                <td style="font-size:13px; color:#5b6b68; line-height:1.8;">{{ $fact['label'] }}</td>
                                {{--
                                  The face and the direction follow the CONTENT — see `facts()`.

                                  A figure (a timestamp, an IP) is set in the tabular face and forced
                                  `ltr`: left to inherit, an address like 192.168.1.10 is reordered by
                                  the bidi algorithm and the reader is shown a number that is not the
                                  one we recorded.

                                  A place name is not a figure. The tabular stack carries no Arabic,
                                  so «الرياض» set in it falls back per glyph and loses its joining —
                                  the word stops being a word. Body face, `dir="auto"`, and the
                                  browser reads the direction off the first strong character.
                                --}}
                                <td align="{{ $endSide }}"
                                    dir="{{ $fact['numeric'] ? 'ltr' : 'auto' }}"
                                    style="font-family:{!! $fact['numeric'] ? $numericFont : $font !!}; font-size:13px; color:#0b1a16; line-height:1.8;">{{ $fact['value'] }}</td>
                            </tr>
                        </table>
                    </td>
                </tr>
            @endforeach
        </table>
    @endif

    {{--
      The action is «this was not me», never «view your account».

      A person who recognises the sign-in needs to do nothing, and a button inviting them to log in
      teaches exactly the habit that phishing depends on. The only button worth having is the one for
      the reader who does NOT recognise it.
    --}}
    @include('mail.partials.button', ['href' => $actionUrl, 'label' => $actionLabel])

    {{--
      SECURITY-MAIL-TRACKING-001 — Owner 2026-12-22: the message also shows how the account is watched — every access recorded,
      sessions the reader's to end, the second step's own state when it is known. Facts only, each true for this account; a
      check in the brand colour, a watch mark where the second step is off. The reference is the event's own line in the
      account's security log, for the reader to quote to support.
    --}}
    @if (($guards ?? []) !== [])
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" data-block="security-guards"
               style="background-color:#faf8f3; border:1px solid #e4e0d6; border-radius:12px; margin-top:18px;">
            <tr>
                <td style="padding:12px 16px 4px; font-size:12px; font-weight:800; color:#0a6b57;">{{ $locale === 'ar' ? 'كيف نحمي حسابك' : 'How your account is protected' }}</td>
            </tr>
            @foreach ($guards as $guard)
                <tr>
                    <td style="padding:6px 16px {{ $loop->last ? '12px' : '6px' }};">
                        <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                            <td valign="top" style="width:22px; padding-top:1px;">
                                <span style="display:inline-block; width:18px; height:18px; line-height:18px; border-radius:9px; text-align:center; font-size:11px; font-weight:800; color:#ffffff; background-color:{{ $guard['state'] === 'ok' ? '#0b7a62' : '#b45309' }};">{{ $guard['state'] === 'ok' ? '✓' : '!' }}</span>
                            </td>
                            <td style="font-size:13px; line-height:1.7; color:#0b1a16; padding-{{ $startSide }}:8px;">
                                <strong>{{ $guard['label'] }}</strong>
                                <span style="color:#3d4742;"> — {{ $guard['value'] }}</span>
                            </td>
                        </tr></table>
                    </td>
                </tr>
            @endforeach
        </table>
    @endif

    <div style="font-size:13px; color:#5b6b68; line-height:1.8; margin-top:16px;">{{ $reassurance }}</div>

    @if (($reference ?? null) !== null && $reference !== '')
        <div data-block="security-reference" style="font-size:11px; color:#5b6b68; margin-top:10px;">{{ $locale === 'ar' ? 'رقم الحدث في سجل أمان حسابك:' : 'Event reference in your account security log:' }}
            <span dir="ltr" style="font-family:{!! $numericFont !!}; color:#0b1a16;">{{ $reference }}</span></div>
    @endif
</div>
