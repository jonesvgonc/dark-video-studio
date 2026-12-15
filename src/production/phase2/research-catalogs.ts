import {existsSync, readFileSync} from "node:fs";
import {basename, isAbsolute, join, relative, resolve, sep} from "node:path";
import {z} from "zod";
import {motifs} from "../../model.ts";
import {fingerprint, hashFile, readJson, root, workspace, writeJson} from "../io.ts";
import {safeId} from "./config.ts";

const localized=z.strictObject({pt:z.string().trim().min(1),en:z.string().trim().min(1),es:z.string().trim().min(1)});
const source=z.strictObject({id:safeId,title:z.string().trim().min(1),publisher:z.string().trim().min(1),
  url:z.url({protocol:/^https$/u}),accessedOn:z.iso.date(),reliability:z.enum(["high","medium","low"]).optional()});
const draftSource=source.extend({excerpt:z.string().default("")});
const fact=z.strictObject({id:safeId,motif:z.enum(motifs),key:safeId,value:z.string().trim().min(1),
  sourceIds:z.array(safeId).min(1),status:z.enum(["verified","speculation"]),heading:localized,copy:localized});
const area=z.strictObject({id:safeId,title:z.string().trim().min(1),factIds:z.array(safeId).default([])});
const context=z.strictObject({id:safeId,title:z.string().trim().min(1),copy:localized,sourceIds:z.array(safeId).min(1)});
const approvedClaim=fact.omit({status:true});
const decision=z.strictObject({key:safeId,severity:z.enum(["minor","moderate","major","critical"]),
  nature:z.enum(["numerical-discrepancy","date-discrepancy","terminology-difference","different-source-scope",
    "different-methodology","contradictory-historical-interpretation","unverified-claim"]),
  strategy:z.enum(["investigate-additional-sources","compare-definitions-and-methodologies","attribute-to-sources",
    "supported-approximation","exclude-nonessential-claim","present-multiple-interpretations","request-human-review"]),
  rationale:z.string().trim().min(1),excludedFactIds:z.array(safeId).default([]),approvedClaim:approvedClaim.optional()});
export const researchCatalogSchema=z.strictObject({topics:z.array(z.strictObject({aliases:z.array(z.string().trim().min(1)).min(1),
  sources:z.array(source),facts:z.array(fact),supportingContext:z.array(context).default([]),coverageAreas:z.array(area).default([]),
  conflictDecisions:z.array(decision).default([])}))});
export type ResearchCatalog=z.infer<typeof researchCatalogSchema>;
export const catalogIndexSchema=z.strictObject({version:z.literal(1),catalogs:z.array(z.strictObject({
  id:safeId,file:z.string().min(1),status:z.enum(["approved","draft"]).default("approved"),
  approvedAt:z.iso.datetime().optional(),approvedBy:z.string().trim().min(1).optional(),sourceDraftId:safeId.optional(),
}))});
export type CatalogIndex=z.infer<typeof catalogIndexSchema>;
export const catalogDraftSchema=z.strictObject({
  version:z.literal(1),id:safeId,projectId:safeId,topic:z.string().trim().min(3),language:z.enum(["pt","en","es"]),
  status:z.literal("pending-review"),createdAt:z.iso.datetime(),
  aliases:z.array(z.string().trim().min(1)).min(1),sources:z.array(draftSource),facts:z.array(fact.omit({status:true})),
  warnings:z.array(z.string()),provider:z.string().optional(),
});
export type ResearchCatalogDraft=z.infer<typeof catalogDraftSchema>;
export type CatalogMatch={catalogId:string;topicIndex:number;aliases:string[];score:number;path:string};

const indexPath=join(root,"projects","catalog-index.json");
const approvedDirectory=resolve(root,"projects");
const localWorkspace=resolve(workspace);
const stopWords=new Set(["a","as","o","os","de","da","do","das","dos","e","em","no","na","nos","nas","para","por","com","um","uma",
  "the","a","an","of","and","in","on","to","for","with","history","historia","história","about","sobre","falar"]);
const normalizedTokens=(value:string)=>value.toLocaleLowerCase().normalize("NFD").replace(/\p{M}/gu,"")
  .split(/[^a-z0-9]+/u).filter(token=>(token.length>1||/^[ivxlcdm]+$/u.test(token))&&!stopWords.has(token));
const normalizedPhrase=(value:string)=>normalizedTokens(value).join(" ");
function safeWithin(parent:string,child:string){const rel=relative(parent,child);return rel!==""&&!rel.startsWith(".."+sep)&&rel!==".."&&!isAbsolute(rel);}
function catalogIdFromPath(file:string){return basename(file).replace(/\.json$/iu,"").toLocaleLowerCase().replace(/[^a-z0-9]+/gu,"-").replace(/^-|-$/gu,"").slice(0,52)||"selected-catalog";}
function uniqueId(prefix:string,id:string){return safeId.parse((prefix+"-"+id).slice(0,64));}

