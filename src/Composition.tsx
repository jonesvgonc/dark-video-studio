import { Audio, Video } from "@remotion/media";
import type { Caption } from "@remotion/captions";
import {
  AbsoluteFill, Easing, Img, Sequence, staticFile, interpolate, useCurrentFrame, useVideoConfig,
} from "remotion";
import type { Asset, DocumentaryProps, Manifest, Scene, TimedWord } from "./model";
import type { VideoTemplate } from "./production/phase2/video-templates.ts";

const paper = "#f7eddd";
const gold = "#eac58a";
const black = "#080910";
const mono = "'Cascadia Mono', Consolas, monospace";
const serif = "Georgia, 'Times New Roman', serif";
const sans = "'Segoe UI', Arial, sans-serif";
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const starShadows = Array.from({ length: 190 }, (_, index) => {
  const x = (index * 487 + index * index * 17) % 1920;
  const y = (index * 521 + index * index * 13) % 1920;
  const alpha = .11 + (index * 17 % 80) / 150;
  return x + "px " + y + "px " + (index % 17 === 0 ? "1px 1px" : "0 0") + " rgba(236,211,180," + alpha + ")";
}).join(",");

const moods = {
  record: "#442719", earth: "#142842", sound: "#312317", pulsars: "#38261e",
  departure: "#101d39", signal: "#372220",
};

function Space({ tint }: { tint: string }) {
  return (
    <AbsoluteFill style={{ background: "radial-gradient(ellipse at 69% 43%, " + tint + ", " + black + " 73%)", overflow: "hidden" }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: 2, height: 2, borderRadius: "50%", boxShadow: starShadows }} />
      <AbsoluteFill style={{ background: "linear-gradient(104deg, #05060cb8, transparent 76%), linear-gradient(0deg, #080910, transparent 30%)" }} />
    </AbsoluteFill>
  );
}

function Art({ asset, scene, template }: { asset: Asset; scene: Scene; template?: VideoTemplate }) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const vertical = height > width;
  const src = staticFile(asset.path);
  const intensity = template?.camera.intensity ?? .045;
  const duration = Math.max(1, scene.durationFrames - 1);
  const travel = interpolate(frame, [0, duration], [-width * intensity, width * intensity], clamp);
  const verticalTravel = interpolate(frame, [0, duration], [height * intensity * .6, -height * intensity * .6], clamp);
  const sceneMovement: VideoTemplate["camera"]["allowedMovements"][number] = scene.camera === "pan" ? "pan-horizontal"
    : scene.camera === "zoom" ? "zoom-in" : scene.camera ?? "ken-burns";
  const movement: string = !template?.camera.enabled ? "static"
    : template.camera.movement === "static" ? "static" : sceneMovement;
  const zoom = movement === "zoom" || movement === "zoom-in" ? [1, 1 + intensity]
    : movement === "zoom-out" ? [1 + intensity, 1]
      : movement === "ken-burns" ? [1, 1 + intensity * .75] : [1, 1];
  if (asset.kind === "footage") {
    const cleanFullFrame = template && ["full-screen-video", "full-screen-image"].includes(template.layout);
    return (
      <>
        <Video src={src} muted loop objectFit={asset.presentation?.fit ?? template?.image.fit ?? "cover"} style={{ width: "100%", height: "100%",
          objectPosition: `${(asset.presentation?.focalX ?? template?.image.focalX ?? .5) * 100}% ${(asset.presentation?.focalY ?? template?.image.focalY ?? .5) * 100}%`, opacity: 1 }} />
        {!cleanFullFrame ? <AbsoluteFill style={{ background: "linear-gradient(90deg,#080910,transparent 86%),linear-gradient(0deg,#080910,transparent 60%)" }} /> : null}
      </>
    );
  }
  const fullscreen = ["full-screen-image", "full-screen-video", "picture-in-picture", "collage"].includes(template?.layout ?? "image-with-text");
  const fit=asset.presentation?.fit??template?.image.fit??"cover";
  const focalX=asset.presentation?.focalX??template?.image.focalX??.5;
  const focalY=asset.presentation?.focalY??template?.image.focalY??.5;
  const backgroundMode=asset.presentation?.backgroundMode??template?.image.backgroundMode??"solid";
  const backgroundColor=asset.presentation?.backgroundColor??template?.image.backgroundColor??black;
  const imageStyle={position:"absolute" as const,width:fullscreen?"100%":vertical?"97%":"57%",height:fullscreen?"100%":"auto",
    right:fullscreen?"0%":vertical?"1.5%":"0%",top:fullscreen?"0%":vertical?"8%":"0%"};
  return (
    <>
      {fit==="contain" && <AbsoluteFill style={{background:backgroundMode==="blurred"?"#080910":backgroundColor,overflow:"hidden"}}>
        {backgroundMode==="blurred"?<Img src={src} style={{width:"100%",height:"100%",objectFit:"cover",filter:"blur(34px) brightness(.55)",scale:1.12}}/>:null}
      </AbsoluteFill>}
      <Img src={src} style={{...imageStyle,objectFit:fit,objectPosition:`${focalX*100}% ${focalY*100}%`,
        scale:interpolate(frame,[0,duration],template?zoom:scene.visual==="signal"?[1.13,.72]:zoom,clamp),
        rotate:interpolate(frame,[0,duration],!template&&scene.visual==="record"?["-12deg","8deg"]:["0deg","0deg"],clamp),
        translate:movement==="pan"||movement==="pan-horizontal"?travel+"px 0px":movement==="pan-vertical"?"0px "+verticalTravel+"px"
          :movement==="parallax"?travel*.45+"px "+verticalTravel*.45+"px":undefined}} />
    </>
  );
}

