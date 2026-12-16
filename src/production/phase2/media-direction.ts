import { z } from "zod";

export const layouts=["PresenterFullscreen","MediaFullscreen","BottomRight","BottomLeft","TopRight","TopLeft","CenterRight","CenterLeft","TopCenter","BottomCenter","CircularOverlayRight","CircularOverlayLeft","SplitScreen","PictureInPicture","CustomPosition"] as const;
const unit=z.number().min(0).max(1);
export const overlaySchema=z.strictObject({
  shape:z.enum(["circle","rectangle","rounded"]).default("circle"),
  position:z.enum(["top-left","top-right","bottom-left","bottom-right","custom"]).default("bottom-right"),
  size:z.number().min(.05).max(.9).default(.28),width:unit.optional(),height:unit.optional(),x:unit.default(.5),y:unit.default(.5),
  marginX:unit.default(.05),marginY:unit.default(.05),border:z.boolean().default(true),
  borderColor:z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#ffffff"),borderWidth:unit.default(.003),
  radius:unit.default(.04),shadow:z.boolean().default(true),opacity:unit.default(1),
  fit:z.enum(["cover","contain"]).default("cover"),focalX:unit.default(.5),focalY:unit.default(.5),
  zoom:z.number().min(1).max(4).default(1),
});
export const directionSegmentSchema=z.strictObject({
  id:z.string().min(1).optional(),start:z.number().nonnegative(),end:z.number().positive(),
  layout:z.enum(layouts),mediaId:z.string().optional(),playback:z.enum(["continuous","pause-when-hidden","explicit"]).default("pause-when-hidden"),
  mediaStart:z.number().nonnegative().default(0),overlay:overlaySchema.optional(),
  transition:z.enum(["cut","fade"]).default("cut"),fadeSeconds:z.number().min(0).max(2).default(.25),
  narrationGain:z.number().min(0).max(2).default(1),mediaGain:z.number().min(0).max(2).optional(),
});
export const takeoverSchema=z.strictObject({at:z.number().nonnegative(),mediaId:z.string().min(1),
  start:z.number().nonnegative().default(0),end:z.number().positive(),gain:z.number().min(0).max(2).default(1)});
export const directionSchema=z.strictObject({version:z.literal(1),timeDomain:z.literal("presenterSourceSeconds"),
  segments:z.array(directionSegmentSchema).default([]),takeovers:z.array(takeoverSchema).default([])});
export const presenterFixedLayoutSchema=z.strictObject({layout:z.enum(layouts).default("BottomRight"),overlay:overlaySchema.prefault({}),
  presenterGain:z.number().min(0).max(2).default(1),mediaGain:z.number().min(0).max(2).default(.1)});
export type Direction=z.output<typeof directionSchema>;
export type Overlay=z.output<typeof overlaySchema>;
export type Layout=typeof layouts[number];
export type ResolvedSegment={startFrame:number;endFrame:number;sourceStartFrame:number;layout:Layout|"MediaTakeover";
  mediaId?:string;mediaStartFrame:number;overlay:Overlay;transition:"cut"|"fade";fadeFrames:number;narrationGain:number;mediaGain:number};
