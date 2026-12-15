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
  return <section className="panel"><div className="panel-heading"><div><h2>{t("script-template-archive-panel.7189eb85caf1")}</h2><p>{t("script-template-archive-panel.2772f023c2ea")}</p></div></div>{notice&&<p role="status" className="policy-note">{notice}</p>}<div className="config-grid"><section><h3>{t("script-template-archive-panel.46e6638c8237")}</h3>{entries.filter(item=>item.active===1).map(item=><div className="config-record" key={item.id}><strong>{item.name} {t("script-template-archive-panel.0bb917d86bec")}{item.version}</strong><small>{item.id}</small><button className="button button-ghost" onClick={()=>change.mutate({id:item.id,restore:false})} disabled={change.isPending}><Archive size={14}/> {t("script-template-archive-panel.09820a7c8491")}</button></div>)}</section><section><h3>{t("script-template-archive-panel.b1064dfe06c1")}</h3>{entries.filter(item=>item.active===0).map(item=><div className="config-record" key={item.id}><strong>{item.name} {t("script-template-archive-panel.0bb917d86bec")}{item.version}</strong><small>{item.id} {t("script-template-archive-panel.3b99ed57aecf")}</small><button className="button button-ghost" onClick={()=>change.mutate({id:item.id,restore:true})} disabled={change.isPending}><ArchiveRestore size={14}/> {t("script-template-archive-panel.eda02893d340")}</button></div>)}{!entries.some(item=>item.active===0)&&<p className="policy-note">{t("script-template-archive-panel.76f02704f956")}</p>}</section></div></section>;
}
import {t} from "./i18n";
