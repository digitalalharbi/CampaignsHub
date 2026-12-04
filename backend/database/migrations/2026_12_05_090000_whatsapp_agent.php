<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * WHATSAPP-AGENT-001 — «مساعدك» on WhatsApp over Meta's Cloud API. Additive only; nothing existing is rewritten.
 *
 * - `notification_deliveries.provider_message_id` — the vendor's id of a sent WhatsApp notice, so the delivered/read/failed
 *   callbacks update the same ledger row.
 * - `whatsapp_inbound_messages` — one row per received message id. Meta retries a webhook it did not see answered, so the
 *   same message can arrive more than once; the unique id is what makes a retry a no-op. Pruned after 30 days.
 * - `whatsapp_sessions` — one per linked person: the workspace and project they chose on WhatsApp and the conversation it
 *   continues, so a chat resumes where it stopped. Removed with the person; a purged project is detached from it.
 * - Two usage meters for the model's prompt cache (read and written), recorded beside the tokens they qualify and never
 *   charged.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('notification_deliveries', function (Blueprint $table): void {
            $table->string('provider_message_id', 128)->nullable()->index();
        });

        Schema::create('whatsapp_inbound_messages', function (Blueprint $table): void {
            $table->id();
            $table->string('wa_message_id', 128)->unique();
            $table->timestampTz('created_at')->useCurrent()->index();
        });

        Schema::create('whatsapp_sessions', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained('users')->cascadeOnDelete();
            $table->uuid('membership_id')->nullable();
            // The chosen membership's workspace, so a project purge detaches the chosen project (ProjectPurgePlan).
            $table->uuid('tenant_id')->nullable()->index();
            $table->uuid('project_id')->nullable();
            $table->uuid('thread_id')->nullable();
            // The question asked before a workspace or project was chosen, answered once the choice is made. Cleared then.
            $table->text('pending_text')->nullable();
            $table->timestampTz('last_inbound_at')->nullable();
            $table->timestampsTz();
        });

        $now = now();
        foreach ([
            ['code' => 'ai_cache_read_tokens', 'name' => 'AI prompt tokens read from cache', 'name_ar' => 'رموز قُرئت من ذاكرة النموذج المؤقتة', 'sort' => 11],
            ['code' => 'ai_cache_write_tokens', 'name' => 'AI prompt tokens written to cache', 'name_ar' => 'رموز كُتبت في ذاكرة النموذج المؤقتة', 'sort' => 12],
        ] as $m) {
            if (DB::table('usage_meters')->where('code', $m['code'])->exists()) {
                continue;
            }
            DB::table('usage_meters')->insert([
                'id' => (string) Str::uuid(), 'code' => $m['code'], 'name' => $m['name'], 'name_ar' => $m['name_ar'], 'unit' => 'token',
                'funded_by' => 'customer', 'unit_cost' => null, 'currency' => 'SAR', 'charges_credits' => false,
                'included_per_plan' => null, 'is_active' => true, 'sort_order' => $m['sort'], 'created_at' => $now, 'updated_at' => $now,
            ]);
        }
    }

    public function down(): void
    {
        DB::table('usage_meters')->whereIn('code', ['ai_cache_read_tokens', 'ai_cache_write_tokens'])->delete();
        Schema::dropIfExists('whatsapp_sessions');
        Schema::dropIfExists('whatsapp_inbound_messages');
        Schema::table('notification_deliveries', function (Blueprint $table): void {
            $table->dropIndex(['provider_message_id']);
            $table->dropColumn('provider_message_id');
        });
    }
};
