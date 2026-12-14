import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

type Prompt={id:string;name:string;positive:string;negative:string;category:string;tags:string[];locked:boolean;version:number;updatedAt:string};

export function VisualPromptHistory(){
  const prompts=useQuery({queryKey:["visual-prompt-library"],queryFn:()=>api<Prompt[]>("visual/prompt-library")});
  const [id,setId]=useState("");
  const history=useQuery({queryKey:["visual-prompt-versions",id],queryFn:()=>api<Prompt[]>("visual/prompt-library/"+id+"/versions"),enabled:Boolean(id)});
  return <section className="panel visual-prompt-history">
    <div className="panel-heading"><div><h2>Histórico de versões</h2><p>Versões persistidas de prompts independentes; versões anteriores são somente para consulta.</p></div>
      <select aria-label="Selecionar prompt" value={id} onChange={event=>setId(event.target.value)}><option value="">Selecione um prompt</option>{prompts.data?.map(item=><option key={item.id} value={item.id}>{item.name} · atual v{item.version}</option>)}</select>
    </div>
    {!id?<div className="visual-empty">Selecione um prompt para consultar suas versões.</div>:history.isLoading?<div className="visual-empty">Carregando histórico…</div>:history.error?<div className="visual-error">{history.error.message}</div>:
      <div className="visual-history-list">{(history.data??[]).map(item=><article className="visual-history-version" key={item.id+"@"+item.version}>
        <header><strong>{item.name} · v{item.version}</strong><span>{item.locked?"Bloqueado":"Editável"} · {new Date(item.updatedAt).toLocaleString()}</span></header>
        <p><b>Positivo:</b> {item.positive}</p>{item.negative&&<p><b>Negativo:</b> {item.negative}</p>}<small>Categoria: {item.category} · Tags: {item.tags.join(", ")||"nenhuma"}</small>
      </article>)}</div>}
  </section>;
}
