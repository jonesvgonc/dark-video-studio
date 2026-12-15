# Dark Video Studio — Phase 3.10.5: Voice Studio & Local Voice Cloning

## 1. Objective

Implement a complete Voice Studio within Dark Video Studio, allowing users to create, manage, test and reuse personalized voice profiles for automated video narration.

The initial implementation must integrate Chatterbox Multilingual as a local voice cloning and text-to-speech provider, while preserving all existing TTS providers.

Users must be able to record their own voice, import existing voice samples, create reusable voice profiles and generate narration using those profiles without requiring individual model training.

The system must support local execution without external API expenditure.

The Voice Studio must become a reusable component of the existing Dark Video Studio production ecosystem, not an independent application.

## 2. Existing architecture inspection

Before implementation, inspect the current repository, architecture documentation, roadmap and task matrices.

Pay particular attention to:

- Existing TTS provider abstraction.
- Piper integration.
- Google TTS integration.
- Audio Studio.
- Voice presets.
- Narration generation.
- Narration Post Processor.
- Audio artifact registry.
- Audio processing presets.
- Faster Whisper integration.
- Script Studio.
- Production profiles.
- Video templates.
- Presenter Studio.
- Batch Production Manager.
- Resource scheduler.
- Provider Manager.
- Application services.
- Production queue.
- SSE progress events.
- Localization infrastructure.
- Artifact versioning.
- Selective invalidation.

Reuse existing services and components wherever possible.

Do not duplicate the existing narration pipeline.

Preserve all existing production modes, providers, projects, source assets, generated artifacts and quota ledgers.

Do not interrupt healthy production jobs.

Do not begin Phase 3.11.

## 3. Chatterbox compatibility and licensing investigation

Before installing the provider, inspect the official Chatterbox repository:

https://github.com/resemble-ai/chatterbox

Verify the current official documentation, supported models, installation requirements and inference APIs.

Confirm:

- Supported Python versions.
- PyTorch requirements.
- CUDA compatibility.
- Supported operating systems.
- Windows compatibility.
- Supported languages.
- Reference audio requirements.
- Model download requirements.
- Available inference parameters.
- Expected GPU memory usage.
- CPU execution support.
- Code license.
- Model weight license.
- Commercial usage permissions.
- Redistribution restrictions.
- Generated audio watermarking behavior.

Do not assume that every model variant supports multilingual voice cloning.

Do not assume that all available inference parameters are supported by every model.

Use the actual installed model capabilities as the source of truth.

Document licensing and commercial usage considerations.

Do not remove or circumvent model-provided watermarking or provenance mechanisms.

Do not install unofficial or unverified model distributions.

## 4. Hardware and environment validation

The current target development environment includes:

- Windows.
- NVIDIA RTX 4060.
- 8 GB of GPU VRAM.
- Existing local ComfyUI installation.
- Existing local Ollama installation.
- Existing Piper installation.
- Existing Faster Whisper installation.
- Existing FFmpeg and FFprobe installations.

Inspect the actual hardware and installed runtime versions.

Create an isolated Python environment for Chatterbox.

Do not modify the Python environments used by ComfyUI, Faster Whisper or other existing providers.

Use application-owned runtime directories under D:\Codex where appropriate.

Suggested structure:

```text
D:\Codex\
    Chatterbox\
        Runtime\
        Models\
        Cache\
        Temp\
        Logs\
```

Use the existing application runtime configuration system where available.

Do not change global Python, CUDA, PATH or TEMP settings unnecessarily.

Do not reinstall GPU drivers.

Do not perform aggressive GPU stress tests.

Download only the official model weights required for the initial implementation.

Record model versions, source URLs, hashes where available and installation requirements.

## 5. Initial technical proof of concept

Before building the complete Voice Studio interface, validate actual local inference.

Use the official Chatterbox Multilingual model.

Execute a small benchmark covering:

- Brazilian Portuguese.
- English.
- Spanish.
- French.

Use authorized reference audio, an official demonstration voice or a suitable licensed test fixture.

Do not clone an identifiable third-party voice without authorization.

If no project-owner voice sample is available, complete technical validation with an authorized test fixture and leave personal voice similarity validation pending.

Do not block the entire implementation waiting for a personal recording.

