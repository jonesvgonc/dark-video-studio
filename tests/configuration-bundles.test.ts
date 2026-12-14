import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const workspace=mkdtempSync(join(tmpdir(),"dvs-config-bundle-"));process.env.DVS_WORKSPACE=workspace;
const {createConfigurationBundle,parseConfigurationBundle,previewConfigurationBundle,configurationBundleReferences,dependencyKey}=await import("../src/production/phase2/configuration-bundles.ts");
const {createApplicationServices}=await import("../src/production/phase2/application.ts");
const {productionProfileSchema}=await import("../src/production/phase2/production-profiles.ts");

test("configuration bundles are versioned, dependency-aware, integrity-checked and portable",()=>{
  try{
    const profile=productionProfileSchema.parse({id:"bundle-demo",name:"Bundle Demo",defaults:{videoTemplate:{id:"documentary",version:1},subtitlePreset:"documentary",scriptTemplate:{id:"historical-documentary",version:1}}});
    const refs=configurationBundleReferences(profile);const snapshots=new Map(refs.map(ref=>[dependencyKey(ref),{id:ref.id,version:ref.version,configuration:"fixture"}]));const bundle=createConfigurationBundle(profile,snapshots);assert.equal(bundle.schemaVersion,1);assert.equal(bundle.dependencies.length,3);assert.match(bundle.sha256,/^[a-f0-9]{64}$/u);
    assert.equal(parseConfigurationBundle(bundle).profile.id,profile.id);
    assert.throws(()=>parseConfigurationBundle({...bundle,profile:{...bundle.profile,name:"Tampered"}}),/hash validation/u);
    const unsafe=productionProfileSchema.parse({...profile,description:"C:\\Users\\Jones\\secret.txt"});assert.throws(()=>createConfigurationBundle(unsafe,snapshots),/absolute path/u);
    assert.throws(()=>productionProfileSchema.parse({...profile,apiKey:"secret"}),/Unrecognized key/u);
    const preview=previewConfigurationBundle(bundle,[profile.id],refs.map(ref=>({kind:ref.kind,sourceId:ref.id,sourceVersion:ref.version,action:"import" as const,targetId:`${ref.id}-copy`,targetVersion:1})));assert.equal(preview.profileIdConflict,true);assert.equal(preview.suggestedProfileId,"bundle-demo-imported");assert.equal(preview.canImport,true);assert.equal(preview.dependencyPlan.length,3);
  }finally{rmSync(workspace,{recursive:true,force:true});}
});

test("profile bundle service detects local dependency gaps and imports only after preview and explicit confirmation",()=>{
  try{
    const app=createApplicationServices();const created=app.productionProfiles.create({id:"bundle-source",name:"Bundle source",defaults:{videoTemplate:{id:"documentary",version:1},subtitlePreset:"documentary"}});
    assert.equal(created.status,"completed");const bundle=app.productionProfiles.bundle("bundle-source");assert.equal(bundle.status,"completed",JSON.stringify(bundle));
    const preview=app.productionProfiles.previewBundle(bundle.data);assert.equal(preview.status,"completed");const details=preview.data as {canImport:boolean;missingDependencies:string[];profileIdConflict:boolean};
    assert.equal(details.profileIdConflict,true);assert.equal(details.canImport,true);assert.deepEqual(details.missingDependencies,[]);
    assert.equal(app.productionProfiles.importBundle(bundle.data,"bundle-copy",false).status,"blocked");const imported=app.productionProfiles.importBundle(bundle.data,"bundle-copy",true);assert.equal(imported.status,"completed");assert.equal((imported.data as {id:string}).id,"bundle-copy");
  }finally{rmSync(workspace,{recursive:true,force:true});}
});

test("bundle import validates the destination profile ID before writing bundled dependencies",()=>{
  try{
    const app=createApplicationServices();const base=app.videoTemplates.get("documentary",1);assert.equal(base.status,"completed");
    const template=app.videoTemplates.create({...base.data,id:"bundle-atomic-target",name:"Portable dependency"});assert.equal(template.status,"completed");
    assert.equal(app.productionProfiles.create({id:"bundle-conflict-source",name:"Source",defaults:{videoTemplate:{id:"bundle-atomic-target",version:1}}}).status,"completed");
    assert.equal(app.productionProfiles.create({id:"bundle-already-taken",name:"Taken"}).status,"completed");
    const bundle=app.productionProfiles.bundle("bundle-conflict-source");assert.equal(bundle.status,"completed");
    const blocked=app.productionProfiles.importBundle(bundle.data,"bundle-already-taken",true);assert.equal(blocked.status,"blocked");
    assert.equal(app.videoTemplates.get("bundle-atomic-target",1).status,"completed");
  }finally{rmSync(workspace,{recursive:true,force:true});}
});

test("self-contained bundle import restores missing dependency snapshots in another workspace",()=>{
  const target=mkdtempSync(join(tmpdir(),"dvs-config-bundle-target-"));
  try{
    const app=createApplicationServices();const base=app.videoTemplates.get("documentary",1);assert.equal(base.status,"completed");
    const template=app.videoTemplates.create({...base.data,id:"bundle-custom-video",name:"Bundle custom video"});assert.equal(template.status,"completed");
    const profile=app.productionProfiles.create({id:"portable-profile",name:"Portable profile",defaults:{videoTemplate:{id:"bundle-custom-video",version:1},subtitlePreset:"documentary"}});assert.equal(profile.status,"completed");
    const bundle=app.productionProfiles.bundle("portable-profile");assert.equal(bundle.status,"completed");
    const code=`const raw=JSON.parse(process.env.DVS_CONFIG_BUNDLE_JSON);const {createApplicationServices}=await import('./src/production/phase2/application.ts');const app=createApplicationServices();const base=app.videoTemplates.get('documentary',1);app.videoTemplates.create({...base.data,id:'bundle-custom-video',name:'Conflicting local template'});const preview=app.productionProfiles.previewBundle(raw);const video=preview.data.dependencyPlan.find(item=>item.kind==='video-template');const imported=app.productionProfiles.importBundle(raw,'portable-profile-copy',true);console.log(JSON.stringify({preview:preview.data,imported:imported.data,template:app.videoTemplates.get(video.targetId,video.targetVersion).data}));`;
    const child=spawnSync(process.execPath,["--input-type=module","-e",code],{cwd:process.cwd(),encoding:"utf8",env:{...process.env,DVS_WORKSPACE:target,DVS_CONFIG_BUNDLE_JSON:JSON.stringify(bundle.data)}});
    assert.equal(child.status,0,child.stderr);const result=JSON.parse(child.stdout) as {preview:{dependencyPlan:{kind:string;action:string;targetId:string}[]};imported:{id:string;defaults:{videoTemplate:{id:string;version:number}}};template:{id:string;version:number;name:string}};
    const video=result.preview.dependencyPlan.find(item=>item.kind==="video-template");assert.equal(video?.action,"import");assert.ok(video?.targetId&&video.targetId!=="bundle-custom-video");assert.equal(result.imported.id,"portable-profile-copy");assert.equal(result.imported.defaults.videoTemplate.id,video?.targetId);assert.equal(result.imported.defaults.videoTemplate.version,1);assert.equal(result.template.id,video?.targetId);assert.equal(result.template.name,"Bundle custom video");
  }finally{rmSync(target,{recursive:true,force:true});}
});
