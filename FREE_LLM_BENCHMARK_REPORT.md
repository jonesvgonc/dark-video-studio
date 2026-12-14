# Free LLM Benchmark Report

Date: 2026-12-12

## Result

No live model was benchmarked. No Groq/OpenRouter/Gemini generation request was made for this milestone; API request count and tokens used by the benchmark are both **0**. No human quality rating is claimed.

Mocked tests validate model discovery parsing, free price filtering, schema validation, caching, usage recording, account-wide reservation and HTTP 429 handling. They do not measure language quality, latency to providers, real account quotas or production eligibility.

## Benchmark suite status

The proposed nine content tasks (hook, Portuguese section, claim synthesis, transitions, Visual Bible, five scene prompts, storyboard JSON, thumbnail concepts and titles) are not executed. Side-by-side provider outputs and image contact sheets do not exist. Do not select a “best quality” preset based on these mocks.

Before running: verify the exact model IDs and account limits, review commercial/privacy terms, approve IDs, set the budget to USD 0, and use identical source material and schemas. Record provider-reported token usage, rate headers, errors, retries and latency separately from subjective human ratings.

## Live comparison v2 — 2026-12-13

The owner authorized free-tier calls for these three exact Groq models. The benchmark used the same public, already validated Brazil WWII fact subset, same pt-BR narrative task, schema, temperature 0.4 and 1,600-token ceiling. There was no paid fallback. A Qwen reservation denied locally for the rolling TPM window was retried once after its recorded availability time; the denied attempt did not reach Groq.

| Model | Result | Latency | Provider-reported tokens | Editorial review |
|---|---|---:|---:|---|
| `openai/gpt-oss-120b` | Empty assistant content; unusable | 4,243 ms | 2,657 consumed (usage ledger delta; no usable answer) | Not retried. |
| `openai/gpt-oss-20b` | JSON schema valid; 152 words | 1,807 ms | 2,345 total | Incorrectly links August 1942 attacks with “No mesmo ano” after a 1941 fact; adds unsupported intent about neutrality. |
| `qwen/qwen3.8-27b` | JSON schema valid; 152 words | 954 ms | 1,391 total | Chronology is clearer, but it implies the 1941 agreement ended neutrality and directly links the 1942 attacks to the declaration of war. Both causal implications exceed the supplied facts. |

Total for the three transmitted v2 calls: **3 requests, 6,393 provider-reported tokens**. Reported request cost is USD 0 under the owner-confirmed Free project; this is not an invoice/billing verification. Schema validity is not a factual accuracy score. No candidate is used verbatim as the documentary script. Full response text and source pack are retained in [`groq-model-comparison-v2.json`](out/brasil-segunda-guerra-free-llm/phase2/benchmarks/groq-model-comparison-v2.json); v1 remains preserved as the failure record.

The earlier v1 comparison also transmitted three calls, all unusable; its ledger deltas were 1,814 tokens (GPT-OSS 120B), 1,814 (GPT-OSS 20B) and 1,819 (Qwen), 5,447 total. Across v1 and v2, the benchmark used **six transmitted calls and 11,840 provider-reported tokens**. These figures exclude calls from earlier smoke tests and all requests made outside this application.
