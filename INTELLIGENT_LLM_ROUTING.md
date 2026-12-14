# Intelligent LLM Routing

Project config supports `providers.llmTaskRouting`, `providers.llmFallbacks` and `providers.llmRoutingPreset`. General settings are copied into new project configs, and project overrides/profiles can pin their own values. Existing project snapshots are not rewritten when defaults change.

Example:

```json
{
  "llmRoutingPreset": "free-cloud-balanced",
  "llmTaskRouting": {
    "scriptGeneration": {"provider": "openrouter", "model": "org/model:free"},
    "imagePromptGeneration": {"provider": "groq", "model": "exact-groq-model-id"}
  },
  "llmFallbacks": [{"provider": "gemini", "model": "approved-gemini-model"}]
}
```

Supported presets are `free-cloud-quality`, `free-cloud-balanced`, `free-cloud-high-volume`, `groq-only`, `google-free-only`, `openrouter-free-only`, `local-only` and `custom`. Provider-specific presets constrain eligible providers; cloud presets exclude Ollama. The “quality” label is not a benchmark result. Task routes must be explicitly configured and authorized. Fallbacks are ordered and run only when explicitly listed; OpenAI is never a production fallback.

The router passes task, system instructions, output schema and cancellation through the same existing LLM interface. Provider/model provenance is included in cloud usage receipts. FREE_ONLY/provider eligibility checks happen at request time. With no eligible route, the caller receives a blocking error that the existing resumable stage scheduler can persist.

Free cloud model ranking from a measured benchmark, automatic quality/latency scoring and quota-aware alternate-model selection remain future work. Model IDs should be taken from an explicit CLI or UI catalog discovery, not copied from display names.
