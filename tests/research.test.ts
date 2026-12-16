import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { configSchema } from "../src/production/phase2/config.ts";
import { checkOllama, checkSearxng, createLlm, createSearch, localProviderDiagnostics, unloadOllamaModel } from "../src/production/phase2/adapters.ts";
import { investigate, validateResearch, draftScript, makeStoryboard } from "../src/production/phase2/research.ts";
import { AwaitingApproval } from "../src/production/phase2/runner.ts";

const signal = new AbortController().signal;

test("curated thematic catalogs resolve the requested subject without mixing unrelated claims", async () => {
  for (const [catalog, topic, expected] of [
    ["heroes-comics", "Batman", "batman-debut"],
    ["heroes-comics", "Homem-Aranha", "spider-debut"],
    ["football-clubs", "Palmeiras", "palmeiras-founded"],
    ["football-clubs", "Corinthians", "corinthians-final"],
    ["modern-wars", "Guerra da Coreia", "korea-armistice"],
    ["modern-wars", "Primeira Guerra Mundial", "wwi-period"],
    ["space-science", "Marte", "mars-year"],
  ]) {
    const config = configSchema.parse({id: "catalog-test", topic, catalog: fileURLToPath(new URL("../projects/" + catalog + ".json", import.meta.url))});
    const result = await investigate(config, signal);
    assert(result.verified.some(({id}) => id === expected), topic);
    assert(result.verified.every(({sourceIds}) => sourceIds.every(id => result.sources.some(source => source.id === id))));
  }
});

test("catalog builds sourced, distinct scripts and storyboards in three languages", async () => {
  for (const language of ["es", "en", "pt"]) {
    const config = configSchema.parse({ id: "test", topic: "Voyager", language, duration: 180 });
    const evidence = validateResearch(config, await investigate(config, signal));
    const draft = await draftScript(config, evidence, signal);
    const board = makeStoryboard(config, draft);
    assert.equal(board.length, 16);
    assert.equal(new Set(board.map(({ id }) => id)).size, board.length);
    assert(board.every(({ sourceIds, narration }) => sourceIds.length && narration.length));
    assert.equal(draft.language, language);
  }
});

test("Brazil WWII catalog resolves the count discrepancy without hiding source definitions", async () => {
  const brief = JSON.parse(readFileSync(fileURLToPath(new URL("../projects/brazil-wwii.json", import.meta.url)), "utf8"));
  const config = configSchema.parse({...brief, catalog: fileURLToPath(new URL("../projects/brazil-wwii-catalog.json", import.meta.url))});
  const evidence = await investigate(config, signal);
  assert.equal(evidence.sources.length, 5);
  assert(evidence.verified.some(({id}) => id === "vargas-1945"));
  const validated = validateResearch(config, evidence);
  assert.equal(validated.assessment.status, "SufficientWithWarnings");
  assert.equal(validated.assessment.narrativeFactCount, 24);
  assert.equal(validated.assessment.coveredAreas.filter(({covered}) => covered).length, 7);
  assert.deepEqual(validated.conflicts.map(({key, severity, nature, status, strategy}) => ({key, severity, nature, status, strategy})),
    [{key: "merchant-attack-deaths", severity: "minor", nature: "numerical-discrepancy", status: "resolved", strategy: "supported-approximation"}]);
  assert.deepEqual(validated.excludedClaims.map(({fact}) => fact.id), ["attacks-toll", "funag-attacks-toll"]);
  assert.equal(validated.approvedDisputedClaims[0]?.copy.pt.includes("perto de mil"), true);
  assert(validated.decisions[0]?.rationale.includes("sem calcular média"));
  assert.doesNotThrow(() => validateResearch({...config, researchReviewPolicy: "strict"}, validated));
  assert.throws(() => validateResearch({...config, researchReviewPolicy: "manual"}, validated), AwaitingApproval);
  const unresolvedMinor = {...validated, conflicts: validated.conflicts.map((conflict) => ({...conflict, status: "unresolved" as const}))};
  assert.doesNotThrow(() => validateResearch(config, unresolvedMinor));
  const unresolvedModerate = {...unresolvedMinor, conflicts: unresolvedMinor.conflicts.map((conflict) => ({...conflict, severity: "moderate" as const}))};
  assert.throws(() => validateResearch({...config, researchReviewPolicy: "strict"}, unresolvedModerate), AwaitingApproval);
  const critical = {...validated, conflicts: validated.conflicts.map((conflict) => ({...conflict, status: "unresolved" as const, severity: "critical" as const}))};
  assert.throws(() => validateResearch(config, critical), AwaitingApproval);
  let generationPayload: Record<string, unknown> | undefined;
  const llm = {provider: "gemini" as const, generate: async (prompt: string, _signal: AbortSignal, _schema?: object,
    options?: {task?: string}) => {
    const payload = JSON.parse(prompt) as Record<string, unknown>;
    if (options?.task === "scriptGeneration") {
      generationPayload = payload;
      return {output: {sections: validated.narrativeFacts.map(({id, heading, copy}) => ({factId: id,
        heading: heading.pt, paragraphs: [copy.pt]}))}};
    }
    return {output: {unsupportedFactIds: []}};
  }};
  const draft = await draftScript(config, validated, signal, llm);
  assert.equal((generationPayload?.supportingContext as unknown[]).length, 3);
  assert((generationPayload?.sourceReferences as unknown[]).length === 5);
  assert((generationPayload?.excludedClaims as unknown[]).length === 2);
  assert.equal((generationPayload?.approvedDisputedClaims as unknown[]).length, 1);
  assert((generationPayload?.conflictResolutionDecisions as unknown[]).length === 1);
  assert(draft.sections.some(({id}) => id === "merchant-attack-nearly-thousand"));
  const spokenScript = draft.sections.flatMap(({paragraphs}) => paragraphs).join(" ");
  assert(!spokenScript.includes("982") && !spokenScript.includes("976"));
});

