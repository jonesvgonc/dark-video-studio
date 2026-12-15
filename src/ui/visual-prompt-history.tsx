import {getInterfaceLocale as interfaceLocale} from "./i18n";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

type Prompt={id:string;name:string;positive:string;negative:string;category:string;tags:string[];locked:boolean;version:number;updatedAt:string};

export function VisualPromptHistory(){
  const prompts=useQuery({queryKey:["visual-prompt-library"],queryFn:()=>api<Prompt[]>("visual/prompt-library")});
  const [id,setId]=useState("");
  const history=useQuery({queryKey:["visual-prompt-versions",id],queryFn:()=>api<Prompt[]>("visual/prompt-library/"+id+"/versions"),enabled:Boolean(id)});
  return <section className="panel visual-prompt-history">
    <div className="panel-heading"><div><h2>{t("visual-prompt-history.6068997f0dbb")}</h2><p>{t("visual-prompt-history.dbd1b5a1126e")}</p></div>
      <select aria-label={t("visual-prompt-history.a5e10ff03f93")} value={id} onChange={event=>setId(event.target.value)}><option value="">{t("visual-prompt-history.0fe803550f74")}</option>{prompts.data?.map(item=><option key={item.id} value={item.id}>{item.name} {t("visual-prompt-history.5254b34636c7")}{item.version}</option>)}</select>
    </div>
    {!id?<div className="visual-empty">{t("visual-prompt-history.b252b6ad3428")}</div>:history.isLoading?<div className="visual-empty">{t("visual-prompt-history.ca666f2139f5")}</div>:history.error?<div className="visual-error">{history.error.message}</div>:
      <div className="visual-history-list">{(history.data??[]).map(item=><article className="visual-history-version" key={item.id+"@"+item.version}>
        <header><strong>{item.name} {t("visual-prompt-history.0bb917d86bec")}{item.version}</strong><span>{item.locked?t("visual-prompt-history.dynamic.d552e8fe7322"):t("visual-prompt-history.dynamic.6af4f8532ede")} · {new Date(item.updatedAt).toLocaleString(interfaceLocale())}</span></header>
        <p><b>{t("visual-prompt-history.db4cef0b633d")}</b> {item.positive}</p>{item.negative&&<p><b>{t("visual-prompt-history.579b86755c07")}</b> {item.negative}</p>}<small>{t("visual-prompt-history.8a4cbf5a2478")} {item.category} {t("visual-prompt-history.f2c7f141ef45")} {item.tags.join(", ")||"nenhuma"}</small>
      </article>)}</div>}
  </section>;
}
import {t} from "./i18n";
