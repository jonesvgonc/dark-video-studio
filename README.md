# Dark Video Studio

The local UI includes Dashboard, Projects, New Production, Script, Audio, Visual, Visual Prompt, Timeline/Subtitle, Thumbnail/YouTube, Queue, Providers and Configuration Center views. Phase 3.8.1 is accepted with deferred external validation; Phase 3.9 stabilization is in progress and v0.9.0 Beta is not yet accepted. Google credentials remain local to the server and the interface never displays key values. See the [user guide](USER_GUIDE.md), [troubleshooting guide](TROUBLESHOOTING.md), [Phase 3.9 status](PHASE_3_9_STATUS.md), [global task matrix](PHASE_3_9_TASK_MATRIX.md), [configuration architecture](CONFIGURATION_ARCHITECTURE.md), [configuration security](CONFIGURATION_SECURITY.md) and [Production Profiles](PRODUCTION_PROFILES.md).

For Windows dependency and local model setup, see [INSTALL_WINDOWS.md](INSTALL_WINDOWS.md) and run `install-dark-video-studio.bat` from the repository root.

To start the local servers and open the UI, run `start-dark-video-studio-all.bat`; use `stop-dark-video-studio-all.bat` to stop only the instances that launcher started. Details are in [RUNTIME_PATHS.md](RUNTIME_PATHS.md).

A local documentary pipeline with a Remotion timeline. The first project is a 60-second documentary in Brazilian Portuguese, **Voyager: um disco para o universo**.

## Run the pilot

Install Node.js 24+, FFmpeg and eSpeak NG. Put `ffmpeg`, `ffprobe` and `espeak-ng` on PATH. Remotion may fetch its browser the first time you render.

```console
npm ci
npm run studio -- prepare
npm run dev
```

Open `Documentary-YouTube` or `Documentary-Shorts` in Studio. Prepare writes the active manifest for Studio and the shareable manifest in `out/voyager`. The timeline contains six scenes, a synthetic voice, an original score, transition effects and synchronized captions.

```console
npm run studio -- preview --format youtube
npm run studio -- preview --format shorts
npm run studio -- release-assets --format youtube
npm run studio -- release-assets --format shorts
npm run studio -- status
```

The watermarked previews are 960 × 540 and 540 × 960. The approved exports are 1920 × 1080 and 1080 × 1920. Each format has its own thumbnail and metadata in `out/voyager/<format>`. Both use the SRT in `out/voyager`.

## Release workflow

Watch the preview, review the source references and read the exact fingerprint for that format.

```console
npm run studio -- review render --format youtube
npm run studio -- approve render --format youtube --reviewer "Your name" --fingerprint <review-fingerprint>
npm run studio -- render --format youtube
```

Inspect the final MP4, thumbnail, captions and metadata. Review the publication fingerprint after any edits.

```console
npm run studio -- review publish --format youtube
npm run studio -- approve publish --format youtube --reviewer "Your name" --fingerprint <publication-fingerprint>
npm run studio -- publish --format youtube
```

`publish` creates a local release folder for manual upload. Each approval applies to the reviewed fingerprint and format. Changes to the render inputs invalidate the matching render approval. Changes to the assembled release invalidate the publication approval.

## Create another project

- Use [projects/voyager.json](projects/voyager.json) as the brief format. Fill in reviewed sources, claims, narration phrases, shot directions and durations.
- Pass `--project projects/my-project.json` to the CLI. Use `prepare --through <stage>` to stop after research, script, storyboard, segmentation, acquisition, narration, captions, sound or motion.
- For a Windows Desktop voice, pass `--tts windows-sapi --voice "Microsoft Maria Desktop"` consistently, or edit the provider settings in the brief. The sample uses `espeak` with voice `pt-br`.
- The local stock catalog expects media under the brief directory plus a reviewed SHA-256 checksum and an explicit license entry allowing commercial and derivative use. Use a beat's `stockId` to select it. The sample uses locally generated illustrations.
- Register additional adapters in [providers.ts](src/production/providers.ts). Each adapter owns its generation or import, provenance, revision and cost receipt.
- Set `DVS_WORKSPACE` to an alternate directory for generated media, SQLite state and exports. Use the same setting when starting Studio. SQLite checkpoints verify file hashes before resuming. Inspect errors and usage costs with `status`.

See [architecture](ARCHITECTURE.md), [requirements](PROJECT_REQUIREMENTS.md), [roadmap](ROADMAP.md) and [validation checklist](TASKS.md).

## Phase 2 workflow

Use Node.js 24+, FFmpeg, FFprobe and eSpeak NG for the default local workflow. Run `npm test` to exercise the runner, evidence validation, real audio and the package gates. The integration suite uses mocked rendering gates for final and thumbnail operations and makes no paid provider requests.

```console
npm run studio -- project create voyager-demo --topic "Voyager: o Disco de Ouro" --language pt --duration 60 --fps 60
npm run studio -- pipeline run --project voyager-demo --format youtube --progress
npm run studio -- project status --project voyager-demo
npm run studio -- providers check --project voyager-demo
```

The run assembles the release assets and pauses with a render fingerprint after the quality checks. Review the preview and the quality report, then record the reviewer's decision and resume.

```console
npm run studio -- project approve --project voyager-demo --format youtube --kind render --reviewer "Your name" --fingerprint RENDER_FINGERPRINT
npm run studio -- pipeline resume --project voyager-demo
```

Review the final video and metadata. The resumed run supplies a different fingerprint for the publication package.

```console
npm run studio -- project approve --project voyager-demo --format youtube --kind publish --reviewer "Your name" --fingerprint PACKAGE_FINGERPRINT
npm run studio -- project export --project voyager-demo --format youtube
```

The CLI writes JSON results to stdout and can stream progress as JSON lines to stderr. Artifacts appear under `out/<id>/phase2` with format-specific previews, covers, metadata and quality reports. The exported package includes both MP4s, the primary and alternate thumbnails, WAV narration, SRT, VTT, the script, research, storyboard, manifest, metadata, sources and rights, quality and cost reports.

### Project configuration and recovery

- `project create --config path/to/project.json` reads a JSON document with `id`, `topic`, optional `language` (`pt`, `en` or `es`), `duration`, `audience`, `style`, `callToAction`, `inputs` (script, narration audio, storyboard and visual asset manifest), `catalog`, `fps`, `quality`, `narration`, `audio`, `theme`, `captions`, `cover`, `providers` and `scenes`. The normalized project configuration lives in `.studio/<id>/phase2/project.json` and can be edited between runs. Paths imported at creation are resolved from the configuration file's directory.
- The default [research catalog](projects/research-catalog.json) contains reviewed Voyager evidence in three languages. Copy its structure for other topics. A source entry records an HTTPS URL, publisher and access date. A fact cites source IDs and declares its status as verified or speculation. Search results enter the research report as candidates. Add reviewed evidence to the catalog and resume when the project pauses for insufficient or conflicting evidence.
- `stage run <name>` executes a stage and any missing dependencies. `stage retry <name>` recomputes the selected stage and verifies dependencies against their checkpoints. `pipeline resume` defaults to the most recent target and format. `pipeline cancel --run <id>` requests cancellation from another terminal. Cancellation interrupts rendering and is checked at scene and stage boundaries for synchronous tools.
- `scene regenerate <scene-id> --project <id>` refreshes the scene's generation key. The project configuration can also override a scene's `narration`, `motif` or `media`. Media entries need `file`, `sha256`, `kind`, `owner`, `attribution`, `licenseUrl`, `commercialUse: true` and `derivativeUse: true`. An optional `archival: true` records a reviewed archival asset.
- Set the voice in `providers.voice`. The `narration` options control speed, pauses and pronunciation replacements. `captions.corrections` keys are the narration segment IDs in `narration.json`. `audio` accepts a loudness target and reviewed background music or effect entries. `cover` accepts a title, subtitle, theme, typography and layout.

