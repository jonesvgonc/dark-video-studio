import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mock, test } from "node:test";

const temp = mkdtempSync(join(tmpdir(), "dvs-media-"));
process.env.DVS_WORKSPACE = temp;
const { configSchema } = await import("../src/production/phase2/config.ts");
const { draftFromUserText, draftScript, investigate, makeStoryboard } = await import("../src/production/phase2/research.ts");
const { context, registry } = await import("../src/production/phase2/graph.ts");
const { acquire, allocateTimeline, generateChatterboxSpeech, generateGeminiVoicePreview, generateSpeech, mixAudio, subtitles, detectAudio, splitSpeech,
  prepareImportedAudio } = await import("../src/production/phase2/media.ts");
const { chatterboxWorker } = await import("../src/production/phase2/chatterbox-provider.ts");
const { protectImportedAudioPeak } = await import("../src/production/phase2/finish.ts");
const { narrationVoice } = await import("../src/production/phase2/neural-speech.ts");
const { planGeminiTtsBlocks, resolveGeminiTtsSettings } = await import("../src/production/phase2/gemini-tts.ts");
const { ffmpeg, hashFile, probe, run } = await import("../src/production/io.ts");
const { Store } = await import("../src/production/store.ts");
const controls = { signal: new AbortController().signal, report() {} };

test("Gemini TTS uses registered models, Brazilian Portuguese settings and stable block identities", () => {
  const text = Array.from({ length: 20 }, (_, index) => `A evidência número ${index + 1} mudou a investigação.`);
  const board = [{ id: "scene-one", narration: text.slice(0, 10) }, { id: "scene-two", narration: text.slice(10) }];
  const config = configSchema.parse({ id: "gemini-test", topic: "História", language: "pt", duration: 180,
    providers: { tts: "gemini", googleTts: { voice: "Kore", blockDurationSeconds: 10 } } });
  const settings = resolveGeminiTtsSettings(config, {});
  assert.equal(settings.model, "gemini-3.8-flash-tts");
  assert.equal(settings.language, "pt-BR");
  assert.equal(settings.blockDurationSeconds, 10);
  const defaultSettings = resolveGeminiTtsSettings(configSchema.parse({ id: "default-tts", topic: "History", providers: { tts: "gemini" } }), {});
  assert.equal(defaultSettings.blockDurationSeconds, 120);
  const blocks = planGeminiTtsBlocks(board, config, settings);
  assert(blocks.length > 2);
  assert(blocks.every(({ text: chunk }) => chunk.endsWith(".")));
  const firstId = blocks[0].id;
  config.providers.googleTts.blockGenerations[firstId] = 1;
  const regenerated = planGeminiTtsBlocks(board, config, settings);
  assert.equal(regenerated[0].generation, 1);
  assert.deepEqual(regenerated.slice(1).map(({ id }) => id), blocks.slice(1).map(({ id }) => id));
  const english = configSchema.parse({ id: "english-test", topic: "History", language: "en", providers: { tts: "gemini" } });
  assert.equal(resolveGeminiTtsSettings(english, {}).language, "en-US");
  assert.throws(() => resolveGeminiTtsSettings(config, { GOOGLE_TTS_MODEL: "dashboard-display-name" }), /GOOGLE_TTS_MODEL/);
});

test("plans multi-request 3-minute and 10-minute narration within 120-second blocks", () => {
  const sentence = (index: number) => `No trecho ${index}, a equipe revisita os sons, as imagens e as mensagens registradas no disco dourado.`;
  const config = configSchema.parse({ id: "long-tts-test", topic: "Voyager", language: "pt", duration: 600,
    providers: { tts: "gemini", googleTts: { blockDurationSeconds: 120 } } });
  const settings = resolveGeminiTtsSettings(config, {});
  const threeMinute = planGeminiTtsBlocks([{ id: "scene-three", narration: Array.from({ length: 45 }, (_, i) => sentence(i)) }], config, settings);
  const tenMinute = planGeminiTtsBlocks([{ id: "scene-ten", narration: Array.from({ length: 150 }, (_, i) => sentence(i)) }], config, settings);
  assert(threeMinute.length >= 2);
  assert(tenMinute.length >= 5);
  assert(tenMinute.every(({ text }) => text.trim().split(/\s+/u).length <= 270));
  assert(tenMinute.every(({ text }) => text.endsWith(".")));
});

test("neural TTS keeps full Portuguese sentences and selects a voice for the project language", () => {
  const first = "O disco viajou no interior de uma capa de alumínio, que também guardava um cartucho e uma agulha.";
  const second = "Cada volta devia durar 3,6 segundos.";
  assert.deepEqual(splitSpeech([first + " " + second], "pt", true), [first, second]);
  const config = configSchema.parse({ id: "test", topic: "Voyager", providers: { tts: "kokoro" } });
  if (!process.env.DVS_KOKORO_BRIDGE) assert.equal(narrationVoice(config), "pf_dora");
});

