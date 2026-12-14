import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const home = mkdtempSync(join(tmpdir(), "dvs-templates-"));
process.env.DVS_WORKSPACE = home;
const {configSchema} = await import("../src/production/phase2/config.ts");
const {planProduction} = await import("../src/production/phase2/planning.ts");
const {presetTemplates, ScriptTemplateStore, generateTemplateScript, exportScriptContent, removeUnsupportedSentences, validatorReasonRepeatsSupportingEvidence, validatorReasonIsStyleOnly, textContainsNarrationSentence, productionMetaNarrationSentences} =
  await import("../src/production/phase2/script-templates.ts");

test("local fact-check cleanup removes only exact unsupported sentences and preserves protected narration",()=>{
  const result=removeUnsupportedSentences(["Supported claim. The president sat alone, without a source. Another supported fact."],
    ["The president sat alone, without a source."],new Set(["Protected hook."]));
  assert.deepEqual(result.narration,["Supported claim.","Another supported fact."]);
  assert.deepEqual(result.removed,["The president sat alone, without a source."]);
  const protectedResult=removeUnsupportedSentences(["This generated opening hook is not supported."],["This generated opening hook is not supported."],
    new Set(["This generated opening hook is not supported."]));
  assert.deepEqual(protectedResult.removed,[]);assert.deepEqual(protectedResult.protectedClaims,["This generated opening hook is not supported."]);
  assert.deepEqual(removeUnsupportedSentences(["On August fourth, a second report emerged."],["August fourth"]).removed,
    ["On August fourth, a second report emerged."]);
  assert.deepEqual(removeUnsupportedSentences(["By the following spring, U.S. troops departed the region."],["troops departed."]).removed,
    ["By the following spring, U.S. troops departed the region."]);
  assert.deepEqual(removeUnsupportedSentences(["On that evening, the record remained uncertain."],["On that"]).matchedClaims,[],
    "a vague validator fragment must not match a sentence as an unsupported fact");
  assert.equal(textContainsNarrationSentence("One factual sentence. A second one?","A second one?"),true);
  assert.equal(textContainsNarrationSentence("The U.S. policy changed. Another sentence.","The U.S. policy changed."),true);
});

test("spoken script validation rejects leaked prompt and schema instructions",()=>{
  assert.deepEqual(productionMetaNarrationSentences(["The treaty was signed in 1973.",
    "factIdsListedInNarrationIdsListOrArrayFormatIfPresent and return exact assigned fact IDs.",
    "The war's legacy remains contested."]),["factIdsListedInNarrationIdsListOrArrayFormatIfPresent and return exact assigned fact IDs."]);
  assert.deepEqual(productionMetaNarrationSentences(["The JSON field \"sourceIds\": should not be spoken."]),
    ["The JSON field \"sourceIds\": should not be spoken."]);
  assert.deepEqual(productionMetaNarrationSentences(["The sources establish the sequence of events."]),[]);
});

test("local fact-check ignores a validator reason that says its cited fact explicitly states the same claim",()=>{
  assert.equal(validatorReasonRepeatsSupportingEvidence(
    "French forces remained stationed in the South, while Ho Chi Minh's forces controlled the North.",
    "Contradicts f30 which states 'French forces remained in the South and Ho Chi Minh's forces controlled the North'."),true);
  assert.equal(validatorReasonRepeatsSupportingEvidence("French forces controlled the North.",
    "Contradicts f30 which states 'French forces remained in the South and Ho Chi Minh's forces controlled the North'."),false);
  assert.equal(validatorReasonIsStyleOnly("Date format is non-standard, though fact f14 supports the date and event."),true);
  assert.equal(validatorReasonIsStyleOnly("This claim is unsupported because f14 does not support the date."),false);
});

