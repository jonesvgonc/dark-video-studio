import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { cloudCredentialStatus, cloudModelEligibility, createCloudLlm, discoverCloudModels, estimateCloudRequestTokens, LocalLlmQuotaLedger,
  LlmAuthorizationError, LlmConfigurationError, LlmEmptyResponseError, LlmProviderHttpError, LlmQuotaWaitError, LlmStructuredOutputError } from "../src/production/phase2/cloud-llm.ts";
import { defaultGeminiRoutes, llmTasks } from "../src/production/phase2/llm-routing.ts";
import { classifyProductionWait } from "../src/production/phase2/runner.ts";
import { configSchema } from "../src/production/phase2/config.ts";

function fixture() {
  const dir=mkdtempSync(join(tmpdir(),"dvs-cloud-llm-"));
  const modelId="org/creative-model:free";
  const environment:NodeJS.ProcessEnv={DVS_LLM_FREE_ONLY:"true",OPENROUTER_API_KEY:"test-secret-value-not-real",OPENROUTER_FREE_TIER_CONFIRMED:"true",
    DVS_LLM_COMMERCIAL_APPROVED_MODELS:`openrouter/${modelId}`,DVS_LLM_QUOTA_SAFETY_RESERVE:"0",DVS_LLM_MAX_CONCURRENCY:"1"};
  const model={id:modelId,name:"Creative model",context_length:32768,supported_parameters:["response_format"],pricing:{prompt:"0",completion:"0"}};
  const aliasModel={id:"~recursive/flint-latest:free",name:"Recursive Flint latest",context_length:32768,supported_parameters:["response_format"],pricing:{prompt:"0",completion:"0"}};
  let generations=0,discoveries=0;let responseStatus=200;let invalidOutput=false;let responseContent:string|null|undefined;
  const fetcher:typeof fetch=async(_input,init)=>{
    if(String(_input).endsWith("/models")){discoveries++;return Response.json({data:[model,aliasModel]});}
    generations++;const headers=new Headers({"x-ratelimit-remaining-requests":"18"});
    if(responseStatus===429)return new Response(JSON.stringify({error:{message:"rate limited"}}),{status:429,headers:new Headers({"retry-after":"30"})});
    const body=JSON.parse(String(init?.body)) as Record<string,unknown>;
    assert.equal(body.model,modelId);assert.deepEqual(body.provider,{allow_fallbacks:false,zdr:true,data_collection:"deny"});
    return Response.json({model:"creative-model-served",choices:[{finish_reason:"stop",message:{content:responseContent!==undefined?responseContent:JSON.stringify(invalidOutput?{unexpected:"bad schema"}:{answer:"validated"})}}],usage:{prompt_tokens:12,completion_tokens:4,total_tokens:16,completion_tokens_details:{reasoning_tokens:2}}},{headers});
  };
  return {dir,modelId,environment,model,fetcher,get generations(){return generations;},get discoveries(){return discoveries;},set responseStatus(value:number){responseStatus=value;},set invalidOutput(value:boolean){invalidOutput=value;},set responseContent(value:string|null){responseContent=value;},cleanup(){rmSync(dir,{recursive:true,force:true});}};
}

test("discovers OpenRouter models including official tilde aliases and only accepts exact zero-priced free variants",async()=>{
  const f=fixture();try{const found=await discoverCloudModels("openrouter",{environment:f.environment,fetch:f.fetcher});assert.equal(found[0]?.id,f.modelId);assert.equal(found[0]?.freeTierEligible,true);
    assert.equal(found[1]?.id,"~recursive/flint-latest:free");assert.equal(found[1]?.freeTierEligible,true);
    assert.equal(configSchema.parse({id:"openrouter-alias",topic:"Alias route",providers:{llm:"openrouter",model:"~recursive/flint-latest:free"}}).providers.model,"~recursive/flint-latest:free");
    const paid={...found[0]!,id:"org/paid-model",inputPrice:0.000001};assert.equal(cloudModelEligibility("openrouter",paid,f.environment).allowed,false);
    const unknown={...found[0]!,inputPrice:null};assert.equal(cloudModelEligibility("openrouter",unknown,f.environment).allowed,false);
  }finally{f.cleanup();}
});