test("duration allocation uses measured audio and preserves contiguous frames", () => {
  const durations = [{ id: "a", milliseconds: 6000 }, { id: "b", milliseconds: 10000 }];
  const timeline = allocateTimeline(durations, 20, 60);
  assert.equal(timeline.durationFrames, 1200);
  assert.equal(timeline.scenes[0].durationFrames, timeline.scenes[1].startFrame);
  assert(timeline.scenes[1].durationFrames > timeline.scenes[0].durationFrames);
});

test("empty template sections are excluded from the storyboard and narration timeline", () => {
  const config=configSchema.parse({id:"empty-template-section",topic:"A test topic",duration:30});
  const draft=draftFromUserText(config,"A spoken paragraph with actual narration.","user-provided");
  draft.sections.push({id:"intermediate-hooks",heading:"Intermediate hooks",paragraphs:[],facts:[],sourceIds:[],motif:draft.sections[0]!.motif});
  const board=makeStoryboard(config,draft);
  assert.equal(board.length,1);
  assert.equal(board.some(({id})=>id==="intermediate-hooks"),false);
});

test("imported narration is probed, converted to a separate PCM artifact, and keeps the source intact", () => {
  const source = join(temp, "recorded-source.ogg");
  run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=2.5",
    "-c:a", "libvorbis", source]);
  const originalHash = hashFile(source);
  const config = configSchema.parse({id: "audio-import-test", topic: "Narração gravada", language: "pt",
    inputs: {narrationAudio: source}, audioProduction: {transcriptionLanguage: "auto"}});
  const store = new Store(join(temp, "audio-import-store"), "tests");
  try {
    const prepared = prepareImportedAudio(store, config);
    assert.equal(hashFile(source), originalHash);
    assert.equal(prepared.source.codec, "vorbis");
    assert.equal(prepared.processed.codec, "pcm_s16le");
    assert.equal(prepared.processed.sampleRate, 24_000);
    assert.equal(prepared.processed.channels, 1);
    assert(Math.abs(prepared.seconds - 2.5) < .1);
    assert.notEqual(prepared.file, source);
    assert.equal(probe(source).format?.format_name?.includes("ogg"), true);
  } finally { store.close(); }
});

test("direct final protects an imported audio peak with fixed gain and preserves video frames", () => {
  const audio = join(temp,"hot-input.wav"), video = join(temp,"hot-final.mp4");
  ffmpeg(["-f","lavfi","-i","sine=frequency=440:duration=1","-af","volume=20dB","-c:a","pcm_s16le","-y",audio]);
  ffmpeg(["-f","lavfi","-i","color=c=black:s=640x360:r=30","-i",audio,"-t","1","-c:v","libx264","-pix_fmt","yuv420p","-c:a","aac","-y",video]);
  const manifest = {durationFrames:30,fps:30,formats:{youtube:{width:640,height:360}}} as never;
  const protection = protectImportedAudioPeak(video,audio,-2,manifest,"youtube");
  assert(protection.reductionDb < 0);
  assert(detectAudio(video).peakDb! < -.2);
  assert.equal(probe(video).streams.find(({codec_type})=>codec_type==="video")?.width,640);
});

test("Gemini preview WAV validation and cache replay use only one mocked TTS request", async () => {
  const store = new Store(join(temp, "tts-preview-store"), "tests");
  let requests = 0;
  const pcm = Buffer.alloc(24_000 * 2);
  for (let index = 0; index < pcm.length / 2; index++) {
    pcm.writeInt16LE(Math.round(Math.sin(index * Math.PI * 2 * 440 / 24_000) * 5000), index * 2);
  }
  const service = {generateSpeech: async () => {
    requests++;
    return {audio: pcm, mimeType: "audio/pcm", sampleRate: 24_000, channels: 1,
      usage: {promptTokens: 10, outputAudioTokens: 25, totalTokens: 35}};
  }} as never;
  const request = {text: "Teste curto de narração brasileira.", model: "gemini-3.8-flash-tts", voice: "Kore",
    language: "pt-BR" as const, style: "Natural documentary narration", store, service};
  try {
    const first = await generateGeminiVoicePreview({...request, output: join(temp, "gemini-smoke-first.wav")});
    const second = await generateGeminiVoicePreview({...request, output: join(temp, "gemini-smoke-second.wav")});
    assert.equal(first.cacheHit, false);
    assert.equal(second.cacheHit, true);
    assert.equal(requests, 1);
    assert.equal(probe(second.file).streams.find(({codec_type}) => codec_type === "audio")?.codec_name, "pcm_s16le");
    assert.equal(Math.round(second.durationSeconds), 1);
  } finally { store.close(); }
});

