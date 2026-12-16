import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Asset, Format, Manifest } from "../../model.ts";
import type { Caption } from "@remotion/captions";
import { ffmpeg, fileMatches, fingerprint, hashFile, probe, produceFile, publicDir, root, writeJson } from "../io.ts";
import { copyCached } from "../providers.ts";
import type { Store } from "../store.ts";
import type { Config } from "./config.ts";
import { detectAudio, type Speech } from "./media.ts";
import type { Research } from "./research.ts";
import { AwaitingApproval, type Controls } from "./runner.ts";
import { classifyRenderError, RenderTelemetryTracker, type RenderProgressTelemetry } from "./render-telemetry.ts";

const require = createRequire(import.meta.url);
const remotionCli = join(dirname(require.resolve("@remotion/cli/package.json")), "remotion-cli.js");

export function isolatedRemotionRoot() {
  // Remotion derives Webpack's disk cache from the nearest package.json. A stable,
  // workspace-keyed temp root keeps its cache writable and isolated from the
  // protected node_modules/.cache used by other tools.
  const directory=join(tmpdir(),"dark-video-studio-remotion-cache",fingerprint(root));
  mkdirSync(directory,{recursive:true});
  const packageFile=join(directory,"package.json");
  if(!existsSync(packageFile))writeFileSync(packageFile,JSON.stringify({name:"dark-video-studio-remotion-cache-root",private:true},null,2)+"\n","utf8");
  const sourceLink=join(directory,"src");
  if(!existsSync(sourceLink))symlinkSync(join(root,"src"),sourceLink,process.platform==="win32"?"junction":"dir");
  const tsconfigLink=join(directory,"tsconfig.json");
  copyFileSync(join(root,"tsconfig.json"),tsconfigLink);
  return directory;
}

function remotionBrowserArguments() {
  const explicit=process.env.DVS_REMOTION_BROWSER_EXECUTABLE?.trim();
  if(explicit){if(!existsSync(explicit))throw new Error("DVS_REMOTION_BROWSER_EXECUTABLE does not point to an existing local browser executable.");return ["--browser-executable="+explicit];}
  const candidates=[
    process.env.PROGRAMFILES?join(process.env.PROGRAMFILES,"Google","Chrome","Application","chrome.exe"):"",
    process.env["PROGRAMFILES(X86)"]?join(process.env["PROGRAMFILES(X86)"],"Microsoft Edge","Application","msedge.exe"):"",
    process.env.LOCALAPPDATA?join(process.env.LOCALAPPDATA,"Google","Chrome","Application","chrome.exe"):"",
  ].filter(Boolean);
  const browser=candidates.find((candidate)=>existsSync(candidate));
  return browser?["--browser-executable="+browser]:[];
}

function stagePublicAssets(manifest: Manifest, directory: string) {
  const sourceRoot = resolve(publicDir);
  const staged = join(directory, ".remotion-public-" + randomUUID());
  mkdirSync(staged, { recursive: true });
  try {
    for (const asset of manifest.assets) {
      const source = resolve(sourceRoot, asset.path);
      const rel = relative(sourceRoot, source);
      if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) {
        throw new Error("Manifest asset path escapes public directory: " + asset.path);
      }
      if (!existsSync(source)) throw new Error("Manifest asset is missing from public directory: " + asset.path);
      const target = join(staged, rel);
      mkdirSync(dirname(target), { recursive: true });
      try { linkSync(source, target); }
      catch { copyFileSync(source, target); }
    }
    return staged;
  } catch (error) {
    rmSync(staged, { recursive: true, force: true });
    throw error;
  }
}

async function remotion(args: string[], controls: Controls, stagedPublic?: string) {
  controls.signal.throwIfAborted();
  const remotionRoot=isolatedRemotionRoot();
  await new Promise<void>((resolve, reject) => {
    const [command,...commandArgs]=args;
    const child = spawn(process.execPath, [remotionCli, command!, "--rspack", ...remotionBrowserArguments(), ...commandArgs,
      ...(stagedPublic ? ["--public-dir=" + stagedPublic] : [])], {
      cwd: remotionRoot, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32",
    });
    let tail = "";
    let lastFrame = -250;
    function consume(chunk: Buffer) {
      const text = chunk.toString();
      tail = (tail + text).slice(-4500);
      const progress = [...text.matchAll(/Rendered (\d+)\/(\d+)/g)].at(-1);
      if (progress && Number(progress[1]) >= lastFrame + 250 && !controls.signal.aborted) {
        lastFrame = Number(progress[1]);
        try { controls.report("Rendering frames", { rendered: lastFrame, total: Number(progress[2]) }); }
        catch (error) { stop(); reject(error); }
      }
    }
    function stop() {
      if (!child.pid || child.exitCode !== null) return;
      if (process.platform === "win32") spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], {
        windowsHide: true, stdio: "ignore", timeout: 4000,
      });
      else {
        try { process.kill(-child.pid, "SIGTERM"); } catch { /* child already finished */ }
      }
    }
    child.stdout.on("data", consume);
    child.stderr.on("data", consume);
    child.once("error", reject);
    controls.signal.addEventListener("abort", stop, { once: true });
    child.once("close", (code) => {
      controls.signal.removeEventListener("abort", stop);
      if (controls.signal.aborted) reject(controls.signal.reason);
      else if (code === 0) resolve();
      else reject(new Error("Remotion exited with " + code + "\n" + tail));
    });
  });
}

