import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const home = mkdtempSync(join(tmpdir(), "dvs-application-services-"));
process.env.DVS_WORKSPACE = home;
const { createApplicationServices } = await import("../src/production/phase2/application.ts");
const { configSchema, createProject } = await import("../src/production/phase2/config.ts");
const { outputTargets } = await import("../src/production/phase2/planning.ts");
const app = createApplicationServices();

test("application config metadata is dynamic, typed and never includes credential values", () => {
  const oldKey = process.env.GOOGLE_AI_API_KEY;
  process.env.GOOGLE_AI_API_KEY = "test-secret-must-not-escape";
  try {
    const result = app.providers.configuration();
    const serialized = JSON.stringify(result);
    assert(!serialized.includes("test-secret-must-not-escape"));
    assert.equal(result.data?.google.credentialAvailable, true);
    assert.deepEqual(result.data?.outputTargets, outputTargets);
    assert(result.data?.textModels.some((model: {id: string}) => model.id === "gemini-3.5-flash-lite"));
    assert(result.data?.templates.some((template: {id: string}) => template.id === "historical-documentary"));
    assert(result.data?.inputTypes.includes("audio"));
    assert(result.data?.audioProcessingPresets.some((preset: {id: string}) => preset.id === "documentary"));
  } finally {
    if (oldKey === undefined) delete process.env.GOOGLE_AI_API_KEY;
    else process.env.GOOGLE_AI_API_KEY = oldKey;
  }
});

test("service contract validates configuration and reports actionable validation errors", () => {
  const invalid = app.providers.validateProject({id: "Bad ID", topic: ""});
  assert.equal(invalid.status, "blocked");
  assert(invalid.validationErrors.some(({path}) => path === "id"));
  assert(invalid.validationErrors.some(({path}) => path === "topic"));
  const valid = app.providers.validateProject({id: "valid-contract", topic: "A sufficiently long topic"});
  assert.equal(valid.status, "completed");
  assert.equal(valid.validationErrors.length, 0);
});

test("provider connection checks use the selected project configuration and can restrict remote scope", async () => {
  const selected: {config:unknown;scope?:{providerIds?:readonly string[]}}[] = [];
  const checkedApp = createApplicationServices({providerChecks: async (config, scope) => {
    selected.push({config,scope});
    return [{id: "ollama", available: true, requirement: "mocked", selected: true}];
  }});
  const created = checkedApp.project.create({id: "provider-check-project", topic: "Project-scoped provider check"}, home);
  assert.equal(created.status, "completed");
  const updated = checkedApp.projectConfiguration.update("provider-check-project", {llmProvider: "ollama",ollamaEndpoint:"http://127.0.0.1:11435",ollamaModel:"qwen3:8b",imageProvider:"comfyui",comfyuiEndpoint:"http://127.0.0.1:8190",comfyuiCheckpoint:"local-model.safetensors"});
  assert.equal(updated.status, "completed",JSON.stringify(updated));
  const result = await checkedApp.providers.checkConnections("provider-check-project",["google-ai"]);
  assert.equal(result.status, "completed");
  assert.equal(result.data?.[0]?.id, "ollama");
  assert.equal(selected.length, 1);
  assert.deepEqual(selected[0]!.scope,{providerIds:["google-ai"]});
  const selectedConfig=selected[0]!.config as {providers:{llm:string;model:string;ollamaEndpoint:string;comfyui:{endpoint:string;checkpoint:string};comfyuiEndpoint:string;comfyuiCheckpoint:string}};
  assert.equal(selectedConfig.providers.llm, "ollama");
  assert.equal(selectedConfig.providers.model,"qwen3:8b");assert.equal(selectedConfig.providers.ollamaEndpoint,"http://127.0.0.1:11435");
  assert.equal(selectedConfig.providers.comfyui.endpoint,"http://127.0.0.1:8190");assert.equal(selectedConfig.providers.comfyui.checkpoint,"local-model.safetensors");
  assert.equal((await checkedApp.providers.checkConnections(undefined,["pexels"])).status,"blocked");
  assert.equal(await checkedApp.providers.checkConnections("missing-provider-check-project").then((response) => response.status), "failed");
  assert.equal(selected.length, 1, "invalid projects must fail before any provider check runs");
});

test("new projects inherit configured local Ollama and ComfyUI defaults without provider requests",()=>{
  const saved=app.generalSettings.update({llmProvider:"ollama",ollamaEndpoint:"http://127.0.0.1:11436",ollamaModel:"llama3.2:3b",imageProvider:"comfyui",comfyuiEndpoint:"http://127.0.0.1:8191",comfyuiCheckpoint:"installed.safetensors"});assert.equal(saved.status,"completed",JSON.stringify(saved));assert.equal(app.generalSettings.get().data?.llmProvider,"ollama");
  try{const created=app.project.create({id:"local-provider-defaults",topic:"Local provider defaults"},home);assert.equal(created.status,"completed",JSON.stringify(created));const config=app.project.get("local-provider-defaults").data!;assert.equal(config.providers.llm,"ollama",JSON.stringify({providers:config.providers,settings:app.generalSettings.get().data}));assert.equal(config.providers.model,"llama3.2:3b");assert.equal(config.providers.ollamaEndpoint,"http://127.0.0.1:11436");assert.equal(config.providers.image,"comfyui");assert.equal(config.providers.comfyui?.endpoint,"http://127.0.0.1:8191");assert.equal(config.providers.comfyui?.checkpoint,"installed.safetensors");}
  finally{app.generalSettings.reset();}
});

