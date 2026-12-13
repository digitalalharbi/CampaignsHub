<?php

declare(strict_types=1);

use App\Domains\Social\Http\SocialController;
use Illuminate\Support\Facades\Route;

// SOCIAL-ACCOUNTS-001 — the platform redirects a browser here; the single-use state is the only thing trusted.
Route::get('oauth/social/{provider}/callback', [SocialController::class, 'callback'])
    ->middleware('throttle:30,1')->name('oauth.social.callback');

// SOCIAL-CREATOR-LINK-001 — a creator opens this from a message; the encrypted token is the only thing trusted.
Route::get('social/creator-link/{token}', [SocialController::class, 'openCreatorLink'])
    ->middleware('throttle:20,1')->name('social.creator-link.open');

Route::middleware(['auth:sanctum', 'tenant', 'portal:app,agency', 'project'])->prefix('projects/{project}/social')->whereUuid('project')->name('social.')->group(function (): void {
    Route::get('/', [SocialController::class, 'index'])->name('index');
    Route::get('profiles/{profile}/posts', [SocialController::class, 'posts'])->whereUuid('profile')->name('posts');
    Route::put('profiles/{profile}/creator', [SocialController::class, 'creator'])->whereUuid('profile')->name('creator');
    Route::post('{provider}/oauth/start', [SocialController::class, 'start'])->middleware('throttle:10,1')->name('oauth.start');
    Route::post('{provider}/creator-link', [SocialController::class, 'creatorLink'])->middleware('throttle:20,1')->name('creator-link');
    Route::post('connections/{connection}/sync', [SocialController::class, 'sync'])->whereUuid('connection')->middleware('throttle:6,1')->name('sync');
    Route::delete('connections/{connection}', [SocialController::class, 'disconnect'])->whereUuid('connection')->name('disconnect');
});
