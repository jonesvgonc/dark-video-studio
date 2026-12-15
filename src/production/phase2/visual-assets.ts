import { readdirSync, statSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { z } from "zod";
import { hashFile, probe } from "../io.ts";

export const visualAssetPolicies = ["ImportedAssetsOnly", "HybridAssets", "GeneratedAssetsOnly"] as const;
export const visualOrderingStrategies = ["Sequential", "Uniform", "Semantic", "Manual", "Storyboard", "Hybrid"] as const;
const imageExtensions = new Set([".png", ".jpeg", ".jpg", ".webp", ".bmp", ".tif", ".tiff"]);
const videoExtensions = new Set([".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v"]);
const visualId = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const visualAssetSchema = z.strictObject({
  id: visualId.optional(), path: z.string().trim().min(1), order: z.number().int().positive().optional(),
  description: z.string().trim().max(1000).optional(), tags: z.array(z.string().trim().min(1).max(80)).max(40).default([]),
  sceneId: visualId.optional(), startMs: z.number().nonnegative().optional(), endMs: z.number().positive().optional(),
  durationMs: z.number().positive().optional(), focalX: z.number().min(0).max(1).optional(), focalY: z.number().min(0).max(1).optional(),
  camera: z.enum(["static", "zoom-in", "zoom-out", "pan-horizontal", "pan-vertical", "ken-burns", "parallax"]).optional(),
  transition: z.enum(["hard-cut", "crossfade", "dissolve", "fade", "slide", "fade-through-black"]).optional(),
  required: z.boolean().default(true), fit: z.enum(["cover", "contain"]).optional(),
  backgroundMode: z.enum(["solid", "blurred"]).optional(), backgroundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});
export type VisualAssetInput = z.output<typeof visualAssetSchema>;
export const visualImportManifestSchema=z.strictObject({version:z.literal(1),sourcePolicy:z.enum(visualAssetPolicies),
  ordering:z.enum(visualOrderingStrategies),allowReuse:z.boolean(),generateGapAssets:z.boolean(),
  assets:z.array(visualAssetSchema.extend({id:visualId,filename:z.string().min(1),sha256:z.string().regex(/^[a-f0-9]{64}$/),
    mediaType:z.enum(["image","footage"]),width:z.number().int().positive(),height:z.number().int().positive(),aspectRatio:z.number().positive(),
    durationSeconds:z.number().positive().optional(),origin:z.literal("user-provided"),validationStatus:z.literal("valid")})),
  invalidFiles:z.array(z.strictObject({path:z.string(),error:z.string()})),
  duplicates:z.array(z.strictObject({path:z.string(),duplicateOf:z.string(),sha256:z.string()})),warnings:z.array(z.string())});
export type InspectedVisualAsset = Omit<VisualAssetInput,"id"> & {id:string;path: string; filename: string; sha256: string; mediaType: "image" | "footage";
  width: number; height: number; aspectRatio: number; durationSeconds?: number; origin: "user-provided"; validationStatus: "valid"};
export type VisualImportManifest = {version: 1; sourcePolicy: typeof visualAssetPolicies[number]; ordering: typeof visualOrderingStrategies[number];
  allowReuse: boolean; generateGapAssets: boolean; assets: InspectedVisualAsset[]; invalidFiles: {path: string; error: string}[];
  duplicates: {path: string; duplicateOf: string; sha256: string}[]; warnings: string[]};

const safeSlug = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase()
  .replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 52) || "visual";

export function naturalVisualSort(paths: string[]) {
  const collator = new Intl.Collator(undefined, {numeric: true, sensitivity: "base"});
  return [...paths].sort((a, b) => collator.compare(basename(a), basename(b)) || a.localeCompare(b));
}

