# Clean video output policy

Internal production metadata must never appear in audience-facing video output.
All visible text must originate from an explicitly configured presentation element.

Scene headings, labels, identifiers, filenames, prompts and legacy `onScreen` values remain available to editors and reports. They are not presentation content. Use the timeline presentation fields and enable the corresponding video template layers to display text. Empty fields produce no overlay. Intro and outro cards require their own text.

Subtitle policy remains independent of presentation layers. YouTube chapters remain metadata. The same composition is used for previews and final renders. Existing media and renders are preserved. Save timeline edits and explicitly render again to apply changes.
