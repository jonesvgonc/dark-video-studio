[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path $PSScriptRoot).Path
$stateFile = Join-Path $repo '.studio\local-servers\active.json'
if (-not (Test-Path -LiteralPath $stateFile)) {
  Write-Host 'No Dark Video Studio launcher-owned processes are recorded. No processes were stopped.' -ForegroundColor Yellow
  exit 0
}
$state = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
$errors = @()
foreach ($service in @($state.services | Where-Object { $_.startedByThisLauncher -and $_.pid })) {
  try {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$($service.pid)" -ErrorAction SilentlyContinue
    if (-not $proc) { Write-Host "$($service.name): already stopped."; continue }
    $created = [Management.ManagementDateTimeConverter]::ToDateTime($proc.CreationDate).ToUniversalTime()
    $expected = [DateTime]::Parse($service.startedAt).ToUniversalTime()
    if ([math]::Abs(($created - $expected).TotalSeconds) -gt 5) {
      Write-Warning "$($service.name): PID $($service.pid) has been reused; leaving it untouched."
      continue
    }
    $expectedImage = if ($service.processName -eq 'powershell') { 'powershell.exe' } elseif ($service.processName -eq 'pwsh') { 'pwsh.exe' } else { "$($service.processName).exe" }
    if ($proc.Name -ne $expectedImage) {
      Write-Warning "$($service.name): PID $($service.pid) no longer matches the recorded process image; leaving it untouched."
      continue
    }
    Write-Host "Stopping $($service.name) process tree (PID $($service.pid))..."
    & taskkill.exe /PID $service.pid /T /F | Out-Null
    if ($LASTEXITCODE -ne 0) { $errors += $service.name; Write-Warning "Could not stop $($service.name) (taskkill exit $LASTEXITCODE)." }
  } catch { $errors += $service.name; Write-Warning "Could not stop $($service.name): $($_.Exception.Message)" }
}
if ($errors.Count -eq 0) {
  Remove-Item -LiteralPath $stateFile -Force
  Write-Host 'Launcher-owned processes stopped. Externally running services and log files were left untouched.' -ForegroundColor Green
  Write-Host 'The .studio data, projects, caches, model files and output artifacts were preserved.'
} else {
  throw "Some process trees could not be stopped: $($errors -join ', '). State file retained for another cleanup attempt."
}