test("preflight and persisted jobs share resolved provider defaults and project overrides",()=>{
  const previous=app.generalSettings.get().data!;
  try{
    app.generalSettings.update({llmProvider:"ollama",ollamaModel:"gemma4:e4b",imageProvider:"illustration",ttsProvider:"piper",ttsVoice:"pt_BR-cadu-medium"});
    const prepared=app.project.prepare({id:"prepared-defaults",topic:"Prepared provider defaults"});
    assert.equal(prepared.status,"completed");
    assert.equal(prepared.data?.providers.model,"gemma4:e4b");
    assert.equal(prepared.data?.providers.voice,"pt_BR-cadu-medium");
    const created=app.project.create(prepared.data,home);
    assert.equal(created.data?.config.providers.model,prepared.data?.providers.model);
    const override=app.project.prepare({id:"override-defaults",topic:"Explicit provider selection",providers:{llm:"ollama",model:"qwen3.5:4b",tts:"kokoro"}});
    assert.equal(override.data?.providers.model,"qwen3.5:4b");
    assert.equal(override.data?.providers.voice,undefined);
  }finally{app.generalSettings.update(previous);}
});

test("application planning covers input modes and composes independent outputs without provider calls", () => {
  const config = configSchema.parse({id: "service-plan", topic: "A production plan"});
  const script = join(home, "script.txt");
  const audio = join(home, "audio.wav");
  const board = join(home, "board.json");
  writeFileSync(script, "Narration supplied by the user.");
  writeFileSync(audio, "fixture audio");
  writeFileSync(board, "[]");
  const ideaPlan = app.production.plan(config, ["preview-video"]);
  assert.equal(ideaPlan.status, "completed");
  assert(ideaPlan.data?.requiredStages.includes("research"));
  const scriptOnly = app.production.plan(config, ["script"], {script});
  assert.deepEqual(scriptOnly.data?.requiredStages, ["script"]);
  const audioVideo = app.production.plan(config, ["preview-video"], {audio, script});
  assert(audioVideo.data?.requiredStages.includes("transcription"));
  assert(audioVideo.data?.requiredStages.includes("alignment"));
  assert(!audioVideo.estimatedResourceConsumption.some(({operation}) => operation.includes("tts")));
  const storyboard = app.production.plan(config, ["storyboard"], {storyboard: board});
  assert.deepEqual(storyboard.data?.requiredStages, ["storyboard"]);
  const multiOutput = app.production.plan(config, ["script", "thumbnail", "youtube-titles"] as const, {script});
  assert.deepEqual(multiOutput.data?.requestedOutputs, ["script", "thumbnail", "youtube-titles"]);
  assert(!multiOutput.data?.requiredStages.includes("narration"));
  assert(!multiOutput.data?.requiredStages.includes("preview"));
});

test("preflight detects missing personal material and attaches catalog research for storytelling",()=>{
  const personal=configSchema.parse({id:"personal-preflight",topic:"Game design e a importância do GDD",
    scriptTemplate:{templateId:"personal-experience"}});
  const blocked=app.production.plan(personal,["script"]);
  assert.equal(blocked.status,"blocked");
  assert(blocked.blockingIssues.some(issue=>issue.includes("relato pessoal")));
  const supplied={...personal,scriptTemplate:{...personal.scriptTemplate,creatorInformation:"Quando trabalhei no meu primeiro jogo, eu precisei revisar o GDD com a equipe depois de um teste."}};
  assert.equal(app.production.plan(supplied,["script"]).status,"completed");
  const vietnam=configSchema.parse({id:"storytelling-preflight",topic:"A história do início da guerra do Vietnã",
    scriptTemplate:{templateId:"storytelling"}});
  const plan=app.production.plan(vietnam,["script"]);
  assert.equal(plan.status,"completed");
  assert(plan.data?.requiredStages.includes("research-validation"));
  const direct=app.production.plan({...vietnam,scriptTemplate:{...vietnam.scriptTemplate,templateId:"storytelling"}},["final-video"]);
  assert(direct.data?.requiredStages.includes("research"));
});