Measure:

- Model loading time.
- Audio generation time.
- Generated audio duration.
- Peak GPU VRAM.
- Peak system RAM.
- CPU utilization.
- Real-time factor.
- Audio sample rate.
- Generation failures.
- GPU memory release behavior.

Calculate real-time factor as:

Generation time divided by generated audio duration.

Do not claim that the provider is production-ready on the target hardware until actual inference succeeds.

If GPU execution is unavailable or unstable, investigate supported CPU execution and memory optimization options.

Do not silently switch to another voice or provider.

If Chatterbox cannot operate reliably, report the blocker and preserve the existing TTS functionality.

## 6. New local TTS provider

Implement a new provider adapter:

ChatterboxLocalTTS

Integrate it into the existing TTS provider architecture.

Support provider capabilities such as:

- Text-to-speech.
- Reference-based voice cloning.
- Multilingual generation.
- Voice profile selection.
- Model selection.
- Supported inference parameters.
- Audio generation cancellation where technically supported.
- Progress reporting.
- Resource requirements.
- Provider health checks.
- Model availability.
- Local execution.

Do not require external API credentials.

Do not consume external API quotas.

Preserve Piper, Google TTS and all other existing providers.

Do not change the global default TTS provider automatically.

Allow users to select Chatterbox explicitly.

## 7. Local inference service

Implement a reusable local inference service for Chatterbox.

Prefer a persistent local worker process or another suitable existing provider execution pattern.

Avoid starting a new Python process and loading the entire model for every narration segment.

Support:

- Worker initialization.
- Model loading.
- Health checks.
- Request validation.
- Generation requests.
- Structured progress events.
- Error reporting.
- Cancellation where supported.
- Model unloading.
- Idle timeout.
- Worker shutdown.
- Crash recovery.

Use secure local inter-process communication.

Do not expose an unrestricted public inference endpoint.

Ensure that failed inference requests cannot leave the GPU permanently reserved.

Integrate worker lifecycle management with the existing resource scheduler.

## 8. Voice Studio workspace

Create a new Voice Studio section within the existing application.

The Voice Studio must provide:

- Voice library.
- Voice profile creation.
- Microphone recording.
- Audio sample import.
- Reference audio management.
- Voice sample validation.
- Audio playback.
- Waveform visualization.
- Voice generation testing.
- Voice configuration.
- Language selection.
- Voice profile editing.
- Voice profile duplication.
- Voice profile versioning.
- Voice comparison.
- Generation history.
- Provider and model information.

Follow the existing Dark Video Studio design system.

Reuse existing Audio Studio components wherever appropriate.

Do not create a separate application shell.

## 9. Voice profile data model

Create a persistent, versioned VoiceProfile entity.

Suggested fields:

- Voice profile identifier.
- Display name.
- Description.
- Voice owner information.
- Voice source type.
- Provider identifier.
- Model identifier.
- Model version.
- Primary reference audio identifier.
- Additional reference audio identifiers.
- Default generation language.
- Supported generation languages.
- Default inference configuration.
- Voice interpretation category.
- Default audio processing preset.
- Consent information.
- Creation timestamp.
- Modification timestamp.
- Version number.
- Approval state.
- Lock state.
- Optional tags.
- Optional preview audio artifact.

Adapt the final schema to the existing architecture.

Voice profiles must remain independent from individual video projects.

Allow a single voice profile to be reused by multiple projects and production profiles.

Pin the resolved voice profile version when a production starts.

Changing a voice profile must not silently change the voice of an existing production.

## 10. Voice library

Implement a reusable Voice Library.

Users must be able to:

- Create a voice profile.
- Rename a voice profile.
- Edit its description.
- Duplicate a voice profile.
- Create a new version.
- Archive a voice profile.
- Delete an unused voice profile.
- Search voice profiles.
- Filter by language.
- Filter by provider.
- Filter by interpretation style.
- Preview saved voices.
- Mark favorites.
- Select a default voice where explicitly requested.

Prevent destructive deletion of reference audio required by existing productions.

Use the existing artifact dependency graph to identify references.

Deleting a voice profile must not delete previously generated narration or completed videos.

## 11. Microphone recording

Allow users to record reference audio directly from the Voice Studio interface.