### Flexible production requests

`production plan` calculates dependencies without invoking providers or reserving API quota. A request can combine output targets and compatible files; the planner reuses the existing stage registry and skips hash-verified project artifacts. `production run` imports supplied files into a content-addressed project input folder and never edits the originals. Use `production resume` with its saved request ID after interruption; completed stages are recovered from the SQLite journal and checkpoints.

To create a video from a recorded voice-over, pass `--audio` with a local WAV, MP3, M4A, AAC, FLAC or OGG. Use `--transcription-language auto|pt|en|es` (default `auto`); `--script` adds an alignment reference but the transcript from the recording remains the source of truth. `--storyboard` can supply the visual plan. Audio-driven runs use Faster Whisper, ComfyUI (or the configured image provider), FFmpeg and Remotion, and skip TTS and research. The original recording is retained in the project inputs and included in a complete export beside the PCM working WAV.

Example preview request:

```console
npm run studio -- production plan --project voyager-demo --audio .\\recording.m4a --outputs preview-video --transcription-language auto
npm run studio -- production run --project voyager-demo --audio .\\recording.m4a --outputs preview-video --transcription-language auto --progress
```

Audio processing and visual pacing are configured under `audioProduction` in project JSON. Processing defaults are off; scene pacing defaults to 4-second minimum, 8-second target and 15-second maximum. Inspect `audio-import.json`, `transcription.json` and `audio-script-alignment.json` before approval. The real Faster Whisper model still requires an available local installation/model cache.

```console
# Dry run for a new topic, without creating a project or using APIs
npm run studio -- production plan --topic "História do rádio" --outputs script,thumbnail

# Existing project: create a script and narration from a supplied script file
npm run studio -- production run --project brasil-segunda-guerra --outputs script,narration-audio --script .\inputs\roteiro.md

# Audio input: transcribe locally, align subtitles and generate a video preview
npm run studio -- production plan --project brasil-segunda-guerra --outputs preview-video --audio .\inputs\narracao.wav

# Resume a saved multi-output request
npm run studio -- production resume --project brasil-segunda-guerra --request REQUEST_ID
```

Supported inputs are `--script` (Markdown/text), `--audio` (WAV/MP3/M4A/AAC/OGG/FLAC), `--storyboard` (JSON), `--assets` (JSON manifest) and `--visual-prompts` (TXT/Markdown/CSV/JSON). The visual-asset manifest references local files by path beneath `public/` and includes a SHA-256 for each file; imported media still requires valid rights and attribution metadata before it can enter a production. Supported output targets are `research`, `script`, `narration-audio`, `storyboard`, `visual-prompts`, `visual-assets`, `subtitles`, `thumbnail`, `youtube-titles`, `youtube-metadata`, `preview-video`, `final-video` and `production-package`. Multiple targets are comma-separated. Final rendering and package publication retain their independent human approval gates. Resume accepts a request ID, or selects the newest unfinished request when `--request` is omitted.

### Visual prompt collections (Phase 2.6.5)

Import scene prompts as an independently versioned artifact with `visual-prompts import --project <id> --file <prompts.txt|prompts.md|prompts.csv|prompts.json> --visual-prompt-policy Manual`. Use `preview-import` before persisting ambiguous text files. TXT accepts one prompt per line (default) or paragraphs; numbered blocks are an explicit parser choice. Markdown headings and CSV/JSON records can attach prompts to scenes and include negative prompts, order and timing. Review/edit/reorder/approve/lock prompts with the `visual-prompts` commands, then export a clean provider-ready list or the full editable collection. Manual mode keeps user text intact; `Hybrid` fills missing storyboard scenes while retaining supplied prompts; `ReviewBeforeGeneration` pauses before image acquisition; `Automatic` follows the existing storyboard prompt path. A prompt-only output does not start ComfyUI, TTS or the LLM. For a batch job, provide `visualPrompts`, `visualPromptPolicy` and optional `visualPromptParsing` on the item; paths are resolved relative to the batch definition file. Example: `npm run studio -- production plan --project feb-visuals --visual-prompts .\\prompts.txt --visual-prompt-policy Manual --outputs visual-prompts --dry-run`.

### Subtitle quality and encoding (Phase 2.6.6)

Faster Whisper runs with `stdin`, `stdout` and `stderr` explicitly set to UTF-8 on Windows; transcript output is checked for replacement characters, control/invisible characters, suspected mojibake and invalid word timings before subtitles are emitted. Word timestamps are grouped at sentence/pacing boundaries with line-length and reading-speed checks. Versioned SQLite subtitle presets include Classic, Documentary, Accessible, Dynamic, Shorts, External Only, Disabled and Custom; projects pin a preset ID and version. Available local fonts are checked without downloading fonts. CLI: `subtitles analyze --file .\\captions.srt --preset-id documentary`; `subtitles repair --project <existing-project>` retranscribes that project's local audio and writes a separate revision under `.studio/<project>/phase2/subtitle-revisions/`, preserving the prior transcript/SRT/VTT and skipping TTS, LLM, ComfyUI and full rendering. Change a local ASR profile with `subtitles set-profile --project <id> --transcription-profile balanced` (`fast`, `balanced`, `high-accuracy`, `custom`); custom beam size can be set using `--beam-size 1..12`. Preset management: `subtitle-presets list|show|create|update|import|export|apply`.

### ComfyUI image quality and art direction (Phase 2.6.7)

`visual-lab hardware` and `visual-lab models` inspect the active local ComfyUI runtime and installed diffusion checkpoints; they do not download models. `visual-lab styles`, `quality-presets`, `bible` and `art-direction` inspect or save versioned visual direction. Use `visual-lab quality --file .\\candidate.png` and `visual-lab inspect --directory .\\images` for local technical checks. `visual-lab repair-plan --project audio-to-video-test --ids audio-scene-001,audio-scene-003` selects scenes; `visual-lab repair-candidates --project audio-to-video-test --ids audio-scene-001,audio-scene-003` generates isolated ComfyUI outputs; `visual-lab repair-report --project audio-to-video-test` writes a side-by-side HTML review; `visual-lab benchmark-report --project audio-to-video-test` writes the measured generation/QC report. Candidate approval is pending until a human checks narrative relevance. The local benchmark records technical validity separately from semantic quality; if no compatible local vision model is installed, it never claims prompt adherence. No source image is overwritten.

Every imported and generated output is listed in `.studio/<id>/phase2/artifact-registry.json` with origin, content hash, version, dependency IDs and validation status. A changed source marks only its dependent artifacts stale; narration changes do not stale visual assets, visual changes do not stale narration, and thumbnail-only changes do not stale the video. The first Brazil/FEB production is not a completed regression artifact: its report records a failed subtitle quality check, so regression coverage uses the automated graph, cache and recovery tests instead.

### Reusable video presentation templates

