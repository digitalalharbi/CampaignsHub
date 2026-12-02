{{--
    PAGE-BRAND-001 — the official lockup, not a redrawing of it: the Owner's own files (Arabic and English, light and
    dark, 2026-12-02), trimmed to their artwork and served from this host (`public/brand`). The dark file is picked by
    the reader's own scheme, the same rule the page's colours follow. Owner 2026-12-02: «الشعار ماهو مثل النظام».

    @param bool $ar
    @param bool $lightOnly  a page drawn in light colours whatever the reader's scheme keeps the light file
--}}
<picture class="lockup" data-brand-lockup="{{ $ar ? 'ar' : 'en' }}">
    @unless ($lightOnly ?? false)
    <source srcset="/brand/lockup-{{ $ar ? 'ar' : 'en' }}-dark.png" media="(prefers-color-scheme: dark)" />
    @endunless
    <img src="/brand/lockup-{{ $ar ? 'ar' : 'en' }}-light.png" alt="{{ $ar ? 'كامبينز هب — منصة إدارة الحملات المدفوعة' : 'CampaignsHub — Paid media in one place' }}" width="220" height="{{ $ar ? 67 : 59 }}" />
</picture>