test("cloud quota planning conservatively counts system, prompt, schema and output and rejects context overflow",async()=>{
  const estimate=estimateCloudRequestTokens({systemInstruction:"s".repeat(200),prompt:"p".repeat(800),schema:{type:"object",required:["x"]},maxOutputTokens:300});
  assert.ok(estimate.inputTokens>=500);assert.ok(estimate.totalTokens>=estimate.inputTokens+300);
  const f=fixture();const tinyCatalog:typeof fetch=async(input,init)=>String(input).endsWith("/models")
    ?Response.json({data:[{...f.model,context_length:64}]}):f.fetcher(input,init);
  const llm=createCloudLlm("openrouter",f.modelId,{environment:f.environment,fetch:tinyCatalog,quotaDatabasePath:join(f.dir,"quota.sqlite"),cacheFile:join(f.dir,"cache.json")});try{
    await assert.rejects(llm.generate("x".repeat(200),new AbortController().signal,undefined,{maxOutputTokens:100}),/exceeds .* context/u);
    assert.equal(f.generations,0);
  }finally{llm.close?.();f.cleanup();}
});

test("requires confirmed account, exact model allowlist, quota and commercial authorization for Groq",()=>{
  const env:NodeJS.ProcessEnv={DVS_LLM_FREE_ONLY:"true",GROQ_API_KEY:"groq-secret-not-real",GROQ_FREE_TIER_CONFIRMED:"true",GROQ_FREE_TIER_APPROVED_MODELS:"org/model",
    GROQ_QUOTAS_JSON:JSON.stringify({"org/model":{"rpm":10,"rpd":100,"tpm":6000}}),DVS_LLM_COMMERCIAL_APPROVED_MODELS:"groq/org/model"};
  const model={id:"org/model",name:"model",supportedParameters:[],inputPrice:null,outputPrice:null,freeTierEligible:true,freeTierEvidence:"owner confirmed",commercialUse:"approved" as const,verificationUrl:"https://console.groq.com/docs/models",discoveredAt:new Date().toISOString()};
  assert.equal(cloudModelEligibility("groq",model,env).allowed,true);
  const missingLimit={...env,GROQ_QUOTAS_JSON:"{}"};assert.equal(cloudModelEligibility("groq",model,missingLimit).allowed,false);
  assert.deepEqual(Object.values(cloudCredentialStatus("groq",env)).includes("groq-secret-not-real"),false);
});

test("uses Groq reasoning controls only for the model families that support them",async()=>{
  const models=[
    {id:"openai/gpt-oss-120b",expected:{include_reasoning:false,reasoning_effort:"low"}},
    {id:"openai/gpt-oss-20b",expected:{include_reasoning:false,reasoning_effort:"low"}},
    {id:"qwen/qwen3.8-27b",expected:{reasoning_format:"hidden",reasoning_effort:"none"}},
  ];
  for(const item of models){
    const dir=mkdtempSync(join(tmpdir(),"dvs-groq-reasoning-"));
    const environment:NodeJS.ProcessEnv={DVS_LLM_FREE_ONLY:"true",GROQ_API_KEY:"test-groq-key",GROQ_FREE_TIER_CONFIRMED:"true",
      GROQ_FREE_TIER_APPROVED_MODELS:item.id,DVS_LLM_COMMERCIAL_APPROVED_MODELS:`groq/${item.id}`,
      GROQ_QUOTAS_JSON:JSON.stringify({[item.id]:{rpm:30,rpd:1000,tpm:8000,tpd:200000,scope:"account"}}),
      DVS_LLM_QUOTA_SAFETY_RESERVE:"0",DVS_LLM_MAX_CONCURRENCY:"1"};
    let submitted:Record<string,unknown>|undefined;
    const fetcher:typeof fetch=async(input,init)=>{
      if(String(input).endsWith("/models"))return Response.json({data:[{id:item.id,name:item.id,context_length:32768,
        supported_parameters:["response_format"]}]});
      submitted=JSON.parse(String(init?.body)) as Record<string,unknown>;
      return Response.json({choices:[{message:{content:JSON.stringify({answer:"ok"})}}],usage:{prompt_tokens:20,completion_tokens:5,total_tokens:25}});
    };
    const llm=createCloudLlm("groq",item.id,{environment,fetch:fetcher,quotaDatabasePath:join(dir,"quota.sqlite"),cacheFile:join(dir,"cache.json")});
    try{
      const result=await llm.generate("return answer",new AbortController().signal,{type:"object",properties:{answer:{type:"string"}},required:["answer"]},{maxOutputTokens:300});
      assert.deepEqual(result.output,{answer:"ok"});
      assert.deepEqual(item.expected,Object.fromEntries(Object.keys(item.expected).map((key)=>[key,submitted?.[key]])));
      if(item.id.startsWith("openai/"))assert.equal(submitted?.reasoning_format,undefined);
      else assert.equal(submitted?.include_reasoning,undefined);
      const format=submitted?.response_format as {type?:string;json_schema?:{strict?:boolean;schema?:Record<string,unknown>}};
      assert.equal(format.type,"json_schema");assert.equal(format.json_schema?.strict,true);
      assert.deepEqual(format.json_schema?.schema?.required,["answer"]);
      assert.equal(format.json_schema?.schema?.additionalProperties,false);
    }finally{llm.close?.();rmSync(dir,{recursive:true,force:true});}
  }
});