export function readCatalogIndex():CatalogIndex{
  if(!existsSync(indexPath))return {version:1,catalogs:[]};
  return catalogIndexSchema.parse(readJson(indexPath));
}
export function researchCatalogFingerprint(){
  const index=readCatalogIndex();
  const entries=index.catalogs.filter(({status})=>status==="approved").map(entry=>{
    const file=resolve(approvedDirectory,entry.file);
    if(!safeWithin(approvedDirectory,file))throw new Error("Catalog path escapes projects directory: "+entry.id);
    return {id:entry.id,file:entry.file,hash:existsSync(file)?hashFile(file):"missing"};
  });
  return fingerprint(entries);
}
export function listResearchCatalogs(){const index=readCatalogIndex();return index.catalogs.map(entry=>{
  const file=resolve(approvedDirectory,entry.file);
  if(!safeWithin(approvedDirectory,file))return {...entry,available:false,topics:0,topicAliases:[] as string[][]};
  if(!existsSync(file))return {...entry,available:false,topics:0,topicAliases:[] as string[][]};
  const catalog=researchCatalogSchema.parse(readJson(file));
  return {...entry,available:true,topics:catalog.topics.length,topicAliases:catalog.topics.map(({aliases})=>aliases)};
});}

function topicScore(query:string,aliases:string[]){
  const queryPhrase=normalizedPhrase(query);const queryWords=new Set(normalizedTokens(query));
  let best=0;
  for(const alias of aliases){
    const phrase=normalizedPhrase(alias);if(!phrase)continue;
    if(queryPhrase===phrase||queryPhrase.includes(phrase)||phrase.includes(queryPhrase))best=Math.max(best,1);
    const words=normalizedTokens(alias);const overlap=words.filter(word=>queryWords.has(word)).length;
    if(overlap>=2)best=Math.max(best,overlap/Math.min(words.length,queryWords.size));
  }
  return best;
}

function registryEntries(selectedCatalog:string){
  const index=readCatalogIndex();
  const entries=index.catalogs.filter(({status})=>status==="approved").map(entry=>{
    const file=resolve(approvedDirectory,entry.file);
    if(!safeWithin(approvedDirectory,file))throw new Error("Catalog path escapes projects directory: "+entry.id);
    return {id:entry.id,file};
  });
  const selected=resolve(selectedCatalog);
  if(!existsSync(selected))throw new Error("Configured research catalog file does not exist: "+selected);
  if(!entries.some(({file})=>file.toLocaleLowerCase()===selected.toLocaleLowerCase()))
    entries.push({id:catalogIdFromPath(selected),file:selected});
  return entries;
}

export function discoverResearchCatalogTopics(topic:string,selectedCatalog:string){
  const matches:{catalogId:string;topic:ResearchCatalog["topics"][number];score:number;path:string}[]=[];
  for(const entry of registryEntries(selectedCatalog)){
    if(!existsSync(entry.file))continue;
    const catalog=researchCatalogSchema.parse(readJson(entry.file));
    catalog.topics.forEach((item,index)=>{
      const score=topicScore(topic,item.aliases);
      if(score>=.8)matches.push({catalogId:entry.id,topic:item,score,path:entry.file+"#"+index});
    });
  }
  const selected=resolve(selectedCatalog);
  const defaultCatalog=join(root,"projects","research-catalog.json");
  const scoped=selected!==defaultCatalog?matches.filter(match=>match.path.startsWith(selected+"#")):[];
  // A focused catalog can coexist with a short overview in the general wars catalog.
  // Prefer the most complete match for a single topic to avoid merging duplicate sources.
  return (scoped.length?scoped:matches).sort((a,b)=>b.score-a.score||b.topic.facts.length-a.topic.facts.length||a.catalogId.localeCompare(b.catalogId));
}

export function namespaceCatalogTopic(entry:{catalogId:string;topic:ResearchCatalog["topics"][number]}){
  const sourceIds=new Map(entry.topic.sources.map(item=>[item.id,uniqueId(entry.catalogId,item.id)]));
  const factIds=new Map(entry.topic.facts.map(item=>[item.id,uniqueId(entry.catalogId,item.id)]));
  return {
    aliases:entry.topic.aliases,
    sources:entry.topic.sources.map(item=>({...item,id:sourceIds.get(item.id)!})),
    facts:entry.topic.facts.map(item=>({...item,id:factIds.get(item.id)!,key:uniqueId(entry.catalogId,item.key),
      sourceIds:item.sourceIds.map(id=>sourceIds.get(id)??uniqueId(entry.catalogId,id))})),
    supportingContext:entry.topic.supportingContext.map(item=>({...item,id:uniqueId(entry.catalogId,item.id),
      sourceIds:item.sourceIds.map(id=>sourceIds.get(id)??uniqueId(entry.catalogId,id))})),
    coverageAreas:entry.topic.coverageAreas.map(item=>({...item,id:uniqueId(entry.catalogId,item.id),
      factIds:item.factIds.map(id=>factIds.get(id)??uniqueId(entry.catalogId,id))})),
    conflictDecisions:entry.topic.conflictDecisions.map(item=>({...item,key:uniqueId(entry.catalogId,item.key),
      excludedFactIds:item.excludedFactIds.map(id=>factIds.get(id)??uniqueId(entry.catalogId,id)),
      ...(item.approvedClaim?{approvedClaim:{...item.approvedClaim,id:uniqueId(entry.catalogId,item.approvedClaim.id),
        key:uniqueId(entry.catalogId,item.approvedClaim.key),sourceIds:item.approvedClaim.sourceIds.map(id=>sourceIds.get(id)??uniqueId(entry.catalogId,id))}}:{})})),
  };
}

