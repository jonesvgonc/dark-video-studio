# Free LLM Documentary Report

Date: 2026-12-12

## Current result — 2026-12-13, latest recovery

The existing `brasil-segunda-guerra-free-llm` project and request `78bd7624-7cf7-4965-9ed4-8e196fb7f01c` were retained. Research remains validated (`SufficientWithWarnings`, 7/7 areas, 24 traceable claims); no research was rerun and the earlier `brasil-segunda-guerra` project was not modified.

The request is persistently `WaitingForQuota` at `script`. The original Groq `qwen/qwen3.8-27b` routes for narrative structure, script generation and validation are restored. The local account-wide rolling 24-hour ledger is at 156,953 tokens against the 160,000-token effective ceiling (configured 200,000 TPD with a 20% reserve). The next calculated availability is 2026-12-14 03:11:47.380 UTC / 00:11:47 BRT. No request will be sent before the quota manager permits it.

OpenRouter's owner-authorized exact `meta/muse-ember-1.1:free` route was tested for the script tasks with ZDR, data collection denied, provider fallback disabled, and `reasoning_effort=low`. Small acceptance tasks had succeeded earlier, but the production section prompts returned malformed/truncated JSON. Retries were stopped and Groq routing restored. Timestamp-attributed to this recovery request: 8 Groq/Qwen attempts (4 completed, 4 failed; 10,494 actual tokens) and 5 OpenRouter/Muse attempts (0 completed, 5 failed; 14,129 actual tokens), totaling 13 attempts and 24,623 provider-reported tokens. Four 429 responses had no usage receipt. Separately, the rolling account ledger shows 22 Muse requests / 5 completed / 17 failed / 20,058 actual tokens and 32 Qwen requests / 21 completed / 11 failed / 65,983 actual tokens; these totals include earlier benchmark and other tasks and cannot be attributed solely to this project. No paid request or billing change was made; these application records are not an external invoice.

ComfyUI is reachable and idle (`/queue`: zero running, zero pending; `/system_stats`: one device). Its generation stage was not reached during this recovery. Piper is selected locally, but narration was not reached; Google/Gemini TTS requests are zero. No new image, narration, subtitle, preview, final MP4 or production package was generated in this recovery. No MP4 currently exists under this project's `out/.../phase2` directory. Existing research and artifacts remain preserved.

The production report is `out/brasil-segunda-guerra-free-llm/phase2/youtube/production-report.json`; it reports `WaitingForQuota`, resume stage `script`, zero Google/TTS requests, and separate request-attributed and rolling-24h account usage. The script section schema now restricts fact IDs to the assigned evidence and the JSON validator checks constants, enums and array bounds before caching or repairing output.

Validation after these updates: `npm test` 285 passed, 0 failed, 1 opt-in skipped (286 total); `npm run lint` (ESLint + TypeScript), `git diff --check`, and Vite UI build passed. Vite emitted its existing large-chunk warning. The Remotion bundle remains blocked by the existing protected Webpack cache metadata; it was not deleted. No final rendering or technical QC was possible without a valid 10-minute script.

## Resume gate

1. After 2026-12-14 00:11:47 BRT, resume the same request with `npm run studio -- production resume --project brasil-segunda-guerra-free-llm --request 78bd7624-7cf7-4965-9ed4-8e196fb7f01c --json`.
2. Reuse the validated research, review all factual claims, then continue local Piper, ComfyUI, Faster Whisper, FFmpeg and Remotion stages with existing approval gates.
3. Generate and quality-check a preview before final rendering. Verify each expected output exists; do not upload or publish.
