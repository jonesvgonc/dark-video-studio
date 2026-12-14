# Free LLM Provider Guide

## Phase 3.10 ComfyUI queue recovery

Image generation records the owning project, stage, endpoint and stable request key in a local SQLite ledger. Queue waiting and active execution use separate configurable limits; scoped progress and queue position are included in stage events. A resumable provider wait preserves the prompt ID so a restarted production can attach to it. If a prompt is absent from queue and history, it is marked lost and is replaced only when the production stage is explicitly resumed. Cancellation targets an owned job; the application does not use ComfyUI's global interrupt endpoint. Configure DVS_COMFYUI_OWNERSHIP_DB to place the ownership database in a durable local runtime directory.

## Current adapters

### Groq

- Official model catalog: [Groq models](https://console.groq.com/docs/models)
- API reference: [Groq API](https://console.groq.com/docs/api-reference)
- Rate limits are account/organization dependent and can be returned as response headers: [Groq rate limits](https://console.groq.com/docs/rate-limits)
- The application does not infer a free plan or account quota from model discovery. Confirm the account's Free plan yourself, set `GROQ_FREE_TIER_CONFIRMED=true`, add exact discovered model IDs to `GROQ_FREE_TIER_APPROVED_MODELS`, and configure account limits in `GROQ_QUOTAS_JSON`.
- Groq says inference data is not retained by default, but reliability/abuse monitoring may temporarily retain prompts and outputs for up to 30 days; eligible accounts can enable Zero Data Retention in Data Controls. See [Your Data in GroqCloud](https://console.groq.com/docs/your-data) and the [Groq Services Agreement](https://console.groq.com/docs/legal/services-agreement). Review those terms and account controls before sending project text.
- Groq's published Free table is not an account-specific quota guarantee. Use the authenticated account Limits view or rate-limit headers; do not enable production until the owner confirms exact account limits.

### OpenRouter

- Official model catalog: [List models and properties](https://openrouter.ai/docs/api/api-reference/models/get-models)
- Only a pinned, exact model ID ending in `:free` with live zero prompt and completion prices can pass local FREE_ONLY checks. The request disables provider fallback to keep the selected model path explicit.
- `OPENROUTER_REASONING_EFFORT` accepts `none`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max`. It is sent only when the live model catalog advertises reasoning support; a per-request setting takes precedence. Keep it unset when the selected model does not need or support a reasoning control.
- Requests now additionally require `provider.zdr=true` and `data_collection="deny"`. OpenRouter documents these as endpoint routing constraints; a request should fail if no matching endpoint is available. The account owner must also ensure prompt/chat logging is disabled. See [OpenRouter routing controls](https://openrouter.ai/blog/insights/zero-data-retention/) and the [privacy policy](https://openrouter.ai/privacy).
- OpenRouter forwards prompts to the selected model provider, whose retention and training rules vary. Its terms require users to review exact Model Terms and provide rights for submitted input. The free NVIDIA endpoints currently warn that use is logged to improve NVIDIA products/services; do not benchmark them unless you explicitly accept that handling and the applicable trial terms. [OpenRouter Terms](https://openrouter.ai/terms/), [NVIDIA Nemotron 3 Ultra](https://openrouter.ai/nvidia/nemotron-3-ultra-550b-a55b:free), [NVIDIA Nemotron 3.5 Super VL](https://openrouter.ai/nvidia/nemotron-3.5-super-vl:free).
- Confirm account status and free-model restrictions yourself and set `OPENROUTER_FREE_TIER_CONFIRMED=true`. Failed requests can consume provider quota; inspect the dashboard before batch runs. Official [free model collection](https://openrouter.ai/collections/free-models) and [routing documentation](https://openrouter.ai/docs/guides/routing) can change over time.
- Phase 3.10 production recovery recorded successful small Muse Ember requests, but larger documentary section outputs were malformed/truncated even with `reasoning_effort=low`. The project returned to its original Groq Qwen route. A provider's `:free` price does not guarantee that it can complete a given structured task, and repeated repair attempts can consume the free allocation.

### Google Gemini

The existing Google AI infrastructure and project-level quota manager remain authoritative for Google requests: [Gemini API docs](https://ai.google.dev/gemini-api/docs), [model list](https://ai.google.dev/gemini-api/docs/models). This milestone does not enable paid Google use or replace that ledger.

## Not enabled as production adapters

Cloudflare Workers AI, SambaNova Cloud, Z.ai, NVIDIA NIM and Cohere are not enabled in this release. Their free allocations, billing requirements, recurring access, commercial use terms, and provider-specific units need separate verification. In particular, Cloudflare usage is billed in Neurons, not tokens; do not approximate it with the Groq/OpenRouter ledger. Consult official docs: [Cloudflare Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [SambaNova docs](https://docs.sambanova.ai/), [Z.ai docs](https://docs.z.ai/), [NVIDIA NIM](https://build.nvidia.com/), [Cohere rate limits](https://docs.cohere.com/v2/docs/rate-limits).

## Credentials and eligibility

Use the Configuration Center write-only credential fields (Windows Credential Manager) or local `.env`. Never paste secrets in chat or project files. Key status reports only presence/source. A free price or user confirmation does not establish commercial rights. Review exact model and provider terms before adding `provider/model-id` to `DVS_LLM_COMMERCIAL_APPROVED_MODELS`.

Never buy credits, enable billing, add a payment method, or choose a paid fallback for this application. Keep `DVS_LLM_FREE_ONLY=true`.

## Rolling quota accounting and automatic resume

Groq limits configured for the owner-approved models are account-scoped in the local ledger. The default 20% reserve applies once to the configured base values. Usage windows roll from each request timestamp; a displayed local `nextAvailableAt` is the earliest time the local request estimate fits again, not a claim about the provider's daily reset time. Provider `Retry-After` and rate-limit headers are retained separately and may impose stricter short-lived waits.

Each request has a distinct reservation linked to its attempt. Successful receipts replace estimates for local rolling enforcement; failed responses use actual usage when present; a failed/no-receipt request retains its estimate. Legacy rows are paired only when hash or an unambiguous provider/model time match exists. Ambiguous rows remain auditable as `Abandoned`; no request history is deleted. Reservations themselves are not added again when an attempt already accounts for that request.

The local UI server resumes queued batch jobs and direct production-journal runs at their persisted quota deadlines while the server is running. On restart, it reloads those deadlines and schedules due work. For a direct journal it schedules only the latest run for each project; older manual retry rows remain history and cannot all resume together. If a waiting batch job owns the project, the batch scheduler is the sole resumption owner to prevent duplicate requests. A direct run retains its original run ID, reuses verified completed checkpoints and resumes only the blocked stage. The Queue page displays provider, model, scope and the next attempt in BRT. Stopping the application does not run work in the background; reopening it restores the schedule. The provider's response remains authoritative, so a resumed request can enter a new wait without changing provider, model, privacy policy, free-only mode, or billing.

Local estimates cannot observe calls from other applications or establish live provider availability. Review the provider dashboard and external usage before relying on the remaining quota shown by this application's ledger.
