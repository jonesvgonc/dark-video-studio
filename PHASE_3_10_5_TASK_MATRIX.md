# Phase 3.10.5 task matrix

| Requirement | Status | Evidence / remaining work |
|---|---|---|
| Audit existing providers and preserve compatibility | Implemented; regression suite passed | Piper/Gemini/Kokoro paths preserved; complete suite 335 passed, 0 failed, 1 skipped |
| Isolated Python runtime | Implemented | `D:\Codex\Chatterbox\Runtime`, Python 3.12.10, PyTorch 2.6.0+cu126 |
| Official model/version validation | Implemented | Official pinned V3 loader/checkpoint loaded and inferred on RTX 4060 CUDA |
| Persistent worker, serialization, cancellation, timeout | Implemented | Persistent JSON-lines worker exercised for 33 blocks; timeout/cancel/recovery tests pending |
| TTS pipeline integration and caching | Implemented; validated | Shared stage produced 3:07.87 long narration and 66.37 s short narration; mocked regression verified cache replay and selective scene regeneration |
| Consent-aware reference import | Partially validated | Immutable hash copy and authorization schema tests pass; end-to-end UI review remains |
| Voice profile library/versioning | Implemented; automated checks passed | Immutable JSON revisions, expected-version update guard, and field-level version comparison |
| Voice Studio local UI | Partial | Local profile import/edit, A/B preview, version comparison and four-locale strings; manual layout review pending |
| CLI voice preview | Implemented and smoke-tested | Piper and Chatterbox local CLI previews both generated valid WAVs |
| Six-case multilingual quality benchmark | Implemented; objectively validated | Six WAVs, objective metrics and HTML/JSON report saved under `D:\Codex\Chatterbox\Samples\phase-3.10.5`; owner listening remains outstanding |
| Piper comparison | Implemented | CC0 `pt_BR-cadu-medium` preview and matching pt-BR sentence recorded in report |
| Short and long-form narration using existing project | Implemented; validated | GDD short excerpt 66.37 s, 13 blocks; long excerpt 187.87 s, 33 blocks; Faster Whisper returned 598 word timestamps with 2.3% WER |
| GPU/resource coordination across processes | Implemented; regression passed | Shared SQLite GPU lease serializes ComfyUI and Chatterbox; stale-process lease recovery added |
| Documentation and production-profile guidance | In progress | Voice Studio guide updated; final architecture/roadmap/task audit pending |
| Automated tests and project checks | Passed | Full suite: 337 passed, 0 failed, 1 skipped; lint, UI build, Remotion bundle and four-locale i18n check passed |
| Personal voice similarity | Pending owner audio | No personal recording was available/used |

Do not mark complete until the pending real model, audio, quality, recovery and regression checks pass.
