# Local media manifest

Use UTF-8 JSON. Paths resolve relative to the manifest directory and must remain inside it. Each clip has a unique `id` and a `path`. Video clips accept `trimStart` and `trimEnd` in seconds, `audioEnabled`, `gain` from 0 to 2, and image clips accept a positive `weight`. Source files remain unchanged.

```json
{
  "mode": "mixed-continuous",
  "narration": "voice.wav",
  "clips": [
    {"id": "one", "path": "001.png"},
    {"id": "two", "path": "002.mp4", "trimStart": 1, "trimEnd": 3},
    {"id": "three", "path": "003.png"}
  ],
  "narrationGain": 1,
  "videoGain": 0.1,
  "conflict": "review"
}
```

`mixed-segmented` replaces `narration` with `narrations`, one file per consecutive group of images. Videos play their own audio between groups. `images-to-video` accepts image clips with explicit `description` values and optional `context`. It requires configured LLM and TTS providers. An optional `vision` object accepts a loopback `endpoint`, installed `model`, and explicit `authorized` flag for local Ollama analysis. No model is downloaded.

The `presenter` mode and direction fields are described in [PRESENTER_DIRECTION_SCHEMA.md](PRESENTER_DIRECTION_SCHEMA.md).
