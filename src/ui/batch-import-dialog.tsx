import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

type Job = {projectId:string;topic:string;audioPath:string;audio:{durationSeconds:number;container:string;codec:string;sampleRate:number;channels:number;sizeBytes:number};mode:string;blockingConfigurationIssues:string[]};
type Preview = {jobs:Job[];invalidFiles:{path:string;error:string}[];duplicates:{path:string;duplicateOf:string;reason:string}[];totalNarrationDurationFormatted:string;estimatedVisualScenes:number;estimatedImageGenerationWorkload:number;estimatedLlmRequests:number};
type Override = {topic:string;language:""|"pt"|"en"|"es";duration:number};
type Profile={id:string;name:string;version:number;defaults:{language?:string;duration?:number}};

export function BatchImportDialog({onClose}:{onClose:()=>void}) {
  const [directory,setDirectory]=useState("");
  const [output,setOutput]=useState("preview-video");
  const [profileId,setProfileId]=useState("");
  const [profileVersion,setProfileVersion]=useState<number>();
  const profiles=useQuery({queryKey:["configuration-profiles",false],queryFn:()=>api<Profile[]>("production-profiles?archived=false")});
  const [preview,setPreview]=useState<Preview>();
  const [selected,setSelected]=useState<string[]>([]);
  const [overrides,setOverrides]=useState<Record<string,Override>>({});
  const client=useQueryClient();
  const inspect=useMutation({
    mutationFn:()=>api<Preview>("batches/audio/preflight",{method:"POST",body:JSON.stringify({baseDirectory:directory,outputs:[output],...(profileId?{productionProfileId:profileId,productionProfileVersion:profileVersion}:{})})}),
    onSuccess:data=>{setPreview(data);setSelected(data.jobs.map(job=>job.projectId));setOverrides(Object.fromEntries(data.jobs.map(job=>[job.projectId,{topic:job.topic,language:"" as const,duration:Math.max(20,Math.min(900,Math.round(job.audio.durationSeconds)))}])));},
  });
  const importing=useMutation({
    mutationFn:()=>{
      const jobs=(preview?.jobs??[]).filter(job=>selected.includes(job.projectId)).map(job=>{const value=overrides[job.projectId];return {...value,language:value?.language||undefined,projectId:job.projectId,audio:job.audioPath,outputs:[output]};});
      return api("batches/audio/import",{method:"POST",body:JSON.stringify({baseDirectory:directory,outputs:[output],selectedProjectIds:jobs.map(job=>job.projectId),items:jobs,...(profileId?{productionProfileId:profileId,productionProfileVersion:profileVersion}:{})})});
    },
    onSuccess:()=>{void client.invalidateQueries({queryKey:["batches"]});onClose();},
  });
  const toggle=(id:string)=>setSelected(current=>current.includes(id)?current.filter(value=>value!==id):[...current,id]);
  const update=(id:string,change:Partial<Override>)=>setOverrides(current=>({...current,[id]:{...current[id],...change}}));
  const jobs=preview?.jobs??[];
  return <div className="modal-backdrop" onMouseDown={onClose}>
    <div className="modal-card batch-review-modal" onMouseDown={event=>event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="batch-import-title">
      <div className="modal-heading"><div><p className="eyebrow">LOTE DE ÁUDIO</p><h2 id="batch-import-title">Importar projetos de uma pasta</h2></div><button className="icon-button" onClick={onClose} aria-label="Fechar">×</button></div>
      <p>Cada pasta vira um job independente. Áudios ambíguos, inválidos e duplicados aparecem na revisão. As imagens em <code>images</code> usam ImportedAssetsOnly.</p>
      <div className="batch-import-fields">
        <label className="form-label">Pasta raiz autorizada<input value={directory} onChange={event=>{setDirectory(event.target.value);setPreview(undefined);setSelected([]);}} placeholder="E:\\Projetos\\Lote01"/></label>
        <label className="form-label">Saída padrão<select value={output} onChange={event=>setOutput(event.target.value)}><option value="preview-video">Vídeo de prévia</option><option value="script">Roteiro</option><option value="subtitles">Legendas</option><option value="thumbnail">Thumbnail</option></select></label>
        <label className="form-label">Production Profile<select value={profileId} onChange={event=>{const profile=profiles.data?.find(item=>item.id===event.target.value);setProfileId(profile?.id??"");setProfileVersion(profile?.version);setPreview(undefined);}}><option value="">Configuração padrão</option>{(profiles.data??[]).map(profile=><option key={profile.id} value={profile.id}>{profile.name} · v{profile.version}</option>)}</select></label>
        {profileId&&<small>Versão fixada para preflight e importação: v{profileVersion}.</small>}
      </div>
      {(inspect.error||importing.error)&&<div className="form-error" role="alert">{(inspect.error??importing.error)?.message}</div>}
      {inspect.isPending&&<p role="status">Validando pastas e inspecionando áudio com FFprobe…</p>}
      {preview&&<div className="batch-review">
        <div className="batch-review-summary"><strong>{selected.length} de {jobs.length} itens selecionados</strong><span>{preview.totalNarrationDurationFormatted} · {preview.estimatedVisualScenes} cenas · {preview.estimatedImageGenerationWorkload} imagens · {preview.estimatedLlmRequests} req. LLM</span><div><button className="text-button" onClick={()=>setSelected(jobs.map(job=>job.projectId))}>Selecionar válidos</button><button className="text-button" onClick={()=>setSelected([])}>Limpar seleção</button></div></div>
        {jobs.map(job=>{const value=overrides[job.projectId]??{topic:job.topic,language:"pt" as const,duration:Math.round(job.audio.durationSeconds)};return <article className="batch-review-item" key={job.projectId}>
          <label className="batch-review-select"><input type="checkbox" checked={selected.includes(job.projectId)} onChange={()=>toggle(job.projectId)}/><span><strong>{job.projectId}</strong><small>{job.audioPath}</small><small>{job.mode} · {job.audio.container}/{job.audio.codec} · {job.audio.durationSeconds.toFixed(1)} s · {job.audio.sampleRate} Hz · {job.audio.channels} ch</small></span></label>
          <div className="batch-review-overrides"><label>Título<input value={value.topic} onChange={event=>update(job.projectId,{topic:event.target.value})}/></label><label>Idioma<select value={value.language} onChange={event=>update(job.projectId,{language:event.target.value as Override["language"]})}><option value="">Usar idioma do perfil</option><option value="pt">Português</option><option value="en">English</option><option value="es">Español</option></select></label><label>Duração alvo (s)<input type="number" min={20} max={900} value={value.duration} onChange={event=>update(job.projectId,{duration:Math.max(20,Math.min(900,Number(event.target.value)))})}/></label></div>
          {job.blockingConfigurationIssues.length>0&&<small className="form-error">Aguardará configuração: {job.blockingConfigurationIssues.join("; ")}</small>}
        </article>;})}
        {preview.invalidFiles.length>0&&<details><summary>{preview.invalidFiles.length} item(ns) inválido(s), não selecionáveis</summary><ul>{preview.invalidFiles.map(item=><li key={`${item.path}-${item.error}`}>{item.path}: {item.error}</li>)}</ul></details>}
        {preview.duplicates.length>0&&<details><summary>{preview.duplicates.length} duplicata(s), ignorada(s)</summary><ul>{preview.duplicates.map(item=><li key={`${item.path}-${item.duplicateOf}`}>{item.path} → {item.duplicateOf} ({item.reason})</li>)}</ul></details>}
      </div>}
      <div className="modal-actions"><button className="button button-ghost" onClick={onClose}>Cancelar</button><button className="button button-ghost" disabled={!directory||inspect.isPending} onClick={()=>inspect.mutate()}>Validar pasta</button>{preview&&<button className="button button-primary" disabled={!selected.length||importing.isPending} onClick={()=>importing.mutate()}>{importing.isPending?"Enviando…":`Enviar ${selected.length} selecionado(s)`}</button>}</div>
    </div>
  </div>;
}