async function renderFile(file: string, args: (temp: string) => string[], controls: Controls,
  verify: (file: string) => void, stagedPublic?: string) {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = join(dirname(file), "." + randomUUID() + extname(file));
  try {
    await remotion(args(temporary), controls, stagedPublic);
    controls.signal.throwIfAborted();
    verify(temporary);
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}

async function renderRemotionVideo(options:{output:string;compositionId:string;propsFile:string;publicDir:string;scale:number;crf:number;
  projectId:string;productionId:string;renderId:string},controls:Controls){
  const {bundle}=await import("@remotion/bundler");
  const {renderMedia,selectComposition,makeCancelSignal}=await import("@remotion/renderer");
  controls.signal.throwIfAborted();
  const renderRoot=isolatedRemotionRoot();
  const bundleDir=join(dirname(options.output),".remotion-bundle-"+randomUUID());
  const props=JSON.parse(readFileSync(options.propsFile,"utf8")) as Record<string,unknown>;
  const startedAt=new Date().toISOString();
  const lifecycle=(stage:RenderProgressTelemetry["stage"]):RenderProgressTelemetry=>({projectId:options.projectId,productionId:options.productionId,
    renderId:options.renderId,stage,renderedFrames:0,totalFrames:0,remainingFrames:0,progressPercentage:0,outputFrameRate:0,
    averageRenderFps:null,recentRenderFps:null,elapsedMs:Date.now()-Date.parse(startedAt),estimatedRemainingMs:null,startedAt,updatedAt:new Date().toISOString()});
  const emit=(stage:RenderProgressTelemetry["stage"],telemetry?:RenderProgressTelemetry,message?:string)=>{
    const progress=telemetry?`Rendering frames: ${telemetry.renderedFrames.toLocaleString("en-US")} / ${telemetry.totalFrames.toLocaleString("en-US")} (${telemetry.progressPercentage.toFixed(2)}%)${telemetry.recentRenderFps===null?" | ETA: Calculating...":` | ${telemetry.recentRenderFps.toFixed(1)} FPS | ETA: ${telemetry.estimatedRemainingMs===null?"Calculating...":Math.ceil(telemetry.estimatedRemainingMs/1000)+"s"}`}`:undefined;
    controls.report(message??progress??`Render ${stage}`,
      telemetry?{renderTelemetry:{...telemetry,stage},...(message?{message}:{})}:{renderLifecycle:stage,projectId:options.projectId,productionId:options.productionId,renderId:options.renderId,startedAt,updatedAt:new Date().toISOString()});
  };
  const cancel=makeCancelSignal();
  const cancelRender=()=>cancel.cancel();
  controls.signal.addEventListener("abort",cancelRender,{once:true});
  let telemetry:RenderProgressTelemetry|undefined;
  let lastRenderProgress={renderedFrames:0,encodedFrames:0,stitchStage:undefined as "encoding"|"muxing"|undefined};
  let lastUiProgressAt=0;
  let stallTimer:NodeJS.Timeout|undefined;
  try{
    emit("bundling",lifecycle("bundling"),"Bundling Remotion composition");
    const serveUrl=await bundle({entryPoint:join(renderRoot,"src","index.ts"),outDir:bundleDir,rootDir:renderRoot,
      publicDir:options.publicDir,enableCaching:true,webpackOverride:(configuration)=>configuration});
    controls.signal.throwIfAborted();
    const composition=await selectComposition({serveUrl,id:options.compositionId,inputProps:props,
      ...(remotionBrowserArguments()[0]?{browserExecutable:remotionBrowserArguments()[0]!.replace(/^--browser-executable=/u,"")}:{})});
    const totalFrames=composition.durationInFrames;
    if(!Number.isSafeInteger(totalFrames)||totalFrames<=0)throw new Error("Remotion resolved an invalid composition duration in frames");
    const tracker=new RenderTelemetryTracker({projectId:options.projectId,productionId:options.productionId,renderId:options.renderId,
      outputFrameRate:composition.fps,speedWindowMs:Number(process.env.DVS_RENDER_SPEED_WINDOW_MS??10000),
      stallWarningMs:Number(process.env.DVS_RENDER_STALL_WARNING_MS??60000)});
    emit("rendering",tracker.update({renderedFrames:0,totalFrames,now:Date.now()}),"Frame rendering started");
    stallTimer=setInterval(()=>{
      if(controls.signal.aborted||!telemetry)return;
      telemetry=tracker.update({renderedFrames:lastRenderProgress.renderedFrames,totalFrames,encodedFrames:lastRenderProgress.encodedFrames,stitchStage:lastRenderProgress.stitchStage,now:Date.now()});
      const now=Date.now();if(now-lastUiProgressAt>=900){lastUiProgressAt=now;emit(telemetry.stage,telemetry,telemetry.stallWarningMs!==undefined?"Render progress stalled":"Rendering frames");}
    },1000);
    await renderMedia({composition,serveUrl,outputLocation:options.output,codec:"h264",audioCodec:"aac",crf:options.crf,
      ...(remotionBrowserArguments()[0]?{browserExecutable:remotionBrowserArguments()[0]!.replace(/^--browser-executable=/u,"")} : {}),
      scale:options.scale,concurrency:3,overwrite:true,isProduction:options.scale===1,logLevel:"error",inputProps:props,
      cancelSignal:cancel.cancelSignal,
      onProgress:(progress)=>{
        if(controls.signal.aborted)return;
        lastRenderProgress={renderedFrames:progress.renderedFrames,encodedFrames:progress.encodedFrames,stitchStage:progress.stitchStage};
        telemetry=tracker.update({renderedFrames:progress.renderedFrames,totalFrames,encodedFrames:progress.encodedFrames,stitchStage:progress.stitchStage});
        const now=Date.now();if(now-lastUiProgressAt<900)return;
        lastUiProgressAt=now;
        emit(telemetry.stage,telemetry);
      }});
    controls.signal.throwIfAborted();
    const doneAt=Date.now();
    const completed=tracker.update({...lastRenderProgress,totalFrames,now:doneAt});
    if(completed.renderedFrames!==totalFrames)throw new Error("Remotion finished without reporting all rendered frames");
    emit("finalizing",{...completed,stage:"finalizing",estimatedRemainingMs:0},"Frame rendering and encoding completed; finalizing output");
    return completed;
  }catch(error){
    const stage=controls.signal.aborted||classifyRenderError(error)==="cancelled"?"cancelled":"failed";
    if(telemetry)emit(stage,{...telemetry,stage,updatedAt:new Date().toISOString()},stage==="cancelled"?"Rendering cancelled":"Rendering failed");
    else emit(stage,lifecycle(stage),stage==="cancelled"?"Rendering cancelled":"Rendering failed");
    throw error;
  }finally{
    if(stallTimer)clearInterval(stallTimer);
    controls.signal.removeEventListener("abort",cancelRender);
    rmSync(bundleDir,{recursive:true,force:true});
  }
}

function props(directory: string, manifest: Manifest, review: boolean) {
  const file = join(directory, ".props", fingerprint([manifest, review]) + ".json");
  writeJson(file, { manifest, review });
  return file;
}

export function inspectMp4(file: string, manifest: Manifest, format: Format, scale: number) {
  const media = probe(file);
  const expected = manifest.formats[format];
  const view = media.streams.find(({ codec_type }) => codec_type === "video");
  const audio = media.streams.find(({ codec_type }) => codec_type === "audio");
  const actualDuration = Number(view?.duration ?? media.format?.duration);
  const valid = view?.codec_name === "h264" && audio?.codec_name === "aac" &&
    view.width === expected.width * scale && view.height === expected.height * scale &&
    Math.abs(actualDuration - manifest.durationFrames / manifest.fps) <= .065 &&
    view.r_frame_rate === manifest.fps + "/1";
  return { valid, actualDuration, view, audio: audio?.codec_name };
}

/** Apply fixed gain only to imported recordings whose peak reaches digital full scale; dynamics and timing stay intact. */
export function protectImportedAudioPeak(videoFile: string, audioSource: string, targetPeakDb: number,
  manifest: Manifest, format: Format) {
  const peakDb = detectAudio(audioSource).peakDb;
  if (peakDb === undefined || peakDb <= targetPeakDb) return {reductionDb: 0, sourcePeakDb: peakDb};
  const reductionDb = targetPeakDb - peakDb;
  const temporary = videoFile.replace(/\.mp4$/iu, ".peak-safe.tmp.mp4");
  try {
    ffmpeg(["-i", videoFile, "-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy", "-af", `volume=${reductionDb.toFixed(2)}dB`,
      "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-y", temporary]);
    if (!inspectMp4(temporary, manifest, format, 1).valid) throw new Error("Peak-safe audio remux failed video validation");
    copyFileSync(temporary, videoFile);
    return {reductionDb, sourcePeakDb: peakDb};
  } finally { rmSync(temporary, {force: true}); }
}

export async function movie(config: Config, manifest: Manifest, format: Format, directory: string,
  review: boolean, controls: Controls, digest?: string) {
  const input = props(directory, manifest, review);
  const template = manifest.production?.videoTemplate;
  const reviewFilename = template && (template.id !== "documentary" || template.version > 1)
    ? `preview-${template.id}-v${template.version}.mp4` : "preview.mp4";
  const file = join(directory, review ? reviewFilename : "final-" + digest!.slice(0, 16) + ".mp4");
  const scale = review ? config.quality.previewScale : 1;
  const stagedPublic = stagePublicAssets(manifest, directory);
  // Remotion uses RGB composition sizes. H.264 requires even encoded dimensions.
  try {
    mkdirSync(dirname(file),{recursive:true});
    const temp=join(dirname(file),"."+randomUUID()+extname(file));
    try{
      const renderId=`${config.id}-${format}-${review?"preview":"final"}-${randomUUID()}`;
      const telemetry=await renderRemotionVideo({output:temp,compositionId:manifest.formats[format].composition,propsFile:input,publicDir:stagedPublic,
        scale,crf:review?25:config.quality.crf,projectId:config.id,productionId:controls.runId??"standalone",renderId},controls);
      controls.report("Finalizing rendered video",{renderTelemetry:{...telemetry,stage:"finalizing",updatedAt:new Date().toISOString()}});
      const finalizationStarted=Date.now();
      try{
        controls.signal.throwIfAborted();
        controls.report("Running technical quality control",{renderTelemetry:{...telemetry,stage:"qualityControl",updatedAt:new Date().toISOString()}});
        const inspection=inspectMp4(temp, manifest, format, scale);
        if (!inspection.valid) throw new Error("Rendered MP4 failed codec, size, duration or frame-rate checks");
        renameSync(temp,file);
        controls.report("Render output finalized and validated",{renderTelemetry:{...telemetry,stage:"completed",updatedAt:new Date().toISOString(),
          finalizationDurationMs:Date.now()-finalizationStarted,outputPath:file,outputSizeBytes:statSync(file).size,outputDurationSeconds:inspection.actualDuration}});
      }catch(error){controls.report("Render finalization failed",{renderTelemetry:{...telemetry,stage:controls.signal.aborted?"cancelled":"failed",updatedAt:new Date().toISOString()}});throw error;}
    }finally{rmSync(temp,{force:true});}
  } finally { rmSync(stagedPublic, { recursive: true, force: true }); }
  return { file, hash: hashFile(file) };
}

export async function covers(manifest: Manifest, format: Format, directory: string, controls: Controls,
  options: {variationAssets?: Asset[]; variationCount?: number; width?: number; height?: number} = {}) {
  const result: string[] = [];
  const stagedPublic = stagePublicAssets(manifest, directory);
  const variations = options.variationCount ?? (options.variationAssets?.length || 2);
  const targetWidth = options.width ?? (format === "shorts" ? 1080 : 1280);
  const targetHeight = options.height ?? (format === "shorts" ? 1920 : 720);
  try { for (let variant = 0; variant < variations; variant++) {
    const variationAsset = options.variationAssets?.[variant];
    const assets = variationAsset ? [variationAsset, ...manifest.assets.filter(({provider}) => provider === "thumbnail-reference")] : manifest.assets;
    const preset = manifest.production?.cover?.compositionPreset;
    const fallbackCover = variant && !options.variationAssets?.length ? {
      typography: manifest.production?.cover?.typography ?? "serif" as const,
      layout: manifest.production?.cover?.layout === "centered" ? "split" as const : "centered" as const,
      theme: manifest.production?.cover?.theme === "midnight" ? "archive" as const : "midnight" as const,
    } : undefined;
    const presetCover = preset ? {typography: preset === "bold-bottom" ? "sans" as const : "serif" as const,
      layout: preset === "centered-title" || preset === "minimalist" ? "centered" as const : "split" as const,
      theme: preset === "minimalist" ? "archive" as const : "midnight" as const} : undefined;
    const input = {...manifest, assets, production: manifest.production ? {...manifest.production,
      cover: presetCover ?? fallbackCover ?? manifest.production.cover} : manifest.production};
    const file = join(directory, variant === 0 ? "thumbnail.png" : variant === 1 ? "thumbnail-alt.png" : `thumbnail-${variant + 1}.png`);
    const inputPath = props(directory, input, true);
    const nativeWidth = format === "shorts" ? 1080 : 1280;
    const nativeHeight = format === "shorts" ? 1920 : 720;
    const renderPath = targetWidth === nativeWidth && targetHeight === nativeHeight ? file : join(directory, `.thumbnail-${randomUUID()}.png`);
    await renderFile(renderPath, (temp) => ["still", format === "shorts" ? "Thumbnail-Shorts" : "Thumbnail-YouTube", temp,
      "--image-format=png", "--props=" + inputPath, "--log=warn", "--is-production=false"], controls, (output) => {
      const media = probe(output).streams[0];
      if (media?.codec_name !== "png" || media.width !== nativeWidth || media.height !== nativeHeight) throw new Error("Thumbnail failed validation");
    }, stagedPublic);
    if (renderPath !== file) {
      try { ffmpeg(["-i", renderPath, "-vf", `scale=${targetWidth}:${targetHeight}:flags=lanczos`, "-frames:v", "1", "-y", file]); }
      finally { rmSync(renderPath, {force: true}); }
      const scaled = probe(file).streams[0];
      if (scaled?.codec_name !== "png" || scaled.width !== targetWidth || scaled.height !== targetHeight) throw new Error("Resized thumbnail failed validation");
    }
    result.push(file);
  } } finally { rmSync(stagedPublic, { recursive: true, force: true }); }
  return result;
}

type Finding = { severity: "error" | "warning"; code: string; detail: string };
export function validateSceneResearchReferences(manifest: Manifest, scene: Manifest["scenes"][number]): Finding[] {
  const findings: Finding[] = [];
  const sourceIds = new Set(manifest.sources.map(({id}) => id));
  const claimIds = new Set(manifest.claims.map(({id}) => id));
  const required = manifest.researchPolicy?.factualClaimsRequireSources ??
    (manifest.scriptOrigin !== "user-provided" && manifest.scriptOrigin !== "transcribed-audio");
  const invalidClaim = scene.claimIds.some((id) => !claimIds.has(id));
  const invalidSource = scene.sourceIds.some((id) => !sourceIds.has(id));
  if (invalidClaim || invalidSource) findings.push({severity:"error",code:"invalid-source-reference",detail:scene.id});
  if (required && (!scene.claimIds.length || !scene.sourceIds.length)) {
    findings.push({severity:"error",code:"missing-source",detail:scene.id});
  } else if (!required && !scene.sourceIds.length) {
    findings.push({severity:"warning",code:"user-script-not-research-validated",detail:scene.id});
  }
  return findings;
}
const spokenTokens=(text:string)=>text.toLocaleLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)??[];
export function captionCuesMatchSpeech(cues:Caption[],speech:Speech,transcribedWords?:{text:string}[]){
  if(!cues.length||!speech.parts.length)return false;
  let cursor=0;
  for(const cue of cues){
    if(cue.startMs<0||cue.endMs<=cue.startMs||cue.endMs>speech.seconds*1000+50||cue.startMs<cursor)return false;
    cursor=cue.endMs;
  }
  const spoken=spokenTokens((transcribedWords?.length?transcribedWords.map(({text})=>text):speech.parts.map(({text})=>text)).join(" "));
  const captioned=spokenTokens(cues.map(({text})=>text).join(" "));
  return spoken.length===captioned.length&&spoken.every((word,index)=>word===captioned[index]);
}
export function validateQuality(config: Config, manifest: Manifest, format: Format, preview: string | undefined,
  speech: Speech, subtitleMismatches: string[], mix: string, videoScale: number = config.quality.previewScale) {
  const findings: Finding[] = [];
  const error = (code: string, detail: string) => findings.push({ severity: "error", code, detail });
  const warn = (code: string, detail: string) => findings.push({ severity: "warning", code, detail });
  let cursor = 0;
  const assets = new Map(manifest.assets.map((asset) => [asset.id, asset]));
  const uses = new Set<string>();
  for (const scene of manifest.scenes) {
    if (scene.startFrame !== cursor || scene.durationFrames < manifest.fps || scene.transition.frames >= scene.durationFrames) {
      error("invalid-scene", scene.id);
    }
    cursor += scene.durationFrames;
    for (const finding of validateSceneResearchReferences(manifest, scene)) {
      findings.push(finding);
    }
    for (const id of scene.visualAssetIds ?? []) {
      const asset = assets.get(id);
      if (!asset) error("missing-visual", scene.id + " / " + id);
      else if (uses.has(asset.sha256)) warn("repeated-visual", scene.id);
      if (asset) uses.add(asset.sha256);
    }
    if (!scene.visualAssetIds?.length) error("missing-visual", scene.id);
    if (speech.providerDetails?.strategy !== "full-script" && !speech.parts.some((part) => part.scene === scene.id)) {
      error("missing-narration", scene.id);
    }
  }
  if (cursor !== manifest.durationFrames) error("timeline-length", String(cursor));
  if (Math.abs(speech.seconds - config.duration) > .2) warn("duration-adjusted-for-speech", speech.seconds.toFixed(2));
  for (const asset of manifest.assets) {
    const file = join(publicDir, asset.path);
    if (!fileMatches(file, asset.sha256)) error("asset-integrity", asset.path);
    else if (!asset.path.endsWith(".svg")) {
      try {
        const streams = probe(file).streams;
        const visual = asset.kind === "image" || asset.kind === "footage";
        if (!streams.some(({ codec_type }) => codec_type === (visual ? "video" : "audio"))) error("invalid-media", asset.path);
      } catch { error("invalid-media", asset.path); }
    }
    if (!asset.rights.owner || !asset.rights.basis || (asset.rights.kind === "licensed" &&
      (!asset.rights.licenseUrl || !asset.rights.commercialUse || !asset.rights.derivativeUse))) error("missing-license", asset.path);
  }
  let audio: ReturnType<typeof detectAudio> | undefined;
  try {
    audio = detectAudio(mix);
    if (audio.peakDb === undefined || audio.peakDb > -.2) error("clipping", String(audio.peakDb));
    const voice = detectAudio(speech.file);
    if (voice.peakDb === undefined || voice.peakDb < -38) error("silent-narration", "Narration track contains no audible speech");
    if (speech.audioDiagnostics && speech.audioDiagnostics.maxOrdinaryBoundaryMs > config.narrationProcessing.maxAutomaticBoundaryPauseMs) {
      error("excessive-boundary-silence", `${speech.audioDiagnostics.maxOrdinaryBoundaryMs}ms ordinary boundary exceeds ` +
        `${config.narrationProcessing.maxAutomaticBoundaryPauseMs}ms`);
    }
    const intentional = new Map((speech.audioDiagnostics?.insertedSemanticPausesMs ?? [])
      .map(({afterPartId, kind}) => [afterPartId, kind]));
    for (let index = 0; index < speech.parts.length - 1; index++) {
      const part = speech.parts[index]!, next = speech.parts[index + 1]!;
      const gapMs = Math.max(0, next.startMs - part.endMs);
      const kind = intentional.get(part.id);
      if (gapMs > config.narrationProcessing.maxAutomaticBoundaryPauseMs && !["topic", "chapter", "dramatic"].includes(kind ?? "")) {
        error("excessive-boundary-silence", `${part.id} → ${next.id}: ${gapMs}ms`);
      }
    }
    for (const interval of voice.silence) {
      const within = speech.parts.find((part) => Math.min(part.endMs / 1000, interval.end) -
        Math.max(part.startMs / 1000, interval.start) > .65);
      if (within) warn("silence-in-narration", within.id);
    }
  } catch { error("missing-audio", "Could not analyze narration or mix"); }
  const cues = manifest.narration.cues;
  const importedAudio = speech.providerDetails?.strategy === "imported-audio";
  if (importedAudio
    ? cues.some((cue, index) => cue.startMs < 0 || cue.endMs <= cue.startMs || cue.endMs > speech.seconds * 1000 + 50 ||
      (index > 0 && cues[index - 1]!.endMs > cue.startMs))
    : !captionCuesMatchSpeech(cues,speech,manifest.production?.words)) error("subtitle-sync", "Caption words or cue timing differ from the aligned transcript");
  subtitleMismatches.forEach((id) => {
    if (id.startsWith("audio-script:")) warn("script-audio-alignment", id);
    else if (speech.audioDiagnostics) warn("asr-script-difference", id);
    else error("transcript-mismatch", id);
  });
  let video: ReturnType<typeof inspectMp4> | undefined;
  if (preview) {
    try {
      video = inspectMp4(preview, manifest, format, videoScale);
      if (!video.valid) error("invalid-video", "Unexpected codec, duration, aspect ratio or frame rate");
    } catch { error("invalid-video", "Could not decode rendered video"); }
  }
  return { passed: findings.every(({ severity }) => severity !== "error"), format, findings, video, audio,
    targetDuration: config.duration, actualDuration: speech.seconds, sceneCount: manifest.scenes.length, captionCount: cues.length,
    narrationDiagnostics: speech.audioDiagnostics ?? null};
}