test("template persistence keeps historical versions and supports duplicate/import/export", () => {
  const database = join(home, "templates.sqlite");
  let store = new ScriptTemplateStore(database);
  const custom = store.create({...presetTemplates.find(({id}) => id === "custom")!, id: "review-template", name: "Review format"});
  assert.equal(custom.version, 1);
  const updated = store.update(custom.id, {description: "Updated without rewriting old scripts"});
  assert.equal(updated.version, 2);
  assert.deepEqual(store.versions(custom.id).map(({version})=>version),[2,1]);
  assert.equal(store.get(custom.id, 1)?.description, "");
  assert.equal(store.get(custom.id, 2)?.description, "Updated without rewriting old scripts");
  const duplicate = store.duplicate(custom.id, "review-copy", "Review copy");
  assert.equal(duplicate.version, 1);
  const exported = store.export(custom.id, 1);
  assert.equal(store.validate(exported).id, custom.id);
  store.close();
  store = new ScriptTemplateStore(database);
  assert.equal(store.get(custom.id)?.version, 2);
  const imported = store.import({...exported, id: "review-import", name: "Imported review"});
  assert.equal(imported.version, 1);
  store.delete(custom.id);
  assert.equal(store.get(custom.id), undefined);
  assert.equal(store.get(custom.id, 1)?.id, custom.id);
  assert.equal(store.list().some(item=>item.id===custom.id),false);
  assert.equal(store.list({includeArchived:true}).find(item=>item.id===custom.id)?.active,0);
  assert.equal(store.get(custom.id,undefined,true)?.version,2);
  assert.equal(store.restore(custom.id).version,2);
  assert.equal(store.list().find(item=>item.id===custom.id)?.active,1);
  assert.deepEqual(store.versions(custom.id).map(({version})=>version),[2,1]);
  store.close();
});

test("historical script template can seed a new immutable revision without changing its prior versions or generated script",async()=>{
  const store=new ScriptTemplateStore(join(home,"history-revision.sqlite"));
  const original=store.create({...presetTemplates.find(({id})=>id==="custom")!,id:"history-revision",name:"History revision"});
  const scripted={sections:[{templateSectionId:"opening",heading:"Opening",narration:["Texto de roteiro já aprovado."],factIds:[]},{templateSectionId:"main",heading:"Main",narration:["Conteúdo original preservado."],factIds:[]},{templateSectionId:"close",heading:"Conclusion",narration:["Encerramento existente."],factIds:[]}],intermediateHooks:[],narrativeQuestions:[]};
  const config=configSchema.parse({id:"historical-revision-test",topic:"Teste de revisão",scriptTemplate:{templateId:original.id,version:1}});
  const generated=await generateTemplateScript(config,original,undefined,new AbortController().signal,{provider:"gemini",async generate(){return {output:scripted,usage:{promptTokenCount:1}};}});
  const scriptPath=join(home,"projects","historical-revision-test","script.txt");mkdirSync(join(home,"projects","historical-revision-test"),{recursive:true});writeFileSync(scriptPath,exportScriptContent(generated.draft,generated.structured).cleanText);
  const approvedScript=readFileSync(scriptPath,"utf8");
  const edited=store.update(original.id,{description:"Newer editorial direction"});
  assert.equal(edited.version,2);
  const basedOnOld=store.reviseFromVersion(original.id,1);
  assert.equal(basedOnOld.version,3);
  assert.equal(basedOnOld.description,original.description);
  assert.equal(store.get(original.id,1)?.description,original.description);
  assert.equal(store.get(original.id,2)?.description,"Newer editorial direction");
  assert.equal(store.get(original.id,3)?.description,original.description);
  assert.equal(readFileSync(scriptPath,"utf8"),approvedScript);
  assert.throws(()=>store.reviseFromVersion(original.id,99),/Template version not found/u);
  store.delete(original.id);
  assert.throws(()=>store.reviseFromVersion(original.id,1),/Active template not found/u);
  store.close();
});