export function collectVisualPaths(options: {files?: string[]; directories?: string[]; recursive?: boolean; baseDirectory?: string}) {
  const base = resolve(options.baseDirectory ?? process.cwd());
  const files: string[] = [], explicitPaths:string[]=[],directoryPaths:string[]=[], ignored: {path: string; error: string}[] = [];
  const push = (value: string, explicit: boolean) => {
    const path = resolve(base, value), extension = extname(path).toLocaleLowerCase();
    if (!imageExtensions.has(extension) && !videoExtensions.has(extension)) {
      if (explicit) ignored.push({path, error: "Unsupported visual format. Supported: PNG, JPEG, JPG, WebP, BMP, TIFF, MP4, MOV and WebM"});
      return;
    }
    if (!files.includes(path)) {files.push(path);(explicit?explicitPaths:directoryPaths).push(path);}
  };
  for (const file of options.files ?? []) push(file, true);
  const visit = (directory: string) => {
    for (const entry of readdirSync(directory, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(directory, entry.name);
      if (entry.isFile()) push(path, false);
      else if (entry.isDirectory() && options.recursive) visit(path);
    }
  };
  for (const item of options.directories ?? []) {
    const directory = resolve(base, item);
    try { if (!statSync(directory).isDirectory()) ignored.push({path: directory, error: "Visual input is not a directory"}); else visit(directory); }
    catch { ignored.push({path: directory, error: "Visual directory is unavailable"}); }
  }
  return {files: [...explicitPaths,...naturalVisualSort(directoryPaths)], ignored};
}

export function inspectVisualFile(file: string, metadata: Partial<VisualAssetInput> = {}):
  | {valid: true; asset: InspectedVisualAsset}
  | {valid: false; path: string; error: string} {
  const path = resolve(file), extension = extname(path).toLocaleLowerCase();
  try {
    if (!imageExtensions.has(extension) && !videoExtensions.has(extension)) throw new Error("Unsupported visual file extension");
    if (!statSync(path).isFile()) throw new Error("Visual input is not a file");
    const media = probe(path), stream = media.streams.find(({codec_type}) => codec_type === "video");
    const width = Number(stream?.width ?? 0), height = Number(stream?.height ?? 0);
    if (!stream || Math.min(width, height) < 180 || Math.max(width, height) < 320) {
      throw new Error("FFprobe did not find a visual stream with minimum dimensions of 320×180 or 180×320");
    }
    const mediaType = videoExtensions.has(extension) ? "footage" as const : "image" as const;
    const duration = Number(media.format?.duration ?? stream.duration ?? 0);
    if(mediaType==="footage"&&(!Number.isFinite(duration)||duration<=0))throw new Error("FFprobe could not measure the video clip duration");
    const parsed = visualAssetSchema.parse({path, ...metadata});
    const seed = parsed.id ?? safeSlug(basename(path, extension));
    return {valid: true, asset: {...parsed, id: parsed.id ?? `${seed}-${createHash("sha1").update(path).digest("hex").slice(0, 8)}`,
      path, filename: basename(path), sha256: hashFile(path), mediaType, width, height, aspectRatio: width / height,
      ...(mediaType === "footage" && Number.isFinite(duration) && duration > 0 ? {durationSeconds: duration} : {}),
      origin: "user-provided", validationStatus: "valid"}};
  } catch (error) { return {valid: false, path, error: error instanceof Error ? error.message : String(error)}; }
}

function parseCsv(text: string) {
  const rows: string[][] = []; let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) { const char = text[i]!;
    if (quoted && char === '"' && text[i + 1] === '"') { field += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(field); field = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) { if (char === "\r" && text[i + 1] === "\n") i++; row.push(field); if (row.some((cell) => cell.trim())) rows.push(row); row = []; field = ""; }
    else field += char;
  }
  row.push(field); if (row.some((cell) => cell.trim())) rows.push(row);
  if (!rows.length) return [];
  const headers = rows.shift()!.map((key) => key.trim());
  return rows.map((cells) => Object.fromEntries(headers.map((header, index) => {
    const value = (cells[index] ?? "").trim();
    if (["order", "startMs", "endMs", "durationMs", "focalX", "focalY"].includes(header) && value) return [header, Number(value)];
    if (header === "required" && value) return [header, !["false", "0", "no"].includes(value.toLocaleLowerCase())];
    if (header === "tags") return [header, value ? value.split(/[;|]/u).map((tag) => tag.trim()).filter(Boolean) : []];
    if (!value) return [header, undefined];
    return [header, value];
  }).filter(([, value]) => value !== undefined)));
}

export function readVisualManifest(file: string): unknown {
  const path = resolve(file), content = readFileSync(path, "utf8");
  if (extname(path).toLocaleLowerCase() === ".csv") return {assets: parseCsv(content), baseDirectory: dirname(path)};
  const value = JSON.parse(content) as unknown;
  if (Array.isArray(value)) return {assets: value, baseDirectory: dirname(path)};
  return {...value as object, baseDirectory: dirname(path)};
}

