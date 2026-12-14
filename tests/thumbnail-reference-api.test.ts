import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("thumbnail rights API accepts trusted local declarations and rejects hostile origins",async()=>{
  const workspace=mkdtempSync(join(tmpdir(),"dvs-thumbnail-api-"));
  const oldWorkspace=process.env.DVS_WORKSPACE;
  process.env.DVS_WORKSPACE=workspace;
  const {registerVisualAsset}=await import("../src/production/phase2/visual-library.ts");
  const image=join(workspace,"reference.png");
  const bytes=Buffer.from("local approved thumbnail reference");
  writeFileSync(image,bytes);
  const asset=registerVisualAsset({title:"Reference fixture",path:image,hash:createHash("sha256").update(bytes).digest("hex"),source:"imported",width:640,height:360,format:"png",sizeBytes:bytes.length,qualityStatus:"passed",approval:"approved",tags:[],metadata:{origin:"user-provided"}});
  const port=44000+Math.floor(Math.random()*1000);
  const child=spawn(process.execPath,["--env-file-if-exists=.env","src/ui/server.ts"],{cwd:process.cwd(),env:{...process.env,DVS_WORKSPACE:workspace,DVS_UI_API_PORT:String(port),DVS_UI_ALLOWED_ROOTS:workspace},stdio:["ignore","pipe","pipe"]});
  let stderr="";child.stderr.setEncoding("utf8");child.stderr.on("data",(chunk:string)=>{stderr+=chunk;});
  const base=`http://127.0.0.1:${port}`;
  try{
    let ready=false;
    for(let attempt=0;attempt<60;attempt++){
      if(child.exitCode!==null)throw new Error(`UI API exited early: ${stderr}`);
      try{const response=await fetch(`${base}/api/health`);if(response.ok){ready=true;break;}}catch{/* wait for local API startup */}
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.equal(ready,true,`UI API did not start: ${stderr}`);
    const endpoint=`${base}/api/visual/assets/${asset.id}/thumbnail-rights`;
    const rights={owner:"Studio",attribution:"User-provided local reference",licenseUrl:"https://example.org/license",commercialUse:true,derivativeUse:true,archival:false};
    const denied=await fetch(endpoint,{method:"PUT",headers:{origin:"https://attacker.example","content-type":"application/json"},body:JSON.stringify({rights})});
    assert.equal(denied.status,403);
    const saved=await fetch(endpoint,{method:"PUT",headers:{origin:"http://127.0.0.1:5173","content-type":"application/json"},body:JSON.stringify({rights})});
    assert.equal(saved.status,200,await saved.clone().text());
    const listed=await fetch(`${base}/api/visual/assets?approval=approved&limit=500`);
    assert.equal(listed.status,200);
    const payload=await listed.json() as {data:Array<{id:string;metadata:Record<string,unknown>}>};
    assert.deepEqual(payload.data.find(item=>item.id===asset.id)?.metadata.thumbnailReferenceRights,rights);
  }finally{
    child.kill();
    await Promise.race([once(child,"exit"),new Promise(resolve=>setTimeout(resolve,2000))]);
    if(oldWorkspace===undefined)delete process.env.DVS_WORKSPACE;else process.env.DVS_WORKSPACE=oldWorkspace;
    rmSync(workspace,{recursive:true,force:true});
  }
});