test("presets validate and CrazyDev Opinion never requires invented creator anecdotes", () => {
  assert.equal(presetTemplates.length, 11);
  const crazy = presetTemplates.find(({id}) => id === "crazydev-opinion")!;
  const sections = crazy.sections.map(({id}) => id);
  assert.deepEqual(sections, ["opening-hook", "topic-introduction", "creator-introduction", "opening-cta", "context",
    "main-discussion", "intermediate-hooks", "personal-experiences", "reflection", "conclusion", "audience-question", "closing-cta"]);
  assert.equal(crazy.sections.find(({id}) => id === "personal-experiences")?.required, false);
  assert.equal(crazy.sections.find(({id}) => id === "creator-introduction")?.required, false);
  assert.deepEqual(presetTemplates.map(({id}) => id), ["historical-documentary", "mystery-documentary", "technology-explained",
    "crazydev-opinion", "personal-experience", "tutorial", "top-10", "news-analysis", "storytelling", "youtube-shorts", "custom"]);
});

test("template generation produces opening hook, three intermediate hooks and clean narration without CTAs", async () => {
  const base = presetTemplates.find(({id}) => id === "custom")!;
  const store = new ScriptTemplateStore(join(home, "generation.sqlite"));
  const template = store.create({...base, id: "three-hooks", name: "Three hooks", hooks: {
    policy: "fixed-intermediate-count", intermediateCount: 3, intermediateTypes: ["question", "curiosity-gap"]},
    cta: {opening: false, intermediate: false, closing: false}});
  const output = {sections: [
    {templateSectionId: "opening", heading: "Abertura", narration: ["Uma pergunta conduz esta história."], factIds: []},
    {templateSectionId: "main", heading: "Desenvolvimento", narration: ["O contexto ajuda a compreender o tema."], factIds: []},
    {templateSectionId: "close", heading: "Conclusão", narration: ["A resposta encerra a narrativa."], factIds: []},
  ], openingHook: {type: "opening-hook", text: "E se a explicação mais conhecida estiver incompleta?"},
  intermediateHooks: [
    {type: "question", text: "Que detalhe muda essa leitura?", afterSectionId: "opening"},
    {type: "curiosity-gap", text: "Há outro elemento que amplia o contexto.", afterSectionId: "main"},
    {type: "question", text: "Como essa evidência se conecta ao desfecho?", afterSectionId: "main"},
  ], narrativeQuestions: []};
  const config = configSchema.parse({id: "template-generation", topic: "Uma história de teste", language: "pt",
    scriptTemplate: {targetDurationSeconds: 60, speakingRateWpm: 130}});
  let requests = 0;
  const llm = {provider: "gemini" as const, async generate() { requests++; return {output, usage: {promptTokenCount: 1}}; }};
  const generated = await generateTemplateScript(config, template, undefined, new AbortController().signal, llm);
  assert.equal(requests, 1);
  assert.equal(generated.structured.hooks.intermediate.length, 3);
  assert.equal(generated.structured.hooks.opening?.type, "opening-hook");
  assert.equal(generated.structured.cta.spoken.length, 0);
  const exported = exportScriptContent(generated.draft, generated.structured);
  assert(exported.cleanText.includes("Uma pergunta conduz esta história."));
  assert(!exported.cleanText.includes("[EDITORIAL"));
  assert(!exported.cleanText.includes("inscreva-se"));
  assert(exported.markdown.includes("[EDITORIAL: opening-hook]"));
  store.close();
});