Use supported browser microphone APIs within the existing local application environment.

Provide:

- Microphone device selection.
- Permission handling.
- Input level meter.
- Recording start.
- Recording pause where supported.
- Recording stop.
- Recording duration.
- Recording playback.
- Re-recording.
- Save recording.
- Discard recording.

Provide clear feedback when:

- Microphone access is denied.
- No microphone is available.
- Input volume is too low.
- Input volume is clipping.
- Recording fails.
- The selected microphone becomes unavailable.

Convert recorded audio into a provider-compatible format using existing local media services.

Preserve the original recording.

Do not upload microphone recordings to external services.

## 12. Reference audio import

Support importing existing voice recordings.

Supported input formats should include:

- WAV.
- MP3.
- FLAC.
- M4A.
- AAC.
- OGG.
- WebM audio.

Use FFprobe to validate actual audio contents.

Also support extracting an authorized voice sample from an existing local video file.

For video-based reference import, allow the user to select a specific audio interval.

Preserve original media.

Create separate reference audio derivatives.

Collect:

- Source path.
- File hash.
- Audio duration.
- Sample rate.
- Channel layout.
- Codec.
- File size.
- Source artifact identifier.
- Import timestamp.
- Selected source interval.

Do not automatically use all audio from a video containing music, background noise or multiple speakers.

## 13. Reference audio editing

Provide basic non-destructive editing tools for reference audio.

Support:

- Start trim.
- End trim.
- Interval selection.
- Waveform preview.
- Playback of selected interval.
- Optional silence trimming.
- Optional loudness normalization.
- Optional noise reduction.
- Reset to original.

Use existing audio processing infrastructure.

Preserve the original reference recording.

Do not apply aggressive noise reduction automatically.

Do not change the natural characteristics of the reference voice unnecessarily.

Allow users to compare the original and processed reference samples.

Record the processing configuration and artifact provenance.

## 14. Reference audio quality validation

Implement a local reference audio quality analysis service.

Inspect:

- Audio duration.
- Speech duration.
- Silence ratio.
- Clipping.
- Peak amplitude.
- Average loudness.
- Estimated background noise.
- Signal-to-noise ratio where reliably measurable.
- Audio sample rate.
- Channel configuration.
- Invalid or corrupted audio.
- Potential multiple-speaker content where supported.
- Potential background music where supported.

Distinguish objective measurements from heuristic warnings.

Provide actionable recommendations.

Examples:

- Reference recording contains excessive silence.
- Reference recording appears too quiet.
- Audio clipping detected.
- Background noise may affect voice similarity.
- Select a shorter and cleaner speech interval.
- Multiple speakers may be present.

Use model-specific reference duration requirements.

Do not hardcode a universal minimum or maximum sample duration across all providers.

Allow users to import longer recordings and select a suitable reference interval.

## 15. Multiple reference recordings

Allow a VoiceProfile to contain multiple reference recordings.

Example:

Jones — Natural

- Natural conversation reference.
- Calm explanation reference.
- Informal presentation reference.

Jones — Documentary

- Historical documentary reference.
- Serious narration reference.

Jones — Energetic

- YouTube introduction reference.
- High-energy presentation reference.

The provider adapter must expose whether the installed model supports:

- A single reference recording.
- Multiple simultaneous reference recordings.
- Precomputed voice conditioning.
- Reference selection.
- Reference conditioning caching.

If the model supports only one reference per generation, allow users to select the active reference recording.

Do not concatenate multiple references or invent voice blending functionality unless the provider officially supports the chosen method.

## 16. Voice interpretation profiles

Support reusable voice interpretation profiles.

Initial suggested categories:

- Natural.
- Documentary.
- Educational.
- Energetic.
- Storytelling.
- Suspense.
- News.
- Calm.
- Conversational.
- Custom.

These categories are organizational presets.

They must not imply that the underlying model can guarantee a specific emotion or speaking style.

Each interpretation profile may define:

- Selected reference recording.
- Default language.
- Supported expressiveness parameters.
- Supported sampling parameters.
- Narration segmentation configuration.
- Audio processing preset.
- Semantic pause configuration.

Allow users to create multiple profiles from their own voice.

Do not require separate model training for each interpretation profile.