test("sends OpenRouter reasoning effort only when model discovery advertises reasoning support",async()=>{
  const f=fixture();let submitted:Record<string,unknown>|undefined;
  const fetcher:typeof fetch=async(input,init)=>{if(String(input).endsWith("/models"))return Response.json({data:[{...f.model,supported_parameters:["reasoning"]}]});
    submitted=JSON.parse(String(init?.body)) as Record<string,unknown>;return Response.json({model:f.modelId,choices:[{finish_reason:"stop",message:{content:"ok"}}],usage:{prompt_tokens:4,completion_tokens:2,total_tokens:6}});};
  const llm=createCloudLlm("openrouter",f.modelId,{environment:f.environment,fetch:fetcher,quotaDatabasePath:join(f.dir,"quota.sqlite"),cacheFile:join(f.dir,"cache.json")});
  try{await llm.generate("test",new AbortController().signal,undefined,{maxOutputTokens:32,reasoningEffort:"none"});assert.equal(submitted?.reasoning_effort,"none");
    assert.deepEqual(submitted?.provider,{allow_fallbacks:false,zdr:true,data_collection:"deny"});}
  finally{llm.close?.();f.cleanup();}
});

test("uses configured OpenRouter reasoning effort only for models advertising reasoning support",async()=>{
  const f=fixture();f.environment.OPENROUTER_REASONING_EFFORT="low";let submitted:Record<string,unknown>|undefined;
  const fetcher:typeof fetch=async(input,init)=>{if(String(input).endsWith("/models"))return Response.json({data:[{...f.model,supported_parameters:["reasoning_effort"]}]});
    submitted=JSON.parse(String(init?.body)) as Record<string,unknown>;return Response.json({model:f.modelId,choices:[{finish_reason:"stop",message:{content:"ok"}}],usage:{prompt_tokens:4,completion_tokens:2,total_tokens:6}});};
  const llm=createCloudLlm("openrouter",f.modelId,{environment:f.environment,fetch:fetcher,quotaDatabasePath:join(f.dir,"quota.sqlite"),cacheFile:join(f.dir,"cache.json")});
  try{const result=await llm.generate("test",new AbortController().signal,undefined,{maxOutputTokens:32});assert.equal(submitted?.reasoning_effort,"low");
    assert.equal((result.usage as {responseMetadata:Record<string,unknown>}).responseMetadata.requestedReasoningEffort,"low");}
  finally{llm.close?.();f.cleanup();}
});

