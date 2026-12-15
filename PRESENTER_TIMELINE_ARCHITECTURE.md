# Presenter timeline architecture

`resolveDirection` converts source seconds to integer frames at the configured frame rate. Ordinary segments partition the presenter source, with fullscreen presenter as the default in gaps. Takeovers insert complementary media at a source boundary and increase output duration. The next segment resumes at the same presenter source frame.

The resolved segment records output start and end, presenter source start, media source start, layout, overlay, transition and gains. `sourceToOutputFrame` and `shiftPresenterCues` map source timing into output timing. Cues crossing a takeover are split. The FFmpeg mix contains presenter audio once during ordinary segments and complementary audio during takeovers. Remotion uses the same resolved manifest for previews and final output.