function Shot({ scene, assets, holdTail, theme, language, template }: {
  scene: Scene; assets: Asset[]; holdTail: boolean; theme?: string; language: string; template?: VideoTemplate;
}) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const vertical = height > width;
  const halfFade = scene.transition.frames > 0 ? scene.transition.frames / 2 : 1;
  const blend = interpolate(frame, [0, scene.transition.frames], [0, 1], clamp);
  const asset = assets[Math.min(assets.length - 1, Math.floor(frame / scene.durationFrames * assets.length))];
  const headingScale = theme && scene.heading.length > 24 ? .81 : 1;
  const layers = template?.layers;
  const chapterVisible = (layers?.chapterHeadings ?? true) && (template?.chapterPresentation.visibleHeadings ?? true);
  const fadeIn = interpolate(frame, [0, halfFade], [0, 1], clamp);
  const fadeOut = holdTail || scene.transition.frames === 0 ? 1 : interpolate(frame, [scene.durationFrames - halfFade - 1, scene.durationFrames - 1], [1, 0], clamp);
  const incoming = scene.transition.frames === 0 ? 1 : scene.transition.type === "fade-through-black" ? fadeIn : scene.transition.type === "crossfade" ? blend : 1;
  return (
    <AbsoluteFill style={{
      opacity: incoming * fadeOut,
      translate: scene.transition.type === "slide" ? (width * (1 - blend)) + "px 0px" : undefined,
      overflow: "hidden",
    }}>
      {(layers?.background ?? true) ? <Space tint={theme === "midnight" ? "#161f47" : moods[scene.visual]} /> : <AbsoluteFill style={{backgroundColor:"#000"}} />}
      {(layers?.fullScreenVisuals ?? true) ? <Art asset={asset} scene={scene} template={template} /> : null}
      {layers?.pictureInPicture && assets.length > 1 ? <Img src={staticFile(assets[1]!.path)} style={{position:"absolute",right:"5%",top:"6%",width:"27%",height:"30%",objectFit:"cover",borderRadius:18}} /> : null}
      {layers?.secondaryImages && assets.length > 1 ? <Img src={staticFile(assets.at(-1)!.path)} style={{position:"absolute",left:"5%",bottom:"7%",width:"30%",height:"25%",objectFit:"cover"}} /> : null}
      {(layers?.informationalOverlays ?? true) && scene.concepts && (
        <div style={{ position: "absolute", right: vertical ? 92 : 120, top: vertical ? 178 : 132,
          font: "22px " + mono, letterSpacing: ".08em", color: gold }}>
          {scene.historicalReconstruction
            ? (language.startsWith("pt") ? "RECONSTITUIÇÃO GERADA POR IA" : language.startsWith("es") ? "RECREACIÓN IA" : "AI RECONSTRUCTION")
            : language.startsWith("pt") ? "ILUSTRAÇÃO CONCEITUAL" : language.startsWith("es") ? "ILUSTRACIÓN CONCEPTUAL" : "CONCEPTUAL ILLUSTRATION"}
        </div>
      )}
      {(layers?.onScreenTitles ?? true) && (chapterVisible || scene.onScreen) && <div style={{
        position: "absolute", left: vertical ? 88 : 120,
        top: vertical ? (scene.animation === "lower-third" ? 1110 : 1065) : (scene.animation === "lower-third" ? 495 : 377),
        right: vertical ? 100 : 760,
        translate: interpolate(frame, [0, 22], ["0px 26px", "0px 0px"], { ...clamp, easing: Easing.out(Easing.cubic) }),
        opacity: interpolate(frame, [3, 20], [0, 1], clamp),
      }}>
        <div style={{
          display: "flex", alignItems: "center", gap: 19, color: gold,
          fontFamily: mono, fontSize: 25, letterSpacing: ".12em", marginBottom: 30,
        }}>
          {chapterVisible && <><span style={{ width: 38, height: 2, flexShrink: 0, background: gold }} />{scene.label}</>}
        </div>
        <h1 style={{
          margin: 0, color: paper, fontFamily: serif, fontSize: (vertical ? 105 : 118) * headingScale,
          lineHeight: .99, whiteSpace: "pre-line", fontWeight: 400, letterSpacing: "-.061em",
          textShadow: "0px 8px 36px #080910",
        }}>{scene.onScreen && layers?.lowerThirds ? scene.onScreen : scene.heading}</h1>
      </div>}
      {(layers?.quotes ?? false) && scene.quote ? <SceneText value={scene.quote} placement="quote" /> : null}
      {(layers?.statistics ?? false) && scene.statistics?.length ? <SceneText value={scene.statistics.join(" · ")} placement="statistics" /> : null}
      {(layers?.sourceReferences ?? false) && scene.sourceReference ? <SceneText value={scene.sourceReference} placement="source" /> : null}
    </AbsoluteFill>
  );
}