## 17. Voice generation controls

Expose actual inference parameters supported by the installed Chatterbox model.

Potential parameters may include:

- Expressiveness or exaggeration.
- Guidance strength.
- Temperature.
- Sampling controls.
- Random seed.
- Language.
- Reference audio.

Verify parameter names, valid ranges and behavior using official documentation and the installed API.

Do not expose unsupported controls.

Do not present an unsupported native speaking-speed control.

If pacing is adjusted through text segmentation, semantic pauses or post-processing, clearly distinguish it from native model inference controls.

Do not automatically accelerate or slow down generated speech without explicit user configuration.

Provide:

- Default configuration.
- Advanced configuration.
- Reset to defaults.
- Model-specific parameter descriptions.
- Input validation.

## 18. Voice test playground

Create a Voice Test Playground inside Voice Studio.

Allow users to:

- Select a voice profile.
- Select a reference recording.
- Select a language.
- Enter custom text.
- Select a predefined test script.
- Adjust supported inference parameters.
- Generate a short audio sample.
- Play the generated sample.
- Compare generated audio with the original reference.
- Save the generated sample.
- Download the generated sample.
- Regenerate with different settings.

Provide actual generation progress.

Display:

- Provider.
- Model.
- Generation duration.
- Generated audio duration.
- Real-time factor.
- Audio sample rate.
- Peak VRAM where available.
- Generation status.

Do not invoke image generation, video rendering or unrelated production stages.

## 19. Multilingual voice generation

Support all languages officially supported by the installed model.

Prioritize validation of:

- Brazilian Portuguese.
- English.
- Spanish.
- French.

Allow users to select the generation language independently from the reference recording language.

For example:

Reference recording: Brazilian Portuguese.

Generated narration: English.

Do not automatically translate the input text unless the user explicitly requests translation through an existing translation workflow.

The TTS provider must synthesize the supplied text in the selected language.

Document limitations related to:

- Accent preservation.
- Cross-language pronunciation.
- Voice similarity.
- Language-specific phonetics.
- Names and technical terminology.
- Mixed-language sentences.

Do not promise native pronunciation or perfect voice identity.

## 20. Narration generation integration

Integrate personalized voice profiles into the existing narration generation pipeline.

Users must be able to select a saved voice when generating narration from:

- Script Studio.
- Audio Studio.
- Project creation wizard.
- Existing video projects.
- Standalone narration generation.
- Batch Production Manager.
- Production profiles.
- Presenter Studio workflows that explicitly require synthesized narration.

Reuse existing script artifacts.

Do not regenerate scripts when only the voice configuration changes.

Do not replace imported presenter narration automatically.

Preserve all previous narration versions.

## 21. Long-form narration generation

Chatterbox must support Dark Video Studio's long-form video production requirements through controlled narration segmentation.

Do not submit an entire 30-minute script as a single inference request.

Implement model-aware segmentation using:

- Paragraph boundaries.
- Sentence boundaries.
- Semantic boundaries.
- Punctuation.
- Maximum supported text length.
- Expected narration duration.
- Existing narration continuity rules.

Generate segments independently while preserving:

- Voice profile version.
- Reference recording.
- Model version.
- Language.
- Inference configuration.
- Voice conditioning.
- Interpretation profile.

Use the same resolved voice configuration throughout a production.

Do not silently mix different voices or TTS providers within a single narration.

## 22. Narration continuity and audio quality

Integrate Chatterbox with the existing Narration Post Processor.

Reuse existing capabilities for:

- Boundary silence detection.
- Leading silence trimming.
- Trailing silence trimming.
- Semantic pauses.
- Audio format normalization.
- Loudness normalization.
- Peak limiting.
- Segment concatenation.
- Audio continuity validation.

Avoid artificial gaps between generated narration segments.

Prevent:

- Abrupt audio cuts.
- Excessive silence.
- Missing words.
- Duplicated words.
- Audible clicks.
- Clipping.
- Unintended changes in speaking speed.
- Excessive changes in voice characteristics between segments.

Do not remove intentional dramatic pauses.

Preserve raw generated narration segments as reusable artifacts.

Generate the final narration using the existing audio processing pipeline.

## 23. Voice conditioning and generation caching

