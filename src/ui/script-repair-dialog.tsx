import {useEffect,useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {api} from "./api";
import {t} from "./i18n";
import {hasPersonalExperience} from "../production/phase2/personal-experience";

type Template={id:string;name:string;version:number;contentCategory:string};
type ScriptSettings={stored:{scriptTemplate:{templateId?:string;version?:number;creatorInformation?:string};providers:{llm:string;model?:string;ollamaEndpoint?:string}}};

export function ScriptRepairDialog({batchId,jobId,projectId,onClose}:{batchId:string;jobId:string;projectId:string;onClose:()=>void}){
  const client=useQueryClient();
  const templates=useQuery({queryKey:["repair-templates"],queryFn:()=>api<Template[]>("config-registries/script")});
  const settings=useQuery({queryKey:["repair-script",projectId],queryFn:()=>api<ScriptSettings>(`projects/${projectId}/configuration`)});
  const [selection,setSelection]=useState("");
  const [experience,setExperience]=useState("");
  const [saved,setSaved]=useState(false);
  const [model,setModel]=useState("");
  const [modelSaved,setModelSaved]=useState(false);
  const ollama=settings.data?.stored.providers;
  const inventory=useQuery({queryKey:["repair-ollama-models",ollama?.ollamaEndpoint],enabled:ollama?.llm==="ollama",
    queryFn:()=>api<{models:string[]}>(`providers/ollama/models${ollama?.ollamaEndpoint?`?endpoint=${encodeURIComponent(ollama.ollamaEndpoint)}`:""}`)});
  const saveModel=useMutation({mutationFn:()=>api(`batches/${batchId}/jobs/${jobId}/repair-ollama-model`,{
    method:"POST",body:JSON.stringify({model})}),onSuccess:()=>{setModelSaved(true);void client.invalidateQueries({queryKey:["batches"]});void client.invalidateQueries({queryKey:["repair-script",projectId]});}});
  useEffect(()=>{
    if(!settings.data)return;
    const current=settings.data.stored.scriptTemplate;
    setSelection(current.templateId&&current.version?`${current.templateId}@${current.version}`:current.templateId??"");
    setExperience(current.creatorInformation??"");
  },[settings.data]);
  const selected=templates.data?.find(item=>`${item.id}@${item.version}`===selection||item.id===selection);
  const personal=selected?.contentCategory==="personal-experience";
  const save=useMutation({mutationFn:()=>api(`batches/${batchId}/jobs/${jobId}/repair-script`,{
    method:"POST",body:JSON.stringify({templateId:selected!.id,version:selected!.version,creatorInformation:personal?experience:""})
  }),onSuccess:()=>{setSaved(true);void client.invalidateQueries({queryKey:["batches"]});void client.invalidateQueries({queryKey:["repair-script",projectId]});void client.invalidateQueries({queryKey:["projects"]});}});
  return <div className="modal-backdrop" onClick={onClose}><section className="panel modal-card" role="dialog" aria-modal="true" aria-label={t("personal.repair")} onClick={event=>event.stopPropagation()}>
    <h2>{t("personal.repair")}</h2><p>{t("personal.repairHelp")}</p>
    {templates.error&&<p role="alert">{templates.error.message}</p>}{settings.error&&<p role="alert">{settings.error.message}</p>}
    {ollama?.llm==="ollama"&&<section className="policy-note">
      <label className="wizard-field"><span>{t("personal.modelRepair")}</span><select value={model} onChange={event=>{setModel(event.target.value);setModelSaved(false);}}>
        <option value="">{ollama.model??"—"}</option>{inventory.data?.models.map(item=><option key={item} value={item}>{item}</option>)}
      </select></label>
      {inventory.error&&<p role="alert">{inventory.error.message}</p>}{saveModel.error&&<p role="alert">{saveModel.error.message}</p>}
      {modelSaved&&<p role="status">{t("personal.modelSaved")}</p>}
      <button className="button button-secondary" disabled={!model||saveModel.isPending||modelSaved} onClick={()=>saveModel.mutate()}>{t("personal.save")}</button>
    </section>}
    <label className="wizard-field"><span>{t("personal.template")}</span><select value={selection} onChange={event=>{setSelection(event.target.value);setSaved(false);}}>
      <option value="">—</option>{templates.data?.map(item=><option key={`${item.id}@${item.version}`} value={`${item.id}@${item.version}`}>{item.name} · v{item.version}</option>)}
    </select></label>
    {personal&&<><label className="wizard-field"><span>{t("personal.label")}</span><textarea rows={6} maxLength={4000} value={experience} onChange={event=>{setExperience(event.target.value);setSaved(false);}}/></label>
      <small>{t("personal.help")}</small>{!hasPersonalExperience(experience)&&<p role="alert" className="policy-note">{t("personal.warning")}</p>}</>}
    {save.error&&<p role="alert" className="form-error">{save.error.message}</p>}{saved&&<p role="status">{t("personal.saved")}</p>}
    <div className="wizard-actions"><button className="button button-ghost" onClick={onClose}>{t("common.close")}</button>
      <button className="button button-primary" disabled={!selected||!settings.data||save.isPending||saved||(personal&&!hasPersonalExperience(experience))} onClick={()=>save.mutate()}>{t("personal.save")}</button></div>
  </section></div>;
}