export function prepareVisualImport(input: {files?: string[]; directories?: string[]; manifest?: unknown; baseDirectory?: string;
  sourcePolicy?: typeof visualAssetPolicies[number]; ordering?: typeof visualOrderingStrategies[number]; allowReuse?: boolean;
  generateGapAssets?: boolean; recursive?: boolean}): VisualImportManifest {
  const normalizedCandidate=input.manifest&&typeof input.manifest==="object"&&!Array.isArray(input.manifest)&&"version" in input.manifest
    ? Object.fromEntries(Object.entries(input.manifest).filter(([key])=>key!=="baseDirectory")) : undefined;
  const normalizedManifest=normalizedCandidate?visualImportManifestSchema.parse(normalizedCandidate):undefined;
  const sourcePolicy = input.sourcePolicy ?? normalizedManifest?.sourcePolicy ?? "ImportedAssetsOnly";
  const explicitManifest = input.manifest && typeof input.manifest === "object" && !Array.isArray(input.manifest)
    ? input.manifest as {assets?: unknown[]; baseDirectory?: string; ordering?: typeof visualOrderingStrategies[number]} : undefined;
  const base = resolve(explicitManifest?.baseDirectory ?? input.baseDirectory ?? process.cwd());
  const strategy = input.ordering ?? normalizedManifest?.ordering ?? explicitManifest?.ordering ?? "Hybrid";
  const normalizedRows=normalizedManifest?.assets.map((asset)=>Object.fromEntries(Object.keys(visualAssetSchema.shape)
    .filter((key)=>key in asset).map((key)=>[key,(asset as unknown as Record<string,unknown>)[key]])));
  const supplied:VisualAssetInput[] = explicitManifest ? z.array(visualAssetSchema).parse(normalizedRows??explicitManifest.assets ?? [])
    : (input.files?.length || input.directories?.length
      ? collectVisualPaths({files: input.files, directories: input.directories, recursive: input.recursive, baseDirectory: base}).files.map((path, index) => visualAssetSchema.parse({path, order:index + 1}))
      : []);
  const discovered = !explicitManifest&&(input.files?.length || input.directories?.length)
    ? collectVisualPaths({files: input.files, directories: input.directories, recursive: input.recursive, baseDirectory: base}) : {files: [], ignored: []};
  const rows:VisualAssetInput[] = explicitManifest ? supplied.map((asset) => ({...asset, path: resolve(base, asset.path)})) : supplied;
  if (strategy === "Manual" || strategy === "Storyboard") {
    for (const item of rows) {
      if (strategy === "Storyboard" && !item.sceneId) throw new Error(`Storyboard ordering requires sceneId for ${item.path}`);
      if (strategy === "Manual" && !item.sceneId && (item.startMs === undefined || (item.endMs === undefined && item.durationMs === undefined))) {
        throw new Error(`Manual ordering requires sceneId or startMs and endMs/durationMs for ${item.path}`);
      }
      if (item.endMs !== undefined && item.startMs !== undefined && item.endMs <= item.startMs) throw new Error(`Invalid timestamp range for ${item.path}`);
    }
    const assigned = rows.filter(({startMs,endMs,durationMs})=>startMs!==undefined&&(endMs!==undefined||durationMs!==undefined))
      .map((row)=>({path:row.path,startMs:row.startMs!,endMs:row.endMs??row.startMs!+row.durationMs!}))
      .sort((a, b) => a.startMs - b.startMs);
    for (let index = 1; index < assigned.length; index++) if (assigned[index]!.startMs < assigned[index - 1]!.endMs) {
      throw new Error(`Manual visual assignments overlap: ${assigned[index - 1]!.path} and ${assigned[index]!.path}`);
    }
  }
  const inputFiles = discovered.files.length ? discovered.files : rows.map(({path}) => path);
  const byPath = new Map(rows.map((item) => [resolve(base, item.path), item]));
  const collator = new Intl.Collator(undefined, {numeric:true,sensitivity:"base"});
  const ordered = inputFiles.map((path, index) => ({path, metadata: byPath.get(resolve(path)) ?? visualAssetSchema.parse({path, order:index + 1})}))
    .sort((a, b) => {
      const orderA=a.metadata.order??Number.MAX_SAFE_INTEGER, orderB=b.metadata.order??Number.MAX_SAFE_INTEGER;
      if (orderA!==undefined && orderB!==undefined && orderA!==orderB) return orderA-orderB;
      if (orderA!==undefined && orderB===undefined) return -1;
      if (orderA===undefined && orderB!==undefined) return 1;
      return collator.compare(basename(a.path),basename(b.path)) || a.path.localeCompare(b.path);
    });
  const invalidFiles = [...discovered.ignored], duplicates: VisualImportManifest["duplicates"] = [], assets: InspectedVisualAsset[] = [];
  const hashes = new Map<string,string>();
  for (const [index, row] of ordered.entries()) {
    const inspected = inspectVisualFile(row.path, {...row.metadata, order: row.metadata.order ?? index + 1});
    if (!inspected.valid) { invalidFiles.push({path: inspected.path,error:inspected.error}); continue; }
    const previous = hashes.get(inspected.asset.sha256);
    if (previous) { duplicates.push({path: inspected.asset.path,duplicateOf:previous,sha256:inspected.asset.sha256}); continue; }
    hashes.set(inspected.asset.sha256, inspected.asset.path);
    assets.push({...inspected.asset,order:index + 1});
  }
  const warnings: string[] = [];
  if (invalidFiles.length) warnings.push(`${invalidFiles.length} visual file(s) could not be imported; inspect invalidFiles before production.`);
  if (duplicates.length) warnings.push(`${duplicates.length} duplicate visual file(s) were skipped by SHA-256.`);
  if (assets.length === 0 && sourcePolicy !== "GeneratedAssetsOnly") warnings.push("No valid imported visual assets were found.");
  if (sourcePolicy === "ImportedAssetsOnly" && input.generateGapAssets) throw new Error("ImportedAssetsOnly cannot authorize generated assets");
  return {version:1,sourcePolicy,ordering:strategy,allowReuse:input.allowReuse ?? true,generateGapAssets:input.generateGapAssets ?? false,
    assets,invalidFiles,duplicates,warnings};
}