test("long audio plans estimate visual scene count and Gemini storyboard request batches", () => {
  const source = join(home, "long-audio.mp3");
  writeFileSync(source, "fixture path; FFprobe fallback uses configured measured duration");
  const config = configSchema.parse({id: "long-audio-plan", topic: "Long audio", duration: 770, providers: {llm: "gemini"},
    inputs: {narrationAudio: source}, audioProduction: {visualMinSeconds: 4, visualTargetSeconds: 8, visualMaxSeconds: 15}});
  const plan = app.production.plan(config, ["preview-video", "youtube-metadata"]);
  assert.equal(plan.data?.localProcessing.visualAssetCount, 97);
  const storyboard = plan.estimatedResourceConsumption.find(({operation}) => operation === "storyboard-and-image-prompts");
  assert.equal(storyboard?.requests, 7);
  assert.equal(plan.estimatedResourceConsumption.find(({operation}) => operation === "youtube-metadata")?.requests, 1);
});

test("CLI and application services share project, template and batch operations", async () => {
  const created = app.project.create({id: "service-project", topic: "A local service project"}, home);
  assert.equal(created.status, "completed");
  assert.equal(app.project.get("service-project").data?.id, "service-project");
  assert(app.project.list().data?.some((project) => project.id === "service-project"));
  const presets = app.audio.processingPresets().data as {id: string}[];
  assert(presets.some(({id}) => id === "natural"));
  const chosen = app.audio.setProcessingPreset("service-project", "cinematic");
  assert.equal(chosen.data?.narrationProcessing.preset, "cinematic");
  assert.equal(app.project.get("service-project").data?.narrationProcessing.preset, "cinematic");
  const cli = await import("../src/production/phase2/cli.ts");
  const logs: string[] = [], originalLog = console.log;
  console.log = (...values: unknown[]) => { logs.push(values.join(" ")); };
  try {
    await cli.phaseMain(["audio", "preset", "list"]);
    assert((JSON.parse(logs.join("\n")) as {id: string}[]).some(({id}) => id === "documentary"));
    logs.length = 0;
    await cli.phaseMain(["audio", "preset", "set", "--project", "service-project", "--preset", "natural"]);
    assert.equal((JSON.parse(logs.join("\n")) as {narrationProcessing: {preset: string}}).narrationProcessing.preset, "natural");
  } finally { console.log = originalLog; }
  const template = app.templates.get("historical-documentary");
  assert.equal(template.data?.id, "historical-documentary");
  const custom = app.templates.duplicate("custom", "service-copy", "Service copy");
  assert.equal(custom.data?.version, 1);
  assert.equal(app.templates.get("service-copy", 1).data?.id, "service-copy");
  app.templates.delete("service-copy");
  assert.equal(app.batches.parse("One idea\nAnother idea", "ideas.txt").data?.items.length, 2);
  assert.equal(app.batches.validateDefaults({outputs: ["script"]}).status, "completed");
});

test("service execution emits structured artifact and stage events with a local user script", async () => {
  const project = createProject({id: "service-script", topic: "Local script execution", inputs: {}}, home).config;
  const script = join(home, "source-script.txt");
  writeFileSync(script, "Texto original de narração para o teste local.");
  const events: string[] = [];
  const unsubscribe = app.subscribe((event) => events.push(event.type));
  try {
    const result = await app.production.runTargets(project, "youtube", ["script"], {script});
    assert.equal(result.status, "completed");
    assert.equal((result.data as {state?: string}).state, "Completed");
    assert(result.generatedOutputs.some(({path}) => Boolean(path && readFileSync(path, "utf8").includes("Texto original"))));
    assert(events.includes("stage-started"));
    assert(events.includes("artifact-generated"));
    assert(events.includes("job-completed"));
  } finally { unsubscribe(); }
});

test("failed script jobs can be corrected without changing other jobs or starting production",()=>{
  const config=configSchema.parse({id:"repair-personal",topic:"Game design and the GDD",scriptTemplate:{templateId:"personal-experience"}});
  assert.equal(app.project.create(config,home).status,"completed");
  const job={id:"repair-job",batchId:"repair-batch",projectId:config.id,topic:config.topic,outputs:["script" as const],
    format:"youtube" as const,priority:0,approvalPolicy:"inherited" as const,approvalStages:[],config,input:{},fingerprint:"original"};
  assert.equal(app.batches.create({outputs:["script"],format:"youtube",policy:"sequential"},[job],"repair-batch").status,"completed");
  assert.equal(app.batches.repairScript("repair-batch","repair-job",{templateId:"storytelling",version:1}).status,"blocked");
  // Mark the job failed without invoking any provider.
  return import("../src/production/phase2/batch.ts").then(({BatchStore})=>{
    const store=new BatchStore();
    try{store.setJob("repair-batch","repair-job","Failed",{message:"Missing personal experience"});}finally{store.close();}
    assert.equal(app.batches.repairScript("repair-batch","repair-job",{templateId:"personal-experience",version:1,creatorInformation:"Minha experiência é boa."}).status,"blocked");
    assert.equal(app.batches.repairScript("repair-batch","repair-job",{templateId:"storytelling",version:1}).status,"completed");
    const repaired=app.batches.get("repair-batch").data!.jobs[0]!;
    assert.equal(repaired.state,"Failed");
    assert.equal(repaired.config.scriptTemplate.templateId,"storytelling");
    assert.equal(app.project.get(config.id).data?.scriptTemplate.templateId,"storytelling");
  });
});
