# «مساعدك» on a model server of your own — AI-SELF-HOSTED-001

The assistant answers with the platform key the operator enables in `/admin/settings/ai`. Beside the hosted providers there is
«سيرفر خاص»: any server that speaks the OpenAI Chat Completions contract (vLLM, llama.cpp's server, Ollama behind a proxy),
running an open-weight model such as gpt-oss, Qwen or DeepSeek. It is tried **first**; when it fails, the next enabled key
answers the same turn (AI-FALLBACK-ANY-001).

## When it pays (compared 2026-12-05, before adopting)

| | Self-hosted | API |
|---|---|---|
| Cost | a GPU server, about €214–232 a month (Hetzner GEX45 / GEX44, 24 / 20 GB), paid whether used or not | per token: DeepSeek `deepseek-flash` about $0.15 in / $0.60 out per million off-peak; Gemini's free tier $0 (Google may use the data) |
| Models that fit | gpt-oss-20b (16 GB), Qwen3-30B-A3B (about 19 GB at Q4); gpt-oss-120b needs an 80 GB card | the providers' full models |
| Upkeep | the operator's: updates, uptime, https | none |

At the assistant's measured shape (a few thousand tokens a question with its tools) a question costs well under a cent on
DeepSeek, so a month of 6,000 questions is about $15–25. A self-hosted server is cheaper only past roughly 40–50 thousand
questions a month (an estimate), and its model is smaller. **Decision: API now; the server when volume justifies it.** The
current VPS (4 cores, no GPU) cannot run one and must not be loaded with one.

## Setting one up

1. On a GPU server, start the model with tool calling on and the key the admin page generates (step 3):

   ```bash
   vllm serve openai/gpt-oss-20b --tool-call-parser openai --reasoning-parser openai_gptoss --enable-auto-tool-choice --api-key "$KEY"
   vllm serve Qwen/Qwen3-30B-A3B --enable-auto-tool-choice --tool-call-parser hermes --api-key "$KEY"
   ```

   Parser names change between vLLM versions: take them from the model's page on recipes.vllm.ai. Without tool calling the
   assistant cannot read the workspace's figures.
2. Put https in front of it (Caddy or nginx). Plain http is accepted only for a private address or a service on the same
   network; anything reached over the internet needs https, so the key never crosses it readable.
3. In «سيرفر خاص»: the address ending in `/v1`, «توليد مفتاح» (shown once — set it as `$KEY` on the server), «اختبار»
   (lists the names the server serves; press one to use it), then switch it on.

The key is stored encrypted; only its last four characters come back. Usage on it counts against each plan's monthly
allowance like any platform key.

## When a key fails

| Failure | The same turn | The provider rests |
|---|---|---|
| 429 too many requests | next key | 5 minutes |
| 5xx, 408, timeout, unreachable | next key | 1 minute |
| 401, 402, 403, 404 (key or model refused) | next key | 15 minutes |
| 400, 422, malformed tool call | next key | no rest |
| anything of this product's own (thread too long, allowance reached) | ends | — |

A workspace's own key is never swapped for the platform's.
