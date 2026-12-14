import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const workspace=mkdtempSync(join(tmpdir(),"dvs-error-history-"));process.env.DVS_WORKSPACE=workspace;
const {createApplicationServices}=await import("../src/production/phase2/application.ts");
const {BatchStore,batchDefaultsSchema,batchFingerprint}=await import("../src/production/phase2/batch.ts");
const {configSchema}=await import("../src/production/phase2/config.ts");

test("bounded error history redacts raw provider errors and rejects unsafe limits",()=>{
  const store=new BatchStore();const config=configSchema.parse({id:"history-project",topic:"Local test"});
  const job={id:"history-job",batchId:"history-batch",projectId:config.id,topic:config.topic,outputs:["script"] as import("../src/production/phase2/planning.ts").OutputTarget[],format:"youtube" as const,priority:0,
    approvalPolicy:"inherited" as const,approvalStages:[],config,input:{},fingerprint:batchFingerprint(config)};
  store.create("history-batch",batchDefaultsSchema.parse({outputs:["script"]}),[job]);
  store.setJob("history-batch","history-job","Failed",{error:"quota 429 at C:/Users/Jones/.env key=AIza-example-secret and private prompt text"});store.close();
  const result=createApplicationServices().batches.errorHistory(10);
  assert.equal(result.status,"completed");assert.equal(result.data?.items.length,1);
  const serialized=JSON.stringify(result.data);for(const secret of ["AIza-example-secret","C:/Users/Jones","private prompt text",".env"])assert.equal(serialized.includes(secret),false);
  assert.equal(result.data?.items[0]?.category,"quota");assert.match(result.data?.items[0]?.message??"",/quota/u);
  assert.equal(createApplicationServices().batches.errorHistory(0).status,"blocked");
  assert.equal(createApplicationServices().batches.errorHistory(101).status,"blocked");
  rmSync(workspace,{recursive:true,force:true});
});