export type MediaInfo={id:string;kind:"image"|"video";durationSeconds?:number;hasAudio?:boolean};
export function resolveDirection(direction:Direction,sourceFrames:number,fps:number,media:MediaInfo[]):ResolvedSegment[] {
  if(!Number.isSafeInteger(sourceFrames)||sourceFrames<1||!Number.isFinite(fps)||fps<=0)throw new Error("Invalid presenter duration");
  const frame=(n:number)=>Math.round(n*fps);
  const known=new Map(media.map(m=>[m.id,m]));
  const segments=direction.segments.map(s=>({...s,a:frame(s.start),b:frame(s.end)})).sort((a,b)=>a.a-b.a);
  let previous=0;
  for(const s of segments){
    if(s.a<previous||s.b<=s.a||s.b>sourceFrames)throw new Error("Presentation segments overlap or exceed source duration");
    if(s.layout!=="PresenterFullscreen"&&!s.mediaId)throw new Error("This layout requires a media reference");
    if(s.mediaId&&!known.has(s.mediaId))throw new Error("Unknown media: "+s.mediaId);
    previous=s.b;
  }
  const inserts=direction.takeovers.map((t,index)=>({...t,atFrame:frame(t.at),index})).sort((a,b)=>a.atFrame-b.atFrame||a.index-b.index);
  for(const t of inserts){
    const m=known.get(t.mediaId);
    if(t.atFrame>sourceFrames||!m||m.kind!=="video"||frame(t.end)<=frame(t.start)||
      frame(t.end)>frame(m.durationSeconds??0))throw new Error("Invalid media takeover: "+t.mediaId);
  }
  const result:ResolvedSegment[]=[];let output=0;
  const boundaries=[...new Set([0,sourceFrames,...segments.flatMap(s=>[s.a,s.b]),...inserts.map(t=>t.atFrame)])].sort((a,b)=>a-b);
  const add=(length:number,layout:ResolvedSegment["layout"],sourceStartFrame:number,mediaId:string|undefined,mediaStartFrame:number,
    overlay:Overlay,transition:"cut"|"fade",fadeFrames:number,narrationGain:number,mediaGain:number)=>{
    if(length<=0)return;
    result.push({startFrame:output,endFrame:output+length,sourceStartFrame,layout,mediaId,mediaStartFrame,overlay,transition,
      fadeFrames:Math.min(fadeFrames,length-1),narrationGain,mediaGain});output+=length;
  };
  const elapsed=new Map<string,number>();
  for(let i=0;i<boundaries.length;i++){
    const a=boundaries[i]!;
    for(const t of inserts.filter(t=>t.atFrame===a))add(frame(t.end)-frame(t.start),"MediaTakeover",a,t.mediaId,frame(t.start),overlaySchema.parse({}),"cut",0,0,t.gain);
    const b=boundaries[i+1];if(b===undefined)break;
    const s=segments.find(s=>s.a<=a&&s.b>=b);
    const id=s?.mediaId;const layout=s?.layout??"PresenterFullscreen";
    const layoutPosition:Record<string,Overlay["position"]>={
      BottomRight:"bottom-right",BottomLeft:"bottom-left",TopRight:"top-right",TopLeft:"top-left",
      CenterRight:"custom",CenterLeft:"custom",TopCenter:"custom",BottomCenter:"custom",CustomPosition:"custom",
    };
    const defaults:Partial<Overlay>=layout==="CircularOverlayLeft"?{position:"bottom-left",shape:"circle"}:
      layout==="CircularOverlayRight"?{position:"bottom-right",shape:"circle"}:
      layout==="PictureInPicture"?{position:"bottom-right",shape:"rounded"}:
      layoutPosition[layout]?{position:layoutPosition[layout]}:{};
    const positions:Partial<Record<string,{x:number;y:number}>>={CenterRight:{x:.82,y:.5},CenterLeft:{x:.18,y:.5},TopCenter:{x:.5,y:.12},BottomCenter:{x:.5,y:.88}};
    const overlay=overlaySchema.parse({...defaults,...positions[layout],...s?.overlay});
    const base=s?frame(s.mediaStart):0;
    const offset=s?.playback==="continuous"?a:s?.playback==="explicit"?a-s.a:(elapsed.get(id??"")??0);
    const mediaStart=base+offset;
    const mediaInfo=id?known.get(id):undefined;
    if(id&&mediaInfo?.kind==="video"&&layout!=="PresenterFullscreen"&&mediaStart+(b-a)>frame(mediaInfo.durationSeconds??0))
      throw new Error("Media assignment exceeds source duration: "+id);
    add(b-a,layout,a,id,mediaStart,overlay,s?.transition??"cut",frame(s?.fadeSeconds??0),s?.narrationGain??1,
      layout==="PresenterFullscreen"?0:s?.mediaGain??.1);
    if(id&&layout!=="PresenterFullscreen")elapsed.set(id,(elapsed.get(id)??0)+b-a);
  }
  return result;
}
export function sourceToOutputFrame(frame:number,segments:ResolvedSegment[]) {
  const s=segments.find(s=>s.layout!=="MediaTakeover"&&frame>=s.sourceStartFrame&&frame<s.sourceStartFrame+s.endFrame-s.startFrame);
  return s?s.startFrame+frame-s.sourceStartFrame:undefined;
}
export function shiftPresenterCues<T extends {startMs:number;endMs:number}>(cues:T[],segments:ResolvedSegment[],fps:number):T[]{
  return cues.flatMap(c=>segments.filter(s=>s.layout!=="MediaTakeover").flatMap(s=>{
    const a=s.sourceStartFrame*1000/fps,b=a+(s.endFrame-s.startFrame)*1000/fps;
    const start=Math.max(c.startMs,a),end=Math.min(c.endMs,b),offset=(s.startFrame-s.sourceStartFrame)*1000/fps;
    return end>start?[{...c,startMs:Math.round(start+offset),endMs:Math.round(end+offset)}]:[];
  }));
}

