import { arch, cpus, freemem, platform, release, totalmem } from "node:os";
import { spawnSync } from "node:child_process";

type Probe=(command:string,args:string[])=>boolean;
const probeCommand:Probe=(command,args)=>{
  try{return spawnSync(command,args,{encoding:"utf8",windowsHide:true,timeout:2500,shell:false}).status===0;}catch{return false;}
};

/** Local, bounded runtime inventory. It intentionally excludes host names, executable paths and command output. */
export function collectRuntimeDiagnostics(probe:Probe=probeCommand){
  const python=platform()==="win32"?"python.exe":"python3";
  return {
    platform:platform(),architecture:arch(),osRelease:release().slice(0,80),nodeMajor:Number(process.versions.node.split(".")[0]),
    cpuCores:cpus().length,memoryMiB:{total:Math.floor(totalmem()/1024/1024),available:Math.floor(freemem()/1024/1024)},
    localTools:{ffmpeg:probe(platform()==="win32"?"ffmpeg.exe":"ffmpeg",["-version"]),ffprobe:probe(platform()==="win32"?"ffprobe.exe":"ffprobe",["-version"]),python:probe(python,["--version"])},
  };
}
