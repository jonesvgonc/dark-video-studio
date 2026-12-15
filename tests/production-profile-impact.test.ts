import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const workspace=mkdtempSync(join(tmpdir(),"dvs-profile-impact-"));process.env.DVS_WORKSPACE=workspace;mkdirSync(join(workspace,".studio"),{recursive:true});
const {createApplicationServices}=await import("../src/production/phase2/application.ts");const app=createApplicationServices();
function seedArtifactChain(projectId:string){const output=join(workspace,"out",projectId,"phase2"),youtube=join(output,"youtube");mkdirSync(youtube,{recursive:true});for(const [path,content] of [[join(output,"research.json"),"{}"],[join(output,"script.md"),"script"],[join(output,"storyboard.json"),"{}"],[join(output,"assets.json"),"{}"],[join(output,"narration.wav"),"audio fixture"],[join(output,"subtitles.srt"),"1"],[join(output,"manifest.json"),"{}"],[join(youtube,"preview.mp4"),"preview"],[join(youtube,"quality-report.json"),"{}"]])writeFileSync(path,content);writeFileSync(join(output,"narration.json"),JSON.stringify({file:join(output,"narration.wav")}));return app.artifacts.sync(projectId,"youtube");}
test.after(()=>{rmSync(workspace,{recursive:true,force:true});delete process.env.DVS_WORKSPACE;});

test("existing-project profile changes require a preview and explicit confirmation",()=>{
  const created=app.project.create({id:"profile-impact-project",topic:"Keep project content",language:"en",duration:90},workspace);assert.equal(created.status,"completed");
  const scriptFixture=join(workspace,"existing-script.md");writeFileSync(scriptFixture,"Existing user script.");const imported=app.artifacts.import("profile-impact-project","script",scriptFixture);assert.equal(imported.status,"completed");
  assert.equal(seedArtifactChain("profile-impact-project").status,"completed");
  const made=app.productionProfiles.create({id:"profile-impact-test",name:"Profile impact test",category:"documentary",defaults:{language:"pt",duration:180,ttsProvider:"piper"}});assert.equal(made.status,"completed");
  const secondProject=app.project.create({id:"profile-impact-project-two",topic:"Second project",language:"en",duration:45},workspace);assert.equal(secondProject.status,"completed");
  const workspacePreview=app.configurationImpact.previewProfileAcrossProjects("profile-impact-test");assert.equal(workspacePreview.status,"completed");assert.equal(workspacePreview.data?.summary.projects,2);assert.equal(workspacePreview.data?.summary.affected,2);
  assert.equal(app.project.get("profile-impact-project-two").data?.language,"en","workspace impact preview must not mutate projects");
  const preview=app.productionProfiles.previewProject("profile-impact-project","profile-impact-test");assert.equal(preview.status,"completed");
  assert.equal(preview.data?.changedFields.includes("language"),true);assert.equal(preview.data?.changedFields.includes("duration"),true);
  assert.deepEqual(preview.data?.configDiff.filter(({field})=>field==="language"||field==="duration"),[
    {field:"language",before:"en",after:"pt"},{field:"duration",before:90,after:180},
  ]);
  assert.equal(preview.data?.requiresConfirmation,true);assert.equal(preview.data?.blockedWhileProjectRunning,false);
  const scriptImpact=preview.data?.artifactImpact.find(item=>item.artifactType==="script");assert.equal(scriptImpact?.changedFields.includes("language"),true);assert.equal(scriptImpact?.artifactId,(preview.data?.availableArtifacts.find(item=>item.type==="script")?.id));assert.deepEqual(scriptImpact?.dependencyArtifactIds,[]);
  const previewImpact=preview.data?.artifactImpact.find(item=>item.artifactType==="preview-video");assert.ok(previewImpact);assert.ok(previewImpact.dependencyArtifactIds.some(id=>id.startsWith("visual-assets:")));assert.ok(previewImpact.dependencyArtifactIds.some(id=>id.startsWith("narration-audio:")));assert.ok(previewImpact.dependencyArtifactIds.some(id=>id.startsWith("subtitles:")));
  const denied=app.productionProfiles.applyProject("profile-impact-project","profile-impact-test",undefined,false);assert.equal(denied.status,"blocked");
  assert.equal(app.project.get("profile-impact-project").data?.language,"en");
  const applied=app.productionProfiles.applyProject("profile-impact-project","profile-impact-test",undefined,true);assert.equal(applied.status,"completed");
  const final=app.project.get("profile-impact-project").data;assert.equal(final?.topic,"Keep project content");assert.equal(final?.language,"pt");assert.equal(final?.duration,180);
  assert.equal(final?.productionProfile?.id,"profile-impact-test");assert.equal((applied.data as {invalidatedOutputs:string[]}).invalidatedOutputs.includes("script"),true);
});

