import type { Scene } from "./model.ts";
import type { VideoTemplate } from "./production/phase2/video-templates.ts";

/** Only explicitly authored presentation fields cross the rendering boundary. */
export function audienceText(scene: Scene, template?: VideoTemplate) {
  const text = scene.presentation;
  const clean = (value?: string) => value?.trim() || undefined;
  return {
    title: template?.layers.onScreenTitles ? clean(text?.title) : undefined,
    chapter: template?.layers.chapterHeadings && template.chapterPresentation.visibleHeadings ? clean(text?.chapterTitle) : undefined,
    lowerThird: template?.layers.lowerThirds ? clean(text?.lowerThird) : undefined,
    information: template?.layers.informationalOverlays ? clean(text?.information) : undefined,
    quote: template?.layers.quotes ? clean(text?.quote) : undefined,
    statistics: template?.layers.statistics ? text?.statistics?.map(s => s.trim()).filter(Boolean).join(" · ") || undefined : undefined,
    source: template?.layers.sourceReferences ? clean(text?.source) : undefined,
  };
}