test("Chatterbox narration reuses unchanged blocks and selectively regenerates only the requested scene",async()=>{
  const store=new Store(join(temp,"chatterbox-cache-store"),"tests");let requests=0;
  const workerMock=mock.method(chatterboxWorker,"synthesize",async(request:{output:string})=>{
    requests++;run("ffmpeg",["-hide_banner","-loglevel","error","-f","lavfi","-i",`sine=frequency=${440+requests*10}:duration=1`,"-c:a","pcm_s16le","-y",request.output]);
    return{id:"mock-chatterbox",ok:true,sampleRate:24_000,peakLimited:false};
  });
  const config=configSchema.parse({id:"chatterbox-cache-test",topic:"Local cache validation",language:"pt",duration:20,providers:{tts:"chatterbox"}});
  const board=[{id:"scene-one",narration:["Este bloco deve permanecer em cache quando nada mudou."]}];
  try{
    const first=await generateChatterboxSpeech(store,config,board as never,controls);
    const cached=await generateChatterboxSpeech(store,config,board as never,controls);
    assert.equal(requests,1);assert.equal(first.parts[0]?.asset.sha256,cached.parts[0]?.asset.sha256);
    config.scenes["scene-one"]={generation:1};
    const regenerated=await generateChatterboxSpeech(store,config,board as never,controls);
    assert.equal(requests,2);assert.notEqual(first.parts[0]?.asset.sha256,regenerated.parts[0]?.asset.sha256);
  }finally{workerMock.mock.restore();store.close();}
});

test("builds real speech and a ducked mix, and regenerates only the selected visual", async () => {
  const config = configSchema.parse({ id: "media-test", topic: "Voyager", duration: 60 });
  const store = new Store(join(temp, "test-store"), "tests");
  try {
    const evidence = await investigate(config, controls.signal);
    const storyboard = makeStoryboard(config, await draftScript(config, evidence, controls.signal));
    const before = await acquire(store, config, storyboard, controls);
    const selected = storyboard[0].id;
    config.scenes[selected] = { generation: 1 };
    const after = await acquire(store, config, storyboard, controls);
    assert.notEqual(before.byScene[selected].ids[0], after.byScene[selected].ids[0]);
    assert.deepEqual(before.byScene[storyboard[1].id], after.byScene[storyboard[1].id]);
    const speech = generateSpeech(store, config, storyboard, controls);
    assert.notEqual(speech.seconds, config.duration);
    assert(speech.parts.every(({ startMs, endMs }) => startMs < endMs && endMs <= speech.seconds * 1000));
    const captionFiles = subtitles(config, speech, temp, controls);
    assert.equal(captionFiles.cues.length, speech.parts.length);
    assert.match(readFileSync(captionFiles.vtt, "utf8"), /^WEBVTT/);
    const mix = mixAudio(store, config, speech);
    assert(Math.abs(Number(probe(mix.file).format?.duration) - speech.seconds) < .1);
    assert((detectAudio(mix.file).peakDb ?? 0) <= -1);
  } finally { store.close(); }
});

test("recorded-audio narration uses the timestamped storyboard instead of rebuilding untimed scenes", async () => {
  const config = configSchema.parse({id: "recorded-audio-timestamp-board", topic: "Recorded narration", duration: 20,
    inputs: {narrationAudio: join(temp, "recorded.mp3")}});
  const text = "A gravação determina os tempos reais das cenas.";
  const script = draftFromUserText(config, text, "transcribed-audio");
  const storyboard = [{id: "audio-scene-001", narration: [text], spokenContent: text, audioStartMs: 0, audioEndMs: 10_000}];
  const preparation = {asset: {id: "recorded-audio", path: "recorded.wav", provider: "user-audio"},
    file: "recorded.wav", seconds: 10, source: {sha256: "a".repeat(64), format: "mp3", codec: "mp3",
      sampleRate: 44_100, channels: 2, durationSeconds: 10}, processed: {codec: "pcm_s16le", sampleRate: 48_000,
      channels: 1, durationSeconds: 10}, operations: []};
  const values = {script, storyboard, "audio-import": preparation,
    transcription: {text, language: "pt", durationMs: 10_000, segments: [{text, startMs: 0, endMs: 10_000}], words: []}};
  const get = (stage: string) => ({value: values[stage as keyof typeof values]}) as never;
  const stageContext = context(config, {} as never, "youtube");
  const result = await registry.narration.run(stageContext, get as never, controls);
  assert.deepEqual(result.value.scenes, [{id: "audio-scene-001", startFrame: 0, durationFrames: 300}]);
  assert.equal(result.value.providerDetails?.strategy, "imported-audio");
  const getWithoutStoryboard = (stage: string) => {
    if (stage === "storyboard") throw new Error("Dependency is unavailable: storyboard");
    return {value: values[stage as keyof typeof values]} as never;
  };
  const audioOnly = await registry.narration.run(stageContext, getWithoutStoryboard as never, controls);
  assert(audioOnly.value.scenes.length > 0);
  assert.equal(audioOnly.value.scenes[0]?.startFrame, 0);
  assert.equal(audioOnly.value.scenes.at(-1)!.startFrame + audioOnly.value.scenes.at(-1)!.durationFrames, 300);
});