Investigate whether the installed Chatterbox implementation supports reusable voice conditioning artifacts.

If supported, cache voice conditioning using:

- Reference audio hash.
- Reference processing configuration.
- Model identifier.
- Model version.
- Conditioning configuration.

Do not store undocumented or unstable model internals without an explicit compatibility strategy.

Cache generated narration segments using:

- Text hash.
- Voice profile version.
- Reference audio hash.
- Model version.
- Language.
- Inference parameters.
- Random seed where applicable.

Reuse valid cached segments when resuming interrupted productions.

Changing a voice profile or generation configuration must invalidate only affected narration artifacts.

## 24. Selective narration regeneration

Allow users to regenerate individual narration segments.

Support:

- Regenerate selected segment.
- Regenerate failed segments.
- Regenerate selected paragraph.
- Regenerate selected script section.
- Regenerate complete narration.
- Compare narration versions.
- Approve a generated segment.
- Lock an approved segment.

Preserve previous audio versions.

After replacing a narration segment, update dependent timing artifacts as required.

Recalculate:

- Final narration duration.
- Word timestamps.
- Subtitle timing.
- Storyboard timing.
- Timeline timing.
- Audio mix.
- Render configuration.

Reuse existing visual assets where still compatible.

Do not automatically regenerate images merely because narration timing changed.

## 25. Voice consistency validation

Implement quality checks for generated narration.

Validate:

- Successful audio decoding.
- Expected audio format.
- Non-empty audio.
- Reasonable generated duration.
- Clipping.
- Excessive silence.
- Repeated phrases.
- Missing narration segments.
- Unexpected language changes.
- Unexpected voice configuration changes.
- Audio discontinuities.

Use Faster Whisper where appropriate to compare generated speech against the intended script.

Support normalized text comparison and report possible:

- Missing words.
- Repeated words.
- Incorrect phrases.
- Hallucinated speech.
- Pronunciation concerns.

Do not treat transcription similarity as proof of voice identity or pronunciation quality.

Optional speaker similarity analysis may be introduced only using a verified local model with suitable licensing.

Distinguish automated technical QC from subjective human voice approval.

## 26. Voice comparison workspace

Provide an A/B comparison interface.

Allow comparison between:

- Original reference audio.
- Chatterbox-generated narration.
- Piper-generated narration.
- Different Chatterbox settings.
- Different reference recordings.
- Different voice profile versions.

Use the same test text where appropriate.

Display technical metrics:

- Generation duration.
- Audio duration.
- Real-time factor.
- Sample rate.
- Peak VRAM.
- Audio quality warnings.

Allow users to record subjective ratings for:

- Voice similarity.
- Naturalness.
- Pronunciation.
- Expressiveness.
- Narration continuity.
- Listening comfort.
- Overall preference.

Do not automatically select a winning voice based solely on technical metrics.

## 27. Resource scheduler integration

Chatterbox may require significant GPU resources.

Integrate it with the existing GPU resource scheduler.

Coordinate with:

- ComfyUI.
- Ollama.
- Faster Whisper.
- Remotion.
- Other GPU-intensive providers.

On the current 8 GB GPU, default to avoiding simultaneous heavy GPU inference workloads.

Support:

- GPU resource reservation.
- Model loading.
- Model unloading.
- Configurable idle timeout.
- WaitingForResources state.
- Memory availability checks.
- Out-of-memory handling.
- Cancellation.
- Worker recovery.

Do not terminate unrelated healthy processes.

Do not silently fall back to CPU unless the selected execution policy permits it.

Expose actual execution device information.

Release resources when generation completes or fails.

## 28. Production queue integration

Voice generation must integrate with the existing production queue.

Support:

- Pending.
- WaitingForResources.
- LoadingModel.
- GeneratingNarration.
- ProcessingAudio.
- RunningQualityControl.
- AwaitingApproval.
- Completed.
- Failed.
- Paused where supported.
- Cancelled.

Reuse existing production state abstractions.

Provide progress information such as:

```text
Generating narration using Jones — Documentary

Segments: 12 / 48
Progress: 25.00%
Generated audio: 07m 32s
Elapsed time: 04m 15s
Estimated remaining: 12m 45s
```