test("repairs malformed cloud JSON once, aggregates real usage and caches the validated result",async()=>{
  const f=fixture();let generations=0;const fetcher:typeof fetch=async(input,init)=>{
    if(String(input).endsWith("/models"))return f.fetcher(input,init);
    generations++;const body=JSON.parse(String(init?.body)) as {messages:{content:string}[];provider:unknown};
    assert.deepEqual(body.provider,{allow_fallbacks:false,zdr:true,data_collection:"deny"});
    const content=generations===1?'{"answer":' : JSON.stringify({answer:"repaired"});
    return Response.json({model:f.modelId,choices:[{finish_reason:"stop",message:{content}}],usage:{prompt_tokens:10,completion_tokens:6,total_tokens:16}});
  };
  const llm=createCloudLlm("openrouter",f.modelId,{environment:f.environment,fetch:fetcher,quotaDatabasePath:join(f.dir,"quota.sqlite"),cacheFile:join(f.dir,"cache.json")});
  try{
    const schema={type:"object",properties:{answer:{type:"string"}},required:["answer"],additionalProperties:false};
    const first=await llm.generate("return a short answer",new AbortController().signal,schema,{maxOutputTokens:64});
    assert.deepEqual(first.output,{answer:"repaired"});assert.equal((first.usage as {totalTokens:number}).totalTokens,32);
    assert.equal((first.usage as {responseMetadata:Record<string,unknown>}).responseMetadata.jsonRepairAttempts,1);
    const again=await llm.generate("return a short answer",new AbortController().signal,schema,{maxOutputTokens:64});
    assert.deepEqual(again.output,first.output);assert.equal(generations,2);
    const ledger=new LocalLlmQuotaLedger({databasePath:join(f.dir,"quota.sqlite"),environment:f.environment});try{
      const rows=ledger.report() as {requests:number;actual_tokens:number}[];assert.equal(rows[0]?.requests,2);assert.equal(rows[0]?.actual_tokens,32);
    }finally{ledger.close();}
  }finally{llm.close?.();f.cleanup();}
});

test("repairs structured output that violates constant, enum and array-bound constraints",async()=>{
  const f=fixture();let generations=0;const fetcher:typeof fetch=async(input,init)=>{
    if(String(input).endsWith("/models"))return Response.json({data:[{...f.model,supported_parameters:["response_format"]}]});
    generations++;const content=generations===1?JSON.stringify({sectionId:"opening",factIds:["unapproved-fact","extra"]}):JSON.stringify({sectionId:"development",factIds:["verified-fact"]});
    return Response.json({model:f.modelId,choices:[{finish_reason:"stop",message:{content}}],usage:{prompt_tokens:20,completion_tokens:10,total_tokens:30}});
  };
  const llm=createCloudLlm("openrouter",f.modelId,{environment:f.environment,fetch:fetcher,quotaDatabasePath:join(f.dir,"quota.sqlite"),cacheFile:join(f.dir,"cache.json")});
  try{
    const schema={type:"object",properties:{sectionId:{type:"string",const:"development"},factIds:{type:"array",items:{type:"string",enum:["verified-fact"]},minItems:1,maxItems:1}},required:["sectionId","factIds"],additionalProperties:false};
    const result=await llm.generate("return the assigned section",new AbortController().signal,schema,{maxOutputTokens:128});
    assert.deepEqual(result.output,{sectionId:"development",factIds:["verified-fact"]});assert.equal(generations,2);
    assert.equal((result.usage as {responseMetadata:Record<string,unknown>}).responseMetadata.jsonRepairAttempts,1);
  }finally{llm.close?.();f.cleanup();}
});

test("every declared LLM task has a registered existing Gemini route",()=>{
  assert.equal(Object.keys(defaultGeminiRoutes).length,llmTasks.length);for(const task of llmTasks)assert.ok(defaultGeminiRoutes[task]);
});

test("validates structured response, records actual usage and reuses cache without a second generation",async()=>{
  const f=fixture();let submittedMessages:{content:string}[]|undefined;const fetcher:typeof fetch=async(input,init)=>{if(!String(input).endsWith("/models"))submittedMessages=(JSON.parse(String(init?.body)) as {messages:{content:string}[]}).messages;return f.fetcher(input,init);};
  const llm=createCloudLlm("openrouter",f.modelId,{environment:f.environment,fetch:fetcher,quotaDatabasePath:join(f.dir,"quota.sqlite"),cacheFile:join(f.dir,"cache.json")});try{
    const schema={type:"object",properties:{answer:{type:"string"}},required:["answer"],additionalProperties:false};
    const first=await llm.generate("answer",new AbortController().signal,schema,{task:"scriptGeneration",maxOutputTokens:300});
    const second=await llm.generate("answer",new AbortController().signal,schema,{task:"scriptGeneration",maxOutputTokens:300});
    assert.deepEqual(first.output,{answer:"validated"});assert.deepEqual(second.output,first.output);assert.equal(f.generations,1);assert.equal(f.discoveries,1);
    assert.match(submittedMessages?.[0]?.content??"",/JSON instance matching this schema/u);assert(submittedMessages?.[0]?.content.includes(JSON.stringify(schema)));
    assert.equal((first.usage as {totalTokens:number}).totalTokens,16);
    assert.deepEqual((first.usage as {responseMetadata:Record<string,unknown>}).responseMetadata.finishReason,"stop");
    assert.equal((first.usage as {responseMetadata:Record<string,unknown>}).responseMetadata.responseModel,"creative-model-served");
  }finally{llm.close?.();f.cleanup();}
});

