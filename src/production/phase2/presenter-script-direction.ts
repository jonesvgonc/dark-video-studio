import {directionSchema,type Direction, type Layout} from "./media-direction.ts";

const layoutCommands:Record<string,Layout>={PRESENTER_FULLSCREEN:"PresenterFullscreen",MEDIA_FULLSCREEN:"MediaFullscreen",
  OVERLAY_RIGHT:"BottomRight",OVERLAY_LEFT:"BottomLeft",OVERLAY_BOTTOM_RIGHT:"BottomRight",OVERLAY_BOTTOM_LEFT:"BottomLeft",
  OVERLAY_TOP_RIGHT:"TopRight",OVERLAY_TOP_LEFT:"TopLeft",OVERLAY_CENTER_RIGHT:"CenterRight",OVERLAY_CENTER_LEFT:"CenterLeft",
  OVERLAY_TOP_CENTER:"TopCenter",OVERLAY_BOTTOM_CENTER:"BottomCenter",SPLIT_SCREEN:"SplitScreen",PIP:"PictureInPicture"};
const clean=(value:string)=>value.toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim().split(/\s+/u).filter(Boolean);
export type DirectionCommand={id:string;line:number;name:string;argument?:string;layout?:Layout;value?:number;point?:{x:number;y:number};warning?:string};
export type ParsedDirectionSection={line:number;command?:DirectionCommand;spokenText:string};
export type DirectionParse={sections:ParsedDirectionSection[];commands:DirectionCommand[];errors:string[];readingScript:string};
export function parsePresenterDirectionScript(source:string):DirectionParse {
  const commands:DirectionCommand[]=[],sections:ParsedDirectionSection[]=[],errors:string[]=[];let active:DirectionCommand|undefined,spoken:string[]=[],startLine=1;
  const flush=()=>{if(spoken.some(line=>line.trim()))sections.push({line:startLine,...(active?{command:active}:{}),spokenText:spoken.join("\n").trim()});spoken=[];};
  source.split(/\r?\n/u).forEach((line,index)=>{
    const trimmed=line.trim();const match=/^\[([A-Z_]+)(?::\s*(.*?))?\]$/iu.exec(trimmed);
    if(!trimmed){spoken.push(line);return;}
    if(trimmed.startsWith("[")||trimmed.endsWith("]")){
      if(!match){errors.push(`line ${index+1}: malformed direction command`);return;}
      flush();const name=match[1]!.toUpperCase(),argument=match[2]?.trim();const command:DirectionCommand={id:`direction-${index+1}`,line:index+1,name,...(argument?{argument}:{})};
      if(layoutCommands[name])command.layout=layoutCommands[name];
      else if(name==="OVERLAY_SIZE"||name==="MEDIA_VOLUME"||name==="PRESENTER_VOLUME"){
        const value=argument?Number(argument.replace(/%$/u,"")):NaN;const max=name==="OVERLAY_SIZE"?90:200;const min=name==="OVERLAY_SIZE"?5:0;
        if(!Number.isFinite(value)||value<min||value>max)command.warning=`line ${index+1}: ${name} expects ${min}-${max}%`;else command.value=value/100;
      }else if(name==="OVERLAY_POSITION"){
        const parts=argument?.split(",").map(part=>Number(part.trim().replace(/%$/u,"")));
        if(!parts||parts.length!==2||parts.some(value=>!Number.isFinite(value)||value<0||value>100))command.warning=`line ${index+1}: OVERLAY_POSITION expects X%, Y% in the 0-100 range`;
        else command.point={x:parts[0]!/100,y:parts[1]!/100};
      }else if(["TRANSITION","MEDIA","NEXT_MEDIA","HOLD_MEDIA","MEDIA_TAKEOVER"].includes(name)){
        if(["TRANSITION","MEDIA","MEDIA_TAKEOVER"].includes(name)&&!argument)command.warning=`line ${index+1}: ${name} requires an argument`;
        if(name==="TRANSITION"&&argument&&!/^(CUT|FADE(?:,\s*\d+MS)?|SMOOTH_RESIZE(?:,\s*\d+MS)?)$/iu.test(argument))command.warning=`line ${index+1}: unsupported transition value`;
      }else {errors.push(`line ${index+1}: unknown direction command ${name}`);return;}
      if(command.warning)errors.push(command.warning);commands.push(command);active=command;startLine=index+2;return;
    }
    spoken.push(line);
  });
  flush();
  return {sections,commands,errors,readingScript:source.split(/\r?\n/u).filter(line=>!/^\s*\[[^\]]*\]\s*$/u.test(line)).join("\n").trim()};
}

export type DirectionWord={text:string;startMs:number;endMs:number;confidence?:number};
export type AlignedDirectionCommand={command:DirectionCommand;timestampSeconds?:number;confidence:number;status:"resolved"|"unresolved";matchedText?:string};
export function alignPresenterDirection(parse:DirectionParse,words:DirectionWord[],durationSeconds:number,minimumConfidence=.55) {
  const normalized=words.map(word=>clean(word.text).join(" "));let cursor=0;
  const aligned:AlignedDirectionCommand[]=parse.sections.filter(section=>section.command).map(section=>{
    const tokens=clean(section.spokenText);const sample=tokens.slice(0,Math.min(8,tokens.length));let best:{index:number;score:number;matched:number}|undefined;
    if(sample.length)for(let start=cursor;start<normalized.length;start++){
      const candidates=sample.map((token,offset)=>({token,actual:normalized[start+offset]})).filter(item=>item.actual!==undefined);
      if(!candidates.length)continue;const matched=candidates.filter(item=>item.actual===item.token).length;const score=matched/sample.length;
      if(!best||score>best.score)best={index:start,score,matched};if(score===1)break;
    }
    if(!best||best.score<minimumConfidence)return{command:section.command!,confidence:best?.score??0,status:"unresolved" as const};
    cursor=Math.min(normalized.length,best.index+Math.max(1,best.matched));
    return{command:section.command!,timestampSeconds:words[best.index]!.startMs/1000,confidence:best.score,status:"resolved" as const,
      matchedText:words.slice(best.index,best.index+sample.length).map(word=>word.text).join(" ")};
  });
  const resolved=aligned.filter(item=>item.status==="resolved"&&item.command.layout);
  const segments=resolved.map((item,index)=>({start:item.timestampSeconds!,end:resolved[index+1]?.timestampSeconds??durationSeconds,
    layout:item.command.layout!,...(item.command.layout!=="PresenterFullscreen"?{}:{}),overlay:{...(item.command.value!==undefined?{size:item.command.value}:{}),...(item.command.point?{position:"custom" as const,x:item.command.point.x,y:item.command.point.y}:{})}}))
    .filter(segment=>segment.end>segment.start);
  const direction:Direction=directionSchema.parse({version:1,timeDomain:"presenterSourceSeconds",segments,takeovers:[]});
  return {direction,commands:aligned,unresolved:aligned.filter(item=>item.status==="unresolved").map(item=>item.command.id)};
}
