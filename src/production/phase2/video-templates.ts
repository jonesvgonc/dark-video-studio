import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { workspace } from "../io.ts";

const idSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const movement = z.enum(["static", "zoom-in", "zoom-out", "pan-horizontal", "pan-vertical", "ken-burns", "parallax"]);
const layerSchema = z.strictObject({background: z.boolean().default(true), fullScreenVisuals: z.boolean().default(true),
  pictureInPicture: z.boolean().default(false), secondaryImages: z.boolean().default(false), onScreenTitles: z.boolean().default(true),
  chapterHeadings: z.boolean().default(true), lowerThirds: z.boolean().default(true), informationalOverlays: z.boolean().default(true),
  quotes: z.boolean().default(true), statistics: z.boolean().default(true), sourceReferences: z.boolean().default(false),
  subtitles: z.boolean().default(true), watermark: z.boolean().default(true), logo: z.boolean().default(false),
  introduction: z.boolean().default(false), outro: z.boolean().default(false), chapterScreens: z.boolean().default(false),
  progressIndicator: z.boolean().default(true), sceneCounter: z.boolean().default(true)}).prefault({});

export const videoTemplateSchema = z.strictObject({
  id: idSchema, name: z.string().trim().min(1).max(100), description: z.string().max(1600).default(""),
  version: z.number().int().positive().default(1), category: z.enum(["documentary", "commentary", "storytelling", "educational", "news", "short-form", "custom"]).default("custom"),
  defaultAspectRatio: z.enum(["16:9", "9:16", "custom"]).default("16:9"),
  defaultResolution: z.strictObject({width: z.number().int().min(256).max(3840).default(1920), height: z.number().int().min(144).max(3840).default(1080)}).prefault({}),
  frameRate: z.union([z.literal(30), z.literal(60)]).default(30),
  layout: z.enum(["full-screen-image", "full-screen-video", "image-with-text", "split-screen", "picture-in-picture", "collage", "educational", "news", "custom"]).default("full-screen-image"),
  image: z.strictObject({fit: z.enum(["cover", "contain"]).default("cover"), focalX: z.number().min(0).max(1).default(.5),
    focalY: z.number().min(0).max(1).default(.5), safeAreaPercent: z.number().min(0).max(25).default(5),
    backgroundMode:z.enum(["solid","blurred"]).default("solid"),backgroundColor:z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#080910")}).prefault({}),
  visualPacing: z.strictObject({minimumSeconds: z.number().min(2).max(30).default(4), averageSeconds: z.number().min(3).max(45).default(8),
    maximumSeconds: z.number().min(4).max(60).default(15), semanticSceneChanges: z.boolean().default(true),
    reusePolicy: z.enum(["avoid", "reuse-compatible", "allow"]).default("avoid"), variations: z.number().int().min(1).max(8).default(1),
    beatTransitions: z.boolean().default(false)}).prefault({}).refine((pacing) => pacing.minimumSeconds <= pacing.averageSeconds && pacing.averageSeconds <= pacing.maximumSeconds,
      "Video template visual pacing must satisfy minimum <= average <= maximum"),
  transition: z.strictObject({type: z.enum(["hard-cut", "crossfade", "dissolve", "fade", "slide", "fade-through-black"]).default("crossfade"),
    durationMs: z.number().int().min(0).max(3000).default(350), easing: z.enum(["linear", "smooth"]).default("smooth")}).prefault({}),
  camera: z.strictObject({enabled: z.boolean().default(true), movement: z.enum(["static", "per-scene", "rotate"]).default("per-scene"),
    allowedMovements: z.array(movement).min(1).max(7).default(["zoom-in", "zoom-out", "pan-horizontal", "pan-vertical", "ken-burns"]),
    intensity: z.number().min(0).max(.2).default(.045), speed: z.number().min(.1).max(3).default(.7)}).prefault({}),
  layers: layerSchema,
  subtitlePolicy: z.enum(["disabled", "external-only", "burned-in", "external-and-burned-in"]).default("burned-in"),
  chapterPresentation: z.strictObject({visibleHeadings: z.boolean().default(true), transitionScreens: z.boolean().default(false), metadataChapters: z.boolean().default(true)}).prefault({}),
  introduction: z.strictObject({enabled: z.boolean().default(false), durationSeconds: z.number().min(0).max(30).default(0), text: z.string().max(300).default("")}).prefault({}),
  outro: z.strictObject({enabled: z.boolean().default(false), durationSeconds: z.number().min(0).max(30).default(0), text: z.string().max(300).default("")}).prefault({}),
  branding: z.strictObject({watermarkText: z.string().max(80).default("DARK VIDEO STUDIO"), logoAssetId: idSchema.optional(), position: z.enum(["top-left", "top-right", "bottom-left", "bottom-right"]).default("top-left")}).prefault({}),
  audioMixing: z.strictObject({backgroundMusicEnabled: z.boolean().default(false), musicVolume: z.number().min(0).max(.5).default(.12), duckMusic: z.boolean().default(true)}).prefault({}),
  storyboardInstructions: z.string().max(4000).default(""), rendering: z.strictObject({previewScale: z.union([z.literal(.25), z.literal(.5)]).default(.5),
    crf: z.number().int().min(12).max(35).default(17)}).prefault({}), customInstructions: z.string().max(8000).default(""),
});
export type VideoTemplate = z.output<typeof videoTemplateSchema>;
export type VideoTemplateInput = z.input<typeof videoTemplateSchema>;

const common = {defaultResolution: {width: 1920, height: 1080}, frameRate: 30 as const, visualPacing: {minimumSeconds: 4, averageSeconds: 8,
  maximumSeconds: 15, semanticSceneChanges: true, reusePolicy: "reuse-compatible" as const, variations: 1, beatTransitions: false},
  transition: {type: "crossfade" as const, durationMs: 350, easing: "smooth" as const},
  camera: {enabled: true, movement: "per-scene" as const, allowedMovements: ["zoom-in", "zoom-out", "pan-horizontal", "pan-vertical", "ken-burns"] as const,
    intensity: .045, speed: .7}, layers: {background: true, fullScreenVisuals: true, pictureInPicture: false, secondaryImages: false,
    onScreenTitles: true, chapterHeadings: true, lowerThirds: false, informationalOverlays: false, quotes: false, statistics: false,
    sourceReferences: false, subtitles: false, watermark: false, logo: false, introduction: false, outro: false, chapterScreens: false,
    progressIndicator: false, sceneCounter: false}, subtitlePolicy: "external-only" as const,
  chapterPresentation: {visibleHeadings: false, transitionScreens: false, metadataChapters: true},
  introduction: {enabled: false, durationSeconds: 0, text: ""}, outro: {enabled: false, durationSeconds: 0, text: ""},
  branding: {watermarkText: "", position: "top-left" as const}, audioMixing: {backgroundMusicEnabled: false, musicVolume: .12, duckMusic: true},
  rendering: {previewScale: .5 as const, crf: 17}, storyboardInstructions: "", customInstructions: ""};
const preset = (input: Record<string, unknown>) => videoTemplateSchema.parse({version: 1, ...common, ...input});
export const videoTemplatePresets: VideoTemplate[] = [
  preset({id: "documentary", name: "Documentary", description: "Cinematic documentary presentation with optional information layers.", category: "documentary", layout:"image-with-text",
    layers: {...common.layers, onScreenTitles: true, chapterHeadings: true, informationalOverlays: true, subtitles: true, watermark: true, progressIndicator: true, sceneCounter: true},
    subtitlePolicy: "burned-in", chapterPresentation: {visibleHeadings: true, transitionScreens: false, metadataChapters: true},
    storyboardInstructions: "Use cinematic, sourced-context visuals. Only request overlays when the selected layer configuration permits them."}),
  preset({id: "clean-visual-commentary", name: "Clean Visual Commentary", description: "Full-screen contextual images with a clean narration-led edit.", category: "commentary",
    layout: "full-screen-image", storyboardInstructions: "Generate full-frame contextual image descriptions. Do not request title cards, text overlays, corner images, secondary compositions or decorative labels. Keep semantic timing metadata internal."}),
  preset({id: "crazydev-visual-commentary", name: "CrazyDev Visual Commentary", description: "Fullscreen contextual visuals, original narration and no burned-in presentation elements.", category: "commentary",
    layout: "full-screen-image", subtitlePolicy: "external-only",
    layers: {...common.layers, fullScreenVisuals: true, pictureInPicture: false, secondaryImages: false, onScreenTitles: false,
      chapterHeadings: false, lowerThirds: false, informationalOverlays: false, quotes: false, statistics: false,
      sourceReferences: false, subtitles: false, watermark: false, logo: false, introduction: false, outro: false,
      chapterScreens: false, progressIndicator: false, sceneCounter: false},
    storyboardInstructions: "Create contextual full-screen image descriptions that change with the narration meaning. Do not request chapter title cards, text overlays, corner images, picture-in-picture, decorative text or visible titles. Preserve semantic scene and timing metadata internally."}),
  preset({id: "storytelling", name: "Storytelling", description: "Immersive full-frame visuals and narrative continuity.", category: "storytelling",
    camera: {...common.camera, intensity: .055}, layers: {...common.layers, subtitles: true}, subtitlePolicy: "external-only",
    storyboardInstructions: "Prioritize cinematic framing, recurring character consistency and continuous visual narrative."}),
  preset({id: "educational-explainer", name: "Educational Explainer", description: "Configurable diagrams, statistics and text overlays.", category: "educational", layout: "educational",
    layers: {...common.layers, onScreenTitles: true, informationalOverlays: true, statistics: true, subtitles: true}, subtitlePolicy: "burned-in",
    storyboardInstructions: "Suggest diagrams, charts and concise keywords only where the narration supports them."}),
  preset({id: "news-analysis", name: "News & Analysis", description: "Contextual imagery with optional source-aware information layers.", category: "news", layout: "news",
    layers: {...common.layers, onScreenTitles: true, lowerThirds: true, informationalOverlays: true, sourceReferences: true, subtitles: true}, subtitlePolicy: "external-only",
    storyboardInstructions: "Use contextual images and reserve headline, lower-third and source layers for explicitly configured overlays."}),
  preset({id: "short-form", name: "Short Form", description: "Vertical, mobile-safe pacing for Shorts.", category: "short-form", defaultAspectRatio: "9:16",
    defaultResolution: {width: 1080, height: 1920}, layout: "full-screen-image", image: {fit: "cover", focalX: .5, focalY: .5, safeAreaPercent: 9},
    visualPacing: {minimumSeconds: 2.5, averageSeconds: 4, maximumSeconds: 8, semanticSceneChanges: true, reusePolicy: "avoid", variations: 1, beatTransitions: false},
    layers: {...common.layers, onScreenTitles: true, subtitles: true}, subtitlePolicy: "burned-in",
    storyboardInstructions: "Compose each shot for vertical mobile framing and safe areas."}),
];

const databaseFile = join(workspace, ".studio", "video-templates.sqlite");
export class VideoTemplateStore {
  private readonly db: DatabaseSync;
  constructor(file = databaseFile) {
    mkdirSync(dirname(file), {recursive: true}); this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS video_templates (id TEXT PRIMARY KEY,name TEXT NOT NULL,current_version INTEGER NOT NULL,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS video_template_versions (template_id TEXT NOT NULL,version INTEGER NOT NULL,document TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(template_id,version),FOREIGN KEY(template_id) REFERENCES video_templates(id)); PRAGMA foreign_keys=ON;");
    for (const template of videoTemplatePresets) if (!this.db.prepare("SELECT id FROM video_templates WHERE id=?").get(template.id)) this.insert(template);
  }
  close() { this.db.close(); }
  private insert(template: VideoTemplate) {
    const now = new Date().toISOString(); this.db.exec("BEGIN IMMEDIATE");
    try { this.db.prepare("INSERT INTO video_templates (id,name,current_version,active,created_at,updated_at) VALUES (?,?,1,1,?,?)").run(template.id,template.name,now,now);
      this.db.prepare("INSERT INTO video_template_versions (template_id,version,document,created_at) VALUES (?,1,?,?)").run(template.id,JSON.stringify({...template,version:1}),now); this.db.exec("COMMIT");
    } catch(error) {this.db.exec("ROLLBACK");throw error;}
  }
  list() { return this.db.prepare("SELECT id,name,current_version AS version,created_at AS createdAt,updated_at AS updatedAt FROM video_templates WHERE active=1 ORDER BY name COLLATE NOCASE").all() as {id:string;name:string;version:number;createdAt:string;updatedAt:string}[]; }
  versions(id:string) {if(!this.db.prepare("SELECT id FROM video_templates WHERE id=?").get(id))throw new Error(`Video template not found: ${id}`);
    return this.db.prepare("SELECT version,created_at AS createdAt FROM video_template_versions WHERE template_id=? ORDER BY version DESC").all(id) as {version:number;createdAt:string}[];}
  get(id:string, version?:number):VideoTemplate|undefined {
    const row=version===undefined?this.db.prepare("SELECT v.document FROM video_templates t JOIN video_template_versions v ON v.template_id=t.id AND v.version=t.current_version WHERE t.id=? AND t.active=1").get(id)
      :this.db.prepare("SELECT document FROM video_template_versions WHERE template_id=? AND version=?").get(id,version);
    return row?videoTemplateSchema.parse(JSON.parse(String((row as {document:string}).document))):undefined;
  }
  create(raw:unknown) {const item=videoTemplateSchema.parse({...raw as object,version:1});if(this.db.prepare("SELECT id FROM video_templates WHERE id=?").get(item.id))throw new Error(`Video template ID already exists: ${item.id}`);this.insert(item);return item;}
  update(id:string,raw:unknown) {const current=this.get(id);if(!current)throw new Error(`Video template not found: ${id}`);const next=videoTemplateSchema.parse({...current,...raw as object,id,version:current.version+1});
    const now=new Date().toISOString();this.db.exec("BEGIN IMMEDIATE");try{this.db.prepare("INSERT INTO video_template_versions (template_id,version,document,created_at) VALUES (?,?,?,?)").run(id,next.version,JSON.stringify(next),now);
      this.db.prepare("UPDATE video_templates SET name=?,current_version=?,updated_at=? WHERE id=?").run(next.name,next.version,now,id);this.db.exec("COMMIT");}catch(error){this.db.exec("ROLLBACK");throw error;}return next;}
  duplicate(id:string,newId:string,name:string) {const current=this.get(id);if(!current)throw new Error(`Video template not found: ${id}`);return this.create({...current,id:newId,name,version:1});}
  delete(id:string) {const result=this.db.prepare("UPDATE video_templates SET active=0,updated_at=? WHERE id=? AND active=1").run(new Date().toISOString(),id);if(!Number(result.changes))throw new Error(`Video template not found: ${id}`);}
  import(raw:unknown) {const parsed=videoTemplateSchema.parse(raw);if(this.db.prepare("SELECT id FROM video_templates WHERE id=?").get(parsed.id))throw new Error(`Video template ID already exists: ${parsed.id}; choose a new ID or duplicate an existing template.`);return this.create({...parsed,version:1});}
  export(id:string,version?:number) {const value=this.get(id,version);if(!value)throw new Error(`Video template version not found: ${id}${version?`@${version}`:""}`);return value;}
  validate(raw:unknown) {return videoTemplateSchema.parse(raw);}
}
export function resolveVideoTemplate(id:string,version?:number) {const store=new VideoTemplateStore();try{const value=store.get(id,version);if(!value)throw new Error(`Video template not found: ${id}${version?`@${version}`:""}`);return value;}finally{store.close();}}
export function resolveVideoTemplateWithOverrides(id:string,version:number|undefined,overrides:Record<string,unknown>={}) {
  const merge=(base:unknown,patch:unknown):unknown=>{
    if(!patch||typeof patch!=="object"||Array.isArray(patch))return patch===undefined?base:patch;
    const result={...((base&&typeof base==="object"&&!Array.isArray(base)?base:{}) as Record<string,unknown>)};
    for(const [key,value] of Object.entries(patch))result[key]=value&&typeof value==="object"&&!Array.isArray(value)?merge(result[key],value):value;
    return result;
  };
  const template=resolveVideoTemplate(id,version);
  return videoTemplateSchema.parse({...merge(template,overrides) as object,id:template.id,version:template.version});
}
