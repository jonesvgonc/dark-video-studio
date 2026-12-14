type JsonObject = Record<string, unknown>;

const object = (value: unknown): JsonObject => value && typeof value === "object" && !Array.isArray(value)
  ? value as JsonObject : {};

export type VideoTemplatePreview = {
  aspectRatio: string;
  width: number;
  height: number;
  backgroundColor: string;
  fit: "cover" | "contain";
  safeAreaPercent: number;
  layout: string;
  frameRate: number;
  cameraMovement: string;
  cameraEnabled: boolean;
  transitionType: string;
  transitionDurationMs: number;
  pacingSeconds: number;
  visibleElements: string[];
};

const numberOr = (value: unknown, fallback: number) => typeof value === "number" && Number.isFinite(value) ? value : fallback;
const stringOr = (value: unknown, fallback: string) => typeof value === "string" && value ? value : fallback;

/** Builds a fixture-backed presentation preview model without rendering or contacting providers. */
export function buildVideoTemplatePreview(data: JsonObject): VideoTemplatePreview {
  const resolution = object(data.defaultResolution);
  const image = object(data.image);
  const camera = object(data.camera);
  const transition = object(data.transition);
  const pacing = object(data.visualPacing);
  const layers = object(data.layers);
  const width = numberOr(resolution.width, 1920);
  const height = numberOr(resolution.height, 1080);
  const visibleElements = [
    layers.onScreenTitles === true ? "Título" : undefined,
    layers.chapterHeadings === true ? "Capítulo" : undefined,
    layers.subtitles === true && data.subtitlePolicy !== "disabled" && data.subtitlePolicy !== "external-only" ? "Legenda" : undefined,
    layers.pictureInPicture === true ? "Picture-in-picture" : undefined,
    layers.secondaryImages === true ? "Imagem secundária" : undefined,
    layers.watermark === true ? "Marca d’água" : undefined,
  ].filter((value): value is string => value !== undefined);

  return {
    aspectRatio: stringOr(data.defaultAspectRatio, `${width}:${height}`), width, height,
    backgroundColor: stringOr(image.backgroundColor, "#080910"),
    fit: image.fit === "contain" ? "contain" : "cover",
    safeAreaPercent: numberOr(image.safeAreaPercent, 5),
    layout: stringOr(data.layout, "full-screen-image"),
    frameRate: numberOr(data.frameRate, 30),
    cameraMovement: stringOr(camera.movement, "per-scene"), cameraEnabled: camera.enabled !== false,
    transitionType: stringOr(transition.type, "crossfade"), transitionDurationMs: numberOr(transition.durationMs, 350),
    pacingSeconds: numberOr(pacing.averageSeconds, 8), visibleElements,
  };
}