export function readResearchCatalogDraft(projectId:string){
  safeId.parse(projectId);const file=join(localWorkspace,"out",projectId,"phase2","research-catalog-draft.json");
  return existsSync(file)?catalogDraftSchema.parse(JSON.parse(readFileSync(file,"utf8"))):undefined;
}

export function approveResearchCatalogDraft(input:{projectId:string;catalogId:string;factIds:string[];reviewer:string}){
  const projectId=safeId.parse(input.projectId),catalogId=safeId.parse(input.catalogId),reviewer=z.string().trim().min(1).max(120).parse(input.reviewer);
  const draft=readResearchCatalogDraft(projectId);if(!draft)throw new Error("No research catalog draft exists for project "+projectId);
  if(!input.factIds.length)throw new Error("Select at least one reviewed fact with --fact-ids");
  const chosen=[...new Set(input.factIds)].map(id=>draft.facts.find(item=>item.id===id));
  if(chosen.some(item=>!item))throw new Error("One or more selected fact IDs are missing from the draft");
  const chosenFacts=chosen.filter((item):item is NonNullable<typeof item>=>Boolean(item));
  if(chosenFacts.some(item=>item.sourceIds.some(id=>!draft.sources.some(sourceItem=>sourceItem.id===id))))
    throw new Error("A selected fact references a source that is absent from the draft");
  const destination=resolve(approvedDirectory,catalogId+".json");
  if(!safeWithin(approvedDirectory,destination))throw new Error("Catalog output path is outside projects");
  const existing=existsSync(destination)?researchCatalogSchema.parse(readJson(destination)):{topics:[]};
  const existingTopic=existing.topics.find(item=>item.aliases.some(alias=>draft.aliases.some(candidate=>normalizedPhrase(candidate)===normalizedPhrase(alias))));
  const topic=existingTopic??{aliases:draft.aliases,sources:[],facts:[],supportingContext:[],coverageAreas:[],conflictDecisions:[]};
  const existingFactById=new Map(topic.facts.map(item=>[item.id,item]));
  const newFacts=chosenFacts.map(item=>{
    const prior=existingFactById.get(item.id);
    const id=prior&&prior.value!==item.value?uniqueId(catalogId,item.id):item.id;
    return {...item,id,status:"verified" as const};
  });
  const appended=newFacts.filter(item=>!existingFactById.has(item.id));
  const selectedSourceIds=new Set(appended.flatMap(item=>item.sourceIds));
  const topicSourceById=new Map(topic.sources.map(item=>[item.id,item]));
  const sourceIdMap=new Map(draft.sources.filter(item=>selectedSourceIds.has(item.id)).map((item)=>{
    const sameUrl=topic.sources.find(prior=>prior.url===item.url);
    const prior=topicSourceById.get(item.id);
    return [item.id,sameUrl?.id??(prior?uniqueId(catalogId,item.id):item.id)] as const;
  }));
  const selectedSources=draft.sources.filter(item=>selectedSourceIds.has(item.id)&&
    !topic.sources.some(prior=>prior.url===item.url))
    .map(({id,title,publisher,url,accessedOn,reliability})=>({id:sourceIdMap.get(id)!,title,publisher,url,accessedOn,...(reliability?{reliability}:{})}));
  const normalizedFacts=appended.map(item=>({...item,sourceIds:item.sourceIds.map(id=>sourceIdMap.get(id)??id)}));
  const nextTopic={...topic,sources:[...topic.sources,...selectedSources],facts:[...topic.facts,...normalizedFacts]};
  const topics=existingTopic?existing.topics.map(item=>item===existingTopic?nextTopic:item):[...existing.topics,nextTopic];
  writeJson(destination,{topics});
  const index=readCatalogIndex();const file=relative(approvedDirectory,destination).split(sep).join("/");
  const catalogs=index.catalogs.filter(item=>item.id!==catalogId);
  catalogs.push({id:catalogId,file,status:"approved",approvedAt:new Date().toISOString(),approvedBy:reviewer,sourceDraftId:draft.id});
  writeJson(indexPath,{version:1,catalogs});
  return {projectId,catalogId,file:destination,reviewer,approvedFacts:appended.map(item=>item.id),sourceCount:selectedSources.length};
}
