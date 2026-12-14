<?php

declare(strict_types=1);

use App\Domains\Integrations\Catalogue\SocialProviders;

/*
|--------------------------------------------------------------------------
| Social and creator profiles (SOCIAL-ACCOUNTS-001)
|--------------------------------------------------------------------------
|
| Read-only scopes only, taken from each platform's own documentation (checked 2026-12-13). Every one of these
| needs the platform's review or allowlist before people other than the app's own testers can use it; until the
| operator enters an app's keys the platform is offered nowhere.
|
*/

return [
    'platforms' => [
        'snapchat_profile' => [
            'authorize_url' => 'https://accounts.snapchat.com/login/oauth2/authorize',
            'token_url' => 'https://accounts.snapchat.com/login/oauth2/access_token',
            'api_base' => 'https://businessapi.snapchat.com/v1',
            'scopes' => SocialProviders::SCOPES['snapchat_profile'],
        ],
        'instagram_profile' => [
            'authorize_url' => 'https://www.facebook.com/v27.0/dialog/oauth',
            'token_url' => 'https://graph.facebook.com/v27.0/oauth/access_token',
            'api_base' => 'https://graph.facebook.com/v27.0',
            'scopes' => SocialProviders::SCOPES['instagram_profile'],
            'scope_delimiter' => ',',
        ],
        'instagram_marketplace' => [
            'authorize_url' => 'https://www.facebook.com/v27.0/dialog/oauth',
            'token_url' => 'https://graph.facebook.com/v27.0/oauth/access_token',
            'api_base' => 'https://graph.facebook.com/v27.0',
            'scopes' => SocialProviders::SCOPES['instagram_marketplace'],
            'scope_delimiter' => ',',
        ],
        'facebook_page' => [
            'authorize_url' => 'https://www.facebook.com/v27.0/dialog/oauth',
            'token_url' => 'https://graph.facebook.com/v27.0/oauth/access_token',
            'api_base' => 'https://graph.facebook.com/v27.0',
            'scopes' => SocialProviders::SCOPES['facebook_page'],
            'scope_delimiter' => ',',
        ],
        'tiktok_account' => [
            'authorize_url' => 'https://www.tiktok.com/v2/auth/authorize/',
            'token_url' => 'https://open.tiktokapis.com/v2/oauth/token/',
            'api_base' => 'https://open.tiktokapis.com/v2',
            'scopes' => SocialProviders::SCOPES['tiktok_account'],
            'scope_delimiter' => ',',
            'client_id_param' => 'client_key',
        ],
        'youtube' => [
            'authorize_url' => 'https://accounts.google.com/o/oauth2/v2/auth',
            'token_url' => 'https://oauth2.googleapis.com/token',
            'api_base' => 'https://www.googleapis.com/youtube/v3',
            'scopes' => SocialProviders::SCOPES['youtube'],
            // Without both, Google issues no refresh token and the reading stops after an hour.
            'authorize_extra' => ['access_type' => 'offline', 'prompt' => 'consent'],
        ],
        'x_profile' => [
            'authorize_url' => 'https://x.com/i/oauth2/authorize',
            'token_url' => 'https://api.x.com/2/oauth2/token',
            'api_base' => 'https://api.x.com/2',
            'scopes' => SocialProviders::SCOPES['x_profile'],
            'basic_auth' => true,
        ],
        'linkedin_page' => [
            'authorize_url' => 'https://www.linkedin.com/oauth/v2/authorization',
            'token_url' => 'https://www.linkedin.com/oauth/v2/accessToken',
            'api_base' => 'https://api.linkedin.com/rest',
            // The statistics endpoints list the admin scope even for reading.
            'scopes' => SocialProviders::SCOPES['linkedin_page'],
            'api_version' => '202611',
        ],
    ],
];
