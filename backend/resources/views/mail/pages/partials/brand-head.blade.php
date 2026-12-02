{{--
    PAGE-BRAND-001 — what every page a mail link opens on the API host carries in its <head>: the product's tab icon and its
    faces.

    The tab icon is the app's own, the same file and the same tags as `frontend/index.html`: `favicon.svg` (the mark drawn
    open on a transparent ground, green and gold) and the app's `apple-touch-icon.png`. Owner 2026-12-02, comparing the two
    tabs: «لوقو النظام مفرغ ولو الصفحة الحالية لا» — the page had shown the mark inside a dark square. `public/favicon.svg`
    is a byte copy of the app's (guarded by `MailPagesBrandTest`), and `public/favicon.ico` is drawn from it, transparent.
--}}
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<link rel="apple-touch-icon" sizes="180x180" href="/brand/apple-touch-icon.png" />
@include('mail.pages.partials.brand-fonts')