test("research quantity is a quality signal, not a duration-based blocker", async () => {
  const config = configSchema.parse({id: "voyager-long", topic: "Voyager", duration: 600});
  const evidence = validateResearch(config, await investigate(config, signal));
  const draft = await draftScript(config, evidence, signal);
  assert.equal(draft.sections.length, evidence.narrativeFacts.length);
  assert.equal(draft.durationAssessment.targetSeconds, 600);
  assert.equal(draft.durationAssessment.recommendShorterVideo, true);
  assert(draft.durationAssessment.recommendation?.includes("verified contextual research"));
  const preferred = configSchema.parse({id: "voyager-preferred-count", topic: "Voyager", duration: 60,
    researchAssessment: {preferredFactCount: 100}});
  const belowPreference = await investigate(preferred, signal);
  assert.equal(validateResearch(preferred, belowPreference).assessment.status, "AdditionalResearchRecommended");
});

test("visual bible is included in distinct historical shot prompts", async () => {
  const config = configSchema.parse({id: "test", topic: "Voyager", duration: 180,
    visualBible: {artDirection: "Quiet archival illustration", colorPalette: ["navy", "brass"],
      lightingStyle: "low-key directional light", cameraStyle: "patient documentary framing", historicalPeriod: "1977",
      environments: ["deep space"], recurringCharacters: [], consistencyRequirements: ["keep one muted palette"],
      negativePromptRules: ["no readable lettering", "no fake NASA insignia"]}});
  const evidence = validateResearch(config, await investigate(config, signal));
  const board = makeStoryboard(config, await draftScript(config, evidence, signal));
  assert.equal(new Set(board.slice(0, 8).map(({composition}) => composition)).size, 8);
  assert(board.every(({imagePrompt, historicalReconstruction}) => imagePrompt.includes("Quiet archival illustration") &&
    imagePrompt.includes("no fake NASA insignia") && imagePrompt.includes("AI-generated conceptual reconstruction") && historicalReconstruction));
});

test("mocked search yields candidates, while invented model claims are rejected", async () => {
  const fetcher: typeof fetch = async () => Response.json({ results: [
    { title: "Search result", url: "https://example.org/claim", content: "Unverified" },
    { title: "Bad", url: "file:///data" },
  ] });
  const adapter = createSearch("searxng", fetcher);
  const config = configSchema.parse({ id: "test", topic: "Unknown topic", duration: 60 });
  const result = await investigate(config, signal, adapter);
  assert.equal(result.candidates.length, 1);
  assert.throws(() => validateResearch(config, result), AwaitingApproval);
  const voyager = { ...config, topic: "Voyager" };
  const evidence = await investigate(voyager, signal);
  const allExceptOne = evidence.narrativeFacts.slice(1).map(({id}) => id);
  await assert.rejects(draftScript(voyager, evidence, signal, {
    generate: async () => ({ output: { factIds: ["spurious", ...allExceptOne] } }),
  }), /unverified evidence/);
});