test("profile impact comparison exposes nested configuration changes across supported fields",()=>{
  const project=app.project.create({id:"profile-impact-cross-field",topic:"Cross-field profile preview",language:"pt",duration:75,style:"cinematic",fps:30,providers:{llm:"editorial",image:"illustration"}},workspace);assert.equal(project.status,"completed");
  const fields=["language","duration","audience","style","fps","videoTemplate","scriptTemplate","providers","visualSource","captions","narrationProcessing"];
  const profile=app.productionProfiles.create({id:"profile-impact-cross-field-profile",name:"Cross-field profile",category:"documentary",specifiedDefaults:["language","duration","audience","style","fps","videoTemplate","scriptTemplate","ttsProvider","imageProvider","visualPolicy","visualOrdering","subtitlePreset","audioProcessingPreset","qualityPreset","policy","llmProvider","googleTaskModels"],defaults:{format:"shorts",mode:"audio-images",language:"en",duration:150,audience:"developers",style:"investigative",fps:60,outputs:["preview-video"],scriptTemplate:{id:"historical-documentary",version:1},videoTemplate:{id:"shorts",version:1},ttsProvider:"piper",imageProvider:"comfyui",visualPolicy:"ImportedAssetsOnly",visualOrdering:"Sequential",subtitlePreset:"shorts",audioProcessingPreset:"natural",qualityPreset:{id:"balanced",version:1},policy:"preview-approval",llmProvider:"ollama",googleTaskModels:{scriptGeneration:"gemini-3.8-flash"}}});assert.equal(profile.status,"completed",JSON.stringify(profile));
  const preview=app.productionProfiles.previewProject("profile-impact-cross-field","profile-impact-cross-field-profile");assert.equal(preview.status,"completed",JSON.stringify(preview));
  const diff=preview.data?.configDiff??[];const names=diff.map(item=>item.field);for(const field of fields)assert.ok(names.includes(field),`expected full compare to show ${field}; actual: ${names.join(", ")}`);
  const providers=diff.find(item=>item.field==="providers");assert.deepEqual((providers?.before as {llm:string}).llm,"editorial");assert.deepEqual((providers?.after as {llm:string;tts:string;image:string;googleTaskModels:Record<string,string>}).llm,"ollama");
  assert.equal((providers?.after as {googleTaskModels:Record<string,string>}).googleTaskModels.scriptGeneration,"gemini-3.8-flash");
  const visual=diff.find(item=>item.field==="visualSource");assert.equal((visual?.after as {policy:string;ordering:string}).policy,"ImportedAssetsOnly");assert.equal((visual?.after as {policy:string;ordering:string}).ordering,"Sequential");
  assert.equal(app.project.get("profile-impact-cross-field").data?.language,"pt","preview must remain read only");
});

