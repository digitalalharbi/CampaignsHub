<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * LAUNCH-UPLOAD-001 — content a person drops into the launcher, kept privately until a publish sends it to each platform.
 *
 * The file arrives in pieces (a video is larger than one request may carry), is checked by its own bytes when the last piece
 * lands, and is never served to anyone: the platforms receive it in the publish request itself.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('launch_uploads', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->index();
            $table->uuid('project_id')->index();
            $table->unsignedBigInteger('user_id')->nullable();
            $table->string('status', 16)->default('uploading');
            $table->string('kind', 8)->nullable();
            $table->string('name', 200);
            $table->string('mime', 64)->nullable();
            $table->unsignedBigInteger('size');
            $table->unsignedBigInteger('received')->default(0);
            $table->unsignedInteger('chunks')->default(0);
            $table->string('path', 255)->nullable();
            $table->string('poster_path', 255)->nullable();
            $table->char('md5', 32)->nullable();
            $table->timestampsTz();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('launch_uploads');
    }
};