test("SearXNG probes real result format and reports disabled JSON separately from an empty engine response", async () => {
  const origin = "http://127.0.0.1:8888/metasearch/";
  const ok: typeof fetch = async (input, options) => {
    const endpoint = new URL(String(input));
    assert.equal(endpoint.pathname, "/metasearch/search");
    assert.equal(endpoint.searchParams.get("q"), "SearXNG");
    assert.equal(endpoint.searchParams.get("format"), "json");
    assert.equal(endpoint.searchParams.get("language"), "en-US");
    assert.equal(new Headers(options?.headers).get("accept"), "application/json");
    return Response.json({ results: [{ title: "SearXNG docs", url: "https://docs.searxng.org/" }] });
  };
  assert.deepEqual(await checkSearxng(origin, ok), {
    available: true, endpoint: origin.slice(0, -1), results: 1, requirement: "Live JSON search returned results",
  });
  const disabled: typeof fetch = async () => new Response("", { status: 403 });
  assert.match((await checkSearxng(origin, disabled)).requirement, /Enable json in search\.formats/);
  const empty: typeof fetch = async () => Response.json({ results: [] });
  const unavailable = await checkSearxng(origin, empty);
  assert.equal(unavailable.available, false);
  assert.match(unavailable.requirement, /No usable results/);
});

test("SearXNG applies the project language and keeps web candidates separate from approved evidence", async () => {
  const testConfig = configSchema.parse({ id: "test", topic: "Voyager", language: "pt",
    providers: { search: "searxng", searchUrl: "http://127.0.0.1:8888" } });
  const reviewed = await investigate({ ...testConfig, providers: { ...testConfig.providers, search: "catalog" } }, signal);
  const fetcher: typeof fetch = async (input) => {
    const parameters = new URL(String(input)).searchParams;
    assert.equal(parameters.get("language"), "pt-BR");
    assert.equal(parameters.get("categories"), "general");
    return Response.json({ results: [
      { title: "Reviewed source", url: reviewed.sources[0].url },
      { title: "<b>New source</b>", content: "<em>Unreviewed</em>", url: "https://example.org/potential-source" },
    ] });
  };
  const adapter = createSearch("searxng", fetcher, {}, {
    baseUrl: testConfig.providers.searchUrl, language: testConfig.language,
  });
  const search = await investigate(testConfig, signal, adapter);
  assert.deepEqual(search.verified, reviewed.verified);
  assert.equal(search.candidates.length, 1);
  assert.equal(search.candidates[0].title, "New source");
  assert.equal(search.candidates[0].excerpt, "Unreviewed");
});

test("Ollama inventory distinguishes an installed model, a missing model and an offline server", async () => {
  const inventory: typeof fetch = async (input) => {
    assert.equal(new URL(String(input)).pathname, "/api/tags");
    return Response.json({ models: [{ name: "llama3.1:8b" }] });
  };
  assert.deepEqual(await checkOllama("llama3.1:8b", inventory), {
    available: true, model: "llama3.1:8b", models: ["llama3.1:8b"],
    requirement: "Installed model llama3.1:8b",
  });
  assert.equal((await checkOllama("not-installed", inventory)).available, false);
  let inspectedEndpoint="";const customInventory:typeof fetch=async(input)=>{inspectedEndpoint=new URL(String(input)).origin;return Response.json({models:[{name:"local-qwen"}]});};
  assert.equal((await checkOllama("local-qwen",customInventory,"http://127.0.0.1:11435")).available,true);assert.equal(inspectedEndpoint,"http://127.0.0.1:11435");
  const closed: typeof fetch = async () => { throw new TypeError("connection refused"); };
  assert.match((await checkOllama("llama3.1:8b", closed)).requirement, /inventory unavailable/);
});