Only report actual completed segments and actual generated audio duration.

Do not simulate progress.

Use the existing Render Progress & Telemetry principles for accurate production reporting.

## 29. Batch narration generation

Allow users to generate narration for multiple scripts using a saved voice profile.

Support:

- Multiple existing scripts.
- Script directory.
- Existing project selection.
- CSV or JSON batch manifest.
- Shared voice profile.
- Per-item voice override.
- Shared language.
- Per-item language override.
- Shared interpretation profile.
- Per-item configuration override.

Pin the resolved voice configuration for each batch item.

Preserve independent progress and failure recovery.

Do not reload the model unnecessarily between compatible batch items.

Do not block unrelated jobs when a single narration fails.

## 30. Production profile integration

Extend existing Production Profiles to reference saved VoiceProfiles.

Allow configuration of:

- TTS provider.
- Voice profile.
- Voice profile version policy.
- Generation language.
- Interpretation profile.
- Audio processing preset.
- Narration segmentation policy.
- Approval policy.

Example production profiles:

- CrazyDev Portuguese — Jones Natural.
- Historical Documentary — Jones Documentary.
- International Documentary — Jones English.
- Mystery Channel — Jones Suspense.
- Shorts — Jones Energetic.

These are examples, not pre-created personal voice profiles.

Do not create a personal cloned voice without an actual authorized reference recording.

## 31. Voice ownership and consent

Implement explicit voice ownership and authorization information.

Supported source categories:

- My Own Voice.
- Authorized Third-Party Voice.
- Licensed Voice.
- Provider Default Voice.

Require confirmation that the user has the necessary rights and consent before creating a cloned voice profile.

Store:

- Authorization category.
- Confirmation timestamp.
- Optional authorization notes.
- Optional license reference.
- Voice profile identifier.

Do not treat a public video, public interview or publicly available audio recording as automatic authorization to clone a person's voice.

Do not implement automated voice extraction from arbitrary public URLs.

Do not implement impersonation or identity deception features.

Provide a clear local voice profile deletion mechanism.

Preserve existing production artifacts unless the user explicitly requests their deletion.

## 32. Privacy and security

Voice recordings and voice conditioning artifacts must remain local by default.

Do not upload:

- Reference recordings.
- Voice conditioning artifacts.
- Generated narration.
- Voice owner information.
- Consent records.

Do not transmit these artifacts to external providers without explicit authorization.

Use existing secure filesystem access mechanisms.

Validate imported file paths.

Prevent unauthorized filesystem traversal.

Do not expose arbitrary local audio files through unrestricted API endpoints.

Do not include private reference audio contents in diagnostic logs.

Do not send voice samples to cloud LLM providers.

## 33. User interface localization

All new functionality must support:

- English.
- Brazilian Portuguese.
- Spanish.
- French.

Translate:

- Voice Studio navigation.
- Voice library.
- Voice profile management.
- Microphone recording.
- Reference audio import.
- Reference quality analysis.
- Voice interpretation profiles.
- Generation controls.
- Voice playground.
- Comparison workspace.
- Consent information.
- Provider status.
- Generation progress.
- Error messages.
- Accessibility labels.

Keep internal identifiers language-independent.

Interface language and narration language must remain independent.

Use the existing localization infrastructure.

Do not introduce hardcoded user-facing strings.

## 34. CLI and application services

Expose the new functionality through shared typed application services.

Provide CLI capabilities for:

- Chatterbox environment inspection.
- Provider installation validation.
- Provider health checks.
- Model availability.
- Voice profile creation.
- Reference audio import.
- Voice profile listing.
- Voice profile inspection.
- Voice sample generation.
- Standalone narration generation.
- Batch narration generation.
- Voice benchmark execution.

Use existing CLI conventions.

Do not implement separate business logic for CLI and UI.

Document actual command names and Windows usage examples.

## 35. Artifact versioning and selective invalidation

Integrate all Voice Studio artifacts into the existing artifact registry.

Potential artifact types:

- Original reference recording.
- Processed reference recording.
- Reference audio quality report.
- Voice conditioning artifact.
- Voice profile version.
- Generated voice preview.
- Raw narration segment.
- Processed narration segment.
- Final narration.
- Voice benchmark report.
- Narration quality report.

