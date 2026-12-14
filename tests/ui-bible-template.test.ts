import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("Visual Bible template apply route requires a trusted origin and copies the selected snapshot", async () => {
  const port = 44000 + Math.floor(Math.random() * 1000);
  const workspace = mkdtempSync(join(tmpdir(), "dvs-bible-template-api-"));
  const child = spawn(process.execPath, ["--env-file-if-exists=.env", "src/ui/server.ts"], {cwd:process.cwd(),
    env:{...process.env,DVS_WORKSPACE:workspace,DVS_UI_API_PORT:String(port),GOOGLE_AI_ENABLED:"false",
      GOOGLE_AI_QUOTA_DB:join(workspace,"quota.sqlite")},stdio:["ignore","ignore","pipe"]});
  let stderr="";child.stderr.setEncoding("utf8");child.stderr.on("data",(chunk:string)=>{stderr+=chunk;});
  const base=`http://127.0.0.1:${port}`;const headers={origin:"http://127.0.0.1:5173","content-type":"application/json"};
  try{
    let ready=false;for(let attempt=0;attempt<60;attempt++){if(child.exitCode!==null)throw new Error(`UI API exited early: ${stderr}`);
      try{if((await fetch(`${base}/api/health`)).ok){ready=true;break;}}catch{/* server is starting */}await new Promise(resolve=>setTimeout(resolve,100));}
    assert.equal(ready,true,`UI API did not start: ${stderr}`);
    const created=await fetch(`${base}/api/projects`,{method:"POST",headers,body:JSON.stringify({id:"bible-apply-ui",topic:"UI Visual Bible fixture"})});assert.equal(created.status,200,await created.clone().text());
    const templateResponse=await fetch(`${base}/api/config-registries/bible`,{method:"POST",headers,body:JSON.stringify({id:"bible-ui-template",projectId:"global",name:"UI reusable Bible",artDirection:"Fixture art direction",medium:"editorial",colorPalette:["indigo"],lighting:"soft",compositionRules:["one focal subject"],cameraLanguage:["wide shot"],context:"fixture context",recurringElements:["maps"],motifs:["light"],prohibitedElements:["logos"],referenceImages:[]})});assert.equal(templateResponse.status,200,await templateResponse.clone().text());
    const denied=await fetch(`${base}/api/visual/projects/bible-apply-ui/bible-apply-template`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({templateId:"bible-ui-template",version:1})});assert.equal(denied.status,403);
    const applied=await fetch(`${base}/api/visual/projects/bible-apply-ui/bible-apply-template`,{method:"POST",headers,body:JSON.stringify({templateId:"bible-ui-template",version:1})});assert.equal(applied.status,200,await applied.clone().text());
    const result=JSON.parse(await applied.text()) as {data:{projectId:string;version:number;artDirection:string;sourceTemplateId:string;sourceTemplateVersion:number}};assert.equal(result.data.projectId,"bible-apply-ui");assert.equal(result.data.version,1);assert.equal(result.data.artDirection,"Fixture art direction");assert.equal(result.data.sourceTemplateId,"bible-ui-template");assert.equal(result.data.sourceTemplateVersion,1);
    const global=await fetch(`${base}/api/config-registries/bible/bible-ui-template?version=1`);assert.equal((JSON.parse(await global.text()) as {data:{projectId:string;artDirection:string}}).data.projectId,"global");
  }finally{child.kill();await new Promise<void>(resolve=>child.once("exit",()=>resolve()));rmSync(workspace,{recursive:true,force:true});}
});