Video templates control visual composition independently of script structure, TTS voice/audio processing and production mode. Presets include Documentary, Clean Visual Commentary, CrazyDev Visual Commentary, Storytelling, Educational Explainer, News & Analysis and Short Form. Templates are persisted with immutable versions in `.studio/video-templates.sqlite`. A project stores the selected `templateId` and version in `.studio/<id>/phase2/project.json` and the render manifest.

```console
npm run studio -- video-template list
npm run studio -- video-template show crazydev-visual-commentary
npm run studio -- video-template export crazydev-visual-commentary --output .\crazydev-template.json
npm run studio -- video-template import --file .\my-template.json
npm run studio -- project apply-video-template --project audio-to-video-test --template crazydev-visual-commentary
npm run studio -- project render-preview --project audio-to-video-test --format youtube --progress
```

Applying a template retains original audio, transcript, storyboard and visual assets. It refreshes derived timeline, composition, review preview, quality, final and package artifacts. A template-specific preview filename preserves earlier review media. `DVS_DEFAULT_VIDEO_TEMPLATE` only affects new projects. Final rendering remains behind human approval.

### Provider configuration

| Role | Built-in default | Optional adapter |
| --- | --- | --- |
| Research | Reviewed catalog | SearXNG via `DVS_SEARXNG_URL`, Brave via `BRAVE_SEARCH_API_KEY` |
| Script planning | Local editorial planner | Ollama, OpenAI, or Gemini via the Gemini Developer API |
| Speech | Piper, then Kokoro when local voice files are available | Chatterbox Multilingual V3, Gemini TTS, eSpeak NG, Windows SAPI, ElevenLabs |
| Visuals | Original illustrations and verified local media | Local ComfyUI API, Pexels and Pixabay discovery |
| Captions | Alignment from measured speech | Faster Whisper transcription with word timestamps |

Ollama and OpenAI can choose and order editorial beats. Their output is checked against reviewed fact IDs before narration is assembled. Gemini can write and validate the complete script, create a storyboard and image prompts, and generate YouTube metadata and thumbnail text. Model output remains tied to reviewed fact IDs and never creates verified sources. Keep credentials in the process environment or a private local environment file loaded by the shell.

### Google AI infrastructure

The shared Google AI module and Gemini LLM provider use the official `@google/genai` SDK. Set `GOOGLE_AI_API_KEY` in the ignored local `.env` file and set `GOOGLE_AI_ENABLED=true`. Run `npm run studio -- providers check --project voyager-60` to validate the key and inspect available models. The check reports model IDs and supported API actions without returning credentials.

```dotenv
GOOGLE_AI_API_KEY=your_ai_studio_api_key
GOOGLE_AI_ENABLED=true
GOOGLE_AI_FREE_TIER_ONLY=true
GOOGLE_AI_MAX_RETRIES=2
GOOGLE_AI_REQUEST_TIMEOUT_MS=60000
GOOGLE_AI_MAX_CONCURRENCY=2
GOOGLE_AI_TEXT_MODEL=gemini-3.8-flash
GOOGLE_AI_JSON_MODEL=gemini-3.8-flash
GOOGLE_TTS_MODEL=gemini-3.8-flash-tts
```

The shared service initializes the API client, discovers model capabilities, executes cancellable requests, bounds concurrency, retries transient errors, validates responses and exposes token usage metadata. Request logs contain operation, model, latency, outcome and token counts without request content or API keys. An injectable credential source allows a future secure key store without coupling providers to the environment. The Gemini LLM adapter supports native structured output per model, validates and repairs one malformed JSON response for models without native schema support, and applies task-specific routing.

Configure the provider and task routes in a project's `providers` block. These are the current Gemini Developer API model IDs discovered for the dashboard labels: `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-4-hydrogen` and `gemma-4-31b-it`.

```json
{
  "providers": {
    "llm": "gemini",
    "googleTaskModels": {
      "topicAnalysis": "gemma-4-31b-it",
      "scriptGeneration": "gemini-3.8-flash",
      "scriptValidation": "gemini-3.6-flash",
      "storyboardGeneration": "gemini-3.8-flash",
      "imagePromptGeneration": "gemini-3.6-flash",
      "metadataGeneration": "gemma-4-31b-it"
    },
    "googleTaskThinking": {
      "scriptGeneration": "medium",
      "storyboardGeneration": "medium",
      "imagePromptGeneration": "low"
    },
    "llmFallbacks": [
      { "provider": "ollama", "model": "llama3.1:8b" }
    ],
    "maxOutputTokens": 8192,
    "contextLimitTokens": 100000,
    "taskBatchSize": 16
  }
}
```

