import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("Channel Profile API enforces trusted writes and exposes immutable version history",async()=>{
  const port=45000+Math.floor(Math.random()*1000);const workspace=mkdtempSync(join(tmpdir(),"dvs-channel-api-"));
  const child=spawn(process.execPath,["--env-file-if-exists=.env","src/ui/server.ts"],{cwd:process.cwd(),env:{...process.env,DVS_WORKSPACE:workspace,DVS_UI_API_PORT:String(port),GOOGLE_AI_ENABLED:"false"},stdio:["ignore","ignore","pipe"]});
  let stderr="";child.stderr.setEncoding("utf8");child.stderr.on("data",(chunk:string)=>{stderr+=chunk;});
  const base=`http://127.0.0.1:${port}`;const headers={origin:"http://127.0.0.1:5173","content-type":"application/json"};
  try{
    let ready=false;for(let attempt=0;attempt<60;attempt++){if(child.exitCode!==null)throw new Error(`UI API exited early: ${stderr}`);try{if((await fetch(`${base}/api/health`)).ok){ready=true;break;}}catch{/* API is starting */}await new Promise(resolve=>setTimeout(resolve,100));}
    assert.equal(ready,true,`UI API did not start: ${stderr}`);
    const denied=await fetch(`${base}/api/creative/channels`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Denied",data:{}})});assert.equal(denied.status,403);
    const created=await fetch(`${base}/api/creative/channels`,{method:"POST",headers,body:JSON.stringify({name:"Channel One",data:{channelName:"User channel",defaultDescriptionBlocks:["User block"],defaultTags:["local-tag"]}})});assert.equal(created.status,200,await created.clone().text());
    const first=JSON.parse(await created.text()) as {data:{id:string;version:number;data:{channelName:string}}};assert.equal(first.data.version,1);assert.equal(first.data.data.channelName,"User channel");
    const deniedUpdate=await fetch(`${base}/api/creative/channels/${first.data.id}`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({name:"Unauthorized"})});assert.equal(deniedUpdate.status,403);
    const updated=await fetch(`${base}/api/creative/channels/${first.data.id}`,{method:"PUT",headers,body:JSON.stringify({data:{channelName:"User channel",defaultDescriptionBlocks:["Updated block"],defaultTags:["local-tag"]}})});assert.equal(updated.status,200,await updated.clone().text());assert.equal((JSON.parse(await updated.text()) as {data:{version:number}}).data.version,2);
    const history=await fetch(`${base}/api/creative/channels/${first.data.id}/versions`);assert.deepEqual(((JSON.parse(await history.text()) as {data:{version:number}[]}).data).map(item=>item.version),[2,1]);
    const old=await fetch(`${base}/api/creative/channels/${first.data.id}?version=1`);assert.equal((JSON.parse(await old.text()) as {data:{data:{defaultDescriptionBlocks:string[]}}}).data.data.defaultDescriptionBlocks[0],"User block");
    const deniedArchive=await fetch(`${base}/api/creative/channels/${first.data.id}/archive`,{method:"POST",headers:{"content-type":"application/json"},body:"{}"});assert.equal(deniedArchive.status,403);
    const archived=await fetch(`${base}/api/creative/channels/${first.data.id}/archive`,{method:"POST",headers,body:"{}"});assert.equal(archived.status,200);assert.equal((JSON.parse(await archived.text()) as {data:{archived:boolean}}).data.archived,true);
    const activeList=await fetch(`${base}/api/creative/channels`);assert.deepEqual((JSON.parse(await activeList.text()) as {data:{id:string}[]}).data,[]);
    const archivedList=await fetch(`${base}/api/creative/channels?archived=true`);assert.equal((JSON.parse(await archivedList.text()) as {data:{id:string}[]}).data[0]?.id,first.data.id);
    const duplicate=await fetch(`${base}/api/creative/channels/${first.data.id}/duplicate`,{method:"POST",headers,body:"{}"});assert.equal(duplicate.status,200);const copy=(JSON.parse(await duplicate.text()) as {data:{id:string;version:number;data:{defaultDescriptionBlocks:string[]};archived:boolean}}).data;assert.notEqual(copy.id,first.data.id);assert.equal(copy.version,1);assert.equal(copy.archived,false);assert.deepEqual(copy.data.defaultDescriptionBlocks,["Updated block"]);
    const restored=await fetch(`${base}/api/creative/channels/${first.data.id}/restore`,{method:"POST",headers,body:"{}"});assert.equal(restored.status,200);const restoredData=(JSON.parse(await restored.text()) as {data:{archived:boolean;version:number}}).data;assert.equal(restoredData.archived,false);assert.equal(restoredData.version,2);
    const restoredList=await fetch(`${base}/api/creative/channels`);assert.equal((JSON.parse(await restoredList.text()) as {data:{id:string}[]}).data.length,2);
  }finally{child.kill();await new Promise<void>(resolve=>child.once("exit",()=>resolve()));rmSync(workspace,{recursive:true,force:true});}
});
