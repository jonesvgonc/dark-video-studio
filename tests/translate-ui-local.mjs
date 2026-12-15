// Translate only static interface text using the local Ollama server.
import {execFileSync} from "node:child_process";
import {writeFileSync,readFileSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const dynamic=process.argv.includes("--dynamic");
const notices=process.argv.includes("--notices");
const entries=JSON.parse(execFileSync(process.execPath,[notices?"tests/i18n-notices.mjs":dynamic?"tests/i18n-dynamic.mjs":"tests/i18n-extract.mjs"],{encoding:"utf8",maxBuffer:5_000_000}));
const output=join(tmpdir(),notices?"dvs-ui-notice-translations.json":dynamic?"dvs-ui-dynamic-translations.json":"dvs-ui-translations.json");
const translations=existsSync(output)?JSON.parse(readFileSync(output,"utf8")):{};
const languages=["en-US","pt-BR","es-ES","fr-FR"];
for(let offset=0;offset<entries.length;offset+=20){
  const batch=entries.slice(offset,offset+20).filter(e=>!translations[e.key]);
  if(!batch.length)continue;
  const schema={type:"object",properties:Object.fromEntries(batch.map(e=>[e.key,{type:"object",properties:Object.fromEntries(languages.map(l=>[l,{type:"string"}])),required:languages,additionalProperties:false}])),required:batch.map(e=>e.key),additionalProperties:false};
  const response=await fetch("http://127.0.0.1:11434/api/generate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
    model:"llama3.1:8b",stream:false,format:schema,options:{temperature:0,num_predict:6500},
    prompt:"Translate each static video editing software UI string into American English, Brazilian Portuguese, Spanish and French. Preserve technical identifiers, punctuation, placeholders and meaning. Return JSON matching the schema. Input: "+JSON.stringify(batch)
  })});
  if(!response.ok)throw new Error("Local translation failed: "+response.status);
  const result=await response.json();const parsed=JSON.parse(result.response);
  for(const entry of batch){const row=parsed[entry.key];if(!row||languages.some(l=>typeof row[l]!=="string"||!row[l].trim()))throw new Error("Incomplete translation "+entry.key);translations[entry.key]=row;}
  writeFileSync(output,JSON.stringify(translations,null,2),"utf8");console.log(offset+batch.length+"/"+entries.length);
}
console.log(output);