export function metadata(config: Config, manifest: Manifest,
  research: Pick<Research, "sources" | "warnings" | "decisions" | "excludedClaims" | "assessment">,
  format: Format, directory: string,
  generated?: { titles: string[]; intro: string; tags: string[]; thumbnailText: {title: string; subtitle: string} }) {
  const language = config.language;
  const prefix = { pt: "Como funciona", en: "How it works", es: "Cómo funciona" }[language];
  const question = { pt: "O que sabemos sobre", en: "What we know about", es: "Qué sabemos sobre" }[language];
  const titles = generated?.titles.length ? generated.titles.slice(0, 3).map((text) => text.slice(0, 98))
    : [config.topic, prefix + ": " + config.topic, question + " " + config.topic].map((text) => text.slice(0, 98));
  const byId = new Map(research.sources.map((source) => [source.id, source]));
  const channelProfile=config.youtubeMetadata.channelProfile?.snapshot;
  const channelData=channelProfile&&channelProfile.data&&typeof channelProfile.data==="object"&&!Array.isArray(channelProfile.data)
    ?channelProfile.data as Record<string,unknown>:{};
  const channelStrings=(value:unknown)=>Array.isArray(value)?value.filter((item):item is string=>typeof item==="string"&&Boolean(item.trim())):[];
  const used = new Set(manifest.scenes.flatMap(({ sourceIds }) => sourceIds));
  const references = [...used].map((id) => byId.get(id)).filter((source): source is Research["sources"][number] => Boolean(source));
  const hasReviewedResearch = research.assessment.status === "Sufficient" || research.assessment.status === "SufficientWithWarnings";
  const sourceReferences = references.length ? references : hasReviewedResearch ? research.sources : [];
  const genericHeading = (heading: string) => /^audio\s+scene\s+\d+$/iu.test(heading.trim());
  const sceneHeadings = manifest.scenes.map(({heading}) => heading).filter((heading) => !genericHeading(heading));
  const credits = manifest.assets.map(({ path, kind, provider, sha256, rights }) => ({ path, kind, provider, sha256, rights }));
  const licensedCredits = credits.flatMap(({ rights }) => rights.kind === "licensed"
    ? [[rights.owner, rights.basis, rights.sourceUrl, rights.creatorUrl, rights.licenseUrl].filter(Boolean).join(" · ")]
    : []);
  const chapters = config.youtubeMetadata.includeChapters && manifest.production?.timelineActual ? manifest.scenes.filter(({heading}) => !genericHeading(heading)).map(({ startFrame, heading }) => {
    const seconds = Math.floor(startFrame / manifest.fps);
    return { seconds, timestamp: String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0"), title: heading };
  }) : [];
  const disclosureRecommendation = disclosureText(language);
  const historicalDisclosure = manifest.scenes.some(({historicalReconstruction}) => historicalReconstruction)
    ? ({pt: "As cenas históricas são reconstruções visuais geradas por IA e não fotografias de arquivo.",
      en: "Historical scenes are AI-generated visual reconstructions, not archival photographs.",
      es: "Las escenas históricas son recreaciones visuales generadas por IA, no fotografías de archivo."}[language]) : "";
  const channelDisclosure=config.youtubeMetadata.includeDisclosure&&typeof channelData.disclosureText==="string"?channelData.disclosureText:"";
  const disclosure = config.youtubeMetadata.includeDisclosure ? [disclosureRecommendation,channelDisclosure].filter(Boolean).join("\n") : "";
  const includedHistoricalDisclosure = config.youtubeMetadata.includeDisclosure ? historicalDisclosure : "";
  const generatedIntro = generated?.intro && !/audio\s+scene\s+\d+/iu.test(generated.intro) ? generated.intro : "";
  const description = [
    generatedIntro || [config.topic, sceneHeadings.slice(0, 3).join(" / ")].filter(Boolean).join(" · "),
    disclosure, includedHistoricalDisclosure, chapters.map(({ timestamp, title }) => timestamp + " " + title).join("\n"),
    sourceReferences.map(({ title, url }) => title + " — " + url).join("\n"),
    licensedCredits.join("\n"),
    ...config.youtubeMetadata.descriptionBlocks,
    ...channelStrings(channelData.defaultDescriptionBlocks),
  ].filter(Boolean).join("\n\n");
  const tags = [...new Set([...(generated?.tags ?? []).filter((tag) => !/audio\s+scene\s+\d+/iu.test(tag)), config.topic, ...sceneHeadings.slice(0, 6),
    ...channelStrings(channelData.defaultTags),...channelStrings(channelData.hashtags),
    ...(format === "shorts" ? ["Shorts"] : [])])].slice(0, 30);
  const json = join(directory, "metadata.json");
  const descriptionPath = join(directory, "description.txt");
  const sources = join(directory, "sources.md");
  const thumbnailText = generated?.thumbnailText ?? {
    title: (config.thumbnail.text ?? config.cover.title ?? config.topic).slice(0, 42),
    subtitle: (config.cover.subtitle ?? ({pt: "DOCUMENTÁRIO", en: "DOCUMENTARY", es: "DOCUMENTAL"}[language])).slice(0, 32),
  };
  writeJson(json, { titles, description, tags, chapters, thumbnailText, sources: sourceReferences, credits,
    templates:{description:config.youtubeMetadata.descriptionTemplateId?{id:config.youtubeMetadata.descriptionTemplateId,version:config.youtubeMetadata.descriptionTemplateVersion}:undefined,
      channelProfile:config.youtubeMetadata.channelProfile?{id:config.youtubeMetadata.channelProfile.id,version:config.youtubeMetadata.channelProfile.version}:undefined,
      thumbnail:config.thumbnail.compositionTemplateId?{id:config.thumbnail.compositionTemplateId,version:config.thumbnail.compositionTemplateVersion}:undefined},
    disclosureRecommendation: [disclosureRecommendation, historicalDisclosure].filter(Boolean),
    research: {assessment: research.assessment, warnings: research.warnings, decisions: research.decisions,
      excludedClaims: research.excludedClaims.map(({fact, reason, conflictKey}) => ({factId: fact.id, reason, conflictKey}))},
    format, language });
  produceFile(descriptionPath, (output) => writeFileSync(output, description + "\n"));
  produceFile(sources, (output) => writeFileSync(output, [
    "# Sources", ...sourceReferences.map(({ title, publisher, url, accessedOn }) => "- [" + title + "](" + url + ") · " + publisher + " · " + accessedOn),
    "", "## Media rights", ...credits.map(({ kind, rights }) => "- " + kind + " · " + rights.owner + " · " +
      [rights.basis, ...(rights.kind === "licensed" ? [rights.sourceUrl, rights.creatorUrl, rights.licenseUrl] : [])]
        .filter(Boolean).join(" · ")),
  ].join("\n") + "\n"));
  return { json, description: descriptionPath, sources };
}

export function assetLicensingReport(projectId: string, assets: Asset[], generatedModel?: string) {
  const generated = assets.filter(({provider}) => provider === "comfyui");
  return {
    version: 1,
    projectId,
    summary: {totalAssets: assets.length, generatedLocally: generated.length,
      explicitlyLicensed: assets.filter(({rights}) => rights.kind === "licensed").length,
      provenanceReviewRequired: generated.length > 0},
    assets: assets.map(({id, path, kind, provider, sha256, rights}) => ({id, path, kind, provider, sha256, rights})),
    generatedModel: generated.length ? {identifier: generatedModel ?? null,
      upstreamReference: "https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5",
      localCheckpointProvenanceVerified: false} : null,
    warnings: generated.length ? ["AI-generated asset origin and file hashes are recorded. The local checkpoint's acquisition provenance and license applicability were not independently verified; review before commercial distribution."] : [],
  };
}

function disclosureText(language: Config["language"]) {
  return {pt: "A narração é sintetizada e as ilustrações conceituais estão identificadas no vídeo.",
    en: "Narration is synthetic and conceptual illustrations are identified in the video.",
    es: "La narración es sintética y las ilustraciones conceptuales están identificadas en el video."}[language];
}

export function approval(store: Store, action: "render" | "publish", format: Format, digest: string,
  details: Record<string, unknown>) {
  try { store.requireApproval(action, format, digest); }
  catch {
    throw new AwaitingApproval("Human approval required for " + action, { action, format, fingerprint: digest, ...details });
  }
  return digest;
}

export function packageFiles(directory: string, files: Record<string, string>) {
  const hashes = Object.fromEntries(Object.entries(files).map(([name, file]) => [name, hashFile(file)]));
  const digest = fingerprint(hashes);
  const destination = join(directory, "package-" + digest.slice(0, 16));
  return {
    digest,
    export() {
      const output = Object.entries(files).map(([name, file]) => {
        const target = join(destination, name);
        copyCached(file, target);
        if (!fileMatches(target, hashes[name])) throw new Error("Package file changed while copying " + name);
        return target;
      });
      const receipt = join(destination, "package-receipt.json");
      writeJson(receipt, { fingerprint: digest, files: hashes });
      return { directory: destination, files: [...output, receipt] };
    },
  };
}

export function verifiedMedia(file: string) {
  ffmpeg(["-i", file, "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"]);
}
