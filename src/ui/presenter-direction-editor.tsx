import type { LocalProduction, Layout } from "../production/phase2/media-direction.ts";
import { t } from "./i18n";

const layouts:Layout[]=["PresenterFullscreen","MediaFullscreen","CircularOverlayRight","CircularOverlayLeft","SplitScreen","PictureInPicture"];
export function PresenterDirectionEditor({production,override,onChange}:{production:LocalProduction;override?:string;onChange:(value:string)=>void}) {
  if(production.mode!=="presenter")return null;
  let direction=production.direction;
  if(override){try{direction=JSON.parse(override) as typeof direction;}catch{return <p role="alert">{t("direction.invalid")}</p>;}}
  if(!Array.isArray(direction.segments))return null;
  const update=(index:number,layout:Layout)=>onChange(JSON.stringify({...direction,
    segments:direction.segments.map((s,i)=>i===index?{...s,layout}:s)}));
  return <fieldset className="plan-block"><legend>{t("direction.title")}</legend>
    <small>{t("direction.help")}</small>
    {direction.segments.map((s,i)=><label className="field" key={s.id??i}>
      <span>{s.start}–{s.end} s</span><select value={s.layout} onChange={e=>update(i,e.target.value as Layout)}>
        {layouts.map(layout=><option key={layout} value={layout}>{t("direction."+layout)}</option>)}
      </select>
    </label>)}
  </fieldset>;
}