test("exposes sanitized provider completion metadata for empty assistant responses and accounts usage",async()=>{
  const f=fixture();f.responseContent=null;
  const llm=createCloudLlm("openrouter",f.modelId,{environment:f.environment,fetch:f.fetcher,quotaDatabasePath:join(f.dir,"quota.sqlite"),cacheFile:join(f.dir,"cache.json")});
  try{
    await assert.rejects(llm.generate("empty test",new AbortController().signal,undefined,{maxOutputTokens:48}),(error:unknown)=>
      error instanceof LlmEmptyResponseError&&error.responseMetadata.finishReason==="stop"&&error.responseMetadata.contentState==="empty"&&error.responseMetadata.reasoningTokens===2);
    const ledger=new LocalLlmQuotaLedger({databasePath:join(f.dir,"quota.sqlite"),environment:f.environment});try{
      const report=ledger.report() as {failed:number;actual_tokens:number}[];assert.equal(report[0]?.failed,1);assert.equal(report[0]?.actual_tokens,16);
    }finally{ledger.close();}
  }finally{llm.close?.();f.cleanup();}
});

test("records actual usage and rate headers when a successful provider response fails schema validation",async()=>{
  const f=fixture();f.invalidOutput=true;const llm=createCloudLlm("openrouter",f.modelId,{environment:f.environment,fetch:f.fetcher,quotaDatabasePath:join(f.dir,"quota.sqlite"),cacheFile:join(f.dir,"cache.json")});try{
    const schema={type:"object",properties:{answer:{type:"string"}},required:["answer"],additionalProperties:false};
    await assert.rejects(llm.generate("malformed structured result",new AbortController().signal,schema,{task:"scriptGeneration",maxOutputTokens:300}),/failed schema validation/u);
    const ledger=new LocalLlmQuotaLedger({databasePath:join(f.dir,"quota.sqlite"),environment:f.environment});try{
      const report=ledger.report() as {failed:number;actual_tokens:number;rate_limit_headers_json:string}[];
      assert.equal(report[0]?.failed,2);assert.equal(report[0]?.actual_tokens,32);
      assert.ok(report[0]?.rate_limit_headers_json.includes("x-ratelimit-remaining-requests"));
    }finally{ledger.close();}
  }finally{llm.close?.();f.cleanup();}
});

test("preserves sanitized OpenRouter HTTP error details without leaking credentials",async()=>{
  const f=fixture();const fetcher:typeof fetch=async(input,init)=>String(input).endsWith("/models")?f.fetcher(input,init):new Response(JSON.stringify({error:{message:"No endpoints found for this model with ZDR enabled (token or-test-secret-value-not-real)"}}),{status:404});
  const llm=createCloudLlm("openrouter",f.modelId,{environment:f.environment,fetch:fetcher,quotaDatabasePath:join(f.dir,"quota.sqlite"),cacheFile:join(f.dir,"cache.json")});try{
    await assert.rejects(llm.generate("endpoint probe",new AbortController().signal,undefined,{maxOutputTokens:32}),(error:unknown)=>error instanceof LlmProviderHttpError&&error.status===404&&/ZDR enabled/u.test(error.providerDetails)&&!error.providerDetails.includes("test-secret-value-not-real"));
  }finally{llm.close?.();f.cleanup();}
});

