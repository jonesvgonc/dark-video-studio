import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArchiveRestore, Archive } from "lucide-react";
import { api, apiRaw, type ServiceResponse } from "./api";

type TemplateItem={id:string;name:string;version:number;active:number};

export function ScriptTemplateArchivePanel(){
  const client=useQueryClient();
  const [notice,setNotice]=useState("");
  const query=useQuery({queryKey:["script-template-archive-list"],queryFn:()=>api<TemplateItem[]>("config-registries/script?archived=true")});
  const change=useMutation({mutationFn:async({id,restore}:{id:string;restore:boolean})=>{
    const result=await apiRaw<ServiceResponse<unknown>>(`config-registries/script/${id}/${restore?"restore":"archive"}`,{method:"POST",body:"{}"});
    if(result.status!=="completed")throw new Error(result.blockingIssues?.join("; ")??"A operação do template falhou");
  },onSuccess:async(_result,variables)=>{setNotice(variables.restore?"Template restaurado; suas versões anteriores foram preservadas.":"Template arquivado; scripts e snapshots anteriores permanecem intactos.");await client.invalidateQueries({queryKey:["script-template-archive-list"]});await client.invalidateQueries({queryKey:["configuration-registry","script"]});},onError:error=>setNotice(error instanceof Error?error.message:"Falha ao arquivar/restaurar template")});
  const entries=query.data??[];
  return <section className="panel"><div className="panel-heading"><div><h2>Ciclo de vida de templates de roteiro</h2><p>Arquivar remove o template das novas produções; restaurar reativa o mesmo histórico sem alterar versões antigas.</p></div></div>{notice&&<p role="status" className="policy-note">{notice}</p>}<div className="config-grid"><section><h3>Ativos</h3>{entries.filter(item=>item.active===1).map(item=><div className="config-record" key={item.id}><strong>{item.name} · v{item.version}</strong><small>{item.id}</small><button className="button button-ghost" onClick={()=>change.mutate({id:item.id,restore:false})} disabled={change.isPending}><Archive size={14}/> Arquivar</button></div>)}</section><section><h3>Arquivados</h3>{entries.filter(item=>item.active===0).map(item=><div className="config-record" key={item.id}><strong>{item.name} · v{item.version}</strong><small>{item.id} · versões preservadas</small><button className="button button-ghost" onClick={()=>change.mutate({id:item.id,restore:true})} disabled={change.isPending}><ArchiveRestore size={14}/> Restaurar</button></div>)}{!entries.some(item=>item.active===0)&&<p className="policy-note">Nenhum template arquivado.</p>}</section></div></section>;
}
