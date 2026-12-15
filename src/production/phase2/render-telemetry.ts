export type RenderLifecycleStage = "preparing" | "bundling" | "rendering" | "encoding" | "finalizing" |
  "qualityControl" | "completed" | "failed" | "cancelled";
export type RenderLocale = "en" | "pt-BR" | "es" | "fr";
export type RenderProgressTelemetry = {
  projectId: string;
  productionId: string;
  renderId: string;
  stage: RenderLifecycleStage;
  renderedFrames: number;
  totalFrames: number;
  remainingFrames: number;
  progressPercentage: number;
  outputFrameRate: number;
  averageRenderFps: number | null;
  recentRenderFps: number | null;
  elapsedMs: number;
  frameRenderingDurationMs?: number;
  encodingDurationMs?: number;
  finalizationDurationMs?: number;
  outputPath?: string;
  outputSizeBytes?: number;
  outputDurationSeconds?: number;
  estimatedRemainingMs: number | null;
  startedAt: string;
  updatedAt: string;
  encodedFrames?: number;
  encodingPercentage?: number;
  stitchStage?: "encoding" | "muxing";
  stallWarningMs?: number;
};

export type RenderProgressInput = {
  renderedFrames: number;
  totalFrames: number;
  encodedFrames?: number;
  stitchStage?: "encoding" | "muxing";
  now?: number;
};

export class RenderTelemetryTracker {
  readonly startedAt: string;
  private readonly startMs: number;
  private readonly samples: {time:number;frames:number}[] = [];
  private lastProgressAt: number;
  private lastFrames = 0;
  private lastEncodedProgressAt: number;
  private lastEncodedFrames = 0;
  private recentFps: number | null = null;
  private frameRenderingDoneAt: number | undefined;
  private encodingStartedAt: number | undefined;
  private encodingDoneAt: number | undefined;
  private readonly options:{projectId:string;productionId:string;renderId:string;outputFrameRate:number;speedWindowMs?:number;stallWarningMs?:number};

  constructor(options: {
    projectId:string;productionId:string;renderId:string;outputFrameRate:number;
    speedWindowMs?:number;stallWarningMs?:number;
  }) {
    this.options=options;
    this.startMs=Date.now();this.lastProgressAt=this.startMs;this.lastEncodedProgressAt=this.startMs;this.startedAt=new Date(this.startMs).toISOString();
    this.samples.push({time:this.startMs,frames:0});
  }