test("structured output errors retain bounded response and actual usage metadata",async()=>{
  const f=fixture();f.invalidOutput=true;const llm=createCloudLlm("openrouter",f.modelId,{environment:f.environment,fetch:f.fetcher,quotaDatabasePath:join(f.dir,"quota.sqlite"),cacheFile:join(f.dir,"cache.json")});try{
    const schema={type:"object",properties:{answer:{type:"string"}},required:["answer"]};
    await assert.rejects(llm.generate("bad json",new AbortController().signal,schema,{maxOutputTokens:64}),(error:unknown)=>error instanceof LlmStructuredOutputError&&error.responseMetadata.totalTokens===16&&error.responseText.includes("unexpected"));
  }finally{llm.close?.();f.cleanup();}
});

test("rejects unknown pricing before generation and respects paid and unapproved model filters",async()=>{
  const f=fixture();const unknownFetcher:typeof fetch=async(input,init)=>{if(String(input).endsWith("/models"))return Response.json({data:[{...f.model,pricing:{prompt:"0",completion:"0.0001"}}]});return f.fetcher(input,init);};
  const llm=createCloudLlm("openrouter",f.modelId,{environment:f.environment,fetch:unknownFetcher,quotaDatabasePath:join(f.dir,"quota.sqlite"),cacheFile:join(f.dir,"cache.json")});try{
    await assert.rejects(llm.generate("x",new AbortController().signal),/verified recurring free-tier eligibility/u);assert.equal(f.generations,0);
    const noCommercial={...f.environment,DVS_LLM_COMMERCIAL_APPROVED_MODELS:""};assert.equal(cloudModelEligibility("openrouter",{id:f.modelId,name:f.modelId,supportedParameters:[],inputPrice:0,outputPrice:0,freeTierEligible:true,freeTierEvidence:"",commercialUse:"unverified",verificationUrl:"",discoveredAt:""},noCommercial).allowed,false);
  }finally{llm.close?.();f.cleanup();}
});

test("429 is recorded as a consumed failed request and reports usage",async()=>{
  const f=fixture();f.responseStatus=429;const llm=createCloudLlm("openrouter",f.modelId,{environment:f.environment,fetch:f.fetcher,quotaDatabasePath:join(f.dir,"quota.sqlite"),cacheFile:join(f.dir,"cache.json")});try{
    await assert.rejects(llm.generate("rate test",new AbortController().signal),(error:unknown)=>error instanceof LlmQuotaWaitError&&error.kind==="provider-rate-limit");const ledger=new LocalLlmQuotaLedger({databasePath:join(f.dir,"quota.sqlite"),environment:f.environment});try{const report=ledger.report() as {failed:number;requests:number}[];assert.equal(report[0]?.failed,1);assert.equal(report[0]?.requests,1);
      const db=new DatabaseSync(join(f.dir,"quota.sqlite"),{readOnly:true});try{assert.equal(db.prepare("SELECT state FROM llm_provider_reservations WHERE attempt_id IS NOT NULL").get()?.state,"Failed");}finally{db.close();}
    }finally{ledger.close();}
  }finally{llm.close?.();f.cleanup();}
});

test("reservation reconciliation is atomic, per-attempt and retains no-receipt estimates",()=>{
  const f=fixture();let now=new Date("2026-12-13T12:00:00.000Z");const file=join(f.dir,"reservation-recovery.sqlite");
  const ledger=new LocalLlmQuotaLedger({databasePath:file,environment:f.environment,now:()=>now});const limits={rpm:30,rpd:100,tpm:1000,tpd:1000,scope:"account" as const};
  try{
    const one=ledger.reserve("groq","model-a","same-hash",300,limits);ledger.finish(one.id,"Completed",180,200);
    const two=ledger.reserve("groq","model-a","same-hash",300,limits);ledger.finish(two.id,"Failed",undefined,429,new Date(now.getTime()+30_000).toISOString());
    const db=new DatabaseSync(file,{readOnly:true});try{
      assert.equal(Number(db.prepare("SELECT COUNT(*) n FROM llm_provider_reservations WHERE attempt_id IS NOT NULL").get()?.n),2);
      assert.equal(Number(db.prepare("SELECT COUNT(*) n FROM llm_provider_reservations WHERE state='Completed'").get()?.n),1);
      assert.equal(Number(db.prepare("SELECT COUNT(*) n FROM llm_provider_reservations WHERE state='Failed'").get()?.n),1);
      assert.equal(Number(db.prepare("SELECT actual_tokens IS NULL AS unknown,estimated_tokens FROM llm_provider_attempts WHERE id=?").get(two.id)?.estimated_tokens),300);
    }finally{db.close();}
    assert.throws(()=>ledger.reserve("groq","model-b","cooldown",10,limits),(error:unknown)=>error instanceof LlmQuotaWaitError&&error.nextAvailableAt===new Date(now.getTime()+30_000).toISOString());
    now=new Date(now.getTime()+31_000);
    const abandoned=ledger.reserve("groq","model-b","abandoned",100,limits);
    void abandoned;
    now=new Date(now.getTime()+16*60_000);ledger.close();
    const recovered=new LocalLlmQuotaLedger({databasePath:file,environment:f.environment,now:()=>now});try{
      const db2=new DatabaseSync(file,{readOnly:true});try{
        assert.equal(db2.prepare("SELECT state FROM llm_provider_attempts WHERE request_hash='abandoned'").get()?.state,"Failed");
        assert.equal(db2.prepare("SELECT state FROM llm_provider_reservations WHERE request_hash='abandoned'").get()?.state,"Abandoned");
      }finally{db2.close();}
      assert.throws(()=>recovered.reserve("groq","model-c","still-reserved",800,limits),/quota exhausted/u);
    }finally{recovered.close();}
  }finally{try{ledger.close();}catch{/* already closed for restart simulation */}f.cleanup();}
});