test("workspace profile impact includes persisted batch jobs and their artifact dependency references",()=>{
  const created=app.project.create({id:"batch-profile-impact",topic:"Batch dependency preview",language:"en",duration:75},workspace);assert.equal(created.status,"completed");
  const source=join(workspace,"batch-impact-script.md");writeFileSync(source,"Persistent batch source script.");const imported=app.artifacts.import("batch-profile-impact","script",source);assert.equal(imported.status,"completed");
  assert.equal(seedArtifactChain("batch-profile-impact").status,"completed");
  const config=app.project.get("batch-profile-impact").data!;
  const profile=app.productionProfiles.create({id:"batch-impact-profile",name:"Batch impact profile",category:"documentary",defaults:{language:"pt",duration:120}});assert.equal(profile.status,"completed");
  const batch=app.batches.create({outputs:["script"],format:"youtube",approvalPolicy:"inherited",policy:"sequential"},[{id:"batch-impact-job",batchId:"batch-impact-queue",projectId:config.id,topic:config.topic,outputs:["script"],format:"youtube",priority:0,approvalPolicy:"inherited",approvalStages:[],config,input:{},fingerprint:"batch-impact-fingerprint"}],"batch-impact-queue");assert.equal(batch.status,"completed");
  const preview=app.configurationImpact.previewProfileAcrossProjects("batch-impact-profile");assert.equal(preview.status,"completed");const data=preview.data as {batches:{batchId:string;jobId:string;changedFields:string[];artifactImpact:{artifactType:string;dependencyArtifactIds:string[]}[]}[];summary:{batchJobs:number;affectedBatchJobs:number}};
  assert.equal(data.summary.batchJobs,1);assert.equal(data.summary.affectedBatchJobs,1);assert.equal(data.batches[0]?.batchId,"batch-impact-queue");assert.equal(data.batches[0]?.jobId,"batch-impact-job");assert.equal(data.batches[0]?.changedFields.includes("language"),true);
  const scriptImpact=data.batches[0]?.artifactImpact.find(item=>item.artifactType==="script");assert.ok(scriptImpact);assert.deepEqual(scriptImpact.dependencyArtifactIds,[]);
  const previewImpact=data.batches[0]?.artifactImpact.find(item=>item.artifactType==="preview-video");assert.ok(previewImpact);assert.ok(previewImpact.dependencyArtifactIds.some(id=>id.startsWith("visual-assets:")));assert.ok(previewImpact.dependencyArtifactIds.some(id=>id.startsWith("narration-audio:")));assert.ok(previewImpact.dependencyArtifactIds.some(id=>id.startsWith("subtitles:")));
  const persisted=app.batches.get("batch-impact-queue").data as {jobs:{config:typeof config}[]};assert.equal(persisted.jobs[0]?.config.language,"en","impact preview must not mutate the frozen queued job");
});

test("saving a project as a Production Profile pins its versioned references without mutating the project",()=>{
  const created=app.project.create({id:"save-project-profile",topic:"Reusable local setup",language:"en",duration:120,style:"investigative",fps:60,visualQualityPresetRef:{id:"balanced",version:1},videoTemplate:{templateId:"documentary",version:1,overrides:{}}},workspace);assert.equal(created.status,"completed");
  const before=app.project.get("save-project-profile").data;
  const saved=app.productionProfiles.saveFromProject("save-project-profile",{id:"saved-local-profile",name:"Saved local profile",category:"documentary"});assert.equal(saved.status,"completed");
  const profile=saved.data as {defaults:{language:string;duration:number;style:string;fps:number;qualityPreset:{id:string;version:number};videoTemplate:{id:string;version:number}}};
  assert.equal(profile.defaults.language,"en");assert.equal(profile.defaults.duration,120);assert.equal(profile.defaults.style,"investigative");assert.equal(profile.defaults.fps,60);assert.deepEqual(profile.defaults.qualityPreset,{id:"balanced",version:1});assert.deepEqual(profile.defaults.videoTemplate,{id:"documentary",version:1});
  assert.deepEqual(app.project.get("save-project-profile").data,before);
});

