import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { classifyRenderError, formatRenderDuration, formatRenderProgress, renderUiLabels, RenderTelemetryTracker, shouldPersistRenderProgress, type RenderLocale } from "../src/production/phase2/render-telemetry.ts";
import { execute, Journal, type Registry } from "../src/production/phase2/runner.ts";

test("uses actual composition frames, measures speed and tracks encoding independently",()=>{
  const tracker=new RenderTelemetryTracker({projectId:"p",productionId:"run",renderId:"render",outputFrameRate:30,stallWarningMs:5000});
  const start=Date.parse(tracker.startedAt);
  const initial=tracker.update({renderedFrames:0,totalFrames:900,now:start});
  assert.equal(initial.estimatedRemainingMs,null);
  const progress=tracker.update({renderedFrames:450,totalFrames:900,encodedFrames:200,stitchStage:"encoding",now:start+10000});
  assert.equal(progress.progressPercentage,50);assert.equal(progress.remainingFrames,450);
  assert.equal(progress.recentRenderFps,45);assert.equal(progress.estimatedRemainingMs,10000);
  assert.equal(progress.encodingPercentage,22.22);assert.equal(progress.stage,"rendering");
  const stalled=tracker.update({renderedFrames:450,totalFrames:900,encodedFrames:200,now:start+16000});
  assert.equal(stalled.stallWarningMs,6000);
  const encoded=tracker.update({renderedFrames:900,totalFrames:900,encodedFrames:900,stitchStage:"muxing",now:start+20000});
  assert.equal(encoded.stage,"encoding");assert.equal(encoded.frameRenderingDurationMs,20000);
  assert.equal(encoded.encodingDurationMs,10000);assert.equal(encoded.progressPercentage,100);
  assert.equal(tracker.update({renderedFrames:901,totalFrames:900,encodedFrames:999,now:start+21000}).encodedFrames,900);
});

test("formats all supported locales and classifies cancellation and persistence intervals",()=>{
  const tracker=new RenderTelemetryTracker({projectId:"p",productionId:"r",renderId:"v",outputFrameRate:24});
  const p=tracker.update({renderedFrames:60,totalFrames:240});
  for(const locale of ["en","pt-BR","es","fr"] as RenderLocale[]){assert.match(formatRenderProgress(p,locale),/60 \/ 240/);assert.ok(formatRenderDuration(65000,locale));
    const labels=renderUiLabels(locale);assert.ok(Object.values(labels.stages).every(Boolean));assert.ok(labels.encoding&&labels.noProgress&&labels.eta);}
  assert.equal(shouldPersistRenderProgress(1000,5999,5000),false);assert.equal(shouldPersistRenderProgress(1000,6000,5000),true);
  assert.equal(classifyRenderError(new Error("aborted")),"cancelled");assert.equal(classifyRenderError(new Error("encoder failed")),"failed");
});

test("retry starts a new counter and stalled progress does not display an ETA",()=>{
  const options={projectId:"p",productionId:"r",renderId:"first",outputFrameRate:30,stallWarningMs:1000};
  const first=new RenderTelemetryTracker(options);const start=Date.parse(first.startedAt);
  first.update({renderedFrames:10,totalFrames:100,now:start+100});
  const stalled=first.update({renderedFrames:10,totalFrames:100,now:start+1200});
  assert.equal(stalled.estimatedRemainingMs,null);assert.equal(stalled.stallWarningMs,1100);
  const retry=new RenderTelemetryTracker({...options,renderId:"retry"});
  assert.equal(retry.update({renderedFrames:0,totalFrames:100}).renderedFrames,0);
});

test("persists throttled progress and terminal state per run across journal reopen",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"dvs-render-progress-test-"));const file=join(dir,"journal.sqlite");let journal=new Journal(file);
  const graph:Registry<object,{preview:{value:string}}>={preview:{version:1,run:(_ctx,_get,controls)=>{
    const tracker=new RenderTelemetryTracker({projectId:"p",productionId:controls.runId!,renderId:"r",outputFrameRate:30});
    for(let n=0;n<20;n++)controls.report("Rendering frames",{renderTelemetry:tracker.update({renderedFrames:n,totalFrames:900})});
    controls.report("Done",{renderTelemetry:{...tracker.update({renderedFrames:900,totalFrames:900}),stage:"completed"}});
    return {value:"preview"};
  }}};
  try{
    const result=await execute(journal,graph,{},"preview",{format:"youtube"});assert.equal(result.state,"Completed");
    journal.close();journal=new Journal(file);const snapshot=journal.snapshot(result.id);
    assert.equal(snapshot.renderProgress.length,1);
    const last=JSON.parse(String(snapshot.renderProgress[0]?.details)) as {stage:string;renderedFrames:number};
    assert.equal(last.stage,"completed");assert.equal(last.renderedFrames,900);
    assert.equal(snapshot.events.filter(({event})=>event==="RenderProgress").length,2);
  }finally{journal.close();rmSync(dir,{recursive:true,force:true});}
});
