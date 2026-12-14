# Free Tier Quota Guide

The local application applies a configurable 20% safety reserve by default (`DVS_LLM_QUOTA_SAFETY_RESERVE=0.2`). Reservations are made in SQLite before generation, including failed provider responses. Usage from other applications or users is not visible to this local ledger; reconcile it with the provider dashboard.

## Groq

Set account confirmation and exact model allowlisting only after checking the account dashboard. Configure actual limits, not documentation examples:

```dotenv
GROQ_FREE_TIER_CONFIRMED=true
GROQ_FREE_TIER_APPROVED_MODELS=exact-model-id
GROQ_QUOTAS_JSON={"exact-model-id":{"rpm":10,"rpd":100,"tpm":6000,"tpd":100000}}
```

Use the official dashboard headers and [rate-limit guide](https://console.groq.com/docs/rate-limits) as authoritative. Do not copy the example limits above as a claim about an account.

For this authorized Phase 3.10 run only, the owner supplied organization limits for `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, and `qwen/qwen3.8-27b`: RPM 30, RPD 1000, TPM 8000, TPD 200000 each. The local JSON stores these original limits and uses `scope: account`, sharing one conservative budget across all three IDs. The single 20% reserve yields effective shared ceilings of 24 RPM, 800 RPD, 6400 TPM and 160000 TPD. Actual project limits can be lower; the adapter persists and enforces stricter rate-limit response headers. Actual observed token totals replace estimates in later reservations. The production profile does not enable `allam-2-7b`.

## OpenRouter

```dotenv
OPENROUTER_FREE_TIER_CONFIRMED=true
DVS_LLM_COMMERCIAL_APPROVED_MODELS=openrouter/org/model:free
```

The adapter applies conservative local request ceilings of 20 RPM / 50 requests per rolling 24 hours, shared across OpenRouter models; these are protective defaults and may not match the current account or provider limit. Live provider rate headers / 429 are authoritative. Local tracking cannot guarantee $0 if account state, pricing or external usage differs.

The current authorized comparison set is `meta/muse-ember-1.1:free` and `google/gemma-4-31b-it:free`, subject to live zero-price discovery and the request's ZDR/data-collection routing constraints. NVIDIA free endpoints are expressly excluded from this milestone.

## Commands

```powershell
npm run studio -- llm config validate
npm run studio -- llm models discover groq
npm run studio -- llm models discover openrouter
npm run studio -- llm quota status
```

Discovery is an explicit authenticated catalog request. Model generation is additionally gated by live catalog state, FREE_ONLY, manual account confirmation, exact model allowlist, commercial-use approval and quota configuration. Cached responses do not reserve another generation request.
