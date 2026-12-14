# Human acceptance record

Recorded: 2026-12-10 (date the confirmation was received and recorded; not a reconstructed artifact approval timestamp).

## Confirmation

The project owner explicitly confirmed in the request accompanying Phase 3.5.2 that previously pending human and manual acceptance validations for existing functionality and previously produced artifacts through Phase 3.5.1 have been performed. This covers prior manual visual review, narration listening, desktop/browser acceptance, preview review, and publication-package review. The owner authorized recording that confirmation and asked not to repeat those same acceptance requests.

Attribution: **“Human acceptance confirmed by the project owner during Phase 3.5.2.”**

## Scope and limits

This record closes only the human-review portion of existing, previously produced functionality and artifacts. It does not certify that a feature exists, that a local command or automated test passed, that a provider was called, that a file exists, or that a current browser build renders successfully. Those items require independent technical evidence. It does not approve newly generated or materially changed artifacts, approve a new final render, disable future approval gates, authorize publication, or authorize paid provider usage.

The following existing artifacts were found on disk during the accompanying audit and remain subject to their original project approval state:

- `out/brasil-segunda-guerra/phase2/youtube/preview.mp4` and its quality report; no final MP4 was found in this project output directory.
- `out/audio-to-video-test/phase2/youtube/preview.mp4` and `preview-crazydev-visual-commentary-v1.mp4`.
- `out/imported-assets-validation/phase2/youtube/final-f1a9cabce41c15aa.mp4`, its quality report and thumbnail exports.
- Existing Brazilian Portuguese and English voice sample WAVs in `.studio/tts-preview/`.
- Existing visual candidate PNGs and metadata in `.studio/audio-to-video-test/phase2/visual-candidates/`.

These paths are file-existence evidence only; this record does not assert fresh media playback, quality, browser screenshots, approval timestamps or external request counts.

## Independent validation still required

- Run and report current automated tests, lint, TypeScript and frontend build separately.
- Keep Google live requests blocked while the current local `.env` lacks the Google key/project/allowlist settings; the owner’s earlier free-tier confirmation is not a substitute for local credentials or current API authorization state.
- Keep Pexels live API validation blocked while `PEXELS_API_KEY` is absent; mocked discovery behavior is tracked separately.
- Keep ComfyUI generation blocked if the local service/checkpoint/workflow is unavailable; do not repeat a large batch.
- Keep technical browser acceptance open for workflows that have not been exercised, even when prior owner acceptance is recorded. The blank startup was subsequently fixed and basic studio routes were verified.
- Keep final render/package generation open when the expected files are missing.

No historical timestamps, screenshots, hashes, request counters or technical results were reconstructed.

## Phase 3.8.1 Scenario C corrected preview approval — 2026-12-12

The project owner explicitly approved both corrected previews with the response: “Aprovo os dois renders finais corrigidos.” This approval is bound to the preview hashes below and authorized only each corresponding final render, not publication:

- Scenario C fixed-03, job `job-6420c731-67d`: preview SHA-256 `C58521D5F0A755D567C68EFA495A1DF96622B9CBF0D54D12355DF91B06B54B52`; final SHA-256 `169F420FB594DC454961AF0DA7C6012465C096F3E6C1DFC7349142E1050C3269`.
- Scenario C fixed-04, job `job-294820ff-c68`: preview SHA-256 `D86E15876BD9443252F97BB1E32C7CA7EE65D2F91B279B889BD5E1558B87AFFD`; final SHA-256 `8B450E8AB432730F9B4F1D0E329BEFCEFCF76987279B7E54627F2220C41A050A`.

The existing project approval service recorded both preview fingerprints before rendering. Both final outputs passed existing quality validation. No publish action is approved.

## Phase 3.10 provider authorization — 2026-12-13

The owner explicitly authorized Groq Free-tier and OpenRouter Free-tier text generation for public historical research and the new `brasil-segunda-guerra-free-llm` documentary, including scripts, storyboards, visual art direction, image prompts, thumbnails, YouTube metadata, bounded live smoke tests, comparative benchmarks, visual comparisons, and local production. The owner accepted the applicable Groq/OpenRouter terms, privacy policies, and disclosed data-handling conditions for that scope.

Confirmed Groq organization base limits copied from the owner's dashboard (the local ledger conservatively shares all three text models and applies a single 20% safety reserve): GPT-OSS 120B, GPT-OSS 20B and Qwen 3.8 27B each RPM 30, RPD 1,000, TPM 8,000, TPD 200,000. Operational shared ceilings are RPM 24, RPD 800, TPM 6,400, TPD 160,000. The rates remain lowerable by project/provider limits and response headers. Allam was not enabled. The owner authorized currently verified OpenRouter free variants; this run selects Meta Muse Ember 1.1 and Google Gemma 4 31B only when exact discovery confirms zero price and privacy-safe routing. NVIDIA is excluded.

This authorization excludes unrelated private information, proprietary source code, credentials, personal information, and confidential documents; paid requests, billing changes, payment methods, or materially different third-party terms. It does not authorize upload/publication. FREE_ONLY and no-paid-fallback settings remain required.

Attribution: owner authorization supplied in the Phase 3.10 Final Owner Authorization request dated 2026-12-13. This records consent only; it does not claim generation, benchmark, account billing verification, or production completion.

### Phase 3.10 live benchmark and production continuation — 2026-12-13

The owner authorization above was exercised for bounded v1 and v2 Groq comparisons using six requests and 11,840 provider-reported tokens in total. No paid fallback was used. GPT-OSS 120B returned empty content; GPT-OSS 20B and Qwen returned schema-valid text in v2, but manual review found unsupported factual framing in both samples. The benchmark report records these findings; it does not approve either sample for script reuse.

The same existing WWII project and persistent production request were resumed. Production remains incomplete: an unrelated ComfyUI prompt held the GPU queue until this project's thumbnail request timed out. Only the timed-out project's pending prompt was removed; no active external prompt was canceled. No preview, final render or publication was approved or produced by this continuation.
