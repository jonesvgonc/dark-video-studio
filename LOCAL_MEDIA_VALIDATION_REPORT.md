# Local media validation report

Validation uses synthetic local media, FFmpeg, Remotion and eSpeak. The image-driven scenario uses a mocked script response. The harness makes zero external API requests and renders previews and full-resolution 1920×1080, 30 fps finals. It verifies codecs, duration, decoding, source hash preservation and audio peaks. Automated gain testing compares measured sine amplitudes.

Run `node tests/validate-local-media-production.mjs` to generate a new isolated validation directory. Set `DVS_VALIDATION_ROOT` to choose its parent. Set `DVS_VALIDATION_MODE` to one mode to validate it independently. The generated `validation-report.json` records absolute paths and measured timings.

The initial full local run is in `C:\Users\Jones\AppData\Local\Temp\dvs-final-validation\local-media-validation-1ea5b496\validation-report.json`. Visual inspection identified an incorrectly positioned video element in the composition. Shared element positioning and the default left overlay were corrected. The presenter case was rendered again in `C:\Users\Jones\AppData\Local\Temp\dvs-final-validation\local-media-validation-8f221fb6\validation-report.json`.

The clean-output preview and contact sheet are in `C:\Users\Jones\AppData\Local\Temp\dvs-clean-output-gwBEZS\output`. The sheet shows no internal headings in the first half and the explicitly configured title in the second half.

The final full test suite reported 308 passed, 10 failed and 1 skipped. The failures reference missing private research catalogs under `projects`. Restore the original catalogs in an authorized test workspace to validate those tests. ESLint, TypeScript, localization coverage, UI build, Remotion bundle and `git diff --check` passed. The UI build used a temporary output directory because the existing `dist/ui` directory was protected. The bundle reported a nonfatal persistent-cache permission warning.

The full visual direction editor, independent external narration alignment, all batch recovery cases and owner review remain open. Technical validation does not constitute subjective visual acceptance.
