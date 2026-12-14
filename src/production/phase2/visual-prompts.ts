import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { projectState, safeId } from "./config.ts";
import { hashFile, writeJson } from "../io.ts";

export const visualPromptPolicies = ["Automatic", "ReviewBeforeGeneration", "Manual", "Hybrid"] as const;
export type VisualPromptPolicy = (typeof visualPromptPolicies)[number];
export const visualPromptSchema = z.strictObject({
  id: safeId, projectId: safeId, sceneId: safeId.optional(), slotId: safeId, order: z.number().int().positive(),
  positive: z.string().trim().min(1).max(6000), negative: z.string().max(3000).default(""),
  originalUserPrompt: z.string().max(6000).optional(), styleReference: z.string().max(1000).optional(),
  characterReference: z.string().max(1000).optional(), environmentReference: z.string().max(1000).optional(),
  startMs: z.number().nonnegative().optional(), endMs: z.number().positive().optional(), targetDurationMs: z.number().positive().optional(),
  generationSettings: z.record(z.string(), z.unknown()).default({}), source: z.enum(["user", "generated", "hybrid"]),
  version: z.number().int().positive(), approval: z.enum(["pending", "approved", "rejected", "locked"]),
  generation: z.enum(["pending", "running", "completed", "failed", "skipped"]).default("pending"),
  assets: z.array(z.object({path: z.string(), hash: z.string().regex(/^[a-f0-9]{64}$/), variation: z.number().int().positive().optional()})).default([]),
  selectedAsset: z.string().optional(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
  history: z.array(z.object({version: z.number().int().positive(), positive: z.string(), negative: z.string(), changedAt: z.iso.datetime(), reason: z.string()})).default([]),
});
export type VisualPrompt = z.output<typeof visualPromptSchema>;
export const visualPromptCollectionSchema = z.strictObject({version: z.literal(1), projectId: safeId, policy: z.enum(visualPromptPolicies),
  global: z.object({positive: z.string().default(""), negative: z.string().default(""), visualStyle: z.string().default(""),
    medium: z.string().default(""), lighting: z.string().default(""), palette: z.string().default(""), camera: z.string().default(""),
    composition: z.string().default(""), characterConsistency: z.string().default(""), environmentConsistency: z.string().default(""),
    aspectRatio: z.string().default("16:9"), language: z.string().default("en"), instructions: z.string().default(""),
    compositionPolicy: z.enum(["exact", "append", "prepend", "merge"]).default("exact")}).prefault({}),
  prompts: z.array(visualPromptSchema), updatedAt: z.iso.datetime()});
export type VisualPromptCollection = z.output<typeof visualPromptCollectionSchema>;

export function visualPromptPath(projectId: string) { return join(projectState(projectId), "visual-prompts.json"); }
export function loadVisualPrompts(projectId: string): VisualPromptCollection | undefined {
  const file = visualPromptPath(projectId);
  return existsSync(file) ? visualPromptCollectionSchema.parse(JSON.parse(readFileSync(file, "utf8"))) : undefined;
}
export function saveVisualPrompts(collection: VisualPromptCollection) {
  const parsed = visualPromptCollectionSchema.parse(collection);
  writeJson(visualPromptPath(parsed.projectId), parsed);
  return parsed;
}
function makePrompt(projectId: string, row: Record<string, unknown>, order: number, source: "user" | "generated" | "hybrid"): VisualPrompt {
  const now = new Date().toISOString();
  const positive = String(row.positive ?? row.prompt ?? row.imagePrompt ?? row.text ?? "").trim();
  return visualPromptSchema.parse({id: row.id ?? `prompt-${String(order).padStart(4, "0")}-${randomUUID().slice(0, 8)}`,
    projectId, sceneId: row.sceneId || row.scene ? String(row.sceneId ?? row.scene).toLocaleLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "") : undefined,
    slotId: row.slotId ?? `visual-${String(order).padStart(4, "0")}`, order, positive,
    negative: String(row.negative ?? row.negativePrompt ?? ""), originalUserPrompt: source === "user" || source === "hybrid" ? positive : undefined,
    ...(row.startMs !== undefined ? {startMs: Number(row.startMs)} : {}), ...(row.endMs !== undefined ? {endMs: Number(row.endMs)} : {}),
    ...(row.targetDurationMs !== undefined || row.durationMs !== undefined ? {targetDurationMs: Number(row.targetDurationMs ?? row.durationMs)} : {}),
    generationSettings: row.generationSettings && typeof row.generationSettings === "object" ? row.generationSettings : {},
    source, version: 1, approval: "pending", generation: "pending", assets: [], createdAt: now, updatedAt: now, history: []});
}
function csvRows(text: string) {
  const records: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) { const c = text[i]!;
    if (quoted && c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
    else if (c === '"') quoted = !quoted;
    else if (c === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((c === "\n" || c === "\r") && !quoted) { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); if (row.some((v) => v.trim())) records.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (quoted) throw new Error("Prompt CSV has an unclosed quoted field");
  row.push(cell); if (row.some((v) => v.trim())) records.push(row);
  if (!records.length) return [];
  const headers = records.shift()!.map((v) => v.trim());
  if (!headers.some((v) => ["prompt", "positive", "imagePrompt", "text"].includes(v))) throw new Error("Prompt CSV requires a prompt, positive, imagePrompt or text column");
  return records.map((values) => Object.fromEntries(headers.map((key, i) => [key, values[i]?.trim() ?? ""])));
}
function parseMarkdown(text: string): Record<string, unknown>[] {
  const chunks = text.split(/(?=^#{1,6}\s+(?:image|visual|prompt|scene)\s*#?\d+)/gimu).map((v) => v.trim()).filter(Boolean);
  if (chunks.length <= 1) throw new Error("Markdown prompt import is ambiguous: add headings such as '## Image 1' for each prompt");
  return chunks.map((chunk) => {
    const heading = chunk.match(/^#{1,6}\s+(.+?)(?:\r?\n|$)/u)?.[1] ?? "";
    const content = chunk.replace(/^#{1,6}\s+.+?(?:\r?\n|$)/u, "").trim();
    const scene = heading.match(/scene\s+([\w-]+)/iu)?.[1] ?? heading.match(/(?:image|visual|prompt)\s*#?\d+\s*[—-]\s*([\w-]+)/iu)?.[1];
    const negative = content.match(/^(?:negative|negative prompt)\s*:\s*(.+)$/imu)?.[1]?.trim();
    const positive = content.replace(/^(?:negative|negative prompt)\s*:\s*.+$/imu, "").trim();
    return {positive, negative, sceneId: scene};
  });
}
function parsePromptRows(file:string,content:string,parsing:"lines"|"paragraphs"|"numbered-blocks"="lines") {
  const extension=extname(file).toLocaleLowerCase();
  let rows: Record<string, unknown>[];
  if (extension === ".json") {
    const parsed = JSON.parse(content) as unknown;
    const data = Array.isArray(parsed) ? parsed : (parsed as {prompts?: unknown[]; items?: unknown[]; visualPrompts?: unknown[]})?.prompts ??
      (parsed as {items?: unknown[]})?.items ?? (parsed as {visualPrompts?: unknown[]})?.visualPrompts;
    if (!Array.isArray(data)) throw new Error("Prompt JSON must be an array or contain a prompts array");
    rows = data.map((value) => typeof value === "string" ? {positive: value} : value as Record<string, unknown>);
  } else if (extension === ".csv") rows = csvRows(content);
  else if (extension === ".md" || extension === ".markdown") rows = parseMarkdown(content);
  else if (extension === ".txt") {
    const strategy = parsing;
    if (strategy === "paragraphs") rows = content.split(/\r?\n\s*\r?\n/gu).map((positive) => ({positive: positive.trim()})).filter(({positive}) => positive);
    else if (strategy === "numbered-blocks") {
      const matches = [...content.matchAll(/^\s*(\d+)[.)]\s+([\s\S]*?)(?=^\s*\d+[.)]\s+|\s*$)/gmu)];
      if (!matches.length || matches.length * 1 < content.split(/\r?\n/gu).filter((line) => line.trim()).length / 2) {
        throw new Error("Numbered prompt import is ambiguous; every prompt must begin with a number and '.' or ')' ");
      }
      rows = matches.map((match) => ({order: Number(match[1]), positive: match[2]?.trim()}));
    } else rows = content.split(/\r?\n/gu).map((positive) => ({positive: positive.trim()})).filter(({positive}) => positive);
  } else throw new Error("Supported prompt imports: TXT, Markdown, CSV and JSON");
  if (!rows.length) throw new Error("No visual prompts were found in the input file");
  return {rows,extension};
}
export function previewVisualPromptImport(file: string, options: {projectId: string; parsing?: "lines" | "paragraphs" | "numbered-blocks"}) {
  const content = readFileSync(file, "utf8").replace(/^\uFEFF/u, "").normalize("NFC");
  const {rows,extension}=parsePromptRows(file,content,options.parsing);
  const prompts = rows.map((row, index) => makePrompt(options.projectId, row, Number(row.order ?? index + 1), "user"));
  const errors = prompts.flatMap((prompt, index) => prompt.endMs !== undefined && prompt.startMs !== undefined && prompt.endMs <= prompt.startMs
    ? [{index, message: "endMs must be greater than startMs"}] : []);
  return {source: file, sourceHash: hashFile(file), promptCount: prompts.length, preview: prompts.slice(0, 10), errors,
    warnings: extension === ".txt" && options.parsing === undefined && content.includes("\n\n")
      ? ["Text contains multiple paragraphs; explicitly choose lines or paragraphs parsing to confirm intended prompt boundaries."] : []};
}
export function importVisualPrompts(file: string, options: {projectId: string; parsing?: "lines" | "paragraphs" | "numbered-blocks";
  policy?: VisualPromptPolicy; replace?: boolean}) {
  const preview = previewVisualPromptImport(file, options);
  if (preview.errors.length) throw new Error("Prompt import validation failed: " + preview.errors.map(({message}) => message).join("; "));
  const content=readFileSync(file,"utf8").replace(/^\uFEFF/u,"").normalize("NFC");
  const {rows}=parsePromptRows(file,content,options.parsing);
  const all=rows.map((row,index)=>makePrompt(options.projectId,row,Number(row.order??index+1),"user"));
  const previous = loadVisualPrompts(options.projectId);
  const prompts = options.replace === false && previous ? [...previous.prompts, ...all.map((p,index)=>({...p,order:previous.prompts.length+index+1}))] : all;
  return saveVisualPrompts({version:1,projectId:options.projectId,policy:options.policy??previous?.policy??"Manual",
    global:previous?.global??{positive:"",negative:"",visualStyle:"",medium:"",lighting:"",palette:"",camera:"",composition:"",
      characterConsistency:"",environmentConsistency:"",aspectRatio:"16:9",language:"en",instructions:"",compositionPolicy:"exact"},prompts,updatedAt:new Date().toISOString()});
}
export function fromStoryboard(projectId: string, scenes: {id:string;imagePrompt?:string;negativePrompt?:string;audioStartMs?:number;audioEndMs?:number}[], policy: VisualPromptPolicy) {
  const existing = loadVisualPrompts(projectId);
  const previous = new Map(existing?.prompts.map((p)=>[p.sceneId,p]) ?? []);
  const prompts = scenes.flatMap((scene,index) => {
    const manual = previous.get(scene.id);
    if (manual && (manual.source === "user" || manual.approval === "locked" || manual.approval === "approved")) return [manual];
    if (policy === "Manual" && !manual) return [];
    const positive = scene.imagePrompt?.trim();
    if (!positive) return [];
    return [makePrompt(projectId,{id:manual?.id,slotId:manual?.slotId,sceneId:scene.id,positive,
      negative:scene.negativePrompt,startMs:scene.audioStartMs,endMs:scene.audioEndMs},index+1,manual?"hybrid":"generated")];
  });
  return saveVisualPrompts({version:1,projectId,policy,global:existing?.global??visualPromptCollectionSchema.parse({version:1,projectId,policy,prompts:[],updatedAt:new Date().toISOString()}).global,
    prompts:prompts.map((prompt)=>policy==="Automatic"&&prompt.source==="generated"?{...prompt,approval:"approved" as const}:prompt),updatedAt:new Date().toISOString()});
}
export function resolveVisualPrompt(prompt: VisualPrompt, global: VisualPromptCollection["global"]) {
  if (prompt.source === "user" && global.compositionPolicy === "exact") return {positive:prompt.positive,negative:prompt.negative};
  const style = [global.positive, global.visualStyle, global.medium, global.lighting, global.palette, global.camera,
    global.composition, global.characterConsistency, global.environmentConsistency, global.aspectRatio, global.instructions].filter(Boolean).join(", ");
  const components = [prompt.positive, prompt.styleReference, prompt.characterReference, prompt.environmentReference, style].filter(Boolean);
  const positive = global.compositionPolicy === "prepend" ? [style,prompt.positive].filter(Boolean).join(", ")
    : global.compositionPolicy === "append" ? [prompt.positive,style].filter(Boolean).join(", ") : [...new Set(components)].join(", ");
  return {positive,negative:[prompt.negative,global.negative].filter(Boolean).join(", ")};
}
export function editVisualPrompt(projectId:string,promptId:string,change:{positive?:string;negative?:string;generationSettings?:Record<string,unknown>}) {
  const collection=loadVisualPrompts(projectId);if(!collection)throw new Error("Project has no visual prompt collection");
  const index=collection.prompts.findIndex(({id})=>id===promptId);if(index<0)throw new Error("Visual prompt was not found");
  const prior=collection.prompts[index]!;if(prior.approval==="locked")throw new Error("Locked visual prompt cannot be edited until it is explicitly unlocked");
  const now=new Date().toISOString();const next=visualPromptSchema.parse({...prior,...change,version:prior.version+1,approval:"pending",generation:"pending",
    selectedAsset:undefined,assets:prior.assets,updatedAt:now,history:[...prior.history,{version:prior.version,positive:prior.positive,negative:prior.negative,changedAt:now,reason:"user-edit"}]});
  collection.prompts[index]=next;collection.updatedAt=now;saveVisualPrompts(collection);return next;
}
export function setVisualPromptStatus(projectId:string,ids:string[],status:"approved"|"rejected"|"locked"|"pending") {
  const collection=loadVisualPrompts(projectId);if(!collection)throw new Error("Project has no visual prompt collection");
  const selected=new Set(ids);let changed=0;
  collection.prompts=collection.prompts.map((prompt)=>{if(selected.size&&!selected.has(prompt.id))return prompt;
    if(prompt.approval==="locked"&&status!=="pending")return prompt;
    changed++;return {...prompt,approval:status,updatedAt:new Date().toISOString()};});
  collection.updatedAt=new Date().toISOString();saveVisualPrompts(collection);return {changed,collection};
}
export function exportVisualPrompts(collection:VisualPromptCollection,file:string,filter:{ids?:string[];status?:"approved"|"pending"|"rejected";clean?:boolean}={}) {
  const wanted=new Set(filter.ids??[]);const prompts=collection.prompts.filter((p)=>(!wanted.size||wanted.has(p.id))&&(!filter.status||p.approval===filter.status));
  if(!prompts.length)throw new Error("No prompts match export filters");
  const ext=extname(file).toLowerCase(), clean=filter.clean??false;
  const data=ext===".txt"?prompts.map(({positive})=>positive).join("\n\n"):
    ext===".md"?prompts.map((p)=>`## Image ${p.order}${p.sceneId?` — ${p.sceneId}`:""}\n\n${p.positive}${p.negative?`\n\nNegative: ${p.negative}`:""}`).join("\n\n"):
    ext===".csv"?["order,sceneId,prompt,negative,startMs,endMs,durationMs",...prompts.map((p)=>[p.order,p.sceneId??"",p.positive,p.negative,p.startMs??"",p.endMs??"",p.targetDurationMs??""].map((v)=>`"${String(v).replace(/"/gu,'""')}"`).join(","))].join("\n"):
    ext===".json"?JSON.stringify(clean?prompts.map(({positive,negative})=>({positive,negative})):prompts,null,2):
    (()=>{throw new Error("Prompt exports support TXT, Markdown, CSV and JSON")})();
  writeJsonOutput(file,data);return {file,count:prompts.length};
}
function writeJsonOutput(file:string,content:string){mkdirSync(dirname(file),{recursive:true});writeFileSync(file,content+"\n","utf8");}
export function promptSourceFile(projectId:string){return visualPromptPath(projectId);}
