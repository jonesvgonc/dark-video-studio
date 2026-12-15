import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Manifest, Scene, TimedWord } from "../../model.ts";
import { workspace, writeJson } from "../io.ts";
import { safeId } from "./config.ts";

export const editorCueSchema = z.strictObject({ id: z.string().min(1).max(100), startMs: z.number().int().nonnegative(),
  endMs: z.number().int().positive(), text: z.string().trim().min(1).max(500) });
export const audiencePresentationSchema = z.strictObject({
  title:z.string().max(300).optional(), chapterTitle:z.string().max(300).optional(),
  lowerThird:z.string().max(300).optional(), information:z.string().max(500).optional(),
  quote:z.string().max(1000).optional(), statistics:z.array(z.string().max(200)).max(10).optional(), source:z.string().max(500).optional(),
});
export const sceneEditSchema = z.strictObject({ id: z.string().min(1).max(100), startFrame: z.number().int().nonnegative().optional(),
  durationFrames: z.number().int().positive().optional(), camera: z.enum(["ken-burns", "pan", "zoom", "parallax"]).optional(),
  transition: z.object({type:z.enum(["fade-through-black","crossfade","slide"]),frames:z.number().int().nonnegative().max(300)}).optional(),
  visualAssetIds: z.array(z.string().min(1)).max(20).optional(), presentation:audiencePresentationSchema.optional() });
export const timelineEditSchema = z.strictObject({version:z.literal(1),projectId:safeId,updatedAt:z.iso.datetime(),
  scenes:z.array(sceneEditSchema).max(500),cues:z.array(editorCueSchema).max(5000).optional()});
export type TimelineEdits = z.infer<typeof timelineEditSchema>;
export const timelineEditPath = (projectId:string) => join(workspace,".studio",safeId.parse(projectId),"phase2","timeline-edits.json");

export function validateTimelineEdits(manifest:Manifest, input:unknown):TimelineEdits {
  const parsed=timelineEditSchema.parse(input);
  if(parsed.projectId!==manifest.projectId)throw new Error("Timeline edits belong to another project");
  const sceneById=new Map(manifest.scenes.map(scene=>[scene.id,scene]));
  const ids=new Set<string>();
  for(const edit of parsed.scenes){
    if(ids.has(edit.id))throw new Error(`Duplicate scene edit: ${edit.id}`);ids.add(edit.id);
    const scene=sceneById.get(edit.id);if(!scene)throw new Error(`Unknown scene: ${edit.id}`);
    const start=edit.startFrame??scene.startFrame,duration=edit.durationFrames??scene.durationFrames;
    if(start+duration>manifest.durationFrames)throw new Error(`Scene ${edit.id} extends beyond the narration timeline`);
    if(edit.transition&&edit.transition.frames>=duration)throw new Error(`Transition for ${edit.id} must be shorter than its scene`);
    if(edit.visualAssetIds){const known=new Set(manifest.assets.map(asset=>asset.id));const unknown=edit.visualAssetIds.find(id=>!known.has(id));if(unknown)throw new Error(`Unknown visual asset ${unknown} in scene ${edit.id}`);}
  }
  if(parsed.cues){let previousStart=-1;for(const cue of parsed.cues){if(cue.startMs<previousStart)throw new Error("Subtitle cues must be ordered by start time");if(cue.startMs>=cue.endMs)throw new Error(`Subtitle cue ${cue.id} has an invalid time range`);if(cue.endMs>manifest.durationFrames/manifest.fps*1000+50)throw new Error(`Subtitle cue ${cue.id} exceeds the narration duration`);previousStart=cue.startMs;}}
  return parsed;
}

export function persistTimelineEdits(manifest:Manifest, input:unknown):TimelineEdits {
  const edits=validateTimelineEdits(manifest,input);writeJson(timelineEditPath(manifest.projectId),edits);return edits;
}
export function readTimelineEdits(projectId:string):TimelineEdits|undefined {const file=timelineEditPath(projectId);return existsSync(file)?timelineEditSchema.parse(JSON.parse(readFileSync(file,"utf8"))):undefined;}
export function applyTimelineEdits(manifest:Manifest, edits:TimelineEdits|undefined):Manifest {
  if(!edits)return manifest;
  const byId=new Map(edits.scenes.map(edit=>[edit.id,edit]));
  const scenes=manifest.scenes.map(scene=>{const edit=byId.get(scene.id);if(!edit)return scene;return {...scene,...(edit.startFrame!==undefined?{startFrame:edit.startFrame}:{}),
    ...(edit.durationFrames!==undefined?{durationFrames:edit.durationFrames}:{}),...(edit.camera?{camera:edit.camera}:{}),
    ...(edit.transition?{transition:edit.transition}:{}),...(edit.presentation?{presentation:edit.presentation}:{}),...(edit.visualAssetIds?{visualAssetIds:edit.visualAssetIds,visualAssetId:edit.visualAssetIds[0]}:{})} as Scene;});
  const cues=edits.cues?.map(({text,startMs,endMs})=>({text,startMs,endMs,timestampMs:startMs,confidence:null}));
  const words:TimedWord[]=manifest.production?.words??[];
  return {...manifest,scenes,...(cues?{narration:{...manifest.narration,cues},production:{...manifest.production!,words}}:{})};
}
