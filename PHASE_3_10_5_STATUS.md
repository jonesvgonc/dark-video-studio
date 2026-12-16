# Phase 3.10.5 — Voice Studio & Local Voice Cloning

Status: **In progress; acceptance not yet validated**  
Updated: 2026-12-16

## Current checkpoint

- Audited the existing TTS/configuration/production graph and retained Piper, Kokoro and Gemini paths.
- Added a `chatterbox` TTS option to shared project, batch, profile and configuration schemas. Narration still enters through the shared graph stage and existing audio validation/cache/assembly.
- Added a serial, persistent Python worker protocol with health reporting, cancellation and request timeouts; added a first Voice Studio route for profile import and local previews.
- Isolated runtime is installed at `D:\Codex\Chatterbox\Runtime` with Python 3.12.10, PyTorch 2.6.0+cu126 and the official Chatterbox V3 code pinned to `ab55923c27757c90cfcc407baa57dc25a7d25217`. A separate Chatterbox temporary directory prevents Numba from hanging on denied Windows temp paths.
- The PyPI `chatterbox-tts==0.1.7` wheel proved incompatible with V3; the pinned upstream source loaded V3 on the RTX 4060. GPU inference peaked near 6.3 GiB used of 8 GiB while ComfyUI remained idle. Upstream is archived/retired and embeds a PerTh watermark, which the app preserves.
- Six local V3 benchmark cases passed file validation: pt-BR, English, Spanish, French, synthetic reference-conditioned pt-BR and an expressive-setting pt-BR variation. A Piper Cadu pt-BR comparison also passed. HTML/JSON reports and WAVs are in `D:\Codex\Chatterbox\Samples\phase-3.10.5`.
- The existing approved GDD script was read without changing its source artifacts. Its first 599 words produced a 187.87-second continuous WAV through the shared Chatterbox production stage in 33 blocks. Faster Whisper `base` detected Portuguese, returned 598 word timestamps, and measured 2.3% WER against the 599-word excerpt.
- Added a shared SQLite GPU inference lease used by ComfyUI and Chatterbox, including cross-process serialization and stale-process recovery. A two-coordinator regression test passed.
- `npm run lint`, the Voice Studio UI build, Remotion bundle and four-locale `i18n:check` passed. The UI build reports the existing large JavaScript chunk warning.
- The final full automated suite passed after selective cache coverage: 337 passed, 0 failed, 1 skipped (338 tests). The stale ComfyUI diagnostic expectation was corrected to assert its three actual health probes.
- The approved GDD script's first 206 words generated a 66.37-second WAV in 13 blocks. The Chatterbox CLI preview also generated a valid 7.24-second, 24 kHz mono PCM WAV. Both are in the isolated sample directory.
- Voice profiles now support immutable edits with an expected-version concurrency guard and a field-level comparison between revisions. Focused store/API schema tests pass; UI interaction still needs manual review.
- A mocked media-stage regression confirmed unchanged Chatterbox blocks reuse their cached file and a scene generation increment regenerates only that block.
- No batch job or production project was started. The original GDD script remains unchanged; sample outputs and reports are isolated under `D:\Codex\Chatterbox\Samples\phase-3.10.5`.

## Pending validation

- Complete manual layout/voice listening review when the owner is available; personal voice similarity requires an authorized owner recording.
- Manual Voice Studio layout and subjective audio review remain outstanding; owner voice similarity needs an authorized owner reference recording.

This checkpoint does not represent phase completion or owner acceptance.