function SceneText({value,placement}:{value:string;placement:"quote"|"statistics"|"source"}) {
  const position=placement==="quote"?{left:"10%",right:"10%",top:"35%"}:placement==="statistics"?{left:"8%",right:"8%",bottom:"18%"}
    :{left:"5%",right:"5%",bottom:"10%"};
  return <div style={{position:"absolute",...position,color:"white",font:"600 30px Segoe UI,Arial,sans-serif",textShadow:"0 2px 12px #000",padding:"12px 20px",background:"#05070c99"}}>{value}</div>;
}

function Subtitles({ cues, words = [], style }: {
  cues: Caption[]; words?: TimedWord[]; style?: NonNullable<Manifest["production"]>["captions"];
}) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const vertical = height > width;
  const now = frame * 1000 / fps;
  const cue = cues.find(({ startMs, endMs }) => now >= startMs && now < endMs);
  if (!cue || style?.preset?.mode === "disabled" || style?.preset?.mode === "external-only") return null;
  const preset=style?.preset;
  const activeWords=style?.highlight&&(preset?.wordHighlight??true)?words.filter(({startMs})=>startMs>=cue.startMs&&startMs<cue.endMs):[];
  const sideMargin=Math.round(width*(preset?.safeMarginPercent??7)/100);
  const verticalBottom=preset?.position==="top"?undefined:preset?.position==="center"?"45%":Math.round(height*(preset?.safeMarginPercent??7)/100);
  const verticalTop=preset?.position==="top"?Math.round(height*(preset.safeMarginPercent/100)):undefined;
  return (
    <div style={{
      position: "absolute",...(verticalTop!==undefined?{top:verticalTop}:{}),...(verticalBottom!==undefined?{bottom:verticalBottom}:{}),
      left:sideMargin,right:sideMargin,textAlign:"center",fontFamily:`"${preset?.fontFamily??"Segoe UI"}", "Segoe UI", Arial, sans-serif`,
      fontSize:(preset?.fontSize??(vertical?44:46))*(style?.fontScale??1),lineHeight:1.25,fontWeight:preset?.fontWeight??700,
      color:preset?.color??"#fff9ee",whiteSpace:"pre-line",padding:preset?.mode==="classic"?"0px 8px":"7px 18px 10px",
      backgroundColor:preset?.mode==="classic"?"transparent":preset?.background??"#05070ce0",borderRadius:8,
      textShadow:preset?.outline?"0 2px 4px #000, 0 0 8px #000":"none",
    }}>
      <span style={{boxDecorationBreak:"clone",WebkitBoxDecorationBreak:"clone"}}>{activeWords.length
          ? activeWords.map((word, index) => (
            <span key={word.startMs + ":" + index} style={{ color: now >= word.startMs && now < word.endMs ? gold : undefined }}>
              {index ? " " : ""}{word.text}
            </span>
          ))
          : cue.text}</span>
    </div>
  );
}