  update(input:RenderProgressInput):RenderProgressTelemetry {
    const now=input.now??Date.now();
    const totalFrames=Math.max(0,Math.floor(input.totalFrames));
    const renderedFrames=Math.min(totalFrames,Math.max(0,Math.floor(input.renderedFrames)));
    const elapsedMs=Math.max(0,now-this.startMs);
    if(renderedFrames>this.lastFrames){
      this.lastProgressAt=now;this.lastFrames=renderedFrames;
      this.samples.push({time:now,frames:renderedFrames});
      const window=Math.max(1,this.options.speedWindowMs??10_000);
      while(this.samples.length>2&&now-this.samples[1]!.time>window)this.samples.shift();
      const first=this.samples[0]!;const duration=now-first.time;
      if(duration>0){const observed=(renderedFrames-first.frames)/(duration/1000);this.recentFps=this.recentFps===null?observed:.65*this.recentFps+.35*observed;}
    }
    const remainingFrames=Math.max(0,totalFrames-renderedFrames);
    if(renderedFrames>=totalFrames&&this.frameRenderingDoneAt===undefined)this.frameRenderingDoneAt=now;
    const encodedFrames=input.encodedFrames===undefined?undefined:Math.min(totalFrames,Math.max(0,Math.floor(input.encodedFrames)));
    if(encodedFrames!==undefined&&encodedFrames>this.lastEncodedFrames){this.lastEncodedFrames=encodedFrames;this.lastEncodedProgressAt=now;}
    if(encodedFrames!==undefined&&encodedFrames>0&&this.encodingStartedAt===undefined)this.encodingStartedAt=now;
    if(encodedFrames!==undefined&&encodedFrames>=totalFrames&&this.encodingDoneAt===undefined)this.encodingDoneAt=now;
    const renderElapsedMs=this.frameRenderingDoneAt===undefined?elapsedMs:Math.max(0,this.frameRenderingDoneAt-this.startMs);
    const averageRenderFps=renderElapsedMs>0&&renderedFrames>0?renderedFrames/(renderElapsedMs/1000):null;
    const fps=this.recentFps;
    const stalled=now-this.lastProgressAt>=(this.options.stallWarningMs??60_000);
    const estimatedRemainingMs=remainingFrames===0?0:!stalled&&fps&&fps>0?Math.round(remainingFrames/fps*1000):null;
    const result:RenderProgressTelemetry={projectId:this.options.projectId,productionId:this.options.productionId,renderId:this.options.renderId,
      stage:input.stitchStage&&renderedFrames>=totalFrames?"encoding":"rendering",renderedFrames,totalFrames,remainingFrames,
      progressPercentage:totalFrames===0?0:Number((renderedFrames/totalFrames*100).toFixed(2)),outputFrameRate:this.options.outputFrameRate,
      averageRenderFps:averageRenderFps===null?null:Number(averageRenderFps.toFixed(2)),recentRenderFps:fps===null?null:Number(fps.toFixed(2)),
      elapsedMs,estimatedRemainingMs,startedAt:this.startedAt,updatedAt:new Date(now).toISOString()};
    if(this.frameRenderingDoneAt!==undefined)result.frameRenderingDurationMs=Math.max(0,this.frameRenderingDoneAt-this.startMs);
    if(this.encodingStartedAt!==undefined)result.encodingDurationMs=Math.max(0,(this.encodingDoneAt??now)-this.encodingStartedAt);
    if(encodedFrames!==undefined){
      result.encodedFrames=encodedFrames;result.encodingPercentage=totalFrames?Number((encodedFrames/totalFrames*100).toFixed(2)):0;}
    if(input.stitchStage)result.stitchStage=input.stitchStage;
    const stallLimit=this.options.stallWarningMs??60_000;
    const activeStall=renderedFrames<totalFrames?now-this.lastProgressAt:encodedFrames!==undefined&&encodedFrames<totalFrames?now-this.lastEncodedProgressAt:0;
    if(activeStall>=stallLimit)result.stallWarningMs=activeStall;
    return result;
  }
}

export function shouldPersistRenderProgress(lastPersistedAt:number|undefined,now:number,intervalMs=5_000){
  return lastPersistedAt===undefined||now-lastPersistedAt>=Math.max(1,intervalMs);
}

const translations:Record<RenderLocale,{rendering:string;frames:string;remaining:string;elapsed:string;speed:string;eta:string;calculating:string;noProgress:string;encoding:string}>={
  en:{rendering:"Rendering frames",frames:"frames",remaining:"Remaining frames",elapsed:"Elapsed time",speed:"Rendering speed",eta:"Estimated remaining",calculating:"Calculating...",noProgress:"No frame progress reported for",encoding:"Encoding"},
  "pt-BR":{rendering:"Renderizando frames",frames:"frames",remaining:"Frames restantes",elapsed:"Tempo decorrido",speed:"Velocidade de renderização",eta:"Tempo restante estimado",calculating:"Calculando...",noProgress:"Nenhum avanço de frames informado há",encoding:"Codificação"},
  es:{rendering:"Renderizando fotogramas",frames:"fotogramas",remaining:"Fotogramas restantes",elapsed:"Tiempo transcurrido",speed:"Velocidad de renderizado",eta:"Tiempo restante estimado",calculating:"Calculando...",noProgress:"No se informó progreso de fotogramas durante",encoding:"Codificación"},
  fr:{rendering:"Rendu des images",frames:"images",remaining:"Images restantes",elapsed:"Temps écoulé",speed:"Vitesse de rendu",eta:"Temps restant estimé",calculating:"Calcul en cours...",noProgress:"Aucune progression signalée depuis",encoding:"Encodage"},
};