Changing reference audio must not invalidate research, scripts or unrelated visual assets.

Changing inference parameters must invalidate only affected generated audio and downstream dependencies.

Changing narration language must not silently translate or replace the script.

Preserve previous renders.

Preserve previous narration versions.

Support interrupted production recovery.

## 36. Initial real benchmark

Create a controlled benchmark comparing Chatterbox Multilingual and the existing Piper provider.

Use identical test texts.

Include:

### Test A — Natural Brazilian Portuguese

A short conversational narration.

### Test B — Historical documentary

A serious narration containing dates, historical terminology and proper names.

### Test C — Technology and game development

A narration containing terms such as:

- Unity.
- Unreal Engine.
- C#.
- C++.
- Gameplay.
- ComfyUI.
- Dark Video Studio.
- Codex.

### Test D — English narration

A short documentary-style English narration.

### Test E — Spanish narration

A short educational narration.

### Test F — French narration

A short educational narration.

Use appropriate existing Piper voices where available.

Do not download unrelated Piper models solely to force every benchmark comparison.

Report unavailable comparison cases honestly.

Save all generated audio samples.

Produce an HTML comparison report with playable audio samples where practical.

Measure actual execution performance.

## 37. Long-form validation

After the initial benchmark succeeds, execute a longer local narration test.

Target:

- Approximately 3 to 5 minutes of narration.
- Brazilian Portuguese.
- Existing authorized script.
- One consistent voice profile.
- Multiple narration segments.
- Existing Narration Post Processor.
- Faster Whisper transcription.
- Final audio quality control.

Validate:

- Successful generation of all segments.
- Consistent voice configuration.
- Audio continuity.
- Reasonable semantic pauses.
- No missing segments.
- No duplicated segments.
- Correct final audio duration.
- Recoverability after an interrupted generation.
- Cache reuse.

Do not generate a complete new documentary solely for this test.

Do not invoke ComfyUI.

Do not consume external LLM or TTS quotas.

## 38. Existing video integration validation

Select a suitable existing project with preserved script and visual assets.

Create a separate narration version using Chatterbox.

Do not overwrite the original narration.

Reuse:

- Existing script.
- Existing research.
- Existing visual assets.
- Existing visual prompts.
- Existing video template.

Recalculate timing only where necessary.

Generate a short rendered validation clip using the new narration.

Validate:

- Correct narration playback.
- Correct audio synchronization.
- Correct subtitle timing where enabled.
- Existing visual assets preserved.
- Clean video output.
- No internal scene titles rendered.
- Accurate render progress telemetry.

Do not automatically re-render the complete existing project.

Do not replace its approved narration without human approval.

## 39. Personal voice acceptance test

Prepare the system for a project-owner voice acceptance test.

The owner should be able to:

1. Open Voice Studio.
2. Create a new voice profile.
3. Select My Own Voice.
4. Record or import a clean voice sample.
5. Validate the reference audio.
6. Select Chatterbox Multilingual.
7. Generate a Brazilian Portuguese sample.
8. Generate an English sample.
9. Adjust supported inference parameters.
10. Compare generated audio against the original recording.
11. Save the approved voice profile.
12. Select the saved profile in an existing project.
13. Generate narration without using an external TTS provider.

Do not claim that personal voice similarity has been approved until the project owner actually reviews the generated samples.

Keep subjective voice acceptance explicitly pending when no personal reference recording has been provided.

## 40. Automated tests

Add unit, integration and end-to-end tests covering:

- Chatterbox provider configuration.
- Worker lifecycle.
- Provider health checks.
- Model availability.
- Voice profile persistence.
- Voice profile versioning.
- Reference audio import.
- Microphone recording workflow.
- Audio validation.
- Reference trimming.
- Reference processing.
- Voice authorization.
- Supported language validation.
- Inference parameter validation.
- Voice sample generation.
- Narration segmentation.
- Narration continuity.
- Generation caching.
- Selective regeneration.
- Batch narration.
- Resource scheduling.
- GPU reservation release.
- Worker failure recovery.
- Production progress events.
- Artifact dependency management.
- Voice profile deletion safety.
- Localization.
- Filesystem security.
- Existing TTS provider compatibility.