function Overlay({ manifest, review, template }: { manifest: Manifest; review: boolean; template?: VideoTemplate }) {
  const frame = useCurrentFrame();
  const { width, height, durationInFrames } = useVideoConfig();
  const vertical = height > width;
  const inset = vertical ? 88 : 120;
  const scene = manifest.scenes.findIndex(({ startFrame, durationFrames }) => frame >= startFrame && frame < startFrame + durationFrames);
  return (
    <>
      {(template?.layers.watermark ?? true) && <div style={{
        position: "absolute", left: inset, right: inset, top: vertical ? 102 : 70,
        display: "flex", alignItems: "center", justifyContent: "space-between",
        color: paper, fontFamily: mono, fontSize: vertical ? 24 : 22, letterSpacing: ".12em",
      }}>
        <span style={{ display: "flex", alignItems: "center", gap: 13 }}>
          <span style={{ width: 11, height: 11, border: "2px solid " + gold, borderRadius: "50%" }} />
          {template?.branding.watermarkText || "DARK VIDEO STUDIO"}
        </span>
        {review ? <span style={{ color: gold }}>{manifest.language === "pt-BR" ? "PRÉVIA" : "PREVIEW"}</span> : null}
      </div>}
      {(template?.layers.progressIndicator ?? true) && <div style={{
        position: "absolute", left: inset, right: inset, bottom: vertical ? 160 : 57,
        color: gold, fontFamily: mono, letterSpacing: ".15em", fontSize: 21,
        display: "flex", alignItems: "center", gap: 22,
      }}>
        <div style={{ height: 2, flex: 1, background: "#eac58a33" }}>
          <div style={{ height: 2, width: ((frame + 1) / durationInFrames * 100) + "%", background: gold }} />
        </div>
      </div>}
      {(template?.layers.sceneCounter ?? true) && <span style={{position:"absolute",right:inset,bottom:vertical?160:57,
        color:gold,fontFamily:mono,letterSpacing:".15em",fontSize:21}}>
        {String(scene + 1).padStart(2, "0")} / {String(manifest.scenes.length).padStart(2, "0")}
      </span>}
    </>
  );
}

function TitleCard({text,durationSeconds,atEnd=false}:{text:string;durationSeconds:number;atEnd?:boolean}) {
  const frame=useCurrentFrame();const {fps,durationInFrames,width,height}=useVideoConfig();const length=Math.max(1,Math.round(durationSeconds*fps));
  if(atEnd?frame<durationInFrames-length:frame>=length)return null;
  return <AbsoluteFill style={{background:"#070910",color:"#f7eddd",alignItems:"center",justifyContent:"center",padding:`${height*.1}px ${width*.1}px`,font:"600 48px Segoe UI,Arial,sans-serif",textAlign:"center"}}>{text}</AbsoluteFill>;
}

function NoProject() {
  return (
    <AbsoluteFill style={{ background: black, color: paper, justifyContent: "center", padding: "10%", font: "42px " + mono }}>
      Execute npm run studio -- prepare
    </AbsoluteFill>
  );
}

