import { join } from "node:path";
import { formats, type Manifest } from "../model.ts";
import { captions, narration, sound } from "./audio.ts";
import { research, script, storyboard, segment, type Brief } from "./editorial.ts";
import { fileMatches, publicDir, workspace, writeJson } from "./io.ts";
import { acquireMedia } from "./providers.ts";
import type { Store } from "./store.ts";

export const preparation = [
  "research", "script", "storyboard", "segmentation", "acquisition", "narration", "captions", "sound", "motion",
] as const;
export type Preparation = (typeof preparation)[number];

export function projectDirectory(projectId: string) {
  return join(workspace, "out", projectId);
}

export function prepare(
  store: Store, brief: Brief, directory: string, through: Preparation = "motion", activate = false,
) {
  const evidence = store.stage("research", [brief.sources, brief.claims], () => research(brief));
  if (through === "research") return;

  const draft = store.stage("script", [evidence, brief.beats], () => script(brief, evidence));
  if (through === "script") return;

  const board = store.stage("storyboard", [draft, brief.beats, brief.stock], () => storyboard(brief, draft));
  if (through === "storyboard") return;

  const timeline = store.stage("segmentation", [board, brief.durationSeconds], () => segment(brief, board));
  if (through === "segmentation") return;

  const media = store.stage("acquisition", [timeline, brief.stock, brief.providers, directory],
    () => acquireMedia(store, brief, directory, timeline.scenes),
    ({ assets }) => assets.map(({ path }) => join(publicDir, path)));
  if (through === "acquisition") return;

  const speech = store.stage("narration",
    [brief.providers.tts, brief.providers.voice, brief.language, timeline.durationFrames, timeline.scenes.map(
      ({ id, startFrame, durationFrames, narration }) => ({ id, startFrame, durationFrames, narration }),
    )],
    () => narration(store, brief, timeline.scenes, timeline.durationFrames),
    ({ assets }) => assets.map(({ path }) => join(publicDir, path)));
  if (through === "narration") return;

  const output = projectDirectory(brief.id);
  const srt = join(output, "subtitles.srt");
  const captionFile = store.stage("captions", [speech.narration.cues, brief.durationSeconds],
    () => captions(speech.narration.cues, brief.durationSeconds * 1000, srt),
    ({ file }) => [file]);
  if (through === "captions") return;

  const score = store.stage("sound", [timeline.scenes.map(({ startFrame }) => startFrame), timeline.durationFrames],
    () => sound(store, brief, timeline.scenes, timeline.durationFrames),
    ({ assets }) => assets.map(({ path }) => join(publicDir, path)));
  if (through === "sound") return;

  const manifest: Manifest = {
    version: 1, projectId: brief.id, title: brief.title, language: brief.language,
    fps: timeline.fps, durationFrames: timeline.durationFrames, formats,
    sources: evidence.sources, claims: evidence.claims, script: draft.text,
    scenes: media.scenes, assets: [...media.assets, ...speech.assets, ...score.assets],
    narration: speech.narration, sound: score.sound, thumbnail: brief.thumbnail,
  };
  const file = join(output, "manifest.json");
  const result = store.stage("motion", [manifest, captionFile], () => {
    const validAssets = new Set(manifest.assets.map((asset) => {
      if (!fileMatches(join(publicDir, asset.path), asset.sha256)) throw new Error("Invalid asset " + asset.path);
      return asset.id;
    }));
    for (const scene of manifest.scenes) {
      if (!scene.visualAssetId || !validAssets.has(scene.visualAssetId) ||
        scene.transition.frames < 2 || scene.transition.frames >= scene.durationFrames ||
        scene.transition.frames % 2 !== 0) throw new Error("Invalid visual track for " + scene.id);
    }
    for (const effect of manifest.sound.effects) {
      if (effect.frame < 0 || effect.frame + effect.durationFrames > manifest.durationFrames ||
        !validAssets.has(effect.assetId)) throw new Error("Invalid effect placement");
    }
    writeJson(file, manifest);
    return { manifest, file, srt };
  }, ({ file }) => [file]);

  if (activate) writeJson(join(publicDir, "generated", "active.json"), result.manifest);
  return result;
}
