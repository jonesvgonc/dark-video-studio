# Presenter script direction guide

Direction commands are bracketed, uppercase and independent of the script language. A command applies to the following spoken section. Presenter Studio removes command lines from its clean reading-script display.

Example:

```text
[PRESENTER_FULLSCREEN]
Hello everyone. Today I will show you how Dark Video Studio works.

[OVERLAY_BOTTOM_RIGHT]
Here we can see the project creation wizard.

[MEDIA_FULLSCREEN]
Notice how the production queue organizes all active projects.
```

Presenter Studio transcribes the presenter recording with the configured local Faster Whisper bridge and uses actual word timestamps to locate spoken sections. The recording is authoritative. If text is skipped, reordered, improvised or too different to align confidently, the marker is shown as unresolved rather than assigned an invented timestamp.

Supported layout commands are documented in [PRESENTER_DIRECTION_COMMAND_REFERENCE.md](PRESENTER_DIRECTION_COMMAND_REFERENCE.md). The parser also recognizes size, position, transition, media selection, media volume, presenter volume and takeover commands. Some recognized non-layout commands are not yet connected to the final renderer; see the completion status before relying on them.

In the script panel, paste text or enter a local script path, align commands, inspect confidence and source line numbers, click resolved markers to seek, then apply only after reviewing unresolved commands. Source script files are preserved.
