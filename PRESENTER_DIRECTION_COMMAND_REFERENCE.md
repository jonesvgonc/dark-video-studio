# Presenter direction command reference

Identifiers are case-insensitive in the parser; use uppercase for readability. A command must occupy its own line and affect the spoken section that follows it.

| Command | Meaning | Status |
|---|---|---|
| `[PRESENTER_FULLSCREEN]` | Show presenter full frame | Parsed and aligned |
| `[MEDIA_FULLSCREEN]` | Show assigned media full frame | Parsed and aligned; media reference resolution needs completion |
| `[OVERLAY_RIGHT]`, `[OVERLAY_LEFT]` | Bottom right or bottom left overlay | Parsed and aligned |
| `[OVERLAY_BOTTOM_RIGHT]`, `[OVERLAY_BOTTOM_LEFT]` | Bottom-corner overlay | Parsed and aligned |
| `[OVERLAY_TOP_RIGHT]`, `[OVERLAY_TOP_LEFT]` | Top-corner overlay | Parsed and aligned |
| `[OVERLAY_CENTER_RIGHT]`, `[OVERLAY_CENTER_LEFT]` | Center-side overlay | Parsed and aligned |
| `[OVERLAY_TOP_CENTER]`, `[OVERLAY_BOTTOM_CENTER]` | Centered top or bottom overlay | Parsed and aligned |
| `[SPLIT_SCREEN]` | Split the output between presenter and media | Parsed and aligned |
| `[PIP]` | Picture-in-picture | Parsed and aligned |
| `[OVERLAY_SIZE: 28%]` | Set overlay size | Parsed; state propagation to render segments is partial |
| `[OVERLAY_POSITION: 75%, 20%]` | Set normalized overlay center | Parsed; state propagation to render segments is partial |
| `[MEDIA_VOLUME: 10%]`, `[PRESENTER_VOLUME: 100%]` | Set audio gains | Parsed; final-render state propagation pending |
| `[TRANSITION: CUT]`, `[TRANSITION: FADE, 300ms]` | Select transition | Parsed; only cut/fade are represented by the current direction schema |
| `[MEDIA: screen-recording.mp4]`, `[NEXT_MEDIA]`, `[HOLD_MEDIA]` | Assign or advance media | Parsed; deterministic scene assignment pending |
| `[MEDIA_TAKEOVER: example.mp4]` | Request media takeover | Syntax validated; timeline conversion pending |

Malformed arguments and unknown names are reported with source line numbers. A malformed bracket line is never treated as ordinary spoken copy. Commands must not be included in synthesized narration, subtitles or audience-facing graphics.
