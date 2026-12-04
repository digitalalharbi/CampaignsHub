<?php

declare(strict_types=1);

namespace App\Domains\AI\Enums;

enum AIProvider: string
{
    case OpenAI = 'openai';
    case Anthropic = 'anthropic';
    case Gemini = 'gemini';
    // AI-COMPAT-PROVIDERS-001 — providers that serve OpenAI's Chat Completions contract at their own address.
    case DeepSeek = 'deepseek';
    case Kimi = 'kimi';
    case OpenRouter = 'openrouter';

    /** @return list<string> */
    public static function values(): array
    {
        return array_map(fn (self $p) => $p->value, self::cases());
    }
}