test("local provider diagnostics probe loopback endpoints and return only health counts",async({mock})=>{
  const requests:string[]=[];mock.method(globalThis,"fetch",async(input:string|URL|Request)=>{const url=new URL(String(input));requests.push(url.origin+url.pathname);
    if(url.pathname==="/api/tags")return Response.json({models:[{name:"local-qwen"}]});
    if(url.pathname==="/object_info/CheckpointLoaderSimple")return Response.json({CheckpointLoaderSimple:{input:{required:{ckpt_name:[["local-model.safetensors"],{}]}}}});
    throw new Error("Unexpected local diagnostic request: "+url.pathname);
  });
  const config=configSchema.parse({id:"local-diag",topic:"Local diagnostics",providers:{llm:"ollama",model:"local-qwen",ollamaEndpoint:"http://127.0.0.1:11434",image:"comfyui",comfyuiEndpoint:"http://localhost:8188",comfyuiCheckpoint:"local-model.safetensors"}});
  const result=await localProviderDiagnostics(config);assert.equal(result.ollama.checked,true);assert.equal(result.ollama.reachable,true);assert.equal(result.ollama.modelCount,1);assert.equal(result.ollama.selectedModelAvailable,true);
  assert.equal(result.comfyui.checked,true);assert.equal(result.comfyui.reachable,true);assert.equal(result.comfyui.modelCount,1);assert.equal(result.comfyui.selectedModelAvailable,true);assert.equal(requests.length,3);
  assert.ok(requests.includes("http://127.0.0.1:11434/api/tags"));assert.ok(requests.includes("http://localhost:8188/object_info/CheckpointLoaderSimple"));
  assert.ok(requests.includes("http://localhost:8188/object_info/UNETLoader"));
});

test("local provider diagnostics skip non-loopback hosts without network requests",async({mock})=>{
  let calls=0;mock.method(globalThis,"fetch",async()=>{calls++;throw new Error("Remote diagnostic probes must be skipped");});
  const config=configSchema.parse({id:"remote-diag",topic:"Remote diagnostics",providers:{llm:"ollama",model:"remote-model",ollamaEndpoint:"https://example.com:11434",image:"comfyui",comfyuiEndpoint:"https://example.net:8188",comfyuiCheckpoint:"remote.safetensors"}});
  const result=await localProviderDiagnostics(config);assert.equal(calls,0);assert.equal(result.ollama.checked,false);assert.equal(result.comfyui.checked,false);assert.equal(result.ollama.modelCount,null);assert.equal(result.comfyui.modelCount,null);
});

test("Ollama LLM requests use the project endpoint override and return natural-language text without forcing JSON",async()=>{
  const requested:string[]=[];let body:Record<string,unknown>|undefined;
  const fetcher:typeof fetch=async(input,init)=>{requested.push(String(input));body=JSON.parse(String(init?.body));return Response.json({message:{content:"An English documentary opening."},prompt_eval_count:3,eval_count:2,load_duration:11});};
  const llm=createLlm("ollama","qwen3.5:4b",fetcher,"http://127.0.0.1:11437");const result=await llm.generate("Write an opening",new AbortController().signal,undefined,{systemInstruction:"Write clearly.",temperature:0.65,maxOutputTokens:777});
  assert.equal(result.output,"An English documentary opening.");assert.equal(new URL(requested[0]!).origin,"http://127.0.0.1:11437");assert.equal(new URL(requested[0]!).pathname,"/api/chat");
  assert.equal(body?.format,undefined);assert.equal(body?.options && (body.options as {num_predict:number}).num_predict,777);assert.equal(body?.options && (body.options as {num_ctx:number}).num_ctx,4096);assert.equal(body?.options && (body.options as {temperature:number}).temperature,0.65);assert.equal((body?.messages as {role:string}[])[0]?.role,"system");
  assert.equal(body?.think,false,"Qwen/Gemma chat API must default to answer mode so thinking does not leave message.content empty");
});