test("large Groq documentary scripts use a fact-assigned outline and bounded per-section requests",async()=>{
  const {estimateCloudRequestTokens}=await import("../src/production/phase2/cloud-llm.ts");
  const template=presetTemplates.find(({id})=>id==="historical-documentary")!;
  const config=configSchema.parse({id:"quota-batched-script",topic:"A sourced historical documentary",language:"en",duration:600,
    scriptTemplate:{speakingRateWpm:150},providers:{llm:"groq",model:"openai/gpt-oss-120b",maxOutputTokens:3000},researchAssessment:{preferredFactCount:7}});
  const facts=Array.from({length:12},(_,index)=>({id:`verified-fact-${index+1}`,heading:{pt:`Fato ${index+1}`,en:`Fact ${index+1}`,es:`Hecho ${index+1}`},
    copy:{pt:`Descrição verificada e rastreável ${index+1}.`,en:`Verified and traceable detail ${index+1}.`,es:`Detalle verificado y trazable ${index+1}.`},
    sourceIds:[`source-${index%3+1}`],motif:(['departure','signal','earth','sound'] as const)[index%4]}));
  const research={topic:config.topic,sources:Array.from({length:3},(_,index)=>({id:`source-${index+1}`,title:`Fonte ${index+1}`,
    publisher:"Public institution",url:`https://example.org/source-${index+1}`})),verified:facts,narrativeFacts:facts,speculation:[],candidates:[],supportingContext:[],
    coverageAreas:[{id:"postwar",title:"Postwar and legacy",factIds:["verified-fact-12"]}],approvedDisputedClaims:[],excludedClaims:[],conflicts:[],decisions:[],warnings:Array.from({length:100},(_,index)=>`Reviewed research quality notice ${index+1}: additional context is preserved in the source catalog.`),
    assessment:{status:"SufficientWithWarnings",dimensions:{},coveredAreas:[],warnings:[],recommendations:[],narrativeFactCount:facts.length,unresolvedConflicts:0}} as unknown as Parameters<typeof generateTemplateScript>[2];
  const calls:{task?:string;maxOutputTokens?:number;prompt:string;schema?:object;systemInstruction?:string}[]=[];let validationCount=0;
  const llm={async generate(prompt:string,_signal:AbortSignal,schema?:object,request?:{task?:string;maxOutputTokens?:number;systemInstruction?:string}){
    calls.push({task:request?.task,maxOutputTokens:request?.maxOutputTokens,prompt,...(schema?{schema}:{}),...(request?.systemInstruction?{systemInstruction:request.systemInstruction}:{})});const input=JSON.parse(prompt) as Record<string,unknown>;
    if(request?.task==="narrativeStructure"){
      const selected=(input.facts as [string,string][]).map(([id])=>facts.find((fact)=>fact.id===id)!);
      const assignments=new Map<string,string[]>();for(const [index,fact] of selected.entries()){const section=fact.id==="verified-fact-12"?template.sections.find(({id})=>id==="legacy")!:template.sections[(index%(template.sections.length-2))+1]!;
        assignments.set(section.id,[...(assignments.get(section.id)??[]),fact.id]);}
      return {output:{sectionFactPlans:template.sections.map(({id})=>({templateSectionId:id,factIds:assignments.get(id)??[]})),
        openingHook:{type:"opening-hook",text:"Que evidência permite compreender esta história?",questionId:"orphan-question"},
        closingHook:{type:"closing-hook",text:"Esta documentação também delimita o que permanece em aberto."},
        intermediateHooks:[{type:"curiosity-gap",text:"A sequência revela outra dimensão do tema.",afterSectionId:"context"},
          {type:"anticipation",text:"O desfecho ajuda a explicar o legado.",afterSectionId:"development"}],
        narrativeQuestions:[{id:"unresolved-test-question",question:"Qual evidência mudou o rumo?",openedInSectionId:"context",
          resolvedInSectionId:"context",resolutionSummary:"A mesma seção não é uma resolução posterior."}]},usage:{totalTokens:20}};
    }
    if(request?.task==="scriptGeneration"){
      const sectionPlans=input.sectionPlans as {section:{id:string;name:string};factIds:string[]}[];
      return {output:{sections:sectionPlans.map(({section,factIds})=>({templateSectionId:section.id,heading:section.name,
        narration:factIds.length?[`Esta seção explica evidência verificada sobre ${section.name.toLocaleLowerCase()}.`]:section.id==="opening"?["Qual pergunta pode guiar esta história?"]:[],factIds}))},usage:{totalTokens:40}};
    }
    if(request?.task==="scriptValidation")return {output:{unsupportedSectionIds:validationCount++===0?["context"]:[]},usage:{totalTokens:8}};
    if(request?.task==="scriptRevision")return {output:{sections:[{id:"context",narration:["Contexto revisado, limitado à evidência verificada e às suas fontes."]}]},usage:{totalTokens:18}};
    throw new Error(`Unexpected task ${request?.task}`);
  }};
  const result=await generateTemplateScript(config,template,research,new AbortController().signal,llm);
  assert(result.warnings.some((warning)=>warning.includes("Removed dangling narrative-question reference")));
  assert.equal(calls[0]?.task,"narrativeStructure");
  const outline=JSON.parse(calls[0]!.prompt) as {facts:[string,string][];coverage:[string,string[]][]};
  assert(outline.facts.some(([id])=>id==="verified-fact-12"));
  assert.deepEqual(outline.coverage.find(([id])=>id==="postwar")?.[1],["verified-fact-12"]);
  const sectionPrompts=calls.filter(({task})=>task==="scriptGeneration").map(({prompt})=>JSON.parse(prompt) as {targetDurationSeconds:number;
    targetSpeakingRateWpm:number;sectionPlans:{section:{id:string};targetWordCount:number}[];narrativeContinuity?:{sectionId:string;summary:string}[]});
  assert.equal(sectionPrompts[0]?.targetDurationSeconds,600);
  assert((sectionPrompts[0]?.targetSpeakingRateWpm??0)>0);
  assert.equal(sectionPrompts.reduce((sum,prompt)=>sum+prompt.sectionPlans.reduce((sectionSum,section)=>sectionSum+section.targetWordCount,0),0),1500,
    "a 10-minute script at 150 WPM should target 1,500 words, not 1,800");
  assert(sectionPrompts.some(({sectionPlans})=>sectionPlans.some(({section,targetWordCount})=>section.id==="legacy"&&targetWordCount>0)));
  assert(sectionPrompts.some(({narrativeContinuity})=>Boolean(narrativeContinuity?.length)),"later section prompts should carry bounded continuity summaries");
  assert(result.structured.sections.find(({id})=>id==="legacy")?.factIds.includes("verified-fact-12"));
  assert((calls[0]?.prompt.length ?? Number.POSITIVE_INFINITY)<6000);
  assert.equal(calls.filter(({task})=>task==="scriptGeneration").length,template.sections.length);
  assert.equal(calls.filter(({task})=>task==="scriptValidation").length,3);
  const revision=JSON.parse(calls.find(({task})=>task==="scriptRevision")!.prompt) as {sections:{id:string}[]};
  assert.deepEqual(revision.sections.map(({id})=>id),["context"]);
  assert.equal(result.structured.sections.find(({id})=>id==="context")?.spokenText,"Contexto revisado, limitado à evidência verificada e às suas fontes. A sequência revela outra dimensão do tema.");
  assert.equal(result.structured.sections.find(({id})=>id==="development")?.spokenText,"Esta seção explica evidência verificada sobre main narrative. O desfecho ajuda a explicar o legado.");
  assert(calls.every(({task,maxOutputTokens})=>maxOutputTokens===undefined||maxOutputTokens<=(task==="narrativeStructure"?900:1200)));
  for(const call of calls.filter(({task})=>task==="scriptGeneration")){
    const parsedPrompt=JSON.parse(call.prompt) as {sectionPlans:{section:{id:string};factIds:string[]}[]};
    const allowed=parsedPrompt.sectionPlans[0]!.factIds;
    const sectionSchema=(call.schema as {properties:{sections:{items:{properties:{factIds:{items?:{enum?:string[]};maxItems?:number}}}}}}).properties.sections.items.properties.factIds;
    if(allowed.length)assert.deepEqual(sectionSchema.items?.enum,allowed);
    else assert.equal(sectionSchema.maxItems,0);
    assert(estimateCloudRequestTokens({prompt:call.prompt,
      ...(call.systemInstruction?{systemInstruction:call.systemInstruction}:{}),...(call.schema?{schema:call.schema}:{}),maxOutputTokens:call.maxOutputTokens}).totalTokens<=6000);
  }
  assert.equal(result.structured.sections.length,template.sections.length);
  assert.deepEqual(result.structured.sections.find(({id})=>id==="opening")?.factIds,[]);
  assert((result.structured.sections.find(({id})=>id==="conclusion")?.factIds.length??0)>0);
  assert.equal(result.structured.hooks.closing,undefined);
  assert(result.warnings.some((warning)=>warning.includes("selected template does not configure one")));
  assert.equal(result.structured.narrativeQuestions.length,0);
  assert(result.warnings.some((warning)=>warning.includes("unresolved-test-question")));
  assert.equal(result.structured.factualReview.warnings.some((warning)=>warning.includes("12 of 12")),false);
  assert(result.draft.usage && typeof result.draft.usage==="object");
});

