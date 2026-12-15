# Presenter Studio foundation

Presenter production uses the existing project graph, asset cache, FFmpeg mixing and Remotion composition. A local manifest selects the presenter source, optional external narration, optional original script and subtitles, complementary media and direction. The resolved presentation track covers the complete output timeline. No TTS or image generation is required.

The presenter source clock advances during ordinary layout changes and pauses during inserted media takeovers. The output clock includes those insertions. Audio and subtitles follow the same mapping. See [the timeline architecture](PRESENTER_TIMELINE_ARCHITECTURE.md) and [direction schema](PRESENTER_DIRECTION_SCHEMA.md).

The wizard accepts a local manifest through the Presenter Video Production mode. Its directory must be authorized in the local file browser. CLI users can validate and run the same manifest. Interactive live direction recording, drag editing and automatic direction are future work.