export function summarizeVisualImport(manifest: VisualImportManifest) {
  return {sourcePolicy:manifest.sourcePolicy,ordering:manifest.ordering,validAssets:manifest.assets.length,
    invalidFiles:manifest.invalidFiles,duplicates:manifest.duplicates,estimatedExternalAnalysisRequests:0,
    detectedImages:manifest.assets.filter(({mediaType})=>mediaType==="image").length,
    detectedVideoClips:manifest.assets.filter(({mediaType})=>mediaType==="footage").length,
    averageSourceAspectRatio:manifest.assets.length ? manifest.assets.reduce((sum,{aspectRatio})=>sum+aspectRatio,0)/manifest.assets.length : null,
    durationSeconds:manifest.assets.reduce((sum,{durationSeconds})=>sum+(durationSeconds??0),0),warnings:manifest.warnings};
}

export function semanticTokens(value: string) { return new Set(value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []); }

export function analyzeVisualMetadata(manifest:VisualImportManifest,topic:string){
  const topicTokens=semanticTokens(topic);
  return manifest.assets.map((asset)=>{
    const labels=[...(asset.tags??[]),...(asset.description?[asset.description]:[]),asset.filename.replace(/\.[^.]+$/u,"")];
    const tokens=semanticTokens(labels.join(" "));
    const overlap=[...tokens].filter((token)=>topicTokens.has(token));
    return {assetId:asset.id,contentHash:asset.sha256,provider:"metadata-only",externalUpload:false,
      description:asset.description??asset.filename.replace(/[_-]+/gu," "),mainSubjects:asset.tags,
      environment:null,visualStyle:null,relevance:{topicTokens:overlap,score:topicTokens.size?overlap.length/topicTokens.size:0},
      suggestedSceneAssociations:[],focalPoint:asset.focalX===undefined&&asset.focalY===undefined?{x:.5,y:.5}:{x:asset.focalX??.5,y:asset.focalY??.5},
      focalPointBasis:asset.focalX===undefined&&asset.focalY===undefined?"default-center":"user-manifest",basis:"filename-description-and-user-tags"};
  });
}

