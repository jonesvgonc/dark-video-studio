import { writeFileSync } from "node:fs";
import type { Caption } from "@remotion/captions";
import type { Scene } from "../model.ts";
import { FPS, type Brief } from "./editorial.ts";
import { decodePcm, probe, produceFile } from "./io.ts";
import { cachedAsset, original, synthesize, zeroCost } from "./providers.ts";
import type { Store } from "./store.ts";

const sampleRate = 24_000;
const speechFilter = [
  "highpass=f=75",
  "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.035",
  "areverse",
  "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.055",
  "areverse",
  "acompressor=threshold=0.09:ratio=2:attack=12:release=90",
  "volume=1.6",
].join(",");

const frameToSamples = (frames: number) => Math.round(frames * sampleRate / FPS);
const samplesToMs = (samples: number) => Math.round(samples * 1000 / sampleRate);

export function wav(file: string, pcm: Buffer) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  writeFileSync(file, Buffer.concat([header, pcm]));
}

export function narration(store: Store, brief: Brief, scenes: Scene[], durationFrames: number) {
  const track = Buffer.alloc(frameToSamples(durationFrames) * 2);
  const cues: Caption[] = [];
  const speechAssets = new Map<string, ReturnType<typeof synthesize>>();
  const cueGap = Math.round(sampleRate * .13);
  for (const scene of scenes) {
    const phrases = scene.narration.map((text) => {
      const speech = synthesize(store, brief, text);
      speechAssets.set(speech.asset.id, speech);
      return { text, speech, pcm: decodePcm(speech.file, speechFilter, sampleRate) };
    });
    const available = frameToSamples(scene.durationFrames) - Math.round(sampleRate * .95);
    const speechSamples = phrases.reduce((total, { pcm }) => total + pcm.length / 2, 0);
    const speed = Math.max(1, speechSamples / (available - (phrases.length - 1) * cueGap) * 1.02);
    if (speed > 1.24) throw new Error("Shorten the narration or extend the scene " + scene.id);
    let cursor = frameToSamples(scene.startFrame) + Math.round(sampleRate * .43);
    const limit = frameToSamples(scene.startFrame + scene.durationFrames) - Math.round(sampleRate * .25);
    for (const phrase of phrases) {
      const pcm = speed > 1
        ? decodePcm(phrase.speech.file, speechFilter + ",atempo=" + speed.toFixed(4), sampleRate)
        : phrase.pcm;
      const end = cursor + pcm.length / 2;
      if (end > limit) throw new Error("Narration exceeds the timeline for " + scene.id);
      pcm.copy(track, cursor * 2);
      cues.push({
        text: phrase.text,
        startMs: samplesToMs(cursor),
        endMs: samplesToMs(end),
        timestampMs: samplesToMs(cursor),
        confidence: null,
      });
      cursor = end + cueGap;
    }
  }
  const mixed = cachedAsset(store, brief.id, "narration", "speech-assembly",
    ["1", cues, durationFrames, [...speechAssets.values()].map(({ sha256 }) => sha256)], "wav", (file) => {
      wav(file, track);
      return { rights: original("Assembled original narration using " + brief.providers.voice), charge: zeroCost };
    });
  const duration = Number(probe(mixed.file).format?.duration);
  if (Math.abs(duration - durationFrames / FPS) > .001 || !Number.isFinite(duration)) {
    throw new Error("Narration track has an invalid duration");
  }
  return {
    assets: [mixed.asset],
    narration: { assetId: mixed.asset.id, provider: brief.providers.tts, voice: brief.providers.voice, cues },
  };
}

function srtTime(milliseconds: number) {
  const date = new Date(milliseconds).toISOString();
  return date.slice(11, 23).replace(".", ",");
}

export function captions(cues: Caption[], durationMs: number, file: string) {
  let lastEnd = 0;
  const entries = cues.map((cue, index) => {
    if (cue.startMs < lastEnd || cue.endMs <= cue.startMs || cue.endMs > durationMs) {
      throw new Error("Invalid caption timing at cue " + (index + 1));
    }
    lastEnd = cue.endMs;
    return [index + 1, srtTime(cue.startMs) + " --> " + srtTime(cue.endMs), cue.text].join("\n");
  });
  if (!entries.length) throw new Error("No captions generated");
  produceFile(file, (temp) => writeFileSync(temp, entries.join("\n\n") + "\n"));
  return { file, count: entries.length };
}

function synthTrack(seconds: number, sample: (time: number) => number) {
  const length = Math.round(seconds * sampleRate);
  const pcm = Buffer.alloc(length * 2);
  for (let index = 0; index < length; index++) {
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample(index / sampleRate))) * 32767), index * 2);
  }
  return pcm;
}

const chords = [[55, 82.41, 130.81], [48.99, 73.42, 116.54], [43.65, 65.41, 103.83], [41.2, 61.74, 98]];
function chord(time: number, index: number) {
  const [root, fifth, color] = chords[(index + chords.length) % chords.length];
  const tau = 2 * Math.PI;
  return .24 * Math.sin(tau * root * time) + .10 * Math.sin(tau * fifth * time) +
    .07 * Math.sin(tau * color * time) + .05 * Math.sin(tau * (color + .45) * time);
}

export function sound(store: Store, brief: Pick<Brief, "id">, scenes: Pick<Scene, "startFrame">[], durationFrames: number, fps = FPS) {
  const seconds = durationFrames / fps;
  const music = cachedAsset(store, brief.id, "music", "synth-score", ["1", seconds], "wav", (file) => {
    wav(file, synthTrack(seconds, (time) => {
      const section = Math.floor(time / 10);
      const blend = Math.min(1, (time % 10) / 2);
      const envelope = Math.min(1, time / 1.7, (seconds - time) / 2);
      const pulse = .78 + .22 * Math.sin(2 * Math.PI * time * .175);
      return (chord(time, section - 1) * (1 - blend) + chord(time, section) * blend) * envelope * pulse;
    }));
    return { rights: original("Locally synthesized original ambient score"), charge: zeroCost };
  });
  const effect = cachedAsset(store, brief.id, "effect", "synth-effect", ["1"], "wav", (file) => {
    wav(file, synthTrack(.8, (time) => {
      const sweep = Math.sin(2 * Math.PI * (316 * time - 126 * time * time));
      const tail = Math.sin(2 * Math.PI * 521.63 * time);
      const envelope = Math.min(1, time * 28) * Math.pow(1 - time / .8, 3);
      return (.25 * sweep + .08 * tail) * envelope;
    }));
    return { rights: original("Locally synthesized transition effect"), charge: zeroCost };
  });
  if (Math.abs(Number(probe(music.file).format?.duration) - seconds) > .001 ||
    Number(probe(effect.file).format?.duration) !== .8) throw new Error("Invalid synthesized sound lengths");
  return {
    assets: [music.asset, effect.asset],
    sound: {
      musicAssetId: music.asset.id,
      effects: scenes.slice(1).map(({ startFrame }) => ({
        assetId: effect.asset.id, frame: startFrame - Math.round(.2 * fps), durationFrames: Math.round(.8 * fps),
      })),
    },
  };
}