test("purely personal templates require user material instead of inventing life events", async () => {
  const config = configSchema.parse({id: "personal-empty", topic: "A personal story"});
  const template = presetTemplates.find(({id}) => id === "personal-experience")!;
  const llm = {provider: "ollama" as const, async generate() { throw new Error("generation must not begin without personal material"); }};
  await assert.rejects(generateTemplateScript(config, template, undefined, new AbortController().signal, llm), /user-provided personal experience details/);
});

test("a no-research script template plans only script generation and does not schedule audio or video", () => {
  const store = new ScriptTemplateStore();
  const custom = presetTemplates.find(({id}) => id === "personal-experience")!;
  const template = store.create({...custom, id: "personal-no-research", name: "Personal without research"});
  const config = configSchema.parse({id: "script-template-plan", topic: "A user-provided experience", scriptTemplate: {templateId: template.id, version: 1}});
  const plan = planProduction(config, ["script"]);
  assert(plan.requiredStages.includes("script"));
  assert(!plan.requiredStages.includes("research"));
  assert(!plan.requiredStages.some((stage) => ["narration", "storyboard", "assets", "preview", "render"].includes(stage)));
  assert.equal(plan.estimatedApiUsage.length, 0);
  store.close();
});

test("CLI template commands create, list, version, duplicate, validate, export and import", async () => {
  const cli = await import("../src/production/phase2/cli.ts");
  const logs: string[] = [];
  const original = console.log;
  console.log = (...values: unknown[]) => { logs.push(values.join(" ")); };
  const invoke = async (...args: string[]) => { logs.length = 0; await cli.phaseMain(["template", ...args]); return logs.join("\n"); };
  const exportedFile = join(home, "cli-template.json");
  try {
    await invoke("create", "--name", "CLI Test");
    let listed = JSON.parse(await invoke("list")) as {id: string}[];
    assert(listed.some(({id}) => id === "cli-test"));
    const path = join(home, ".studio", "script-templates.sqlite");
    const store = new ScriptTemplateStore(path);
    const data = store.export("cli-test"); store.close();
    const edited = {...data, description: "Version two"};
    const editFile = join(home, "edited-template.json");
    writeFileSync(editFile, JSON.stringify(edited));
    const updated = JSON.parse(await invoke("update", "cli-test", "--file", editFile));
    assert.equal(updated.template.version, 2);
    assert.equal(JSON.parse(await invoke("show", "cli-test", "--template-version", "1")).version, 1);
    assert.equal(JSON.parse(await invoke("duplicate", "cli-test", "--name", "CLI Copy", "--id", "cli-copy")).template.version, 1);
    assert.equal(JSON.parse(await invoke("validate", "--file", editFile)).valid, true);
    await invoke("export", "cli-test", "--output", exportedFile, "--template-version", "1");
    assert(existsSync(exportedFile));
    const importDoc = {...JSON.parse(readFileSync(exportedFile, "utf8")), id: "cli-import"};
    writeFileSync(exportedFile, JSON.stringify(importDoc));
    assert.equal(JSON.parse(await invoke("import", "--file", exportedFile)).template.id, "cli-import");
    assert.equal(JSON.parse(await invoke("delete", "cli-import")).deleted, "cli-import");
    listed = JSON.parse(await invoke("list")) as {id: string}[];
    assert(!listed.some(({id}) => id === "cli-import"));
  } finally { console.log = original; }
});
