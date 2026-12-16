import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { workspace, readJson, writeJson } from "../io.ts";
import { llmTasks, defaultGeminiRoutes, geminiTextModels } from "./llm-routing.ts";
import { comfyUrl } from "./comfyui.ts";

const taskModel=z.string().refine((model)=>model in geminiTextModels,{message:"Choose a registered Gemini text model"});
const registryReference=z.strictObject({id:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).max(64),version:z.number().int().positive()}).nullable();
const httpOrigin=z.url({protocol:/^https?$/u}).refine((value)=>{const parsed=new URL(value);return !parsed.username&&!parsed.password&&!parsed.search&&!parsed.hash&&parsed.pathname==="/";},{message:"Use an HTTP(S) origin without credentials, path, query or fragment"}).transform((value)=>new URL(value).origin);

export const generalSettingsSchema=z.strictObject({
  interfaceLocale:z.enum(["en-US","pt-BR","es-ES","fr-FR"]).nullable().default(null),
  mode:z.enum(["idea-to-video","script-to-video","audio-to-video","audio-images","audio-prompts","script-audio","standalone","mixed-continuous","mixed-segmented","presenter"]).default("idea-to-video"),
  language:z.enum(["pt","en","es"]).default("pt"),
  format:z.enum(["youtube","shorts"]).default("youtube"),
  duration:z.number().int().min(20).max(900).default(60),
  outputs:z.array(z.enum(["research","script","narration-audio","transcription","storyboard","visual-prompts","visual-assets","subtitles","thumbnail","youtube-titles","youtube-metadata","preview-video","final-video","production-package"])).min(1).default(["preview-video"]),
  videoTemplateId:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).max(64).default("documentary"),
  scriptTemplateId:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).max(64).nullable().optional(),
  llmProvider:z.enum(["editorial","ollama","openai","gemini","groq","openrouter"]).default("ollama"),
  llmTaskRouting:z.partialRecord(z.enum(llmTasks),z.strictObject({provider:z.enum(["gemini","ollama","groq","openrouter"]),model:z.string().trim().min(1).max(180)})).default({}),
  llmFallbacks:z.array(z.strictObject({provider:z.enum(["gemini","ollama","groq","openrouter"]),model:z.string().trim().min(1).max(180)})).max(3).default([]),
  llmRoutingPreset:z.enum(["free-cloud-quality","free-cloud-balanced","free-cloud-high-volume","groq-only","google-free-only","openrouter-free-only","local-only","custom"]).default("custom"),
  googleTaskModels:z.partialRecord(z.enum(llmTasks),taskModel).default(defaultGeminiRoutes),
  transcriptionProvider:z.enum(["aligned","faster-whisper"]).default("aligned"),
  ttsProvider:z.enum(["espeak","windows-sapi","piper","kokoro","chatterbox","elevenlabs","gemini"]).default("piper"),
  ttsVoice:z.string().trim().min(1).max(120).optional(),
  ttsModel:z.string().trim().min(1).max(180).optional(),
  imageProvider:z.enum(["illustration","comfyui"]).default("comfyui"),
  ollamaEndpoint:httpOrigin.optional(),
  ollamaModel:z.string().trim().min(1).max(120).optional(),
  comfyuiEndpoint:comfyUrl.optional(),
  comfyuiCheckpoint:z.string().trim().min(1).max(300).optional(),
  comfyuiWorkflowId:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).max(64).optional(),
  comfyuiWorkflowVersion:z.number().int().positive().optional(),
  visualPolicy:z.enum(["ImportedAssetsOnly","HybridAssets","GeneratedAssetsOnly"]).default("GeneratedAssetsOnly"),
  visualOrdering:z.enum(["Sequential","Uniform","Semantic","Manual","Storyboard","Hybrid"]).default("Hybrid"),
  subtitlePresetId:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).max(64).default("documentary"),
  audioProcessingPreset:z.enum(["original","natural","dynamic","documentary","cinematic","custom"]).default("documentary"),
  voiceProfile:registryReference.default(null),
  audioProcessingProfile:registryReference.default(null),
  approvalPolicy:z.enum(["preview-approval","save-draft","queue"]).default("preview-approval"),
  fps:z.union([z.literal(30),z.literal(60)]).default(30),
  resources:z.strictObject({
    maxConcurrentProjects:z.number().int().min(1).max(8).default(1),
    maxConcurrentTts:z.number().int().min(1).max(8).default(1),
    maxConcurrentFfmpeg:z.number().int().min(1).max(8).default(1),
    maxConcurrentRemotion:z.number().int().min(1).max(8).default(1),
  }).default({maxConcurrentProjects:1,maxConcurrentTts:1,maxConcurrentFfmpeg:1,maxConcurrentRemotion:1}),
});
export type GeneralSettings=z.output<typeof generalSettingsSchema>;
export function effectiveBatchConcurrency(globalLimit:number,batchLimit:number,requested?:number){
  for(const value of [globalLimit,batchLimit,...(requested===undefined?[]:[requested])])if(!Number.isSafeInteger(value)||value<1||value>8)throw new Error("Concurrency limits must be integers between 1 and 8");
  return Math.min(globalLimit,batchLimit,requested??globalLimit);
}
const settingsPath=join(workspace,".studio","general-settings.json");

export class GeneralSettingsStore{
  private readonly file:string;
  constructor(file=settingsPath){this.file=file;}
  get():GeneralSettings{
    if(!existsSync(this.file))return generalSettingsSchema.parse({
      ollamaModel:"gemma4:e4b",ollamaEndpoint:"http://127.0.0.1:11434",ttsVoice:"pt_BR-cadu-medium",
      comfyuiEndpoint:"http://127.0.0.1:8188",comfyuiCheckpoint:"flux-2-klein-4b.safetensors",
      comfyuiWorkflowId:"flux2-klein-4b",comfyuiWorkflowVersion:2,
    });
    return generalSettingsSchema.parse(readJson(this.file));
  }
  update(raw:unknown):GeneralSettings{
    const current=this.get();
    const settings=generalSettingsSchema.parse({...current,...raw as object});
    mkdirSync(dirname(this.file),{recursive:true});writeJson(this.file,settings);return settings;
  }
  reset():GeneralSettings{const settings=generalSettingsSchema.parse({llmProvider:"ollama",imageProvider:"comfyui",ollamaModel:"gemma4:e4b",ollamaEndpoint:"http://127.0.0.1:11434",ttsVoice:"pt_BR-cadu-medium",comfyuiEndpoint:"http://127.0.0.1:8188",comfyuiCheckpoint:"flux-2-klein-4b.safetensors",comfyuiWorkflowId:"flux2-klein-4b",comfyuiWorkflowVersion:2});mkdirSync(dirname(this.file),{recursive:true});writeJson(this.file,settings);return settings;}
}