export type DirectionEvent={id:string;outputFrame:number;presenterSourceFrame:number;
  type:"layout"|"media"|"overlay"|"transition"|"takeover"|"audio";source:"manual"|"live"|"import";
  sessionId?:string;createdAt:string;segment?:z.input<typeof directionSegmentSchema>};
/** Converts already captured direction events. Recording and interactive editing are future work. */
export function directionFromEvents(events:DirectionEvent[],endSourceSeconds:number):Direction {
  const ordered=[...events].sort((a,b)=>a.presenterSourceFrame-b.presenterSourceFrame);
  const segments=ordered.flatMap((e,i)=>e.segment?[{...e.segment,start:e.segment.start,
    end:ordered.slice(i+1).find(next=>next.segment)?.segment?.start??endSourceSeconds}]:[]);
  return directionSchema.parse({version:1,timeDomain:"presenterSourceSeconds",segments,takeovers:[]});
}

export const mixedClipSchema=z.strictObject({id:z.string().min(1),path:z.string().min(1),
  trimStart:z.number().nonnegative().default(0),trimEnd:z.number().positive().optional(),
  duration:z.number().positive().optional(),weight:z.number().positive().default(1),
  gain:z.number().min(0).max(2).optional(),audioEnabled:z.boolean().default(true)});