Use mocked inference for ordinary automated tests where appropriate.

Provide separate opt-in real model integration tests.

Do not classify mocked inference as successful real voice generation.

## 41. Documentation

Create or update:

- PHASE_3_10_5_STATUS.md
- PHASE_3_10_5_TASK_MATRIX.md
- VOICE_STUDIO_ARCHITECTURE.md
- VOICE_STUDIO_USER_GUIDE.md
- CHATTERBOX_LOCAL_PROVIDER_GUIDE.md
- VOICE_PROFILE_REFERENCE.md
- VOICE_REFERENCE_RECORDING_GUIDE.md
- VOICE_CLONING_PRIVACY_AND_CONSENT.md
- VOICE_GENERATION_BENCHMARK.md

Document:

- Installation.
- Runtime requirements.
- Model requirements.
- Licensing.
- Supported languages.
- Microphone recording.
- Reference audio import.
- Voice profile management.
- Inference parameters.
- Long-form narration.
- Batch generation.
- GPU resource management.
- Quality validation.
- Known limitations.
- CLI usage.
- UI usage.
- Benchmark results.
- Recovery procedures.

Update AGENTS.md, roadmap, architecture documentation and project task tracking where appropriate.

## 42. Final deliverables

Deliver:

- Functional Voice Studio workspace.
- Local Chatterbox Multilingual provider.
- Isolated local inference runtime.
- Persistent Voice Library.
- Voice profile management.
- Microphone recording.
- Reference audio import.
- Non-destructive reference audio editing.
- Reference audio quality validation.
- Voice Test Playground.
- Multilingual generation.
- Voice interpretation profiles.
- A/B voice comparison.
- Long-form narration generation.
- Narration continuity integration.
- Selective narration regeneration.
- Batch narration generation.
- Production profile integration.
- GPU resource scheduler integration.
- Production progress reporting.
- Voice ownership and consent management.
- Four-language UI localization.
- Automated regression tests.
- Real local audio generation benchmarks.
- Long-form validation audio.
- Short rendered video validation.
- Updated documentation.

Provide absolute Windows paths to all generated audio samples, benchmark reports, validation videos and documentation.

## 43. Acceptance criteria

Phase 3.10.5 is technically complete only when:

- Chatterbox Multilingual executes successfully on the local environment.
- Actual local audio generation has been validated.
- Users can record or import reference audio.
- Users can create and save reusable voice profiles.
- Voice profiles persist across application restarts.
- Users can generate test narration using a selected reference.
- Supported multilingual generation works.
- Saved voice profiles can be selected in existing projects.
- Long-form narration can be generated using multiple segments.
- Narration continuity is validated.
- Failed or interrupted generation can be recovered safely.
- Existing Piper and other TTS providers remain functional.
- GPU resource management works correctly.
- Existing production artifacts remain preserved.
- All four interface languages are supported.
- Real validation artifacts are produced.
- Mandatory technical QC passes.
- External API expenditure remains USD 0.00.

Track personal voice similarity and subjective audio quality approval separately from technical completion.

Do not claim human acceptance without actual project-owner review.

## 44. Final execution instructions

Proceed autonomously through:

1. Official documentation and license verification.
2. Hardware and environment inspection.
3. Isolated Chatterbox installation.
4. Real local inference proof of concept.
5. Provider adapter implementation.
6. Voice Library implementation.
7. Voice Studio interface.
8. Narration pipeline integration.
9. Resource scheduler integration.
10. Automated testing.
11. Real local benchmark.
12. Long-form narration validation.
13. Short rendered video validation.
14. Documentation.
15. Safe deployment.

Run:

- Complete automated test suite.
- ESLint.
- TypeScript validation.
- UI build.
- Remotion bundle validation.
- Localization coverage audit.
- git diff --check.

Preserve all existing projects, providers, source media, generated artifacts and quota ledgers.

Do not change the global default TTS provider without project-owner approval.

Do not introduce paid services.

Do not begin Phase 3.11.

Do not interrupt unrelated healthy production jobs.

Do not download additional large voice models without a justified requirement.

Do not claim successful voice cloning based solely on installation or mocked tests.

Report actual results, failures, limitations and pending human validation.

The external API expenditure limit remains strictly USD 0.00.
