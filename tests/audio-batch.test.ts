import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, test } from "node:test";

const testWorkspace = mkdtempSync(join(tmpdir(), "dvs-audio-batch-tests-"));
process.env.DVS_WORKSPACE = testWorkspace;
const {ffmpeg, hashFile} = await import("../src/production/io.ts");
const {collectAudioPaths, inspectAudioFile, matchCompanionScript, structuredScriptToMarkdown} = await import("../src/production/phase2/audio-batch.ts");
after(() => { rmSync(testWorkspace, {recursive: true, force: true}); delete process.env.DVS_WORKSPACE; });

function makeAudio(file: string, codec?: string, frequency = 700) {
  mkdirSync(join(file, ".."), {recursive: true});
  ffmpeg(["-f", "lavfi", "-i", `sine=frequency=${frequency}:duration=0.45`, "-ac", "1", "-ar", "24000",
    ...(codec ? ["-c:a", codec] : []), "-y", file]);
}

test("audio discovery scans directories, validates supported containers and reports companion ambiguity", () => {
  const directory = mkdtempSync(join(tmpdir(), "dvs-audio-scan-"));
  try {
    const wav = join(directory, "topic.wav"), mp3 = join(directory, "episode.mp3"), m4a = join(directory, "episode.m4a");
    const aac = join(directory, "speech.aac");
    makeAudio(wav); makeAudio(mp3, "libmp3lame"); makeAudio(m4a, "aac"); makeAudio(aac, "aac");
    writeFileSync(join(directory, "topic.md"), "first");
    writeFileSync(join(directory, "topic.txt"), "second");
    writeFileSync(join(directory, "notes.docx"), "ignore");
    const discovered = collectAudioPaths({files: [wav], directories: [directory], baseDirectory: directory});
    assert.equal(discovered.files.length, 4, "explicit audio and directory scan should deduplicate the same path");
    assert.equal(discovered.ignored.length, 0, "unrelated directory files should be ignored");
    assert.equal(inspectAudioFile(mp3).valid, true);
    assert.equal(inspectAudioFile(m4a).valid, true);
    assert.equal(inspectAudioFile(aac).valid, true);
    const ambiguous = matchCompanionScript(wav);
    assert.equal(ambiguous.ambiguous, true);
    assert.equal(ambiguous.scriptPath, undefined);
    const bad = join(directory, "bad.wav"); writeFileSync(bad, "not audio");
    assert.equal(inspectAudioFile(bad).valid, false);
  } finally { rmSync(directory, {recursive: true, force: true}); }
});

