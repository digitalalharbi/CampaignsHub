<?php

declare(strict_types=1);

use App\Domains\Integrations\ExternalTools\ExternalToolServerController;
use Illuminate\Support\Facades\Route;

// MCP-CLIENT-001 — external MCP servers, per workspace. Each action enforces its integrations.* permission; a run needs an allowed read-only tool and a confirmation.
Route::middleware(['auth:sanctum', 'tenant', 'portal:app,agency'])->prefix('external-tools')->name('external-tools.')->group(function (): void {
    Route::get('/', [ExternalToolServerController::class, 'index'])->name('index');
    Route::post('/', [ExternalToolServerController::class, 'store'])->middleware('throttle:10,1')->name('store');
    Route::post('{server}/check', [ExternalToolServerController::class, 'check'])->whereUuid('server')->middleware('throttle:10,1')->name('check');
    Route::put('{server}/allow', [ExternalToolServerController::class, 'allow'])->whereUuid('server')->middleware('throttle:30,1')->name('allow');
    Route::post('{server}/run', [ExternalToolServerController::class, 'run'])->whereUuid('server')->middleware('throttle:10,1')->name('run');
    Route::delete('{server}', [ExternalToolServerController::class, 'destroy'])->whereUuid('server')->name('destroy');
});
