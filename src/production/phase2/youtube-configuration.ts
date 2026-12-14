import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { workspace, writeJson } from "../io.ts";
import { configSchema, type Config } from "./config.ts";
import type { ChannelProfile } from "./creative-studio.ts";

const slug=z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const base={id:slug,name:z.string().trim().min(1).max(100),version:z.number().int().positive().default(1),createdAt:z.string().datetime(),updatedAt:z.string().datetime()};
const descriptionSchema=z.strictObject({...base,description:z.string().max(600).default(""),blocks:z.array(z.strictObject({id:slug,title:z.string().max(120).default(""),body:z.string().max(3000),enabled:z.boolean().default(true)})).max(30)});
const thumbnailSchema=z.strictObject({...base,description:z.string().max(600).default(""),style:z.string().max(160).default("cinematic editorial"),composition:z.string().max(800).default("single focal subject, clear negative space"),palette:z.array(z.string().max(50)).max(12).default([]),typography:z.string().max(300).default("bold readable sans-serif"),textMaxCharacters:z.number().int().min(0).max(60).default(28),width:z.number().int().min(320).max(3840).default(1280),height:z.number().int().min(180).max(2160).default(720)});
export type YoutubeDescriptionTemplate=z.infer<typeof descriptionSchema>;
export type ThumbnailCompositionTemplate=z.infer<typeof thumbnailSchema>;
export type YoutubeTemplateSelection={descriptionTemplateId?:string;descriptionTemplateVersion?:number;thumbnailTemplateId?:string;thumbnailTemplateVersion?:number};

/** Attach an exact, user-authored Channel Profile snapshot for this generation request only. */
export function authorizeChannelProfileForMetadata(config:Config,profile:ChannelProfile,explicitlyAuthorized:boolean):Config{
  if(!explicitlyAuthorized)throw new Error("Explicit authorization is required before sharing Channel Profile content with the selected LLM");
  return configSchema.parse({...config,youtubeMetadata:{...config.youtubeMetadata,channelProfile:{id:profile.id,version:profile.version,
    snapshot:{name:profile.name,data:profile.data}}}});
}

