# Presenter Studio task matrix

Status values distinguish implementation from validation: **Done**, **Partial**, **Pending**, **Blocked**.

| Requirement | Status | Evidence / next action |
|---|---|---|
| Independent presenter and presented-content video inputs | Done | Wizard fields and `presentedContent` schema; verify full production via a real local fixture render. |
| Direct single presented-video selection | Done | Video picker and local video inspection. |
| Presenter-only fixed layout | Done | Defaults to PresenterFullscreen when no content video is selected. |
| Fixed position presets | Done | Direction schema and Remotion layer support named positions. |
| Custom position and resizing | Partial | Drag positioning and size control exist; preview parity and drag/resize regression validation remain. |
| Optional presenter script | Done | Wizard input and Presenter Studio script entry. |
| Script direction parsing and clean narration text | Partial | Core commands parse; all command arguments and downstream render settings are not yet applied. |
| Speech-based command timestamps | Partial | Faster Whisper service aligns commands to actual word timestamps; needs live local model validation and correction workflow test. |
| Dedicated Presenter Studio navigation | Done | `/presenter` route and sidebar link. |
| Editable direction track | Partial | Markers can be placed and revisions saved; segment trim/split/delete and gap policy remain. |
| Live Direction Recording | Partial | Keyboard layout recording against the playhead; configurable shortcuts and full playback-record validation remain. |
| Undo and redo | Done | UI state history for edits; run browser regression. |
| Persistent direction versions | Partial | Version records list/save per project; compare/restore/lock UI and render application remain. |
| Presenter Template integration | Pending | Add versioned template records and wizard selection without changing global defaults. |
| Preview matches final renderer | Partial | Shared layout schema and Remotion layer; local browser preview does not yet match all transitions/audio exactly. |
| Independent audio mixing | Partial | Presenter and media gains flow into existing FFmpeg mix; full source audio/external audio parity test remains. |
| Clean output and telemetry | Partial | Existing shared composition and telemetry are retained; verify rendered frames and internal-label absence. |
| en-US, pt-BR, es-ES, fr-FR | Partial | New keys have all locale values; command descriptions need completion and i18n check rerun after final edits. |
| A: fixed-layout local MP4 | Partial | Generated and visually inspected a synthetic 5 s H.264/AAC preview with one presented-content video; owner-media and full render acceptance remain pending. |
| B: all positions | Pending | Render representative frames for all presets in landscape and portrait. |
| C: script direction local render | Pending | Validate installed Faster Whisper, align and render. |
| D: edit/save/reopen | Pending | Browser acceptance with saved project revisions. |
| E: live direction | Pending | Record, correct, save and render. |
| F: source-duration mismatch and offsets | Pending | Validate policies; do not silently stretch or repeat media. |
| G: zero external AI usage | Done | Fixture CLI plan reported `externalRequests: 0`; preview completed with no provider usage or cost. |
| H: existing project selective re-render | Blocked | A saved direction revision is not yet bound to the existing canonical render configuration. |
| Complete tests, lint, UI build and Remotion bundle | Partial | Lint, i18n, 12 focused tests, isolated UI build and Remotion bundle passed. Full `npm test` did not complete; it was interrupted. |

The phase remains open while any acceptance scenario is pending or blocked.
