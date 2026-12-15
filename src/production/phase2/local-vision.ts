import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { hashFile, workspace, writeJson } from "../io.ts";
import { createHash } from "node:crypto";

const descriptionSchema=z.strictObject({subjects:z.array(z.string()),actions:z.array(z.string()),environment:z.string(),
  objects:z.array(z.string()),style:z.string(),visibleText:z.array(z.string()),relationships:z.array(z.string()),
  relevance:z.string(),uncertainty:z.array(z.string()),description:z.string().min(1)});
export async function analyzeLocalImage(path:string,sequence:number,options:{endpoint:string;model:string;authorized:boolean},
  signal:AbortSignal,request:typeof fetch=fetch) {
  if(!options.authorized)throw new Error("Local image analysis requires explicit authorization");
  const url=new URL(options.endpoint);
  if(!["127.0.0.1","localhost","[::1]"].includes(url.hostname)||url.protocol!=="http:"||url.username||url.password)
    throw new Error("Image analysis requires a local Ollama endpoint");
  const endpoint=url.origin;
  const post=async(route:string,body:unknown)=>{
    const response=await request(endpoint+route,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),signal,redirect:"error"});
    if(!response.ok)throw new Error(`Local Ollama request failed (${response.status})`);
    return await response.json() as Record<string,unknown>;
  };
  const info=await post("/api/show",{model:options.model});
  if(!Array.isArray(info.capabilities)||!info.capabilities.includes("vision"))throw new Error("Selected Ollama model does not advertise vision capability");
  const sourceHash=hashFile(path),key=createHash("sha256").update(JSON.stringify(["local-vision-v1",sourceHash,endpoint,options.model])).digest("hex");
  const directory=join(workspace,".studio","vision-cache"),file=join(directory,key+".json");
  if(existsSync(file))return {...JSON.parse(readFileSync(file,"utf8")),sequence};
  const result=await post("/api/generate",{model:options.model,stream:false,format:"json",images:[readFileSync(path).toString("base64")],
    prompt:"Describe only directly visible image content. Do not infer identities, dates, locations, relationships or causes. Record uncertainty. Return JSON with subjects, actions, environment, objects, style, visibleText, relationships, relevance, uncertainty, description. Arrays contain strings."});
  if(typeof result.response!=="string")throw new Error("Missing local vision response");
  const analysis=descriptionSchema.parse(JSON.parse(result.response));
  const record={version:1,sourceHash,provider:"ollama",model:options.model,analyzedAt:new Date().toISOString(),analysis};
  mkdirSync(directory,{recursive:true});writeJson(file,record);return {...record,sequence};
}