All nine tasks can be routed independently: topic analysis, research synthesis, script generation and validation, storyboard, image prompts, translation, metadata and thumbnail text. Routine tasks default to Gemini 3.6 Flash or Gemma 4 31B; creative tasks default to Gemini 3.8 Flash. Gemini 4 Hydrogen is registered but conservatively blocked by the default free-tier policy because its API billing tier is not confirmed here. Selected models are checked against the account's live model inventory before a request. The application stores only response content and a SHA-256 content key in `.studio/<project>/phase2/llm-responses.json`; matching requests are reused across runs. Scene batches default to 16 and a scene regeneration re-requests only that scene. Task-specific thinking levels reduce unnecessary reasoning tokens and are validated against each model's capabilities. Configure `llmFallbacks` explicitly to enable fallback to another Gemini text model or Ollama. Paid models are blocked by default (`GOOGLE_AI_FREE_TIER_ONLY=true`); set it to false only when you intend to allow paid model requests. [Official model catalog](https://ai.google.dev/gemini-api/docs/models) · [Thinking configuration](https://ai.google.dev/gemini-api/docs/thinking) · [Structured outputs](https://ai.google.dev/gemini-api/docs/structured-output) · [API keys](https://ai.google.dev/gemini-api/docs/api-key) · [Pricing and tier availability](https://ai.google.dev/gemini-api/docs/pricing) · [Speech generation](https://ai.google.dev/gemini-api/docs/interactions/speech-generation)

Gemini TTS can be selected per project with `providers.tts: "gemini"`, while Piper and Kokoro remain available. Set `GOOGLE_AI_ENABLED=true`, `GOOGLE_AI_API_KEY` and the `GOOGLE_TTS_*` options in `.env`. The default is Brazilian Portuguese, voice Kore, the historical documentary preset and 120-second blocks. Gemini TTS uses the official `v1beta` Interactions API; model IDs are `gemini-3.8-flash-tts` and `gemini-3.8-flash-lite-tts`.

```console
npm run studio -- tts preview --language pt --voice Kore --preset historical-documentary
npm run studio -- tts preview --language en --voice Aoede --preset storytelling
npm run studio -- tts preview --language pt --voice Charon --output .studio/tts-preview/charon.wav
npm run studio -- stage run narration --project voyager-demo
npm run studio -- tts regenerate-block BLOCK_ID --project voyager-demo
```

Preview WAVs are local. Per-block cache keys include transcript and voice settings; selective regeneration increments only the chosen block's generation. Quota or availability errors pause the narration stage without changing the model or voice. Review the cost estimate and voice output before production. Use `GOOGLE_TTS_NARRATION_STRATEGY=scene`, `block` (default) or `full-script` to select segmentation; full-script requests are rejected when the registered model token limit would be exceeded. Piper remains the default when no provider is selected and its existing tests continue to cover the local workflow. See [speech generation](https://ai.google.dev/gemini-api/docs/speech-generation), [Flash TTS](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash-tts), [Flash-Lite TTS](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash-lite-tts), and [pricing](https://ai.google.dev/gemini-api/docs/pricing).

### Local Voice Studio (Phase 3.10.5, in progress)

Chatterbox is an optional local TTS provider that uses an isolated Python runtime and a persistent serial worker within the shared narration stage. It does not replace Piper/Kokoro or use Google quota. Select `chatterbox` per project, or generate a sample in Voice Studio. For a CLI sample: `npm run studio -- tts preview --tts-provider chatterbox --language pt --output D:\Codex\Chatterbox\Samples\previews\pt-br.wav`. Chatterbox includes the PerTh watermark; voice cloning requires a recorded owner/license/explicit-consent authorization. The official repository is archived and the published PyPI wheel does not include the V3 loader, so this phase pins an official source commit. Multilingual quality, long-form recovery and human voice comparison are still pending; see [Voice Studio guide](VOICE_STUDIO.md) and [phase status](PHASE_3_10_5_STATUS.md).

### Google AI quota manager

The local Google quota database is `.studio/google-quota.sqlite`. Requests are bucketed by `GOOGLE_AI_PROJECT_ID`, never by API key. `GOOGLE_AI_QUOTA_PROJECT_ID` remains a supported legacy alias. The editable starting limits in [.env.example](.env.example) and [google-quotas.example.json](google-quotas.example.json) were supplied for this project; they are estimates, not Google guarantees and not proof of free usage. Override them using `GOOGLE_AI_QUOTAS_FILE` or `GOOGLE_AI_QUOTAS_JSON`.

```console
npm run studio -- google quota status
npm run studio -- google config validate
npm run studio -- google config validate --project brasil-segunda-guerra --json
npm run studio -- google models list
npm run studio -- google usage report
npm run studio -- google queue status
npm run studio -- google queue resume
npm run studio -- google quota reconcile --model gemini-3.8-flash --requests 2 --tokens 1200
npm run studio -- google quota status --json
```

The quota status reports rolling request/token reservations, daily consumption, estimated remaining capacity and the next Pacific-time reset. Request attempts, retries, failures and returned usage metadata are persisted in SQLite. Atomic reservations cover parallel local jobs. A local limit or 429 pauses the affected pipeline stage; due project work is resumed by `google queue resume`. It never skips a provider limit. TTS continues to use the same project-configured model and voice for every block.

With `GOOGLE_AI_FREE_TIER_ONLY=true` (default), generation and model discovery require explicit local confirmation and model approval. First verify the selected Google Cloud project's billing status and model availability yourself in Google AI Studio / Google Cloud Console. Then set `GOOGLE_AI_ENABLED=true`, `GOOGLE_AI_PROJECT_ID` to that project ID, `GOOGLE_AI_FREE_TIER_CONFIRMED=true`, and `GOOGLE_AI_APPROVED_MODELS` to comma-separated **exact API IDs**. Confirmation is recorded as the user's assertion only; the application does not independently verify billing and never changes the confirmation automatically. The legacy `GOOGLE_AI_FREE_TIER_MODELS` allowlist variable remains supported. `google config validate` reports key presence only and never prints the key; it does not make a network request. It shows blocking issues and request estimates, whose TPM portion assumes 1,024 tokens per text request and 4,000 per TTS request.

The dashboard labels are not sent as model identifiers. The [official Gemini model registry](https://ai.google.dev/gemini-api/docs/models) lists `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-4-hydrogen`, `gemma-4-31b-it`, `gemini-3.8-flash-tts` and `gemini-3.8-flash-lite-tts`. The local registry currently keeps `gemini-4-hydrogen` blocked in FreeTierOnly mode pending review of its application-level tier classification, even if it is manually allowlisted. The initial quotas are user-provided local limits and do not prove that a request is free. The ledger cannot observe requests from other apps or other users of the same project. Reconcile external usage with `google quota reconcile`; if the report lacks timestamps, it conservatively applies those requests to the specified `--at` time (default: now), which affects rolling-minute and daily availability.

The Quotas panel also accepts an explicitly selected normalized Google Cloud Billing CSV and stores per-project invoice-month snapshots locally. Required columns are `project_id`, `invoice_month` (`YYYYMM`), `currency`, and signed integer `net_cost_micros`. Re-importing the same project/month/currency updates the snapshot rather than double-counting it; the CSV itself is not retained. The CLI form requires explicit confirmation:

```powershell
npm run studio -- google billing import --file ".\google-billing-monthly.csv" --billing-project "<GOOGLE_AI_PROJECT_ID>" --confirm --json
```

To produce the normalized CSV, query the Google standard Cloud Billing BigQuery export, including credits in net cost, and export query results with these four aliases. Replace the table name with your own export table:

```sql
SELECT project.id AS project_id, invoice.month AS invoice_month, currency,
  CAST(SUM(CAST(cost * 1000000 AS INT64)) +
    SUM(IFNULL((SELECT SUM(CAST(c.amount * 1000000 AS INT64)) FROM UNNEST(credits) AS c), 0)) AS INT64) AS net_cost_micros
FROM `billing-project.billing_dataset.gcp_billing_export_v1_ACCOUNT`
WHERE project.id = @project_id
GROUP BY project_id, invoice_month, currency;
```

The imported billing total is the Google project's total, not a Dark Video Studio-only charge allocation. Google notes that export data can lag usage and later include corrections; this import is a snapshot, not an independent invoice verification. The report separately shows hypothetical standard list-price estimates only for exact model and usage matches, dated by request and grouped across tariff changes. These estimates do not state that Free Tier usage was billed and never authorize paid requests. Models without a validated tariff remain unpriced. See [Google Cloud's standard billing export schema and limitations](https://docs.cloud.google.com/billing/docs/how-to/export-data-bigquery-tables/standard-usage) and [official Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing).

After validation reports no blockers, run `npm run studio -- google smoke test --project brasil-segunda-guerra`. This makes one minimal Gemini text request and one short TTS request, validates the returned WAV/audio level, records actual usage, then repeats both identical inputs from local cache and verifies the replay adds no request. The smoke test writes its short audio artifact under `.studio/<project>/phase2/smoke/`. It is never run automatically. Do not execute it until you have performed the billing check and explicitly set the authorization fields. No code path automatically enables Google billing or changes to a paid provider/model. This local ledger still cannot guarantee zero charges if Google billing is enabled. See [official Gemini rate-limit behavior](https://ai.google.dev/gemini-api/docs/rate-limits) and [pricing / free-tier details](https://ai.google.dev/gemini-api/docs/pricing).

### ComfyUI local image production

Select `providers.image: "comfyui"` and configure `providers.comfyui` with the endpoint and an installed checkpoint. Pexels remains available but stock defaults to the reviewed `local-catalog`, so no Pexels API key is needed for this path.

```json
{
  "providers": {
    "image": "comfyui",
    "stock": "local-catalog",
    "comfyui": {
      "endpoint": "http://127.0.0.1:8188",
      "checkpoint": "<checkpoint listed by ComfyUI>",
      "resolution": "preview",
      "steps": 24,
      "cfg": 6.5,
      "generationConcurrency": 1
    }
  }
}
```

Checkpoint inventory, required workflow node classes and configured inputs are validated before asset acquisition. Resolution presets include preview, landscape, portrait and square; custom width and height can be specified together. Set `workflowTemplate` to a project-local ComfyUI API JSON file to use custom graphs. The built-in [workflow template](src/production/phase2/default-comfyui-api.json) lists required `__DVS_*__` placeholders. Only installed nodes and compatible inputs can pass validation.

In the UI, **Settings → General → Provider defaults** discovers installed Ollama tags and ComfyUI models, and lets you set defaults for the Ollama model, TTS voice/model and ComfyUI checkpoint/workflow. The **New project** wizard also exposes ComfyUI checkpoint and workflow selectors when ComfyUI is chosen; workflows are filtered by the selected model architecture. The project saves the selected checkpoint and workflow ID/version in its provider configuration, and the normal preflight validates the workflow before generation. Ollama project creation uses the selected installed model instead of relying on `DVS_OLLAMA_MODEL`; if no model is selected, the UI returns an actionable configuration message.

Provide a `visualBible` object in project JSON for art direction, palette, lighting, camera, historical period, settings, recurring characters and consistency/negative-prompt rules. Storyboard prompts add varied shot compositions and the same bible. Generated historical scenes are labeled as AI reconstructions in-video and the archive distinction is recommended in video metadata. Image cache keys support selective scene replacement. GPU generation is sequential by default; queued/running/completed events and checkpoints support recovery.

The production stage writes `production-report.json` with stage timings, generated/reused visuals, Gemini request and usage totals when available, GPU generation time, rendering, errors, retries, manual gates, costs and quality. Preview, final rendering and local publication package approvals remain separate. The application does not upload to YouTube.

### Configure Ollama for a project

With the Ollama app running, the provider check queries the local server for installed models. Choose one of its exact model tags. The configuration command checks that tag before saving it for the project.

```console
npm run studio -- providers check --project voyager-demo
npm run studio -- providers use-ollama --project voyager-demo --model llama3.1:8b
npm run studio -- stage run storyboard --project voyager-demo --progress
```

Ollama listens on `http://127.0.0.1:11434` by default. Set `DVS_OLLAMA_URL` if you run it at another endpoint. `DVS_OLLAMA_REQUEST_TIMEOUT_MS` controls the maximum local inference time (default 300000 ms) for slower structured research and script tasks. Research claim proposals are bounded to 12 claims and source excerpts are clipped before local inference; they still require human review before they enter an approved catalog. The local model selects and orders reviewed facts using a constrained JSON plan. Cite review remains part of the catalog workflow.

### Configure SearXNG for a project

Start a SearXNG instance with `json` included in `search.formats`. The provider check runs a public test query and verifies that the instance returns usable JSON results. Use the instance base URL, including any proxy path prefix.

```console
npm run studio -- providers use-searxng --project voyager-demo --url http://127.0.0.1:8888
npm run studio -- providers check --project voyager-demo
npm run studio -- stage retry research --project voyager-demo --progress
```

Research checks the approved catalog index at `projects/catalog-index.json` before creating a search adapter. If a matching catalog has evidence, the external search provider is not called. If the catalog evidence is absent, the project `providers.search` provider is used; when it is `catalog`, `providers.researchSearchFallback` selects the fallback (`searxng` by default, or `disabled` / `brave`). The project URL is stored in `providers.searchUrl`; SearXNG otherwise uses `DVS_SEARXNG_URL` or `http://127.0.0.1:8888`. Search results remain candidate evidence. New topics create `out/<id>/phase2/research-catalog-draft.json` with exact source URLs and proposed, unverified claims. These claims do not satisfy research validation or reach a script until an explicit human review promotes selected facts into a catalog.

```powershell
npm run studio -- research catalog list
npm run studio -- research catalog match --topic "história da guerra no Vietnã" --project vietnahistory
npm run studio -- research draft show --project <project-id>
npm run studio -- research draft approve --project <project-id> --id <catalog-id> --fact-ids <fact-id-1,fact-id-2> --reviewer "Jones"
```

After approval, retry the project's research stage so it re-reads the newly indexed catalog. To keep a project offline, set `providers.researchSearchFallback` to `disabled`. [SearXNG search API](https://docs.searxng.org/dev/search_api.html)

The Windows instance installed for this studio uses the official SearXNG source at revision `41017942909eb759cf3f0ed820d7b8001582ef0a` with a Windows compatibility adjustment to Valkey error logging. To restart the installed workspace instance, run this in PowerShell from the repository root.

```powershell
$service = Join-Path (Get-Location) '.studio/searxng'
$env:PYTHONPATH = Join-Path $service 'source'
$env:SEARXNG_SETTINGS_PATH = Join-Path $service 'settings.yml'
& (Join-Path $service 'venv/Scripts/python.exe') -B -m waitress --listen=127.0.0.1:8888 searx.webapp:app
```

### Configure ComfyUI for a project

The Windows workspace uses ComfyUI v0.27.0 in `.studio/comfyui/source`, Python 3.12 in `.studio/comfyui/venv`, and PyTorch 2.10.0 with CUDA 12.8. The installed checkpoint is `v1-5-pruned-emaonly-fp16.safetensors` under `source/models/checkpoints`. [ComfyUI installation](https://github.com/Comfy-Org/ComfyUI/blob/v0.27.0/README.md) · [Checkpoint and CreativeML OpenRAIL-M terms](https://huggingface.co/Comfy-Org/stable-diffusion-1.5)

To restart this installed instance, run from the repository root in PowerShell.

```powershell
$service = Join-Path (Get-Location) '.studio/comfyui'
$python = Join-Path $service 'venv/Scripts/python.exe'
$source = Join-Path $service 'source'
Push-Location $source
try {
  & $python -B main.py --listen 127.0.0.1 --port 8188 --disable-all-custom-nodes --disable-auto-launch --disable-api-nodes
} finally {
  Pop-Location
}
```

The interface and local API share `http://127.0.0.1:8188`. Run the following in a second terminal to select a checkpoint and generate scene images.

```console
npm run studio -- providers check --project voyager-60
npm run studio -- providers use-comfyui --project voyager-60 --checkpoint v1-5-pruned-emaonly-fp16.safetensors
npm run studio -- stage run assets --project voyager-60 --format youtube --progress
```

Use `--url` for a different HTTP(S) ComfyUI origin. The project saves the endpoint and checkpoint under `providers.comfyui`. Image dimensions follow the project resolution preset and YouTube/Shorts format. Each saved PNG records its local ComfyUI/checkpoint provenance. Identical requests reuse cached assets; retry only the affected production stage after ComfyUI recovers. A per-endpoint limiter honors `generationConcurrency` (default `1`) across simultaneous project jobs. [ComfyUI API routes](https://docs.comfy.org/development/comfyui-server/comms_routes)

The Brazilian WWII E2E brief and its source catalog are in [projects/brazil-wwii.json](projects/brazil-wwii.json) and [projects/brazil-wwii-catalog.json](projects/brazil-wwii-catalog.json). Create and resume it with:

```console
npm run studio -- project create --config projects/brazil-wwii.json
npm run studio -- stage run research-validation --project brasil-segunda-guerra --format youtube
npm run studio -- pipeline resume --project brasil-segunda-guerra
```

Research outputs no longer pause for a duration-based fact threshold. Gemini requests still require explicit local free-tier confirmation and model approval while `GOOGLE_AI_FREE_TIER_ONLY=true`; no paid fallback is enabled. Review `out/brasil-segunda-guerra/phase2/youtube/production-report.json` and the SQLite journal before resuming.

Research validation does not require a fact quota based on duration. `researchReviewPolicy` supports `strict`, `balanced` (default) and `manual`; `researchAssessment.preferredFactCount` is an advisory quality indicator. Project catalogs may declare `coverageAreas`, `supportingContext` and conflict decisions. Every conflict retains its source-backed values, severity, nature, resolution strategy and rationale. In balanced mode, unresolved noncritical values are excluded from narration with a warning; critical conflicts pause for human review. The script and metadata artifacts retain approved claims, exclusions and research notes. A draft substantially shorter than its target recommends more sources or a shorter cut.

For Brazil/FEB, the existing catalog marks the 982-versus-976 count as a minor numerical discrepancy with different counting terms. Both exact totals are excluded from narration and replaced by the supported phrase “perto de mil pessoas”; the original values, sources and rationale remain in the research record. No mean is used to resolve them.

### Local neural narration

Install `piper-tts==1.9.0` and/or `kokoro-onnx==0.6.1` in a Python 3.12 environment. The project looks in `.studio/tts-runtime/venv` by default. Set `DVS_TTS_PYTHON` to use a different Python executable. Place the models in `.studio/tts-runtime/models` or set `DVS_TTS_MODELS` to an equivalent directory.

- Piper in Brazilian Portuguese uses `pt_BR-cadu-medium.onnx` and `pt_BR-cadu-medium.onnx.json`. [Piper voice files and model card](https://huggingface.co/rhasspy/piper-voices/tree/main/pt/pt_BR/cadu/medium)
- Kokoro uses `kokoro-v1.0.int8.onnx` and `voices-v1.0.bin` from the same release. The default Brazilian Portuguese voice is `pf_dora`. [ONNX model release](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.1) · [Kokoro voice catalog](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md)
- Set `providers.tts` to `piper` or `kokoro` and optionally set `providers.voice`. New projects try Piper and then Kokoro if the matching local voice is ready, with eSpeak NG as the portable fallback. An existing project's choice stays in its configuration.
- Neural narration keeps complete sentences intact. The render pipeline measures each generated segment and uses those timings for the mix, scene layout and subtitles.

### Configure Faster Whisper

The studio includes an optional local Faster Whisper bridge for Brazilian Portuguese, English and Spanish word timestamps. This requires Python 3.12, the isolated runtime and a downloaded model. The default `base` model runs on the CPU with integer quantization. The first transcription downloads its model to `.studio/whisper-runtime/models`.

```console
uv venv --python 3.12 --no-python-downloads .studio/whisper-runtime/venv
uv pip install --python .studio/whisper-runtime/venv/Scripts/python.exe faster-whisper==1.2.1 "av<19"
```

Add these settings to a local `.env` file. The file is ignored by Git, and `npm run studio` loads it automatically.

```dotenv
DVS_FASTER_WHISPER_BRIDGE=.studio/whisper-runtime/venv/Scripts/python.exe src/production/phase2/faster-whisper-bridge.py
DVS_WHISPER_MODEL=base
DVS_WHISPER_DEVICE=cpu
DVS_WHISPER_COMPUTE_TYPE=int8
```

From PowerShell, use the following command to add the same settings to the ignored local file.

```powershell
@'
DVS_FASTER_WHISPER_BRIDGE=.studio/whisper-runtime/venv/Scripts/python.exe src/production/phase2/faster-whisper-bridge.py
DVS_WHISPER_MODEL=base
DVS_WHISPER_DEVICE=cpu
DVS_WHISPER_COMPUTE_TYPE=int8
'@ | Set-Content -LiteralPath .env -Encoding utf8
npm run studio -- providers check --project voyager-60
npm run studio -- stage retry subtitles --project voyager-60 --format youtube
```

`check` confirms the local package and model are installed. Choose `providers.transcription: "faster-whisper"` in a project's configuration to align subtitles to the spoken words. The pipeline checks those words against the approved narration and reports differences for review. This provider creates candidate subtitle timings. Human review still applies to captions and the script.

### External bridge protocol

ElevenLabs, Pexels, Pixabay and Faster Whisper use executable bridge adapters. Piper, Kokoro and ComfyUI can also use a custom bridge through their corresponding `DVS_*_BRIDGE` variable. The bridge receives an action as its first argument and one JSON request on stdin. Return one JSON response on stdout. The `check` action must exit successfully when the bridge is installed and configured.

- `synthesize` receives `text`, `voice`, `language`, `rate` and an `output` WAV path.
- `generate` receives `prompt`, `width`, `height` and an `output` PNG path.
- `discover` receives `keywords` and `kind`. Return an array of HTTPS candidates with `title`, `url`, `excerpt` and ISO `accessedOn`. The workflow stores candidates for license review before import.
- `transcribe` receives `file` and `language`. Return `text` and optional `words` with `text`, `startMs` and `endMs` relative to the segment.
- Generation bridges can return `currency`, `micros`, `estimatedMicros` and `actualKnown`. The external providers may also require `ELEVENLABS_API_KEY`, `PEXELS_API_KEY` or `PIXABAY_API_KEY`.

### Script templates

Templates live in `.studio/script-templates.sqlite`. The editable presets include Historical Documentary, Mystery Documentary, Technology Explained, CrazyDev Opinion, Personal Experience, Tutorial, Top 10, News Analysis, Storytelling, YouTube Shorts and Custom. Each project can select and pin a saved template version; updates affect future scripts only.

```console
npm run studio -- template list
npm run studio -- template show historical-documentary
npm run studio -- template create --name "My structure"
npm run studio -- template duplicate historical-documentary --name "My history format"
npm run studio -- template export my-history-format --output my-history-format.json
npm run studio -- template validate --file my-history-format.json
npm run studio -- template import --file my-history-format.json
npm run studio -- project create --config projects/my-project.json --template my-history-format
npm run studio -- production plan --project my-project --outputs script --dry-run
npm run studio -- production run --project my-project --outputs script
```

To edit a template, export its JSON, change the sections, hook/CTA policy, research requirements or formatting, validate it, and apply it as a new version:

```console
npm run studio -- template export my-history-format --output my-history-format.json
# edit my-history-format.json
npm run studio -- template validate --file my-history-format.json
npm run studio -- template update my-history-format --file my-history-format.json
```

`template update` preserves prior versions. `template export --template-version N` retrieves an older snapshot. `template delete` removes a template from the active list while preserving history. For production, pass `--template ID [--template-version N]` to `project create`, `production plan|run|resume`, `stage run|retry`; a generated script stores the exact template snapshot in `script.json`. Use `--revise-script` to explicitly ask a selected template to revise a supplied script. A script-only target writes `script.md`, clean spoken text in `script.txt`, and structured `script.json` without invoking TTS, visuals or Remotion. Templates marked `researchRequirements.mode: "none"` skip research; `optional` reuses available research, and `required` adds the reviewed research stage.

Hooks support opening, curiosity gap, question, contradiction, revelation, anticipation, narrative tension, reflection, closing and next-video teaser types. Fixed intermediate count is placed at narrative progression points, not fixed time marks. Tracked questions must resolve in a later section. CTAs default to off; creator stories and biography are only used when included in supplied creator information.

### Standalone content generators

Use the flexible production targets to create only the artifacts you need. `production plan` is a dry run; `production run` executes the selected targets and reuses existing project artifacts and provider caches.

```console
# Topic to script only
npm run studio -- production run --project feb-script --topic "A FEB na Itália" --outputs script --template historical-documentary --language pt --duration 480

# Text directly to narration (without storyboard, images, or video)
npm run studio -- production run --project feb-voice --topic "A FEB na Itália" --outputs narration-audio --text "Texto da narração..." --tts-provider piper --voice pt_BR-cadu-medium --language pt

# Script to narration, plus optional subtitles
npm run studio -- production run --project feb-voice --outputs narration-audio,subtitles --script roteiro.txt --tts-provider gemini --tts-model gemini-3.8-flash-tts --preset historical-documentary

# Storyboard only, or storyboard with its visual assets as a separate target
npm run studio -- production run --project feb-board --outputs storyboard --script roteiro.txt
npm run studio -- production run --project feb-board --outputs visual-assets --storyboard storyboard.json

# Thumbnail only using ComfyUI artwork and deterministic text overlay
npm run studio -- production run --project feb-thumb --topic "A FEB na Itália" --outputs thumbnail --thumbnail-text "O front italiano" --thumbnail-preset editorial-split --thumbnail-variations 3

# Metadata only; chapters are emitted only when measured timeline data exists
npm run studio -- production run --project feb-meta --topic "A FEB na Itália" --outputs youtube-metadata
```

The project image provider must be set to ComfyUI for generated thumbnail backgrounds. Thumbnail settings are under `thumbnail` in project JSON: `visualStyle`, `compositionPreset` (`editorial-split`, `centered-title`, `bold-bottom`, `minimalist`), `instructions`, `variations` (1–4), `width`, `height`, and optional `referenceImages`. The default is 1280×720; output dimensions must remain 16:9 or 9:16. Reference images use the same SHA-256 and commercial/derivative-use grant validation as other local imported media. Remotion places the readable text layer; ComfyUI prompts disallow text and watermarks. Each run exports `thumbnails.json` with prompt, settings, cached image metadata and rights. No Atlas service is called.

For narration, `--text` stores a content-addressed source copy in the project; `--script` imports a file without modifying it. Select the project TTS provider or override with `--tts-provider`, `--tts-model`, `--voice`, `--preset`, and `--voice-direction`. Gemini continues to use its model allowlist and quota manager. The narration stage derives its audio segments from script sections and never requires image generation. Add `subtitles` to the outputs when you also want synchronized captions.

Metadata uses the selected LLM and reviewed sources where available. Set `youtubeMetadata.descriptionBlocks` in project JSON to reuse approved channel or legal text. The JSON contains thumbnail text suggestions and disclosure recommendations. Chapters are omitted until an actual measured timeline is available; estimated script section lengths are never presented as timestamps.

### Batch production manager

Create a batch from a plain text file (one topic per line), a headered CSV, or a JSON document containing `items` and optional batch `defaults`. Defaults and item values are resolved and saved at creation, including script-template version; later edits to project/environment settings do not alter queued jobs. The queue is stored in `.studio/batches.sqlite` and each item still runs through the normal resumable project pipeline.

```powershell
npm run studio -- batch create --file .\ideas.txt --defaults .\batch-defaults.json
npm run studio -- batch import --file .\items.csv --json
npm run studio -- batch plan --batch batch-a1b2c3d4 --json
npm run studio -- batch run --batch batch-a1b2c3d4
npm run studio -- batch status --batch batch-a1b2c3d4 --json
npm run studio -- batch pause --batch batch-a1b2c3d4
npm run studio -- batch resume --batch batch-a1b2c3d4
npm run studio -- batch retry-failed --batch batch-a1b2c3d4 --job job-123
npm run studio -- batch approve --batch batch-a1b2c3d4 --job job-123 --reviewer Jones
npm run studio -- batch report --batch batch-a1b2c3d4 --json
```

Example defaults:

```json
{
  "language": "pt",
  "duration": 600,
  "outputs": ["production-package"],
  "llmProvider": "gemini",
  "ttsProvider": "piper",
  "voice": "pt_BR-cadu-medium",
  "visualProvider": "comfyui",
  "resolution": "youtube",
  "fps": 30,
  "policy": "resource-aware",
  "maxConcurrentProjects": 2,
  "maxApiRequests": 40,
  "maxDailyJobs": 4,
  "maxBatchBudgetMicros": 0,
  "quotaSafetyReserve": 0.2,
  "approvalStages": ["script", "voice", "storyboard", "preview"]
}
```

JSON items can override defaults with `topic`, `projectId` (for an existing project), `scriptPath`, `audioPath`, `template`/`templateVersion`, `language`, `duration`, `outputs`, `instructions`, provider/model/voice overrides, `visualStyle`, `resolution`, `fps`, `priority`, `approvalPolicy` and `approvalStages`. CSV uses the corresponding scalar columns; `outputs` may be a comma-separated list. TXT lines are topics. Duplicate items with the same content/config/output signature are reported and omitted.

Sequential scheduling is the default. Resource-aware/priority scheduling honors `maxConcurrentProjects`, with cross-process SQLite leases preventing concurrent ComfyUI generation on the same endpoint and serializing FFmpeg/Remotion intensive work. Google RPM/TPM/RPD and FREE_ONLY continue to be enforced by the shared quota manager. `maxApiRequests` blocks a run when pending dry-run estimates plus recorded Google usage would exceed the cap; estimates are conservative but not a replacement for Google quotas. `maxBatchBudgetMicros` stops new jobs once recorded project charges reach the configured ceiling. Daily targets pause the queue and require `batch resume` on the next allowed window.

Quota/provider/configuration waits and process interruptions preserve completed output checkpoints. Use `batch resume --batch <id>` after the condition is cleared; use `batch retry-failed --job <job-id>` for selective retries, or `batch cancel --job <job-id>` to stop one worker. `batch approve` releases a batch-level output review pause; it does not satisfy the separate project render or publication approval gates. `batch report` aggregates completed project production reports and queue timing. CPU and memory telemetry are not available yet, and no provider calls run during `batch plan` or the automated batch tests.

### Batch audio-to-video

Import a directory (optionally recursive) or explicit files, or plan first without provider calls. Supported source formats are WAV, MP3, M4A, AAC, FLAC and OGG. The application probes duration/codec, detects content duplicates, and optionally associates a same-basename `.txt`, `.md` or structured `.json` script. Per-item manifest configuration is preserved in the queued job. Original audio is copied into project-managed storage and never overwritten. Imported audio drives the timeline and no TTS stage is requested.

```powershell
# Dry-run a folder; add --recursive to include subdirectories
npm run studio -- batch plan-audio --directory .\recordings --json

# Import all supported audio files in a folder
npm run studio -- batch import-audio --directory .\recordings

# Import explicit files
npm run studio -- batch import-audio --audio-file .\a.wav --audio-file .\b.mp3

# Use a CSV/JSON batch manifest, with relative audio/script paths resolved from the manifest folder
npm run studio -- batch plan-audio --file .\audio-jobs.json --json
npm run studio -- batch import-audio --file .\audio-jobs.csv
```

The optional `--defaults` JSON uses the normal batch defaults (outputs, language, visual provider, resolution, approvals and resource limits). Manifest items can include `audio`, optional `script` and `topic`, existing `projectId`, per-item `outputs`, `language`, `duration` and config/provider overrides. Without explicit outputs the normal default batch target is used. Invalid sources, duplicate hashes, and ambiguous sidecars are isolated in the preflight report. The resulting batch uses `batch run|status|pause|resume|report`; each audio project resumes through the existing production stage journal and shared resource scheduler. Preflight does not call Gemini, Faster Whisper, ComfyUI or TTS.

### Application services for CLI and future UI

The local application service facade is exported from `src/production/phase2/application.ts`. It exposes project operations, dry-run planning and target execution, independent content generators, versioned templates, audio import/narration, persistent batches, provider metadata, quota status, rendering, artifacts and approvals. All production methods call the existing graph and provider implementations.

`ApplicationResponse<T>` standardizes status, validation errors, warnings, blockers, actions, required inputs, outputs and resource estimates. `providers.configuration()` provides current provider/model/voice/template/style/input/output metadata and field defaults/rules; API credentials are represented only as a presence boolean. Use `subscribe(listener)` for structured progress events. `production.control(projectId, "pause" | "resume" | "cancel", runId)` updates the SQLite execution journal.

```powershell
npm run studio -- production plan --topic "A história do rádio" --outputs script,thumbnail --dry-run
npm run studio -- pipeline pause --project my-documentary --run <run-id>
npm run studio -- pipeline resume --project my-documentary --run <run-id>
npm run studio -- pipeline cancel --project my-documentary --run <run-id>
```

The services support idea, supplied-script, supplied-audio, script+audio, existing-storyboard, existing-project and existing-visual-asset inputs with independent output targets. Dry-run planning identifies dependencies and estimated resource use without reserving or consuming API quota. User input is copied into project-managed content-addressed storage; imported originals are preserved.

Phase 2.5.6 validation status: service planning/contracts and local user-script execution are covered by automated tests; batch, remote provider and rendering paths use mocked providers/artifacts in tests. Local speech/FFmpeg fixtures are used by the existing audio tests. No live Gemini/ComfyUI request, YouTube upload or new complete documentary MP4 is asserted by these checks. The Brazil/FEB documentary remains governed by its separate production report and approval gates.

### Import local visuals (Phase 2.6.4)

Plan and create a local-only audio-to-video job from an MP3 plus an image folder:

```powershell
npm run studio -- production plan --project game-dev-commentary --audio ".\narration.mp3" --image-dir ".\images" --asset-policy ImportedAssetsOnly --asset-ordering Hybrid --outputs preview-video
npm run studio -- production run --project game-dev-commentary --audio ".\narration.mp3" --image-dir ".\images" --asset-policy ImportedAssetsOnly --asset-ordering Hybrid --outputs preview-video
```

This path transcribes the recording locally, builds semantic scene timings, uses the supplied media, skips TTS and does not initialize ComfyUI, stock footage, Gemini or other image generation providers. A numbered `images` directory is ordered naturally (`1.png`, `2.png`, `10.png`); the default Hybrid strategy preserves that order while distributing images across narration scenes. The original recording and images remain untouched.

For an explicitly authored JSON/CSV mapping, replace the directory argument with `--visual-manifest .\visuals.json`. Run `visual-assets validate --image-dir .\images` for a no-quota preflight or `visual-assets import --project game-dev-commentary --image-dir .\images` to attach visuals to an existing project. `visual-assets export-timeline --project game-dev-commentary` exports the resolved scene map after the asset stage.

For independent project folders containing `narration.mp3`, optional same-name `narration.txt`, and `images/`, use:

```powershell
npm run studio -- batch plan-projects --directory ".\Batch01" --defaults .\batch-defaults.json
npm run studio -- batch import-projects --directory ".\Batch01" --defaults .\batch-defaults.json
```

Only preview output is run in the example above; final rendering still requires the existing human approval step. `HybridAssets` fills only explicitly authorized gaps (`--generate-visual-gaps`), and `GeneratedAssetsOnly` keeps the existing automated generation path. Local metadata analysis is available with `visual-assets analyze`; it uses only supplied names/descriptions/tags and does not upload or claim to recognize image pixels.

Phase 2.6.4 automated coverage uses local FFmpeg/FFprobe fixtures and application services; no live provider or quota is used.

### Local application shell (Phase 3.1)

Start the API and Vite development server in two PowerShell terminals from the repository root:

```powershell
npm run ui:api
npm run ui:dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). The shell provides a dashboard, project list and details, production queue, provider status, progress events, project creation, and persistent pause/resume/cancel controls through the existing application services. The API listens on loopback and filters local Host/Origin values. Credential values remain in the server environment and never enter browser responses. The existing `npm run studio` CLI remains available for full planning and production operations.

To generate the static UI bundle, run `npm run ui:build`; output is written to `dist/ui`. Validation for this milestone passed: `npm run lint`, all 146 automated tests, the Vite production build, API credential/origin security tests, and live local health/provider/project checks. Tests use mocked providers; these checks made no live Google, ComfyUI, Pexels, or TTS requests and did not render a documentary.
# Phase 3.2 UI operations

- Start local API: `npm run ui:api`
- Start UI dev server in another PowerShell window: `npm run ui:dev`
- Create production: choose **Nova produção**, select a mode and outputs, inspect preflight, then submit to the existing queue or save a draft.
- Browse media: use the local picker; additional directories can be configured with `DVS_UI_ALLOWED_ROOTS` (Windows values separated by `;`).
- Import audio project directories: open **Fila de produção → Importar lote**, provide a root path within an authorized directory, validate preflight, then import. Each immediate project subfolder should contain one unambiguous narration file; optional images are read from `images/` and are kept under ImportedAssetsOnly. Use the queue controls to run, pause or resume the persistent batch.
- API batch endpoints: `POST /api/batches/audio/preflight` and `/api/batches/audio/import`, each accepts `{ "baseDirectory": "E:\\...", "outputs": ["preview-video"] }` from a trusted local origin. They do not call providers during preflight.
- Automated UI API checks use isolated temporary workspaces and local fixtures. No live Google, TTS, ComfyUI or YouTube request is made by those tests.
- Audio imports are FFprobe-inspected and can be listened to through a loopback-only, authorized-root HTML5 player. Script/prompt previews are size-bounded and read-only; imported originals are not modified.

## Phase 3.3 project workspace

Open a project from the project list to view its Overview, Pipeline, Artifacts, Review, Configuration, Logs and Reports tabs. The queue offers search, state filters and retry for failed jobs. Artifact previews use local project storage and media streaming supports range requests. Only persisted stage progress and processing time are shown. See [PHASE_3_3_STATUS.md](PHASE_3_3_STATUS.md) for supported behavior and remaining work.
# Acceptance and validation records

Phase 3.5.2 records prior owner-confirmed reviews separately from implementation and automated evidence. See `PHASE_3_5_2_STATUS.md`, `PHASE_3_5_2_TASK_MATRIX.md`, `HUMAN_ACCEPTANCE_RECORD.md` and `UI_VALIDATION_REPORT.md`. Pexels video acquisition is optional; tests use mocked HTTP and do not require or expose a Pexels key.

### Phase 3.10.1 — Advanced local image generation

Z-Image Turbo INT8 and FLUX.2 Klein 4B are installed as local ComfyUI models with registered v2 API workflows. The 12-prompt paired benchmark (24 outputs), five selective repair candidates, Real-ESRGAN test, performance reports and human-review galleries live under `out/benchmarks/comfyui-advanced-image-generation`. Existing projects remain pinned. See [Phase 3.10.1 status](PHASE_3_10_1_STATUS.md) and [ComfyUI model/workflow guide](COMFYUI_MODEL_AND_WORKFLOW_GUIDE.md). This phase remains open for human review and app-level upscale/refinement integration.
