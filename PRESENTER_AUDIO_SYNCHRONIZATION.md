# Presenter audio synchronization

The presenter video's audio is the default narration source. Optional external audio starts at `audioOffsetSeconds` relative to the video source. `videoOffsetSeconds` skips the beginning of the presenter. Audio is resampled for mixing, with frame offsets converted to samples. Ordinary layout changes preserve presenter playback. Inserted takeovers pause it and use the selected clip audio at the configured gain.

The original files are preserved. The final mix is a separate cached WAV. Subtitles are mapped from source time to output time, splitting cues around inserted takeovers. Automatic waveform alignment of independently recorded audio is not implemented. Supply a verified offset and inspect the preview.
