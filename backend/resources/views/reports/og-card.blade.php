{{--
  SHARE-PREVIEW-CARD-001 — the 1200×630 picture a shared report link renders as when it is PASTED.

  This is a page whose ONLY purpose is to be photographed by headless Chromium. Nothing here is ever
  served to a person: `SharePreviewController` serves the PNG, and a real browser following the link
  gets the SPA.

  ## Why a browser and not an image library

  The card is bilingual and the Arabic half has to JOIN. GD and Imagick draw a TTF glyph per
  codepoint with no shaping, so «تقرير الأداء» comes out as disconnected letters read
  left-to-right — which is the same defect class the PDF text layer already cost this product two
  round trips over. Chromium shapes, bidi-orders and kerns Arabic correctly because it is the engine
  the client's own phone uses.

  ## Two rules this must not break

  1. **No figures.** A preview card is fetched by a third party, cached by them, and shown to
     everybody who can see the message — including a group the client forwarded it into. It names
     WHOSE report it is and WHICH period, exactly as the crawler metadata beside it does, and
     carries no spend, no revenue and no result.
  2. **No network.** The page is opened from a temp file with no origin, and the mark arrives as a
     data URI the caller already read off the disk. A card that fetched its own logo would render a
     broken image whenever the app was slow, and would be a second way for a link to reach out.

  Every value is escaped by Blade. `$logo` is the only raw attribute and it is a data URI the caller
  built from bytes it had already put through `DrawableImage::draws()`.
--}}
<!doctype html>
<html lang="{{ $lang }}" dir="{{ $dir }}">
<head>
<meta charset="utf-8">
<style>
  /*
   * The exact frame the screenshot takes. Fixed rather than responsive: there is one viewer and it
   * is a 1200×630 camera, which is the ratio WhatsApp, X, LinkedIn, Slack and Telegram all crop to.
   */
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  :root {
    /* SHARE-CARD-BRAND-001 — the CampaignsHub palette on its LIGHT ground, and only it. */
    --ink: #ffffff;
    --ink-soft: #3d4742;
    --ink-strong: #0b1a16;
    --paper: #f7f5f0;
    --green: #0d8a6f;
    --orange: #e8a33d;
  }

  /*
   * Both, and both clipped. `overflow: hidden` on the body alone PROPAGATES to the viewport rather
   * than clipping the body — so the decorations below still sized the document, and in RTL the
   * extra width is added on the LEFT, which moves the origin. The first Arabic card was photographed
   * from the wrong x and lost a word off each edge, while the Latin one looked perfect: the exact
   * shape of bug that ships when only one direction is looked at.
   */
  html, body { width: 1200px; height: 630px; overflow: hidden; }

  body {
    /* A dedicated logo area beside the title, and the footer across both. The logo is the subject of
       a client's pasted link, so it gets a column of its own rather than a corner. */
    display: grid;
    grid-template-columns: {{ ($logoIsProduct ?? false) ? '560px' : '410px' }} 1fr;
    grid-template-rows: 1fr auto;
    column-gap: 56px;
    row-gap: 24px;
    padding: 56px 72px;
    background: var(--ink);
    color: var(--ink-strong);
    /*
     * RAW, and it has to be. Blade's default echo escapes for HTML, so every apostrophe around a
     * family name arrives as a numeric character reference — not a parse error CSS reports, just a
     * declaration it drops, and the whole card is then photographed in the browser's DEFAULT face.
     * Headless Chromium's default is a SERIF, so the first drawn card came out in Times.
     * (The escaped spelling is not quoted here: `ShareCardContentsTest` sweeps the document for it,
     * and a note containing it would fail the guard it exists to explain.)
     *
     * Safe because this is not data: it is a private constant on ShareCardRenderer, never a stored
     * or submitted value. `ShareCardContentsTest` asserts it reaches the document unescaped.
     */
    font-family: {!! $fontStack !!};
    font-feature-settings: 'ss01';
    -webkit-font-smoothing: antialiased;
    position: relative;
  }

  /* Everything decorative lives in here, and this is what clips it — a box the layout owns, rather
     than the viewport, which is the one element whose overflow rules are not local. */
  .bg { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }

  /* The orange of the lockup's dot, as a quiet corner, and a green hairline on the reading edge. */
  .bg::before {
    content: '';
    position: absolute;
    inset-inline-end: -120px;
    inset-block-start: -120px;
    width: 300px;
    height: 300px;
    border-radius: 50%;
    background: var(--orange);
    opacity: 0.16;
  }
  .bg::after {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    width: 10px;
    background: var(--green);
  }

  /*
   * SHARE-CARD-LOGO-AREA-001 — the client's logo, whole, in an area of its own.
   *
   * `object-fit: contain` inside a fixed 440px panel: the complete image at its own aspect ratio,
   * scaled as large as the panel allows, never cropped and never stretched — a square fills the
   * panel, a wide mark spans its width, a tall one its height. The panel is white because a logo is
   * designed to be seen on a light ground; a mark that carries its own colour simply covers it, and a
   * transparent one reads as it was drawn. The image is the upload as-is — nothing is redrawn.
   */
  .logo-area { position: relative; display: flex; align-items: center; justify-content: center; }
  .logo-panel {
    width: 410px;
    height: 410px;
    box-sizing: border-box;
    padding: 20px;
    border-radius: 28px;
    background: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 2px solid #e4e0d6;
    box-shadow: 0 10px 36px rgba(11, 26, 22, 0.10);
  }
  /* The product's own mark is drawn for a dark ground, so it sits on the card without a white panel. */
  /* The lockup is the subject here: no panel, as wide as the column allows. */
  .logo-panel.system { background: transparent; box-shadow: none; border: 0; padding: 0; width: 100%; height: auto; }
  .mark { width: 100%; height: 100%; object-fit: contain; display: block; }
  .logo-panel.system .mark { height: auto; }

  .copy { position: relative; align-self: center; }
  .eyebrow {
    font-size: 26px;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--ink-soft);
  }


  h1 {
    font-size: {{ $titleSize }}px;
    line-height: 1.16;
    font-weight: 700;
    text-wrap: balance;
    /* Two lines at most. A long client name is trimmed by the engine rather than by us guessing a
       character count that is wrong in the other language. */
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .period {
    margin-block-start: 22px;
    font-size: 34px;
    font-weight: 500;
    color: var(--ink-soft);
    font-variant-numeric: tabular-nums;
    /*
     * Aligned to the READING edge — right on an Arabic card, left on a Latin one — while the date
     * inside keeps its own left-to-right order.
     *
     * Those are two different things and the first drawn card had them confused: `direction: ltr` on
     * the paragraph made `start` mean LEFT, so the period sat under the left margin of a card whose
     * every other line was right-aligned. The direction belongs on the date, not on the paragraph,
     * which is what the `<bdi>` below is for — without it the two halves of the range swap and an
     * Arabic card states the period backwards. PERIOD-RTL-001 (Owner 2026-12-01): the period is words now
     * («1 نوفمبر – 30 نوفمبر 2026»), so the date takes the card's own direction; a left-to-right island put the
     * first digit at the far left («نوفمبر – 30 نوفمبر 2026 1»).
     */
    text-align: start;
  }

  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
    font-size: 26px;
    color: var(--ink-soft);
    position: relative;
  }

  /* The pack lockup carries generous padding; sized up and pulled in so the mark itself reads. */
  .lockup { height: 84px; width: auto; display: block; }
</style>
</head>
<body>
<div class="bg"></div>

<section class="logo-area">
  <div class="logo-panel{{ ($logoIsProduct ?? false) ? ' system' : '' }}">
    @if ($logo)
      <img class="mark" src="{{ $logo }}" alt="">
    @else
      {{-- Unreachable while the product mark is the fallback; kept so a missing mark is never a broken box. --}}
      <span class="eyebrow">{{ $eyebrow }}</span>
    @endif
  </div>
</section>

<main class="copy">
  <h1>{{ $who }}</h1>
  @if ($period !== null)
    <p class="period"><bdi dir="{{ $dir }}">{{ $period }}</bdi></p>
  @endif
</main>

<footer style="grid-column: 1 / -1;">
  <span>{{ $kicker }}</span>
  {{-- The system fallback already IS the lockup, large; repeating it in the footer would be noise. --}}
  @if (! ($logoIsProduct ?? false))
    <img class="lockup" src="{{ $lockup }}" alt="{{ $siteName }}">
  @endif
</footer>
</body>
</html>