export function Documentary({ manifest, review }: DocumentaryProps) {
  if (!manifest) return <NoProject />;
  const assets = new Map(manifest.assets.map((asset) => [asset.id, asset]));
  const production = manifest.production;
  const template = production?.videoTemplate;
  return (
    <AbsoluteFill style={{ backgroundColor: black }} lang={manifest.language}>
      {manifest.scenes.map((scene, index) => {
        const transition = manifest.scenes[index + 1]?.transition;
        const tail = transition && transition.type !== "fade-through-black" ? transition.frames : 0;
        const sceneAssets = (scene.visualAssetIds ?? [scene.visualAssetId!]).map((id) => assets.get(id)!);
        return (
          <Sequence key={scene.id} name={scene.heading.replaceAll("\n", " ")} from={scene.startFrame}
            durationInFrames={scene.durationFrames + tail} premountFor={24}>
            <Shot scene={scene} assets={sceneAssets} holdTail={tail > 0} theme={production?.theme} language={manifest.language} template={template} />
          </Sequence>
        );
      })}
      {production ? <Audio name="Mix" src={staticFile(assets.get(production.mixAssetId)!.path)} /> : (
        <>
          <Audio name="Narração" src={staticFile(assets.get(manifest.narration.assetId)!.path)} volume={.99} />
          <Audio name="Trilha" src={staticFile(assets.get(manifest.sound.musicAssetId)!.path)} volume={.24} />
          {manifest.sound.effects.map(({ frame, durationFrames, assetId }) => (
            <Sequence key={frame} from={frame} durationInFrames={durationFrames} layout="none" name="Efeito de transição">
              <Audio src={staticFile(assets.get(assetId)!.path)} volume={.20} />
            </Sequence>
          ))}
        </>
      )}
      {template?.layers.introduction && template.introduction.enabled ? <TitleCard text={template.introduction.text || manifest.title}
        durationSeconds={template.introduction.durationSeconds} /> : null}
      {template?.layers.outro && template.outro.enabled ? <TitleCard text={template.outro.text || manifest.title}
        durationSeconds={template.outro.durationSeconds} atEnd /> : null}
      <Overlay manifest={manifest} review={review} template={template} />
      {(template ? ["burned-in", "external-and-burned-in"].includes(template.subtitlePolicy)
        : production?.captions.burn !== false) && (
        <Subtitles cues={manifest.narration.cues} words={production?.words} style={production?.captions} />
      )}
    </AbsoluteFill>
  );
}

export function Thumbnail({ manifest }: DocumentaryProps) {
  const { width, height } = useVideoConfig();
  if (!manifest) return <NoProject />;
  const vertical = height > width;
  const reference = manifest.assets.find(({ provider }) => provider === "thumbnail-reference");
  const hero = manifest.assets.find(({ kind, provider }) => kind === "image" && provider !== "thumbnail-reference");
  const shot = manifest.scenes.find(({ visualAssetId }) => hero && visualAssetId === hero.id);
  const cover = manifest.production?.cover;
  const centered = cover?.layout === "centered";
  return (
    <AbsoluteFill style={{ overflow: "hidden" }} lang={manifest.language}>
      <Space tint={cover?.theme === "midnight" ? "#161f47" : shot ? moods[shot.visual] : moods.record} />
      {hero ? <Img src={staticFile(hero.path)} style={{position: "absolute", width: "100%", height: "100%",
        objectFit: "cover", opacity: .52}} /> : null}
      {reference ? <Img src={staticFile(reference.path)} style={{position: "absolute", width: vertical ? "62%" : "38%",
        height: vertical ? "38%" : "72%", right: vertical ? "19%" : "5%", bottom: vertical ? "4%" : "5%",
        objectFit: "cover", objectPosition: "center top", borderRadius: 22, filter: "drop-shadow(0px 12px 24px #090812)"}} /> : null}
      <div style={{ position: "absolute", left: vertical ? 90 : 84, right: vertical || centered ? 90 : 325,
        top: vertical ? 1080 : centered ? 386 : 202, textAlign: centered ? "center" : undefined }}>
        <div style={{ font: "600 " + (vertical ? 31 : 24) + "px " + mono, letterSpacing: ".15em", marginBottom: 30, color: gold }}>
          {manifest.thumbnail.subtitle}
        </div>
        <div style={{
          font: "400 " + (vertical ? 143 : centered ? 89 : 112) * (manifest.thumbnail.title.length > 26 ? .81 : 1) +
            "px/.94 " + (cover?.typography === "sans" ? sans : serif), color: paper,
          whiteSpace: "pre-line", letterSpacing: "-.067em", textShadow: "0px 10px 28px #0b0910",
        }}>{manifest.thumbnail.title}</div>
      </div>
    </AbsoluteFill>
  );
}
