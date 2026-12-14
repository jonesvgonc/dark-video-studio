import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const workspace=mkdtempSync(join(tmpdir(),"dvs-unified-costs-"));process.env.DVS_WORKSPACE=workspace;process.env.GOOGLE_AI_QUOTA_DB=join(workspace,".studio","google-quota.sqlite");process.env.GOOGLE_AI_PROJECT_ID="cost-report-google-project";process.env.GOOGLE_AI_APPROVED_MODELS="gemini-3.8-flash";process.env.GOOGLE_AI_FREE_TIER_CONFIRMED="true";mkdirSync(join(workspace,".studio"),{recursive:true});
const [{createApplicationServices},{Store},{GoogleQuotaManager}]=await Promise.all([import("../src/production/phase2/application.ts"),import("../src/production/store.ts"),import("../src/production/google-quota.ts")]);
const app=createApplicationServices();
test.after(()=>{rmSync(workspace,{recursive:true,force:true});delete process.env.DVS_WORKSPACE;delete process.env.GOOGLE_AI_QUOTA_DB;delete process.env.GOOGLE_AI_PROJECT_ID;delete process.env.GOOGLE_AI_APPROVED_MODELS;delete process.env.GOOGLE_AI_FREE_TIER_CONFIRMED;});

test("unified cost report aggregates project receipts and keeps unknown costs distinct from zero",()=>{
  const project=app.project.create({id:"cost-report-project",topic:"Cost ledger fixture"},workspace);assert.equal(project.status,"completed");
  const store=new Store(join(workspace,".studio","cost-report-project"),"phase2");try{
    store.recordUsage("piper","local-audio",{currency:"USD",micros:0,estimatedMicros:0,actualKnown:true});
    store.recordUsage("gemini","mocked-api",{currency:"USD",micros:0,estimatedMicros:1250,actualKnown:false});
  }finally{store.close();}
  const report=app.quota.costReport().data as {projectsScanned:number;totals:{provider:string;actualMicros:number;estimatedMicros:number;unknownOperations:number}[]};
  assert.equal(report.projectsScanned,1);assert.deepEqual(report.totals.find(row=>row.provider==="piper"),{provider:"piper",currency:"USD",projects:1,operations:1,actualMicros:0,estimatedMicros:0,unknownOperations:0});
  assert.deepEqual(report.totals.find(row=>row.provider==="gemini"),{provider:"gemini",currency:"USD",projects:1,operations:1,actualMicros:0,estimatedMicros:1250,unknownOperations:1});
});

test("Google tariff reference is surfaced separately from local receipts and dated billing snapshots",()=>{
  const manager=new GoogleQuotaManager();
  try{const reservation=manager.reserve("gemini-3.8-flash","generateContent",20,"cost-report-request","cost-report-project");manager.complete(reservation,{ok:true,actualTokens:15,inputTokens:10,outputTokens:5});}
  finally{manager.close();}
  const report=app.quota.costReport().data as {googleListPriceReference:{paidUsageAuthorized:boolean;billingAmount:boolean;rows:{model:string;tariffStatus:string;estimatedMicros:number;requests:number}[]};externalGoogleBilling:unknown[]};
  assert.equal(report.googleListPriceReference.paidUsageAuthorized,false);assert.equal(report.googleListPriceReference.billingAmount,false);
  assert.deepEqual(report.googleListPriceReference.rows,[{model:"gemini-3.8-flash",operation:"generateContent",tariffStatus:"estimated",tariffRateFrom:"2026-12-11",requests:1,inputTokens:10,outputTokens:5,estimatedMicros:27}]);
  assert.deepEqual(report.externalGoogleBilling,[]);
});
