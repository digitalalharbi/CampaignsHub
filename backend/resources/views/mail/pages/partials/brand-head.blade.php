{{--
    PAGE-BRAND-001 — what every page a mail link opens on the API host carries in its <head>: the product's tab icon and its
    faces. The icon is the Owner's own (light and dark, 2026-12-02: «حتى الصفحة بدون أيقونة النظام للمتصفح»), the dark one
    by the reader's scheme; `public/favicon.ico` is the same icon for anything on this host that names none.
--}}
<link rel="icon" type="image/png" sizes="64x64" href="/brand/icon-light-64.png" media="(prefers-color-scheme: light)" />
<link rel="icon" type="image/png" sizes="64x64" href="/brand/icon-dark-64.png" media="(prefers-color-scheme: dark)" />
<link rel="icon" type="image/png" sizes="256x256" href="/brand/icon-light-256.png" />
<link rel="apple-touch-icon" sizes="180x180" href="/brand/apple-touch-icon.png" />
@include('mail.pages.partials.brand-fonts')