test("orphaned legacy reservations expire to Abandoned without deleting their audit estimate",()=>{
  const f=fixture();let now=new Date("2026-12-13T12:00:00.000Z");const file=join(f.dir,"legacy-orphan.sqlite");
  const ledger=new LocalLlmQuotaLedger({databasePath:file,environment:f.environment,now:()=>now});
  try{
    const db=new DatabaseSync(file);try{db.prepare(`INSERT INTO llm_provider_reservations(id,provider,model,request_hash,estimated_tokens,state,created_at)
      VALUES('legacy-orphan','groq','model-a','legacy-orphan',275,'Running',?)`).run(new Date(now.getTime()-16*60_000).toISOString());
      db.prepare(`INSERT INTO llm_provider_reservations(id,provider,model,request_hash,estimated_tokens,state,created_at,retry_after)
      VALUES('expired-wait','groq','model-a','expired-wait',125,'WaitingForQuota',?,?)`).run(new Date(now.getTime()-20*60_000).toISOString(),new Date(now.getTime()-60_000).toISOString());
      db.prepare(`INSERT INTO llm_provider_attempts(provider,model,request_hash,estimated_tokens,actual_tokens,state,requested_at,finished_at)
        VALUES('groq','model-a','attempt-hash',300,225,'Completed',?,?)`).run(new Date(now.getTime()-30_000).toISOString(),now.toISOString());
      db.prepare(`INSERT INTO llm_provider_reservations(id,provider,model,request_hash,estimated_tokens,state,created_at)
        VALUES('legacy-match','groq','model-a','legacy-different-hash',300,'Running',?)`).run(now.toISOString());}finally{db.close();}
  }finally{ledger.close();}
  const recovered=new LocalLlmQuotaLedger({databasePath:file,environment:f.environment,now:()=>now});try{
    const db=new DatabaseSync(file,{readOnly:true});try{
      const row=db.prepare("SELECT state,estimated_tokens FROM llm_provider_reservations WHERE id='legacy-orphan'").get() as {state:string;estimated_tokens:number};
      assert.equal(row.state,"Abandoned");assert.equal(row.estimated_tokens,275);
      assert.equal(db.prepare("SELECT state FROM llm_provider_reservations WHERE id='expired-wait'").get()?.state,"Expired");
      const linked=db.prepare("SELECT state,attempt_id FROM llm_provider_reservations WHERE id='legacy-match'").get() as {state:string;attempt_id:number};
      assert.equal(linked.state,"Completed");assert.equal(Number(linked.attempt_id),Number(db.prepare("SELECT id FROM llm_provider_attempts WHERE request_hash='attempt-hash'").get()?.id));
      assert.equal(Number(db.prepare("SELECT COUNT(*) count FROM llm_provider_attempts WHERE request_hash='legacy-orphan'").get()?.count),0);
    }finally{db.close();}
  }finally{recovered.close();f.cleanup();}
});