test("saving a project as a profile blocks missing Quality Preset dependencies",()=>{
  const created=app.project.create({id:"save-project-profile-invalid",topic:"Invalid registry reference",visualQualityPresetRef:{id:"missing-quality",version:4}},workspace);assert.equal(created.status,"completed");
  const saved=app.productionProfiles.saveFromProject("save-project-profile-invalid",{id:"invalid-project-profile",name:"Invalid references"});assert.equal(saved.status,"blocked");assert.match(saved.blockingIssues.join(" "),/Image Quality Preset missing-quality v4 is unavailable/u);
  assert.equal(app.productionProfiles.get("invalid-project-profile").status,"failed");
});

test("project configuration edits persist per-field overrides and reset reveals inherited defaults",()=>{
  const created=app.project.create({id:"project-overrides-check",topic:"Project override test",duration:85,fps:60},workspace);assert.equal(created.status,"completed");
  const before=app.projectConfiguration.get("project-overrides-check");assert.equal(before.status,"completed");assert.equal((before.data as {provenance:Record<string,string>}).provenance.language,"application-defaults",JSON.stringify(before.data));
  const updated=app.projectConfiguration.update("project-overrides-check",{language:"en",duration:135});assert.equal(updated.status,"completed");const saved=app.project.get("project-overrides-check").data;assert.equal(saved?.language,"en");assert.equal(saved?.duration,135);assert.equal(saved?.fps,60,"editing inherited fields must preserve an unrelated project-specific FPS");assert.deepEqual(saved?.projectOverrides,{language:"en",duration:135});
  const reset=app.projectConfiguration.reset("project-overrides-check","duration");assert.equal(reset.status,"completed");const state=reset.data as {effective:{language:string;duration:number};provenance:Record<string,string>;overrides:Record<string,unknown>};assert.equal(state.effective.language,"en");assert.equal(state.effective.duration,60);assert.equal(state.provenance.language,"project-override");assert.equal(state.provenance.duration,"application-defaults");assert.deepEqual(state.overrides,{language:"en"});assert.equal(app.project.get("project-overrides-check").data?.duration,60);
});

test("project overrides edit supported provider, template, preset and Gemini routing fields and reset to the pinned profile",()=>{
  const project=app.project.create({id:"project-override-full-config",topic:"Full configuration override",language:"en",duration:80},workspace);assert.equal(project.status,"completed");
  const profile=app.productionProfiles.create({id:"project-override-full-profile",name:"Inherited project defaults",category:"documentary",defaults:{language:"pt",duration:120,llmProvider:"gemini",ttsProvider:"piper",imageProvider:"comfyui",visualPolicy:"ImportedAssetsOnly",visualOrdering:"Sequential",subtitlePreset:"documentary",audioProcessingPreset:"original",googleTaskModels:{scriptGeneration:"gemini-3.8-flash"}}});assert.equal(profile.status,"completed");
  const pinned=app.productionProfiles.applyProject("project-override-full-config","project-override-full-profile",undefined,true);assert.equal(pinned.status,"completed");
  const inherited=app.projectConfiguration.get("project-override-full-config").data as {effective:Record<string,unknown>;provenance:Record<string,string>};assert.equal(inherited.effective.ttsProvider,"piper");assert.equal(inherited.effective.googleTaskModels&&((inherited.effective.googleTaskModels as Record<string,string>).scriptGeneration),"gemini-3.8-flash");assert.equal(inherited.provenance.ttsProvider,"production-profile");
  const edited=app.projectConfiguration.update("project-override-full-config",{language:"en",llmProvider:"ollama",visualOrdering:"Uniform",audioProcessingPreset:"natural",googleTaskModels:{scriptGeneration:"gemini-3.6-flash"}});assert.equal(edited.status,"completed",JSON.stringify(edited));
  const saved=app.project.get("project-override-full-config").data!;assert.equal(saved.language,"en");assert.equal(saved.providers.llm,"ollama");assert.equal(saved.visualSource.ordering,"Uniform");assert.equal(saved.narrationProcessing.preset,"natural");assert.equal(saved.providers.googleTaskModels?.scriptGeneration,"gemini-3.6-flash");
  const reset=app.projectConfiguration.reset("project-override-full-config","llmProvider");assert.equal(reset.status,"completed",JSON.stringify(reset));assert.equal(app.project.get("project-override-full-config").data?.providers.llm,"gemini");assert.equal((reset.data as {provenance:Record<string,string>}).provenance.llmProvider,"production-profile");
  const resetRoutes=app.projectConfiguration.reset("project-override-full-config","googleTaskModels.scriptGeneration");assert.equal(resetRoutes.status,"completed",JSON.stringify(resetRoutes));assert.equal(app.project.get("project-override-full-config").data?.providers.googleTaskModels?.scriptGeneration,"gemini-3.8-flash");
});

