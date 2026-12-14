# Documentary production report — Phase 3.9

Updated: 2026-12-12

## Project and inputs

- Project: `brasil-segunda-guerra-phase39` (new independent project; the earlier `brasil-segunda-guerra` was preserved).
- Topic: A participação do Brasil na Segunda Guerra Mundial.
- Research status: `SufficientWithWarnings`, 5/5 coverage areas, 18 traceable claims. The script used in this execution was user-supplied; the report must not be read as proof that its claims were independently validated.
- Script: 1,537 words. Script artifacts: `D:\Codex\Validation\phase39-documentary\out\brasil-segunda-guerra-phase39\phase2\script.md`, `script.txt`, `script.json`.

## Providers and measured outputs

| Stage | Result |
|---|---|
| Narration | Piper local voice `pt_BR-cadu-medium`; WAV duration 628.267 s; remote TTS requests 0 |
| Transcription | Faster Whisper CPU `base`; 95 segments, 1,531 words; transcription JSON at `D:\Codex\Validation\phase39-documentary\out\brasil-segunda-guerra-phase39\phase2\transcription.json` |
| Storyboard | 70 scenes in `...\phase2\storyboard.json` |
| Visuals | 70 generated ComfyUI scene images; 2 generated thumbnail variations. Contact sheet: `D:\Codex\Validation\phase39-documentary\validation\documentary-contact-sheet.jpg` |
| Subtitles | 156 cues; `...\phase2\subtitles.srt` and `...\phase2\subtitles.vtt` |
| Preview | `D:\Codex\Validation\phase39-documentary\out\brasil-segunda-guerra-phase39\phase2\youtube\preview-phase39-documentary-clean-v4.mp4`; 960×540, 30fps, 628.267s, 100,278,080 bytes; SHA-256 `74c0046f300ed6d9138a2a38fad274fa1992fb4565d05fdcf77e368336af2de2` |
| Final | `D:\Codex\Validation\phase39-documentary\out\brasil-segunda-guerra-phase39\phase2\youtube\final-a7b9b04aedc50b4d.mp4`; 1920×1080, 30fps, H.264/AAC stereo 48kHz, 628.266667s, 783,124,186 bytes; SHA-256 `83C1237C3202779472D281BDD8538F91EFB35579050CF662B76E7E27906DFAA4` |
| Final QC | `...\youtube\final-quality-report.json`, `passed: true`; 0 errors and 101 warnings (70 supplied-script research-validation warnings, 30 silence warnings, 1 duration adjustment) |
| Thumbnails | `...\youtube\thumbnail.png` (1,681,630 bytes) and `thumbnail-alt.png` (1,718,300 bytes) |
| Metadata | `...\youtube\metadata.json`; 8 chapters derived from actual timeline timestamps; `description.txt`; source references in `sources.md` and research JSON |

## Time and API usage

- Latest cached-resume report: total 1,281,142 ms (21m21s); stage/render accounting is a resume report, not the original end-to-end wall time. It reports 593,420 ms visual assets, 83,103 ms transcription, 83,023 ms thumbnails and 451,083 ms preview; final reuse/validation was 63,743 ms. Combined recorded rendering time is 514,826 ms.
- Earlier full run measurement: 2,287,171 ms total (38m07s), with initial final-render stage 1,069,534 ms (17m50s). These are distinct reports and must not be added together.
- Gemini: 4 failed requests, 2 retries, estimated 47,296 tokens; actual usage metadata/tokens 0. No paid Google usage.
- Remote TTS: 0 requests. Pexels: disabled; no request. YouTube publication: none.
- Background music: omitted because no suitable local asset was found.

## Warnings and pending actions

- The QC report passes technical checks, but its 101 warnings remain visible: the supplied script was not independently research-validated by this run, and silence detection flagged 30 scene windows. One duration adjustment is recorded.
- SD 1.5 checkpoint hash matches the migrated local file; acquisition provenance and license chain for that specific local copy remain uncertain. Generated visuals are AI reconstructions, not archival photographs.
- A local publication package request is `AwaitingApproval`, fingerprint `fb9bf050c7cc4b2e787f7419e4310027737a43a6ac076521484bb92e3924fafc`. No package directory has been exported yet and no upload is authorized by that request.