test("quota ledger enforces atomic reservations across model IDs for account-wide limits",()=>{
  const f=fixture();const ledger=new LocalLlmQuotaLedger({databasePath:join(f.dir,"quota.sqlite"),environment:f.environment});try{
    ledger.reserve("openrouter","model-a","a",4,{rpm:1,rpd:10,tpm:10,scope:"account"});
    assert.throws(()=>ledger.reserve("openrouter","model-b","b",4,{rpm:1,rpd:10,tpm:10,scope:"account"}),/quota exhausted/u);
  }finally{ledger.close();f.cleanup();}
});

test("quota wait schedules the oldest expiry that restores rolling TPM capacity",()=>{
  const f=fixture();const base=new Date("2026-12-13T12:00:00.000Z");let now=new Date(base);
  const ledger=new LocalLlmQuotaLedger({databasePath:join(f.dir,"rolling-window.sqlite"),environment:{...f.environment,DVS_LLM_QUOTA_SAFETY_RESERVE:"0.2"},now:()=>now});
  const limits={rpm:30,rpd:1000,tpm:1000,tpd:200000,scope:"account" as const};
  try{
    const first=ledger.reserve("groq","openai/gpt-oss-120b","first",400,limits);ledger.finish(first.id,"Completed",400,200);
    now=new Date(base.getTime()+30_000);
    const second=ledger.reserve("groq","openai/gpt-oss-20b","second",300,limits);ledger.finish(second.id,"Completed",300,200);
    now=new Date(base.getTime()+50_000);
    assert.throws(()=>ledger.reserve("groq","qwen/qwen3.8-27b","third",200,limits),(error:unknown)=>
      error instanceof LlmQuotaWaitError&&error.nextAvailableAt===new Date(base.getTime()+60_000).toISOString());
    now=new Date(base.getTime()+60_000);
    assert.doesNotThrow(()=>ledger.reserve("groq","qwen/qwen3.8-27b","third",200,limits));
  }finally{ledger.close();f.cleanup();}
});

test("Groq observed limits and actual token usage reconcile across models without applying the reserve twice",()=>{
  const f=fixture();const now=new Date("2026-12-13T12:00:00.000Z");const ledger=new LocalLlmQuotaLedger({databasePath:join(f.dir,"groq-quota.sqlite"),environment:{...f.environment,DVS_LLM_QUOTA_SAFETY_RESERVE:"0.2"},now:()=>now});try{
    const limits={rpm:4,rpd:4,tpm:1000,tpd:2000,scope:"account" as const};
    const first=ledger.reserve("groq","openai/gpt-oss-120b","one",500,limits);
    ledger.finish(first.id,"Completed",420,200,undefined,{"x-ratelimit-limit-requests":"1000","x-ratelimit-remaining-requests":"9","x-ratelimit-reset-requests":"2m",
      "x-ratelimit-limit-tokens":"8000","x-ratelimit-remaining-tokens":"600","x-ratelimit-reset-tokens":"30s"});
    assert.throws(()=>ledger.reserve("groq","qwen/qwen3.8-27b","two",700,limits),(error:unknown)=>error instanceof LlmQuotaWaitError&&error.nextAvailableAt===new Date(now.getTime()+60_000).toISOString());
    const report=ledger.report() as {model:string;estimated_tokens:number;actual_tokens:number;rate_limit_headers_json:string}[];
    assert.equal(report[0]?.actual_tokens,420);assert.ok(report[0]?.rate_limit_headers_json.includes("x-ratelimit-remaining-tokens"));
    ledger.reserve("groq","qwen/qwen3.8-27b","third",200,limits);
    assert.throws(()=>ledger.reserve("groq","openai/gpt-oss-20b","fourth",200,limits),/quota exhausted/u);
  }finally{ledger.close();f.cleanup();}
});

test("classifies missing provider authorization and exhausted cloud quota as resumable states",()=>{
  assert.equal(classifyProductionWait(new Error("generic")),undefined);
  assert.equal(classifyProductionWait(new LlmConfigurationError("missing key")),"WaitingForConfiguration");
  assert.equal(classifyProductionWait(new LlmAuthorizationError("approval required")),"WaitingForAuthorization");
  assert.equal(classifyProductionWait(new LlmQuotaWaitError("openrouter","org/model:free",new Date().toISOString())),"WaitingForQuota");
});