export type MixedClip=z.output<typeof mixedClipSchema>;
export function assertUniqueMediaIds(clips:readonly Pick<MixedClip,"id">[]) {
  if(new Set(clips.map(c=>c.id)).size!==clips.length)throw new Error("Duplicate media identifiers");
}
export const localProductionSchema=z.discriminatedUnion("mode",[
  z.strictObject({mode:z.literal("images-to-video"),clips:z.array(mixedClipSchema.extend({description:z.string().trim().min(1).max(2000).optional()})).min(1),
    vision:z.strictObject({endpoint:z.string().url(),model:z.string().min(1),authorized:z.boolean().default(false)}).optional(),
    context:z.string().max(4000).default(""),narrationGain:z.number().min(0).max(2).default(1)}),
  z.strictObject({mode:z.literal("mixed-continuous"),narration:z.string().min(1),clips:z.array(mixedClipSchema).min(1),
    narrationGain:z.number().min(0).max(2).default(1),videoGain:z.number().min(0).max(2).default(.1),
    conflict:z.enum(["review","extend"]).default("review"),subtitles:z.string().optional()}),
  z.strictObject({mode:z.literal("mixed-segmented"),narrations:z.array(z.string().min(1)).min(1),clips:z.array(mixedClipSchema).min(1),
    narrationGain:z.number().min(0).max(2).default(1),videoGain:z.number().min(0).max(2).default(1),subtitles:z.string().optional()}),
  z.strictObject({mode:z.literal("presenter"),presenter:z.string().min(1),presentedContent:z.string().min(1).optional(),externalAudio:z.string().optional(),
    audioOffsetSeconds:z.number().default(0),videoOffsetSeconds:z.number().nonnegative().default(0),
    clips:z.array(mixedClipSchema).default([]),direction:directionSchema.default({version:1,timeDomain:"presenterSourceSeconds",segments:[],takeovers:[]}),
    directionMode:z.enum(["fixed-layout","manual","live","script","file","ai","hybrid"]).default("fixed-layout"),
    fixedLayout:presenterFixedLayoutSchema.prefault({}),
    mediaPlayback:z.enum(["continuous","pause-when-hidden","explicit"]).default("continuous"),
    durationPolicy:z.enum(["presenter","presented-content","longest","hold-last","hide-after-end","explicit-trim"]).default("presenter"),
    narrationGain:z.number().min(0).max(2).default(1),script:z.string().optional(),subtitles:z.string().optional()}),
]);
export type LocalProduction=z.output<typeof localProductionSchema>;
export function presenterMediaClips(p:Extract<LocalProduction,{mode:"presenter"}>) {
  if(!p.presentedContent||p.clips.some(c=>c.path===p.presentedContent))return p.clips;
  return [...p.clips,{id:"presented-content",path:p.presentedContent,trimStart:0,weight:1,audioEnabled:true}];
}
export function resolvedPresenterDirection(p:Extract<LocalProduction,{mode:"presenter"}>,sourceFrames:number,fps:number,media:MediaInfo[]) {
  if(p.direction.segments.length)return resolveDirection(p.direction,sourceFrames,fps,media);
  const layout=p.fixedLayout.layout;
  const segment={start:0,end:sourceFrames/fps,layout,
    ...(!["PresenterFullscreen"].includes(layout)?{mediaId:presenterMediaClips(p).find(c=>c.id==="presented-content")?.id??p.clips[0]?.id}:{}),
    playback:p.mediaPlayback,overlay:p.fixedLayout.overlay,narrationGain:p.fixedLayout.presenterGain,mediaGain:p.fixedLayout.mediaGain};
  return resolveDirection(directionSchema.parse({version:1,timeDomain:"presenterSourceSeconds",segments:[segment],takeovers:[]}),sourceFrames,fps,media);
}
export type MixedSlice={clipId:string;startFrame:number;endFrame:number;sourceStartFrame:number;gain:number;narrationIndex?:number};
export function allocateMixed(clips:(MixedClip & {kind:"image"|"video";durationSeconds?:number})[],fps:number,
  narrationFrames:number[],mode:"continuous"|"segmented",videoGain:number,conflict:"review"|"extend"="review") {
  if(!clips.length||!narrationFrames.length||fps<=0)throw new Error("Missing mixed media or narration");
  const frames=(n:number)=>Math.round(n*fps);
  const videoLength=(c:typeof clips[number])=>{
    const end=c.trimEnd??(c.duration===undefined?c.durationSeconds:c.trimStart+c.duration)??0;
    if(end>(c.durationSeconds??0)+1/fps||end<=c.trimStart)throw new Error("Invalid video trim: "+c.id);
    return frames(end)-frames(c.trimStart);
  };
  const groups:{indices:number[];video:boolean}[]=[];
  clips.forEach((c,i)=>{const video=c.kind==="video";const last=groups.at(-1);
    if(!video&&last&&!last.video)last.indices.push(i);else groups.push({indices:[i],video});});
  const imageGroups=groups.filter(g=>!g.video);
  if(mode==="segmented"&&imageGroups.length!==narrationFrames.length)throw new Error("Narration count must match consecutive image groups");
  const totalVideo=clips.filter(c=>c.kind==="video").reduce((n,c)=>n+videoLength(c),0);
  let imageBudget=(narrationFrames[0]??0)-totalVideo;
  if(mode==="continuous"&&imageGroups.length&&imageBudget<imageGroups.reduce((n,g)=>n+g.indices.length,0)){
    if(conflict==="review")throw new Error("Narration is too short for the video clips and images; trim clips or explicitly extend the timeline");
    imageBudget=imageGroups.reduce((n,g)=>n+g.indices.length,0);
  }
  if(mode==="continuous"&&!imageGroups.length&&totalVideo<(narrationFrames[0]??0))
    throw new Error("Video clips do not cover the complete narration; add visual assets or extend the clips explicitly");
  if(mode==="continuous"&&!imageGroups.length&&totalVideo!==narrationFrames[0]&&conflict==="review")
    throw new Error("Video duration differs from narration; resolve the timeline explicitly");
  const slices:MixedSlice[]=[];let cursor=0,groupIndex=0,usedWeight=0;
  const imageWeight=clips.filter(c=>c.kind==="image").reduce((n,c)=>n+c.weight,0);
  for(const group of groups){
    if(group.video){const c=clips[group.indices[0]!]!;const length=videoLength(c);
      slices.push({clipId:c.id,startFrame:cursor,endFrame:cursor+length,sourceStartFrame:frames(c.trimStart),gain:c.audioEnabled?(c.gain??videoGain):0});cursor+=length;
    }else{
      const weights=group.indices.map(i=>clips[i]!.weight),sum=weights.reduce((a,b)=>a+b,0);
      const groupWeight=weights.reduce((a,b)=>a+b,0);
      const length=mode==="segmented"?narrationFrames[groupIndex]!:Math.round(imageBudget*(usedWeight+groupWeight)/imageWeight)-Math.round(imageBudget*usedWeight/imageWeight);
      let allocated=0,weight=0;
      group.indices.forEach((i,j)=>{const c=clips[i]!;weight+=weights[j]!;const next=Math.round(length*weight/sum);
        if(next<=allocated)throw new Error("Insufficient frames for image "+c.id);
        slices.push({clipId:c.id,startFrame:cursor,endFrame:cursor+next-allocated,sourceStartFrame:0,gain:0,narrationIndex:mode==="segmented"?groupIndex:0});
        cursor+=next-allocated;allocated=next;});
      usedWeight+=groupWeight;groupIndex++;
    }
  }
  return {slices,durationFrames:cursor};
}
