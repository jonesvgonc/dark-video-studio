import assert from "node:assert/strict";
import {test} from "node:test";
import {alignScriptToAudio, segmentNarration, segmentNarrationByCount, type AudioTranscription} from "../src/production/phase2/audio-video.ts";

const recording: AudioTranscription = {
  text: "A primeira frase termina. Houve uma improvisação. A última parte continua.", language: "pt",
  durationMs: 10_000,
  segments: [
    {text: "A primeira frase termina.", startMs: 300, endMs: 2_300},
    {text: "Houve uma improvisação.", startMs: 4_000, endMs: 5_800},
    {text: "A última parte continua.", startMs: 7_000, endMs: 9_500},
  ],
  words: [
    ["A", 300, 450], ["primeira", 460, 900], ["frase", 920, 1_300], ["termina.", 1_320, 2_300],
    ["Houve", 4_000, 4_400], ["uma", 4_420, 4_600], ["improvisação.", 4_620, 5_800],
    ["A", 7_000, 7_150], ["última", 7_160, 7_600], ["parte", 7_620, 8_000], ["continua.", 8_020, 9_500],
  ].map(([text, startMs, endMs]) => ({text: String(text), startMs: Number(startMs), endMs: Number(endMs), confidence: .96})),
};

test("audio scenes follow semantic sentence gaps and cover measured timestamps", () => {
  const scenes = segmentNarration(recording, {minSeconds: 2, targetSeconds: 3, maxSeconds: 4});
  assert.equal(scenes.length, 3);
  assert.equal(scenes[0]!.startMs, 0);
  assert.equal(scenes.at(-1)!.endMs, recording.durationMs);
  assert(scenes.every(({startMs, endMs}) => endMs > startMs));
  assert(scenes[1]!.startMs < 4_000 && scenes[1]!.endMs > 5_800);
  assert(scenes.some(({text}) => text.includes("improvisação")));
});

test("imported numbered visuals can receive unique ordered intervals across the complete recording", () => {
  const scenes = segmentNarrationByCount(recording, 5);
  assert.equal(scenes.length, 5);
  assert.equal(scenes[0]!.startMs, 0);
  assert.equal(scenes.at(-1)!.endMs, recording.durationMs);
  assert(scenes.every((scene, index) => scene.endMs > scene.startMs && (!index || scenes[index - 1]!.endMs === scene.startMs)));
  assert(scenes.map(({text}) => text).join(" ").includes("improvisação"));
  assert.throws(() => segmentNarrationByCount(recording, recording.words.length + 1), /only .* timestamped words/u);
});

test("audio remains source of truth while script omissions and improvisations are reported", () => {
  const alignment = alignScriptToAudio("A primeira frase termina. A última parte continua.", recording, "a".repeat(64));
  assert.equal(alignment.sourceOfTruth, "recorded-audio");
  assert.equal(alignment.originalScriptSha256, "a".repeat(64));
  assert(alignment.additionalSpokenWords.includes("Houve"));
  assert(alignment.warnings.some((warning) => warning.includes("improvisation")));
  assert.equal(alignScriptToAudio(undefined, recording).status, "no-original-script");
});
