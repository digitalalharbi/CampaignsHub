<!DOCTYPE html>
<html lang="{{ $locale }}" dir="{{ $dir }}">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="referrer" content="no-referrer" />
    <meta name="color-scheme" content="light dark" />
    <title>{{ $t['title'] }} · CampaignsHub</title>
    {{-- UNSUBSCRIBE-PAGE-001 — one card, no scroll, no shadow (NO-SHADOW-001): depth is a border. Light and dark. --}}
    <style>
        :root { --bg: #f7f5f0; --card: #ffffff; --ink: #0b1a16; --muted: #5b6b68; --line: #e4e0d6; --brand: #0d8a6f; --brand-ink: #ffffff; --link: #0d8a6f; --soft: #e8f5f1; --ok: #0d8a6f; --warn: #b45309; --warn-soft: #fffbeb; --off: #8b9a97; --off-soft: #eeeae0; }
        @media (prefers-color-scheme: dark) { :root { --bg: #0b1a16; --card: #0b1a16; --ink: #f7f5f0; --muted: #b7c9c2; --line: #3d4742; --brand: #0d8a6f; --brand-ink: #ffffff; --link: #9ccfc0; --soft: #3d4742; --ok: #9ccfc0; --warn: #e8a33d; --warn-soft: #3d4742; --off: #8b9a97; --off-soft: #3d4742; } }
        * { box-sizing: border-box; }
        html, body { height: 100%; }
        body { margin: 0; display: flex; align-items: center; justify-content: center; padding: 16px; background: var(--bg); color: var(--ink); font-family: -apple-system, 'SF Arabic', 'Segoe UI', Tahoma, Arial, sans-serif; line-height: 1.6; -webkit-font-smoothing: antialiased; }
        main { width: 100%; max-width: 420px; background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 24px; text-align: center; }
        .brand { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; color: var(--muted); margin: 0 0 20px; }
        .brand svg { width: 22px; height: 22px; }
        .brand .mark { stroke: var(--brand); }
        .state { width: 64px; height: 64px; margin: 0 auto 16px; border-radius: 50%; display: flex; align-items: center; justify-content: center; background: var(--soft); color: var(--ok); }
        .state svg { width: 30px; height: 30px; }
        .state.ok { color: var(--ok); }
        .state.warn { background: var(--warn-soft); color: var(--warn); }
        .state.off { background: var(--off-soft); color: var(--off); }
        h1 { font-size: 20px; line-height: 1.5; margin: 0 0 10px; font-weight: 800; }
        .chip { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 4px 12px; border: 1px solid var(--line); border-radius: 999px; font-size: 13px; color: var(--muted); margin: 0 0 20px; }
        .chip b { color: var(--ink); font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .note { color: var(--muted); font-size: 13px; margin: 0 0 20px; }
        form { margin: 0; }
        .btn { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 46px; padding: 0 20px; border-radius: 10px; font: inherit; font-size: 15px; font-weight: 700; cursor: pointer; text-decoration: none; }
        .primary { border: 1px solid var(--brand); background: var(--brand); color: var(--brand-ink); }
        .secondary { border: 1px solid var(--line); background: transparent; color: var(--ink); }
        .btn:focus-visible, a:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
        .manage { display: inline-block; margin-top: 16px; font-size: 14px; font-weight: 700; color: var(--link); text-decoration: none; }
        .manage:hover { text-decoration: underline; }
    </style>
</head>
<body>
<main data-state="{{ $state }}">
    <div class="brand" dir="ltr">
        <svg viewBox="0 0 64 64" aria-hidden="true"><g class="mark" fill="none" stroke-width="6" stroke-linecap="round"><path d="M8 14 H24 C34 14 34 32 42 32"/><path d="M8 32 H42"/><path d="M8 50 H24 C34 50 34 32 42 32"/></g><circle cx="52" cy="32" r="7" fill="#e8a33d"/></svg>
        <span>{{ $wordmark }}</span>
    </div>

    @if ($state === 'confirm')
        <div class="state" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.7 3.6A6 6 0 0 1 18 8.4c0 3.1.6 5 1.3 6.3"/><path d="M17 17H3s3-2 3-9a6 6 0 0 1 .3-1.9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/><path d="m2 2 20 20"/></svg></div>
        <h1>{{ $t['ask'] }}</h1>
        @if ($workspace)<div class="chip">{{ $t['workspace'] }} <b>{{ $workspace }}</b></div>@endif
        <form method="post" action="{{ $action }}">
            <input type="hidden" name="do" value="leave" />
            <button type="submit" class="btn primary">{{ $t['confirm'] }}</button>
        </form>
        @if ($preferences)<a class="manage" href="{{ $preferences }}">{{ $t['manage'] }}</a>@endif
    @elseif ($state === 'done')
        <div class="state ok" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></div>
        <h1>{{ $t['done'] }}</h1>
        @if ($workspace)<div class="chip">{{ $t['workspace'] }} <b>{{ $workspace }}</b></div>@endif
        <p class="note">{{ $t['kept'] }}</p>
        <form method="post" action="{{ $action }}">
            <input type="hidden" name="do" value="undo" />
            <button type="submit" class="btn secondary">{{ $t['undo'] }}</button>
        </form>
        @if ($preferences)<a class="manage" href="{{ $preferences }}">{{ $t['manage'] }}</a>@endif
    @elseif ($state === 'undone')
        <div class="state ok" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg></div>
        <h1>{{ $t['undone'] }}</h1>
        @if ($workspace)<div class="chip">{{ $t['workspace'] }} <b>{{ $workspace }}</b></div>@endif
        @if ($preferences)<a class="btn primary" href="{{ $preferences }}">{{ $t['manage'] }}</a>@endif
    @elseif ($state === 'mandatory')
        <div class="state warn" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></div>
        <h1>{{ $t['mandatory'] }}</h1>
        <p class="note">{{ $t['mandatory_note'] }}</p>
        @if ($preferences)<a class="btn primary" href="{{ $preferences }}">{{ $t['manage'] }}</a>@endif
    @else
        <div class="state off" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17H7A5 5 0 0 1 7 7"/><path d="M15 7h2a5 5 0 0 1 4 8"/><path d="M8 12h3"/><path d="m2 2 20 20"/></svg></div>
        <h1>{{ $t['invalid'] }}</h1>
        <p class="note">{{ $t['invalid_note'] }}</p>
        @if ($preferences)<a class="btn primary" href="{{ $preferences }}">{{ $t['manage'] }}</a>@endif
    @endif
</main>
</body>
</html>