test("Ollama streaming records first-token timing, generation usage and duration",async()=>{
  const fetcher:typeof fetch=async()=>new Response([
    JSON.stringify({message:{content:"Narrative "},done:false}),
    JSON.stringify({message:{content:"text."},done:false}),
    JSON.stringify({message:{content:""},done:true,prompt_eval_count:12,eval_count:4,prompt_eval_duration:1_000_000,eval_duration:2_000_000,total_duration:4_000_000,load_duration:1_000_000}),
  ].join("\n"),{headers:{"content-type":"application/x-ndjson"}});
  const llm=createLlm("ollama","local-qwen",fetcher,"http://127.0.0.1:11437");const result=await llm.generate("Write a sentence",new AbortController().signal);
  assert.equal(result.output,"Narrative text.");
  const usage=result.usage as {input:number;output:number;promptEvalDurationNs:number;evalDurationNs:number;totalDurationNs:number;loadDurationNs:number;timeToFirstTokenMs:number;requestDurationMs:number};
  assert.deepEqual({input:usage.input,output:usage.output,promptEvalDurationNs:usage.promptEvalDurationNs,evalDurationNs:usage.evalDurationNs,totalDurationNs:usage.totalDurationNs,loadDurationNs:usage.loadDurationNs},{input:12,output:4,promptEvalDurationNs:1_000_000,evalDurationNs:2_000_000,totalDurationNs:4_000_000,loadDurationNs:1_000_000});
  assert.ok(usage.timeToFirstTokenMs>=0);
  assert.ok(usage.requestDurationMs>=0);
});

test("ComfyUI GPU handoff unloads only the explicitly selected Ollama model and verifies release",async()=>{
  const calls:{path:string;method:string;body?:Record<string,unknown>}[]=[];let inventoryCalls=0;
  const fetcher:typeof fetch=async(input,init)=>{
    const path=new URL(String(input)).pathname;const method=String(init?.method??"GET");
    const body=init?.body?JSON.parse(String(init.body)) as Record<string,unknown>:undefined;calls.push({path,method,body});
    if(path==="/api/ps")return Response.json({models:inventoryCalls++===0?[{name:"qwen3.5:4b"}]:[]});
    if(path==="/api/generate")return Response.json({response:"",done:true});
    throw new Error("Unexpected Ollama resource request");
  };
  const result=await unloadOllamaModel("qwen3.5:4b","http://127.0.0.1:11435",fetcher,signal);
  assert.deepEqual(result,{model:"qwen3.5:4b",unloaded:true,alreadyReleased:false});
  assert.deepEqual(calls.map(({path,method})=>[path,method]),[["/api/ps","GET"],["/api/generate","POST"],["/api/ps","GET"]]);
  assert.equal(calls[1]?.body?.keep_alive,0);assert.equal(calls[1]?.body?.model,"qwen3.5:4b");
});

test("Ollama receives the verified fact IDs and preserves their selected order in the script", async () => {
  const config = configSchema.parse({ id: "test", topic: "Voyager", language: "pt", duration: 60,
    providers: { llm: "ollama", model: "llama3.1:8b" } });
  const evidence = validateResearch(config, await investigate(config, signal));
  const factIds = evidence.narrativeFacts.map(({ id }) => id).reverse();
  const chat: typeof fetch = async (input, init) => {
    assert.equal(new URL(String(input)).pathname, "/api/chat");
    assert.equal(init?.method, "POST");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, config.providers.model);
    assert.equal(body.stream, true);
    assert.equal(body.format.properties.factIds.minItems, 1);
    assert.equal(body.format.properties.factIds.maxItems, evidence.narrativeFacts.length);
    assert.deepEqual(body.format.properties.factIds.items.enum, evidence.narrativeFacts.map(({ id }) => id));
    const prompt = JSON.parse(body.messages[0].content);
    assert.equal(prompt.facts[0].summary, evidence.narrativeFacts[0].copy.pt);
    assert.equal(prompt.supportingContext.length, 0);
    assert.equal(prompt.approvedDisputedClaims.length, 0);
    return Response.json({ message: { content: JSON.stringify({ factIds }) }, prompt_eval_count: 100, eval_count: 40 });
  };
  const draft = await draftScript(config, evidence, signal, createLlm("ollama", config.providers.model, chat));
  assert.deepEqual(draft.sections.map(({ id }) => id), factIds);
  assert(draft.sections.every(({ sourceIds }) => sourceIds.length > 0));
  assert.deepEqual({input:(draft.usage as {input:number}).input,output:(draft.usage as {output:number}).output}, { input: 100, output: 40 });
  assert.ok((draft.usage as {requestDurationMs:number}).requestDurationMs>=0);
});