export function mapImportedVisuals(manifest: VisualImportManifest, board: {id:string;heading:string;narration:string[];visualDescription?:string;
  audioStartMs?:number;audioEndMs?:number}[],options:{allowEmpty?:boolean}={}) {
  if (!board.length) throw new Error("Cannot map imported visual assets without storyboard scenes");
  if (!manifest.assets.length&&!(options.allowEmpty&&manifest.sourcePolicy==="HybridAssets"&&manifest.generateGapAssets))
    throw new Error("Imported visual production requires at least one valid image or video asset");
  const assignments = new Map(board.map(({id}) => [id, [] as InspectedVisualAsset[]]));
  const scenesWithTime = board.filter(({audioStartMs,audioEndMs})=>audioStartMs!==undefined&&audioEndMs!==undefined);
  const assign = (sceneId:string, asset:InspectedVisualAsset) => {const target=assignments.get(sceneId);if(!target)throw new Error(`Visual asset references unknown scene ${sceneId}`);target.push(asset);};
  const sceneAt = (time:number) => scenesWithTime.find(({audioStartMs,audioEndMs})=>time>=audioStartMs!&&time<audioEndMs!)?.id;
  const indexedAssets = [...manifest.assets].sort((a,b)=>(a.order??0)-(b.order??0));
  const explicitAssignments = manifest.ordering === "Manual" || manifest.ordering === "Storyboard";
  if (explicitAssignments) {
    for (const asset of indexedAssets) {
      if (asset.sceneId) assign(asset.sceneId,asset);
      else if (asset.startMs!==undefined) {
        const end=asset.endMs??asset.startMs+(asset.durationMs??0);
        const hits=scenesWithTime.filter(({audioStartMs,audioEndMs})=>audioEndMs!>asset.startMs!&&audioStartMs!<end);
        if (!hits.length) throw new Error(`Visual timestamp for ${asset.filename} does not intersect a narration scene`);
        hits.forEach(({id})=>assign(id,asset));
      } else throw new Error(`Imported asset ${asset.filename} has no scene/time assignment for ${manifest.ordering}`);
    }
  } else if (manifest.ordering === "Semantic") {
    const sceneTokens=board.map((scene)=>({scene,tokens:semanticTokens([scene.heading,scene.visualDescription??"",...scene.narration].join(" "))}));
    for (const asset of indexedAssets) {
      const terms=semanticTokens([asset.filename,asset.description??"",...asset.tags].join(" "));
      const ranked=sceneTokens.map(({scene,tokens},index)=>({scene,index,score:[...terms].reduce((sum,token)=>sum+(tokens.has(token)?1:0),0)}))
        .sort((a,b)=>b.score-a.score||a.index-b.index);
      if (ranked[0]!.score>0) assign(ranked[0]!.scene.id,asset);
      else assign(sceneTokens[Math.min(indexedAssets.indexOf(asset),sceneTokens.length-1)]!.scene.id,asset);
    }
  } else if (manifest.ordering === "Sequential") {
    indexedAssets.forEach((asset,index)=>assign(board[index%board.length]!.id,asset));
  } else {
    const timed=board.every(({audioStartMs,audioEndMs})=>audioStartMs!==undefined&&audioEndMs!==undefined);
    const total=timed?Math.max(...board.map(({audioEndMs})=>audioEndMs!)):board.length;
    indexedAssets.forEach((asset,index)=>{
      const position=timed?((index+.5)/indexedAssets.length)*total:(index+.5)/indexedAssets.length*board.length;
      const scene=timed?sceneAt(position):board[Math.min(board.length-1,Math.floor(position))]?.id;
      assign(scene??board[Math.min(board.length-1,Math.floor(index*board.length/indexedAssets.length))]!.id,asset);
    });
  }
  const assigned = new Set([...assignments.values()].flat().map(({id})=>id));
  const unusedAssets=indexedAssets.filter(({id,required})=>!assigned.has(id)&&required);
  if(unusedAssets.length)throw new Error("Required imported visual assets were not assigned: "+unusedAssets.map(({filename})=>filename).join(", "));
  const empty=[...assignments].filter(([,assets])=>!assets.length);
  const warnings:string[]=[];
  if(empty.length&&!manifest.allowReuse&&!options.allowEmpty)throw new Error(`${empty.length} storyboard scene(s) have no imported visual asset. Add assets or enable reuse; no generated fallback is allowed under ImportedAssetsOnly.`);
  if(empty.length&&manifest.allowReuse&&indexedAssets.length){
    for(const [sceneId] of empty){
      const index=board.findIndex(({id})=>id===sceneId);
      const nearest=board.map((_,i)=>i).filter((i)=>assignments.get(board[i]!.id)!.length).sort((a,b)=>Math.abs(a-index)-Math.abs(b-index))[0];
      const source=assignments.get(board[nearest??0]!.id)![0]!;assign(sceneId,source);
    }
    warnings.push(`${empty.length} scene(s) reused the closest supplied visual because the imported asset count was smaller than the scene count.`);
  }
  if(empty.length&&options.allowEmpty&&manifest.sourcePolicy==="HybridAssets"&&manifest.generateGapAssets)
    warnings.push(`${empty.length} scene(s) remain visual gaps and require explicitly authorized generation.`);
  const byScene=Object.fromEntries(board.map(({id})=>[id,{ids:assignments.get(id)!.map(({id:assetId})=>assetId),concepts:false}]));
  const reusedAssetIds=[...assignments.values()].flatMap((items)=>items.map(({id})=>id));
  const reusedAssets=reusedAssetIds.length-new Set(reusedAssetIds).size;
  const used=new Set(reusedAssetIds);
  const unused= indexedAssets.filter(({id})=>!used.has(id)).map(({id,filename,required})=>({id,filename,required}));
  if(unused.some(({required})=>required))throw new Error("Required imported visual assets were unused");
  return {byScene,warnings,unusedAssets:unused,reusedAssetCount:reusedAssets,sceneCount:board.length};
}
