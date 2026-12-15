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
      <div className="modal-heading"><div><p className="eyebrow">{t("batch-import-dialog.dbac8e36d8f2")}</p><h2 id="batch-import-title">{t("batch-import-dialog.55ac70a38a98")}</h2></div><button className="icon-button" onClick={onClose} aria-label={t("batch-import-dialog.0f2bd88ef0ac")}>×</button></div>
      <p>{t("batch-import-dialog.dc8a4360560e")} <code>{t("batch-import-dialog.21b2eed1e328")}</code> {t("batch-import-dialog.dce0c6326ed2")}</p>
      <div className="batch-import-fields">
        <label className="form-label">{t("batch-import-dialog.e1e51851a680")}<input value={directory} onChange={event=>{setDirectory(event.target.value);setPreview(undefined);setSelected([]);}} placeholder="E:\\Projetos\\Lote01"/></label>
        <label className="form-label">{t("batch-import-dialog.a8045a3f126d")}<select value={output} onChange={event=>setOutput(event.target.value)}><option value="preview-video">{t("batch-import-dialog.5a215d2ea466")}</option><option value="script">{t("batch-import-dialog.25b68cfb7748")}</option><option value="subtitles">{t("batch-import-dialog.4c7d57aa6742")}</option><option value="thumbnail">{t("batch-import-dialog.f3fe2c93b34f")}</option></select></label>
        <label className="form-label">{t("batch-import-dialog.2f24366e7043")}<select value={profileId} onChange={event=>{const profile=profiles.data?.find(item=>item.id===event.target.value);setProfileId(profile?.id??"");setProfileVersion(profile?.version);setPreview(undefined);}}><option value="">{t("batch-import-dialog.841c59f747c9")}</option>{(profiles.data??[]).map(profile=><option key={profile.id} value={profile.id}>{profile.name} {t("batch-import-dialog.0bb917d86bec")}{profile.version}</option>)}</select></label>
        {profileId&&<small>{t("batch-import-dialog.7233c4beaf12")}{profileVersion}.</small>}
      </div>
      {(inspect.error||importing.error)&&<div className="form-error" role="alert">{(inspect.error??importing.error)?.message}</div>}
      {inspect.isPending&&<p role="status">{t("batch-import-dialog.68672e49eeba")}</p>}
      {preview&&<div className="batch-review">
        <div className="batch-review-summary"><strong>{selected.length} {t("batch-import-dialog.959a45d44e6f")} {jobs.length} {t("batch-import-dialog.01d692bb3f54")}</strong><span>{preview.totalNarrationDurationFormatted} · {preview.estimatedVisualScenes} {t("batch-import-dialog.22b74b01737a")} {preview.estimatedImageGenerationWorkload} {t("batch-import-dialog.939f43236eb1")} {preview.estimatedLlmRequests} {t("batch-import-dialog.b2bf9a783346")}</span><div><button className="text-button" onClick={()=>setSelected(jobs.map(job=>job.projectId))}>{t("batch-import-dialog.f09e7613af17")}</button><button className="text-button" onClick={()=>setSelected([])}>{t("batch-import-dialog.33a042c0fd07")}</button></div></div>
        {jobs.map(job=>{const value=overrides[job.projectId]??{topic:job.topic,language:"pt" as const,duration:Math.round(job.audio.durationSeconds)};return <article className="batch-review-item" key={job.projectId}>
          <label className="batch-review-select"><input type="checkbox" checked={selected.includes(job.projectId)} onChange={()=>toggle(job.projectId)}/><span><strong>{job.projectId}</strong><small>{job.audioPath}</small><small>{job.mode} · {job.audio.container}/{job.audio.codec} · {job.audio.durationSeconds.toFixed(1)} {t("batch-import-dialog.c2d3f07805f1")} {job.audio.sampleRate} {t("batch-import-dialog.215598b039a9")} {job.audio.channels} {t("batch-import-dialog.343677762813")}</small></span></label>
          <div className="batch-review-overrides"><label>{t("batch-import-dialog.4c08a5d5feb2")}<input value={value.topic} onChange={event=>update(job.projectId,{topic:event.target.value})}/></label><label>{t("batch-import-dialog.7ae9d418353b")}<select value={value.language} onChange={event=>update(job.projectId,{language:event.target.value as Override["language"]})}><option value="">{t("batch-import-dialog.f670b22018e3")}</option><option value="pt">{t("batch-import-dialog.d4ada8ec2764")}</option><option value="en">{t("batch-import-dialog.ba118bf7fc9c")}</option><option value="es">{t("batch-import-dialog.94b382b61b9d")}</option></select></label><label>{t("batch-import-dialog.d7c83936c48a")}<input type="number" min={20} max={900} value={value.duration} onChange={event=>update(job.projectId,{duration:Math.max(20,Math.min(900,Number(event.target.value)))})}/></label></div>
          {job.blockingConfigurationIssues.length>0&&<small className="form-error">{t("batch-import-dialog.4531bb89f3cf")} {job.blockingConfigurationIssues.join("; ")}</small>}
        </article>;})}
        {preview.invalidFiles.length>0&&<details><summary>{preview.invalidFiles.length} {t("batch-import-dialog.88f64cd9008b")}</summary><ul>{preview.invalidFiles.map(item=><li key={`${item.path}-${item.error}`}>{item.path}: {item.error}</li>)}</ul></details>}
        {preview.duplicates.length>0&&<details><summary>{preview.duplicates.length} {t("batch-import-dialog.1037399a8080")}</summary><ul>{preview.duplicates.map(item=><li key={`${item.path}-${item.duplicateOf}`}>{item.path} → {item.duplicateOf} ({item.reason})</li>)}</ul></details>}
      </div>}
      <div className="modal-actions"><button className="button button-ghost" onClick={onClose}>{t("batch-import-dialog.bb9dbb406dcb")}</button><button className="button button-ghost" disabled={!directory||inspect.isPending} onClick={()=>inspect.mutate()}>{t("batch-import-dialog.4087dc862175")}</button>{preview&&<button className="button button-primary" disabled={!selected.length||importing.isPending} onClick={()=>importing.mutate()}>{importing.isPending?t("batch-import-dialog.dynamic.9415ac2416c5"):`Enviar ${selected.length} selecionado(s)`}</button>}</div>
    </div>
  </div>;
}
import {t} from "./i18n";