export class YoutubeConfigurationStore {
  private readonly file:string;
  constructor(file=join(workspace,".studio","youtube-configuration.json")){this.file=file;}
  private read<T>(key:"descriptions"|"thumbnails",schema:z.ZodType<T>):T[]{if(!existsSync(this.file))return[];const value=JSON.parse(readFileSync(this.file,"utf8")) as Record<string,unknown>;return z.array(schema).parse(value[key]??[]);}
  private write(descriptions:YoutubeDescriptionTemplate[],thumbnails:ThumbnailCompositionTemplate[]){mkdirSync(dirname(this.file),{recursive:true});writeJson(this.file,{version:1,descriptions,thumbnails});}
  private descriptionVersions(){return this.read("descriptions",descriptionSchema);}
  descriptionVersionList(id:string){return this.descriptionVersions().filter(item=>item.id===id).sort((a,b)=>b.version-a.version).map(({version,createdAt})=>({version,createdAt}));}
  descriptions(){const latest=new Map<string,YoutubeDescriptionTemplate>();for(const item of this.descriptionVersions())if(!latest.has(item.id)||latest.get(item.id)!.version<item.version)latest.set(item.id,item);return [...latest.values()];}
  description(id:string,version?:number){const rows=this.descriptionVersions().filter(x=>x.id===id);return version?rows.find(x=>x.version===version):rows.sort((a,b)=>a.version-b.version).at(-1);}
  saveDescription(raw:unknown){const now=new Date().toISOString(),parsed=descriptionSchema.parse({...raw as object,version:1,createdAt:now,updatedAt:now});const rows=this.descriptionVersions(),previous=this.description(parsed.id);const saved=descriptionSchema.parse({...parsed,version:(previous?.version??0)+1,createdAt:previous?.createdAt??parsed.createdAt,updatedAt:new Date().toISOString()});rows.push(saved);this.write(rows,this.read("thumbnails",thumbnailSchema));return saved;}
  duplicateDescription(id:string,newId:string,name?:string){const source=this.description(id);if(!source)throw new Error(`YouTube description template not found: ${id}`);if(this.description(newId))throw new Error(`YouTube description template already exists: ${newId}`);return this.saveDescription({...source,id:newId,name:name??`${source.name} copy`,version:1,createdAt:undefined,updatedAt:undefined});}
  private thumbnailVersions(){return this.read("thumbnails",thumbnailSchema);}
  thumbnailVersionList(id:string){return this.thumbnailVersions().filter(item=>item.id===id).sort((a,b)=>b.version-a.version).map(({version,createdAt})=>({version,createdAt}));}
  thumbnails(){const latest=new Map<string,ThumbnailCompositionTemplate>();for(const item of this.thumbnailVersions())if(!latest.has(item.id)||latest.get(item.id)!.version<item.version)latest.set(item.id,item);return [...latest.values()];}
  thumbnail(id:string,version?:number){const rows=this.thumbnailVersions().filter(x=>x.id===id);return version?rows.find(x=>x.version===version):rows.sort((a,b)=>a.version-b.version).at(-1);}
  saveThumbnail(raw:unknown){const now=new Date().toISOString(),parsed=thumbnailSchema.parse({...raw as object,version:1,createdAt:now,updatedAt:now});const rows=this.thumbnailVersions(),previous=this.thumbnail(parsed.id);const saved=thumbnailSchema.parse({...parsed,version:(previous?.version??0)+1,createdAt:previous?.createdAt??parsed.createdAt,updatedAt:new Date().toISOString()});rows.push(saved);this.write(this.descriptionVersions(),rows);return saved;}
  duplicateThumbnail(id:string,newId:string,name?:string){const source=this.thumbnail(id);if(!source)throw new Error(`Thumbnail template not found: ${id}`);if(this.thumbnail(newId))throw new Error(`Thumbnail template already exists: ${newId}`);return this.saveThumbnail({...source,id:newId,name:name??`${source.name} copy`,version:1,createdAt:undefined,updatedAt:undefined});}
  applyToConfig(config:Config,selection:YoutubeTemplateSelection):Config{
    const description=selection.descriptionTemplateId?this.description(selection.descriptionTemplateId,selection.descriptionTemplateVersion):undefined;
    const thumbnail=selection.thumbnailTemplateId?this.thumbnail(selection.thumbnailTemplateId,selection.thumbnailTemplateVersion):undefined;
    if(selection.descriptionTemplateId&&!description)throw new Error("YouTube description template not found: "+selection.descriptionTemplateId+(selection.descriptionTemplateVersion?"@v"+selection.descriptionTemplateVersion:""));
    if(selection.thumbnailTemplateId&&!thumbnail)throw new Error("Thumbnail template not found: "+selection.thumbnailTemplateId+(selection.thumbnailTemplateVersion?"@v"+selection.thumbnailTemplateVersion:""));
    const composition=thumbnail?.composition.toLowerCase()??"";
    const compositionPreset=composition.includes("center")?"centered-title":composition.includes("minimal")?"minimalist":composition.includes("bottom")?"bold-bottom":"editorial-split";
    return configSchema.parse({...config,
      ...(description?{youtubeMetadata:{...config.youtubeMetadata,descriptionTemplateId:description.id,descriptionTemplateVersion:description.version,
        descriptionBlocks:description.blocks.filter(block=>block.enabled).map(block=>[block.title,block.body].filter(Boolean).join("\n"))}}:{}),
      ...(thumbnail?{thumbnail:{...config.thumbnail,compositionTemplateId:thumbnail.id,compositionTemplateVersion:thumbnail.version,
        visualStyle:[thumbnail.style,...thumbnail.palette].filter(Boolean).join(", ").slice(0,300),compositionPreset,
        width:thumbnail.width,height:thumbnail.height,
        compositionInstructions:[thumbnail.composition,thumbnail.typography,thumbnail.textMaxCharacters?"Thumbnail text up to "+thumbnail.textMaxCharacters+" characters.":""].filter(Boolean).join("; ").slice(0,1200)}}:{})});
  }
}