export function formatRenderDuration(ms:number,locale:RenderLocale){
  const seconds=Math.max(0,Math.ceil(ms/1000));const hours=Math.floor(seconds/3600);const minutes=Math.floor(seconds%3600/60);const remainder=seconds%60;
  if(locale==="pt-BR")return hours?`${hours}h ${minutes}min ${remainder}s`:minutes?`${minutes}min ${remainder}s`:`${remainder}s`;
  if(locale==="fr")return hours?`${hours} h ${minutes} min ${remainder} s`:minutes?`${minutes} min ${remainder} s`:`${remainder} s`;
  return hours?`${hours}h ${minutes}m ${remainder}s`:minutes?`${minutes}m ${remainder}s`:`${remainder}s`;
}

export function formatRenderProgress(telemetry:RenderProgressTelemetry,locale:RenderLocale){
  const intlLocale=locale==="pt-BR"?"pt-BR":locale==="fr"?"fr-FR":locale==="es"?"es-ES":"en-US";
  const number=(value:number,digits=0)=>new Intl.NumberFormat(intlLocale,{maximumFractionDigits:digits,minimumFractionDigits:digits}).format(value);
  const percent=new Intl.NumberFormat(intlLocale,{style:"percent",minimumFractionDigits:2,maximumFractionDigits:2}).format(telemetry.progressPercentage/100);
  const words=translations[locale];
  const speed=telemetry.recentRenderFps===null?words.calculating:`${number(telemetry.recentRenderFps,1)} FPS`;
  const eta=telemetry.estimatedRemainingMs===null?words.calculating:formatRenderDuration(telemetry.estimatedRemainingMs,locale);
  return `${words.rendering}: ${number(telemetry.renderedFrames)} / ${number(telemetry.totalFrames)} (${percent}) · ${speed} · ${words.eta}: ${eta}`;
}

const stageLabels:Record<RenderLocale,Record<RenderLifecycleStage,string>>={
  en:{preparing:"Preparing assets",bundling:"Bundling composition",rendering:"Rendering frames",encoding:"Encoding",finalizing:"Finalizing output",qualityControl:"Technical quality control",completed:"Completed",failed:"Failed",cancelled:"Cancelled"},
  "pt-BR":{preparing:"Preparando arquivos",bundling:"Empacotando composição",rendering:"Renderizando frames",encoding:"Codificação",finalizing:"Finalizando arquivo",qualityControl:"Controle de qualidade",completed:"Concluído",failed:"Falhou",cancelled:"Cancelado"},
  es:{preparing:"Preparando archivos",bundling:"Empaquetando composición",rendering:"Renderizando fotogramas",encoding:"Codificación",finalizing:"Finalizando archivo",qualityControl:"Control de calidad",completed:"Completado",failed:"Falló",cancelled:"Cancelado"},
  fr:{preparing:"Préparation des fichiers",bundling:"Assemblage de la composition",rendering:"Rendu des images",encoding:"Encodage",finalizing:"Finalisation du fichier",qualityControl:"Contrôle qualité",completed:"Terminé",failed:"Échec",cancelled:"Annulé"},
};
export function renderUiLabels(locale:RenderLocale){return {...translations[locale],stages:stageLabels[locale]};}

export function classifyRenderError(error:unknown):"cancelled"|"failed"{
  if(error&&typeof error==="object"&&"name" in error&&String((error as {name?:unknown}).name).toLowerCase().includes("cancel"))return "cancelled";
  const message=error instanceof Error?error.message:String(error);
  return /cancel(?:led|lation)?|aborted/iu.test(message)?"cancelled":"failed";
}
