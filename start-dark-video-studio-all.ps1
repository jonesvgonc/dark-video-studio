[CmdletBinding()]
param([switch]$SkipSearXNG)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path $PSScriptRoot).Path
$runtime = if ($env:DVS_RUNTIME_ROOT) { $env:DVS_RUNTIME_ROOT } else { 'D:\Codex' }
$stateRoot = Join-Path $repo '.studio\local-servers'
$logRoot = Join-Path $stateRoot 'logs'
$stateFile = Join-Path $stateRoot 'active.json'
$launcher = Join-Path $repo 'start-dark-video-studio.ps1'
$psExe = (Get-Command powershell.exe -ErrorAction SilentlyContinue).Source
if (-not $psExe) { throw 'Windows PowerShell was not found.' }
New-Item -ItemType Directory -Path $logRoot -Force | Out-Null

function Save-State {
  $script:state.updatedAt = [DateTime]::UtcNow.ToString('o')
  $temp = "$stateFile.tmp"
  $state | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $temp -Encoding UTF8
  Move-Item -LiteralPath $temp -Destination $stateFile -Force
}
function Get-ExistingState {
  if (Test-Path -LiteralPath $stateFile) {
    try { return Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json }
    catch { throw "Launcher state is invalid; inspect before starting more services: $stateFile" }
  }
  return [pscustomobject]@{sessionId=[Guid]::NewGuid().ToString('N');updatedAt=[DateTime]::UtcNow.ToString('o');services=@()}
}
function Test-Endpoint([string]$Uri) {
  try {
    $response = Invoke-WebRequest -Uri $Uri -TimeoutSec 2 -UseBasicParsing
    return $response.StatusCode -ge 200 -and $response.StatusCode -lt 500
  } catch {
    if ($_.Exception.Response) {
      $code = [int]$_.Exception.Response.StatusCode
      return $code -ge 200 -and $code -lt 500
    }
    return $false
  }
}
function Test-PortListening([int]$Port) {
  return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1)
}
function Find-Service([string]$Name) {
  return @($script:state.services | Where-Object name -eq $Name | Select-Object -First 1)[0]
}
function Start-OwnedService([string]$Name,[string]$Task,[string]$Endpoint,[int]$Port) {
  $record = Find-Service $Name
  if (Test-Endpoint $Endpoint) {
    $owner = if ($record -and $record.startedByThisLauncher) { 'already running from this launcher session' } else { 'already running externally; leaving it untouched' }
    Write-Host "$Name ($Endpoint): $owner" -ForegroundColor Green
    return $true
  }
  if (Test-PortListening $Port) {
    Write-Warning "$Name port $Port is occupied but its health endpoint did not respond. Not starting a duplicate."
    return $false
  }
  $stamp = [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss')
  $stdout = Join-Path $logRoot "$Name-$stamp.out.log"
  $stderr = Join-Path $logRoot "$Name-$stamp.err.log"
  $args = @('-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-File',(('"{0}"' -f $launcher)),'-Task',$Task)
  $proc = Start-Process -FilePath $psExe -ArgumentList $args -WorkingDirectory $repo -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
  $script:state.services = @($script:state.services | Where-Object name -ne $Name) + @([pscustomobject]@{
    name=$Name;task=$Task;endpoint=$Endpoint;port=$Port;pid=$proc.Id;processName=$proc.ProcessName
    startedAt=$proc.StartTime.ToUniversalTime().ToString('o');startedByThisLauncher=$true;stdout=$stdout;stderr=$stderr
  })
  Save-State
  Write-Host "Started $Name (PID $($proc.Id)); waiting for $Endpoint" -ForegroundColor Cyan
  for ($attempt=0; $attempt -lt 45; $attempt++) {
    if (Test-Endpoint $Endpoint) { Write-Host "$Name is ready." -ForegroundColor Green; return $true }
    if ($proc.HasExited) {
      Write-Warning "$Name exited during startup; inspect $stderr"
      return $false
    }
    Start-Sleep -Seconds 2
  }
  Write-Warning "$Name did not become healthy within 90 seconds; inspect $stdout and $stderr"
  return $false
}

if (-not (Test-Path -LiteralPath $runtime -PathType Container)) { throw "Runtime root is missing: $runtime. Run install-dark-video-studio.bat first." }
$state = Get-ExistingState
$required = @(
  @{Name='ollama';Task='ollama';Endpoint='http://127.0.0.1:11434/api/tags';Port=11434;Enabled=$true},
  @{Name='comfyui';Task='comfyui';Endpoint='http://127.0.0.1:8188/system_stats';Port=8188;Enabled=$true},
  @{Name='searxng';Task='searxng';Endpoint='http://127.0.0.1:8888/';Port=8888;Enabled=(-not $SkipSearXNG)},
  @{Name='api';Task='api';Endpoint='http://127.0.0.1:4174/api/health';Port=4174;Enabled=$true},
  @{Name='ui';Task='ui';Endpoint='http://127.0.0.1:5173/';Port=5173;Enabled=$true}
)
$failures = @()
foreach ($service in $required) {
  if (-not $service.Enabled) { Write-Host 'SearXNG skipped by request.'; continue }
  $ok = Start-OwnedService $service.Name $service.Task $service.Endpoint $service.Port
  if (-not $ok) { $failures += $service.Name }
}
Save-State
$uiReady = $false
for ($attempt = 0; $attempt -lt 10; $attempt++) {
  if (Test-Endpoint 'http://127.0.0.1:5173/') { $uiReady = $true; break }
  Start-Sleep -Seconds 1
}
if (-not $uiReady) { throw 'UI is not ready after 10 seconds; browser was not opened.' }
Start-Process 'http://127.0.0.1:5173/'
Write-Host "Opened http://127.0.0.1:5173/" -ForegroundColor Green
Write-Host "Launcher state: $stateFile"
Write-Host "Logs: $logRoot"
if ($failures.Count -gt 0) { throw "Some services did not start: $($failures -join ', '). The UI was opened if available." }
