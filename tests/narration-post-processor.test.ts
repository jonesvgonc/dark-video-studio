import { strict as assert } from "node:assert";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";

const temp = mkdtempSync(join(tmpdir(), "dvs-narration-post-"));
process.env.DVS_WORKSPACE = temp;
const {NarrationPostProcessor, boundarySilence, classifyPause, narrationProcessingPresets, resolveNarrationProcessingPreset} =
  await import("../src/production/phase2/narration-post-processor.ts");
const {run, probe} = await import("../src/production/io.ts");

function fixture(file: string, leading = 0, tone = 1, trailing = 0, frequency = 440, volume = .25) {
  const inputs: string[] = [];
  const labels: string[] = [];
  const add = (source: string) => { const index = labels.length; inputs.push("-f", "lavfi", "-i", source); labels.push(`[${index}:a]`); };
  if (leading > 0) add(`anullsrc=r=24000:cl=mono:d=${leading}`);
  add(`sine=frequency=${frequency}:sample_rate=24000:duration=${tone}`);
  if (trailing > 0) add(`anullsrc=r=24000:cl=mono:d=${trailing}`);
  const toneIndex = leading > 0 ? 1 : 0;
  const filter = `${labels[toneIndex]}volume=${volume}[tone];` +
    [...labels.slice(0, toneIndex), "[tone]", ...labels.slice(toneIndex + 1)].join("") +
    `concat=n=${labels.length}:v=0:a=1[a]`;
  run("ffmpeg", ["-hide_banner", "-loglevel", "error", ...inputs, "-filter_complex", filter, "-map", "[a]", "-c:a", "pcm_s16le", file]);
  return file;
}

test("trims multi-second leading and trailing block silence while protecting speech boundaries", () => {
  const source = fixture(join(temp, "long-boundaries.wav"), 4, 1.5, 3);
  const sourceDuration = Number(probe(source).format?.duration);
  const processor = new NarrationPostProcessor(resolveNarrationProcessingPreset("documentary"));
  const output = join(temp, "long-boundaries-processed.wav");
  const report = processor.process(source, output);
  const resultDuration = Number(probe(output).format?.duration);
  assert(Math.abs(sourceDuration - 8.5) < .1);
  assert(report.before.leadingSeconds > 3.8);
  assert(report.before.trailingSeconds > 2.8);
  assert(report.removedLeadingSeconds > 3.5);
  assert(report.removedTrailingSeconds > 2.5);
  assert(resultDuration > 1.7 && resultDuration < 2.1);
  assert(existsSync(source));
});

test("keeps quiet boundary speech and natural short pauses", () => {
  const source = fixture(join(temp, "quiet.wav"), 0, 1, 0, 330, .15);
  const output = join(temp, "quiet-processed.wav");
  new NarrationPostProcessor(resolveNarrationProcessingPreset("natural")).process(source, output);
  assert(Math.abs(Number(probe(output).format?.duration) - 1) < .1);
  const intervals = boundarySilence(output, -50, .3);
  assert.equal(intervals.leadingSeconds, 0);
  assert.equal(intervals.trailingSeconds, 0);
  const options = resolveNarrationProcessingPreset("natural");
  assert.equal(classifyPause("A frase continua", "sem uma parada.", options).milliseconds, 150);
  assert.equal(classifyPause("Uma ideia termina.", "A próxima começa.", options).milliseconds, 300);
});

test("semantic pause presets are persistent, bounded and preserve intentional chapter pauses", () => {
  const presets = narrationProcessingPresets();
  assert.deepEqual(presets.map(({id}) => id), ["original", "natural", "dynamic", "documentary", "cinematic", "custom"]);
  for (const {options} of presets) assert(options.maxAutomaticBoundaryPauseMs <= 900);
  const cinematic = resolveNarrationProcessingPreset("cinematic");
  assert.equal(classifyPause("fim", "início", cinematic, "chapter").milliseconds, 1200);
  assert.equal(resolveNarrationProcessingPreset("original").trimLeadingSilence, false);
});

test("rejects missing or invalid audio rather than producing a silent narration artifact", () => {
  const processor = new NarrationPostProcessor(resolveNarrationProcessingPreset("natural"));
  assert.throws(() => processor.process(join(temp, "missing.wav"), join(temp, "missing-output.wav")));
  const empty = join(temp, "empty.wav");
  writeFileSync(empty, Buffer.alloc(0));
  assert.throws(() => boundarySilence(empty));
});