test("structured companion scripts become clean Markdown while the JSON source remains independent", () => {
  const markdown = structuredScriptToMarkdown(JSON.stringify({topic: "Recorded topic", sections: [
    {heading: "Opening", narration: ["The original recorded narration is the timeline source."]},
  ]}));
  assert.match(markdown, /^# Recorded topic/u);
  assert.match(markdown, /## Opening/u);
  assert.match(markdown, /original recorded narration/u);
  assert.throws(() => structuredScriptToMarkdown("{broken"), /valid JSON/u);
});

test("audio batch preflight and import create independent projects without TTS, preserve inputs and isolate failures", async () => {
  const workspace = testWorkspace;
  const app = await import("../src/production/phase2/application.ts").then(({createApplicationServices}) => createApplicationServices());
  const {createProject, configPath, getConfig} = await import("../src/production/phase2/config.ts");
  const {readArtifactRegistry} = await import("../src/production/phase2/artifacts.ts");
  const directory = join(workspace, "recordings"); mkdirSync(directory, {recursive: true});
  const files = {
    overengineering: join(directory, "Overengineering.mp3"),
    structured: join(directory, "Structured.m4a"),
    plain: join(directory, "Plain.flac"),
    ambiguous: join(directory, "Ambiguous.wav"),
    collision: join(directory, "Collision.ogg"),
    duplicate: join(directory, "Overengineering-copy.mp3"),
    corrupt: join(directory, "Corrupt.wav"),
  };
  makeAudio(files.overengineering, "libmp3lame"); makeAudio(files.structured, "aac"); makeAudio(files.plain, "flac");
  makeAudio(files.ambiguous); makeAudio(files.collision, "libvorbis");
  copyFileSync(files.overengineering, files.duplicate);
  writeFileSync(files.corrupt, "invalid WAV bytes");
  writeFileSync(join(directory, "Overengineering.md"), "Automatically found script must be overridden.");
  writeFileSync(join(directory, "Overengineering.txt"), "Explicit companion wins.");
  writeFileSync(join(directory, "Structured.json"), JSON.stringify({topic: "Structured script", sections: [
    {heading: "Introduction", spokenText: "The actual recording remains authoritative."},
  ]}));
  writeFileSync(join(directory, "Ambiguous.md"), "first sidecar");
  writeFileSync(join(directory, "Ambiguous.txt"), "second sidecar");
  const collisionHash = hashFile(files.collision);
  const collisionId = `audio-collision-${collisionHash.slice(0, 8)}`;
  createProject({id: collisionId, topic: "Do not replace this project"}, workspace);
  const input = {files: [files.overengineering, files.duplicate], directories: [directory], baseDirectory: directory,
    items: [{audio: basename(files.overengineering), script: "Overengineering.txt", outputs: ["transcription", "preview-video"]}],
    defaults: {outputs: ["preview-video"], language: "pt", audioProcessingPreset: "original", llmProvider: "gemini",
      ttsProvider: "piper", visualProvider: "comfyui", visualPacing: {visualMinSeconds: 4, visualTargetSeconds: 8, visualMaxSeconds: 15}}};
  try {
    const preflight = app.batches.preflightAudio(input);
    assert.equal(preflight.status, "completed");
    assert.equal(preflight.data?.detectedAudioFiles, 7);
    assert.equal(preflight.data?.validFiles, 6);
    assert.equal(preflight.data?.duplicateFiles, 1);
    assert.equal(preflight.data?.uniqueProductionJobs, 5);
    assert.equal(preflight.data?.matchingScripts, 2, "manual script override and structured JSON companion are detected");
    assert.equal(preflight.data?.ambiguousCompanionScripts, 1);
    assert.equal(preflight.data?.invalidFiles.length, 1, "corrupt WAV does not stop other jobs");
    assert(preflight.data!.estimatedVisualScenes > 0);
    assert(preflight.data!.estimatedStorageBytes.generatedMediaMaximumBytes > preflight.data!.estimatedStorageBytes.sourceAudioActualBytes);
    assert(preflight.data!.requiredProviders.includes("Faster Whisper"));

    const imported = app.batches.importAudio(input);
    assert.equal(imported.status, "completed", JSON.stringify(imported));
    const importedData = imported.data as {batchId:string;jobs:Array<{id:string;projectId:string;topic:string;input:{audio?:string;script?:string};outputs:import("../src/production/phase2/planning.ts").OutputTarget[];
      config:import("../src/production/phase2/config.ts").Config}>;duplicateImportsSkipped:unknown[];preflight:{warnings:string[]}};
    assert.equal(importedData.jobs.length, 5);
    assert.equal(importedData.duplicateImportsSkipped.length, 1);
    assert.equal(getConfig(collisionId).topic, "Do not replace this project");
    const collisionJob = importedData.jobs.find((job) => job.topic === "Collision")!;
    assert.notEqual(collisionJob.projectId, collisionId, "collision gets a distinct project id");
    assert.match(collisionJob.projectId, /-2$/u);
    const explicitJob = importedData.jobs.find((job) => job.topic === "Overengineering")!;
    assert(explicitJob.input.script);
    assert(explicitJob.input.audio);
    assert.equal(hashFile(explicitJob.input.audio!), hashFile(files.overengineering), "user recording is imported byte-for-byte");
    assert.equal(hashFile(files.overengineering), hashFile(files.duplicate), "original and duplicate source remain untouched");
    assert(readArtifactRegistry(explicitJob.projectId).artifacts.some((artifact) => artifact.type === "source-audio" && artifact.contentHash === hashFile(files.overengineering)));
    const structuredJob = importedData.jobs.find((job) => job.topic === "Structured")!;
    const originalJson = readArtifactRegistry(structuredJob.projectId).artifacts.find((artifact) =>
      artifact.type === "script" && artifact.path.endsWith(".json"));
    assert(originalJson, "original structured script JSON is preserved as an imported user artifact");
    assert.match(readFileSync(structuredJob.input.script!, "utf8"), /actual recording remains authoritative/u);
    const ambiguousJob = importedData.jobs.find((job) => job.topic === "Ambiguous")!;
    assert.equal(ambiguousJob.input.script, undefined, "ambiguous auto-match is reported and no sidecar is silently selected");
    assert.equal(ambiguousJob.config.providers.transcription, "faster-whisper");
    assert.equal(ambiguousJob.config.narrationProcessing.preset, "original");
    assert.equal(ambiguousJob.config.inputs.narrationAudio, ambiguousJob.input.audio);
    assert(importedData.preflight.warnings.some((warning) => warning.includes("Ambiguous companion scripts")));
    const plan = app.production.plan(explicitJob.config, explicitJob.outputs, explicitJob.input).data!;
    assert(plan.requiredStages.includes("transcription"));
    assert(!plan.requiredProviders.some((provider) => /tts|piper/i.test(provider)), "audio-driven jobs must skip TTS");
    app.batches.progress(importedData.batchId, explicitJob.id, {stage: "transcription", state: "stage-progress", progress: .5});
    const resumed = app.batches.get(importedData.batchId).data as {jobs:Array<{id:string;progress?:{progress?:number}}>} | undefined;
    assert.equal(resumed?.jobs.find((job) => job.id === explicitJob.id)?.progress?.progress, .5,
      "stage progress persists in the batch database");
    assert(statSync(configPath(explicitJob.projectId)).size > 0);
    assert.equal(resumed?.jobs.length, 5, "batch jobs survive reopening the queue connection");
  } finally { /* Test workspace is removed by the file-level cleanup hook. */ }
});

test("audio batch CLI plans and imports through the application service without provider calls", async () => {
  const directory = join(testWorkspace, "cli-recordings"); mkdirSync(directory, {recursive: true});
  const audio = join(directory, "cli-sample.wav"); makeAudio(audio, undefined, 1100);
  const {phaseMain} = await import("../src/production/phase2/cli.ts");
  const original = console.log; const messages: string[] = []; console.log = (...values: unknown[]) => messages.push(values.join(" "));
  try {
    await phaseMain(["batch", "plan-audio", "--directory", directory, "--json"]);
    const plan = JSON.parse(messages.at(-1)!) as {status: string; data: {uniqueProductionJobs: number; requiredProviders: string[]}};
    assert.equal(plan.status, "completed"); assert.equal(plan.data.uniqueProductionJobs, 1, JSON.stringify(plan));
    assert(plan.data.requiredProviders.includes("Faster Whisper"));
    assert(!plan.data.requiredProviders.some((provider) => provider.toLowerCase().includes("tts")));
    messages.length = 0;
    await phaseMain(["batch", "import-audio", "--audio-file", audio, "--json"]);
    const imported = JSON.parse(messages.at(-1)!) as {status: string; data: {batchId: string; jobs: {projectId: string}[]}};
    assert.equal(imported.status, "completed"); assert(imported.data.batchId); assert.equal(imported.data.jobs.length, 1);
  } finally { console.log = original; }
});

test("audio batch import honors explicit selection and per-item edits", async () => {
  const app = await import("../src/production/phase2/application.ts").then(({createApplicationServices}) => createApplicationServices());
  const directory = join(testWorkspace, "selected-import"); mkdirSync(directory, {recursive: true});
  const first = join(directory, "first.wav"), second = join(directory, "second.wav");
  makeAudio(first, undefined, 430); makeAudio(second, undefined, 910);
  const defaults = {outputs:["preview-video"],language:"pt",visualProvider:"comfyui",audioProcessingPreset:"original",
    providers:{image:"comfyui",transcription:"faster-whisper"}};
  const preflight = app.batches.preflightAudio({baseDirectory:directory,files:[first,second],defaults});
  assert.equal(preflight.status,"completed",JSON.stringify(preflight));
  const jobs = (preflight.data as {jobs:Array<{projectId:string;topic:string;audioPath:string}>}).jobs;
  assert.equal(jobs.length,2);
  const selected = jobs[1]!;
  const imported = app.batches.importAudio({baseDirectory:directory,files:[first,second],defaults,selectedProjectIds:[selected.projectId],
    items:[{projectId:selected.projectId,audio:selected.audioPath,topic:"Edited selected title",language:"en",outputs:["transcription"]}]});
  assert.equal(imported.status,"completed",JSON.stringify(imported));
  const payload = imported.data as {jobs:Array<{projectId:string;topic:string;config:import("../src/production/phase2/config.ts").Config;outputs:string[]}>};
  assert.equal(payload.jobs.length,1);
  assert.equal(payload.jobs[0]!.projectId,selected.projectId);
  assert.equal(payload.jobs[0]!.topic,"Edited selected title");
  assert.equal(payload.jobs[0]!.config.language,"en");
  assert.deepEqual(payload.jobs[0]!.outputs,["transcription"]);
});