test("resetting project ComfyUI endpoint and checkpoint restores inherited values instead of stale overrides",()=>{
  try{
    const global=app.generalSettings.update({imageProvider:"comfyui",comfyuiEndpoint:"http://127.0.0.1:8188",comfyuiCheckpoint:"global-model.safetensors"});assert.equal(global.status,"completed");
    const created=app.project.create({id:"project-comfyui-reset",topic:"ComfyUI reset",providers:{image:"comfyui",comfyui:{checkpoint:"initial-model.safetensors",steps:37}}},workspace);assert.equal(created.status,"completed",JSON.stringify(created));
    const updated=app.projectConfiguration.update("project-comfyui-reset",{comfyuiEndpoint:"http://127.0.0.1:18188",comfyuiCheckpoint:"fixture-model.safetensors"});assert.equal(updated.status,"completed",JSON.stringify(updated));
    assert.equal(app.project.get("project-comfyui-reset").data?.providers.comfyui?.checkpoint,"fixture-model.safetensors");
    assert.equal(app.projectConfiguration.reset("project-comfyui-reset","comfyuiEndpoint").status,"completed");
    assert.equal(app.projectConfiguration.reset("project-comfyui-reset","comfyuiCheckpoint").status,"completed");
    const reset=app.project.get("project-comfyui-reset").data!;
    assert.equal(reset.providers.comfyui?.endpoint,"http://127.0.0.1:8188");assert.equal(reset.providers.comfyui?.checkpoint,"global-model.safetensors");
    assert.equal(reset.providers.comfyui?.steps,37,"resetting connection fields must preserve unrelated generation settings");
    assert.equal(reset.providers.comfyuiEndpoint,"http://127.0.0.1:8188");assert.equal(reset.providers.comfyuiCheckpoint,"global-model.safetensors");
    assert.deepEqual(reset.projectOverrides,{});
  }finally{app.generalSettings.reset();}
});

test("ComfyUI workflow preferences pin an exact local revision and validated sampling parameters",()=>{
  const saved=app.visualIntelligence.workflowRegistry.savePreferences({defaultWorkflow:{id:"built-in-sd15-basic",version:1},parameters:{steps:31,cfg:7.2,sampler:"euler",scheduler:"normal",denoise:.8}});assert.equal(saved.status,"completed",JSON.stringify(saved));
  const value=saved.data as {defaultWorkflow:{id:string;version:number}|null;parameters:{steps:number;cfg:number;denoise:number}};assert.deepEqual(value.defaultWorkflow,{id:"built-in-sd15-basic",version:1});assert.equal(value.parameters.steps,31);assert.equal(value.parameters.cfg,7.2);assert.equal(value.parameters.denoise,.8);
  const invalid=app.visualIntelligence.workflowRegistry.savePreferences({defaultWorkflow:{id:"missing-workflow",version:9},parameters:{steps:24}});assert.equal(invalid.status,"blocked");
  assert.deepEqual((app.visualIntelligence.workflowRegistry.preferences().data as typeof value).defaultWorkflow,{id:"built-in-sd15-basic",version:1});
});
