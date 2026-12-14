import { spawnSync } from "node:child_process";

export type CredentialOperation="save"|"read"|"exists"|"clear";
export type WindowsCredentialRunner=(operation:CredentialOperation,targetName:string,secret?:string)=>string;

const csharp=String.raw`
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
public static class DvsCredentialManager {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  private struct CREDENTIAL {
    public UInt32 Flags; public UInt32 Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public UInt32 CredentialBlobSize; public IntPtr CredentialBlob; public UInt32 Persist;
    public UInt32 AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  [DllImport("Advapi32.dll", EntryPoint="CredWriteW", CharSet=CharSet.Unicode, SetLastError=true)] private static extern bool CredWrite(ref CREDENTIAL credential, UInt32 flags);
  [DllImport("Advapi32.dll", EntryPoint="CredReadW", CharSet=CharSet.Unicode, SetLastError=true)] private static extern bool CredRead(string target, UInt32 type, UInt32 flags, out IntPtr credential);
  [DllImport("Advapi32.dll", EntryPoint="CredDeleteW", CharSet=CharSet.Unicode, SetLastError=true)] private static extern bool CredDelete(string target, UInt32 type, UInt32 flags);
  [DllImport("Advapi32.dll", SetLastError=false)] private static extern void CredFree(IntPtr buffer);
  public static void Write(string target, string secret) {
    byte[] bytes=Encoding.Unicode.GetBytes(secret); IntPtr blob=Marshal.AllocHGlobal(bytes.Length);
    try { Marshal.Copy(bytes,0,blob,bytes.Length); var c=new CREDENTIAL {Type=1,TargetName=target,CredentialBlobSize=(UInt32)bytes.Length,CredentialBlob=blob,Persist=2,UserName="Dark Video Studio"};
      if(!CredWrite(ref c,0)) throw new Win32Exception(Marshal.GetLastWin32Error());
    } finally { Array.Clear(bytes,0,bytes.Length); Marshal.Copy(new byte[bytes.Length],0,blob,bytes.Length); Marshal.FreeHGlobal(blob); }
  }
  public static string Read(string target) {
    IntPtr pointer; if(!CredRead(target,1,0,out pointer)){int error=Marshal.GetLastWin32Error();if(error==1168)return null;throw new Win32Exception(error);}
    try { var c=(CREDENTIAL)Marshal.PtrToStructure(pointer,typeof(CREDENTIAL));return Marshal.PtrToStringUni(c.CredentialBlob,(int)c.CredentialBlobSize/2); }
    finally { CredFree(pointer); }
  }
  public static bool Exists(string target) {
    IntPtr pointer;if(!CredRead(target,1,0,out pointer)){int error=Marshal.GetLastWin32Error();if(error==1168)return false;throw new Win32Exception(error);}
    CredFree(pointer);return true;
  }
  public static void Clear(string target) { if(!CredDelete(target,1,0)){int error=Marshal.GetLastWin32Error();if(error!=1168)throw new Win32Exception(error);} }
}
`;

const powershellScript=`
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
${csharp}
'@
$payload=[Console]::In.ReadToEnd() | ConvertFrom-Json
$target=[string]$payload.target
try {
  switch([string]$payload.operation){
    'save' {[DvsCredentialManager]::Write($target,[string]$payload.secret);[Console]::Out.Write('saved')}
    'read' {$value=[DvsCredentialManager]::Read($target);if($null -ne $value){[Console]::Out.Write($value)}}
    'exists' {if([DvsCredentialManager]::Exists($target)){[Console]::Out.Write('true')}else{[Console]::Out.Write('false')}}
    'clear' {[DvsCredentialManager]::Clear($target);[Console]::Out.Write('cleared')}
  }
} catch {
  $safeError=$_.Exception
  while($null -ne $safeError.InnerException){$safeError=$safeError.InnerException}
  $nativeCode=$safeError.NativeErrorCode
  if($null -ne $nativeCode){[Console]::Error.WriteLine('credential-operation-error:'+[int]$nativeCode)}
  else{[Console]::Error.WriteLine('credential-operation-error:'+$safeError.GetType().Name)}
  exit 1
}
`;

function runWindowsCredentialManager(operation:CredentialOperation,targetName:string,secret?:string){
  if(process.platform!=="win32")throw new Error("Windows Credential Manager is available only on Windows.");
  const encoded=Buffer.from(powershellScript,"utf16le").toString("base64");
  const payload=JSON.stringify({operation,target:targetName,...(secret===undefined?{}:{secret})});
  const result=spawnSync("powershell.exe",["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",encoded],{
    input:payload,encoding:"utf8",windowsHide:true,timeout:15_000,maxBuffer:4096,
  });
  if(result.error||result.status!==0){const safeFailure=result.stderr.match(/credential-operation-error:([A-Za-z0-9]+)/u)?.[1];const spawnError=result.error as NodeJS.ErrnoException|undefined;const failure=spawnError?.code??(safeFailure?`Windows error ${safeFailure}`:`PowerShell exit ${result.status??"unknown"}`);throw new Error(`Windows Credential Manager operation failed (${failure}); verify the interactive user logon and credential-store availability.`);}
  return result.stdout;
}

export class WindowsCredentialManagerVault{
  readonly targetName:string;private readonly run:WindowsCredentialRunner;
  constructor(targetName="DarkVideoStudio.GoogleAI.ApiKey",run:WindowsCredentialRunner=runWindowsCredentialManager){this.targetName=targetName;this.run=run;}
  has(){return this.run("exists",this.targetName)==="true";}
  get(){const value=this.run("read",this.targetName);return value||undefined;}
  set(secret:string){const value=secret.trim();if(value.length<16||value.length>512)throw new Error("API key must contain between 16 and 512 characters.");this.run("save",this.targetName,value);}
  clear(){this.run("clear",this.targetName);}
}

export const googleCredentialVault=new WindowsCredentialManagerVault();

export function googleCredentialStatus(environment:NodeJS.ProcessEnv=process.env,vault:WindowsCredentialManagerVault=googleCredentialVault,
  runtimePlatform:NodeJS.Platform=process.platform){
  const environmentConfigured=Boolean(environment.GOOGLE_AI_API_KEY?.trim());
  let vaultConfigured=false;let vaultAvailable=runtimePlatform==="win32";
  if(environment===process.env&&vaultAvailable){try{vaultConfigured=vault.has();}catch{vaultAvailable=false;}}
  return{environmentConfigured,vaultConfigured,source:environmentConfigured?"environment":vaultConfigured?"windows-credential-manager":"missing" as const,
    configured:environmentConfigured||vaultConfigured,vaultAvailable};
}

export function resolveGoogleApiKey(environment:NodeJS.ProcessEnv=process.env,vault:WindowsCredentialManagerVault=googleCredentialVault){
  const fromEnvironment=environment.GOOGLE_AI_API_KEY?.trim();if(fromEnvironment)return fromEnvironment;
  if(environment!==process.env)return undefined;
  return vault.get();
}
