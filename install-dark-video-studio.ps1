[CmdletBinding()]
param(
  [string]$RuntimeRoot = $(if ($env:DVS_RUNTIME_ROOT) { $env:DVS_RUNTIME_ROOT } else { 'D:\Codex' }),
  [switch]$IncludeLegacySd15
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $MyInvocation.MyCommand.Path
$comfyRoot = Join-Path $RuntimeRoot 'ComfyUI'
$comfySource = Join-Path $comfyRoot 'source'
$comfyVenv = Join-Path $comfyRoot 'venv'
$piperRoot = Join-Path $RuntimeRoot 'Piper'
$piperVenv = Join-Path $piperRoot 'venv'
$whisperRoot = Join-Path $RuntimeRoot 'Whisper'
$whisperVenv = Join-Path $whisperRoot 'venv'
$modelRoot = Join-Path $comfySource 'models'
$voices = Join-Path $piperRoot 'Voices'
$whisperModels = Join-Path $whisperRoot 'models'
$script:failed = $false

function Write-Step([string]$Text) { Write-Host "`n== $Text ==" -ForegroundColor Cyan }
function Test-Yes([string]$Question, [bool]$Default = $false) {
  $hint = if ($Default) { '[S/n]' } else { '[s/N]' }
  $answer = Read-Host "$Question $hint"
  if ([string]::IsNullOrWhiteSpace($answer)) { return $Default }
  return $answer.Trim().ToLowerInvariant() -in @('s','sim','y','yes')
}
function Invoke-Checked([string]$File, [string[]]$Arguments, [string]$Label) {
  Write-Host "> $Label" -ForegroundColor DarkGray
  & $File @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Label failed with exit code $LASTEXITCODE" }
}
function Refresh-Path {
  $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $user = [Environment]::GetEnvironmentVariable('Path', 'User')
  $env:Path = "$machine;$user"
}
function Ensure-Dir([string]$Path) { New-Item -ItemType Directory -Force -Path $Path | Out-Null }
function Get-PythonLauncher {
  $py = Get-Command py.exe -ErrorAction SilentlyContinue
  if ($py) { return @{ File = $py.Source; Args = @('-3.12') } }
  $python = Get-Command python.exe -ErrorAction SilentlyContinue
  if ($python) {
    $version = & $python.Source -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
    if ($version -eq '3.12') { return @{ File = $python.Source; Args = @() } }
  }
  return $null
}
function Ensure-Venv([string]$Path, [hashtable]$Launcher) {
  $python = Join-Path $Path 'Scripts\python.exe'
  if (-not (Test-Path $python)) {
    Ensure-Dir (Split-Path -Parent $Path)
    Invoke-Checked $Launcher.File ($Launcher.Args + @('-m','venv',$Path)) "Create Python environment $Path"
  }
  return $python
}
function Install-HfFile([string]$RelativePath, [string]$Repo, [string]$Destination, [string]$Sha256) {
  Ensure-Dir (Split-Path -Parent $Destination)
  if (Test-Path $Destination) {
    if ($Sha256) {
      $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $Destination).Hash.ToLowerInvariant()
      if ($actual -eq $Sha256.ToLowerInvariant()) { Write-Host "Verified and already present: $Destination" -ForegroundColor Green; return }
      throw "Existing file failed SHA-256 validation; it was preserved: $Destination"
    }
    if ((Get-Item -LiteralPath $Destination).Length -gt 0) { Write-Host "Already present (source has no pinned hash): $Destination" -ForegroundColor Green; return }
  }
  $url = "https://huggingface.co/$Repo/resolve/main/$RelativePath?download=true"
  $partial = "$Destination.partial"
  Write-Host "Downloading $RelativePath from $Repo"
  & curl.exe -fL --retry 5 --retry-delay 3 --retry-all-errors --continue-at - --output $partial $url
  if ($LASTEXITCODE -ne 0) { throw "Download failed: $RelativePath (partial file retained for resume)" }
  if ($Sha256) {
    $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $partial).Hash.ToLowerInvariant()
    if ($actual -ne $Sha256.ToLowerInvariant()) { throw "SHA-256 mismatch for $RelativePath; partial file retained, destination not replaced" }
  }
  if ((Get-Item -LiteralPath $partial).Length -le 0) { throw "Downloaded file is empty: $RelativePath" }
  Move-Item -LiteralPath $partial -Destination $Destination -Force
  Write-Host "Installed $Destination" -ForegroundColor Green
}
function Install-Voice([string]$Name, [string]$Folder) {
  $base = "https://huggingface.co/rhasspy/piper-voices/resolve/main/$Folder/$Name"
  foreach ($extension in @('.onnx','.onnx.json')) {
    $name = "$Name$extension"
    $destination = Join-Path $voices $name
    if (Test-Path $destination) { Write-Host "Already present: $destination" -ForegroundColor Green; continue }
    $partial = "$destination.partial"
    & curl.exe -fL --retry 5 --retry-delay 3 --retry-all-errors --continue-at - --output $partial "$base$extension?download=true"
    if ($LASTEXITCODE -ne 0) { throw "Piper voice download failed: $name" }
    if ((Get-Item -LiteralPath $partial).Length -le 0) { throw "Downloaded voice file is empty: $name" }
    Move-Item -LiteralPath $partial -Destination $destination -Force
  }
}
function Test-OllamaApi {
  try { Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/tags' -TimeoutSec 2 | Out-Null; return $true } catch { return $false }
}

Write-Host 'Dark Video Studio dependency and model setup' -ForegroundColor Cyan
Write-Host "Repository: $repo"
Write-Host "Runtime root: $RuntimeRoot"
Write-Host 'This installer does not read or print .env/API keys and never changes billing settings.'
Write-Host 'Large model downloads are confirmed separately; existing files are retained and verified.'

Write-Step 'System dependencies'
$systemTools = @(
  @{ Name='Node.js 24+'; Command='node.exe'; Id='OpenJS.NodeJS' },
  @{ Name='Git'; Command='git.exe'; Id='Git.Git' },
  @{ Name='Python 3.12'; Command='py.exe'; Id='Python.Python.3.12' },
  @{ Name='FFmpeg / FFprobe'; Command='ffmpeg.exe'; Id='Gyan.FFmpeg.Shared' },
  @{ Name='eSpeak NG (local TTS fallback)'; Command='espeak-ng.exe'; Id='eSpeak-NG.eSpeak-NG' },
  @{ Name='Ollama'; Command='ollama.exe'; Id='Ollama.Ollama' }
)
$missing = @()
foreach ($tool in $systemTools) {
  $found = Get-Command $tool.Command -ErrorAction SilentlyContinue
  if ($found) { Write-Host "$($tool.Name): found" -ForegroundColor Green }
  else { Write-Host "$($tool.Name): missing" -ForegroundColor Yellow; $missing += $tool }
}
if ($missing.Count -gt 0) {
  $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
  if (-not $winget) { throw 'winget is missing. Install/update App Installer from Microsoft Store, then rerun this file.' }
  if (Test-Yes "Install missing tools with winget: $($missing.Name -join ', ')?" $true) {
    foreach ($tool in $missing) {
      Invoke-Checked $winget.Source @('install','--id',$tool.Id,'--exact') "Install $($tool.Name) with winget"
    }
    Refresh-Path
  } else { throw 'Required system dependencies were not installed.' }
}

$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) { throw 'Node.js is not on PATH. Restart this terminal and rerun the installer.' }
$nodeVersion = & $node.Source -p "process.versions.node"
if ([version]$nodeVersion.Split('-')[0] -lt [version]'24.0') { throw "Node.js 24+ is required; found $nodeVersion. Update Node.js and rerun." }
$ffmpeg = Get-Command ffmpeg.exe -ErrorAction SilentlyContinue
$ffprobe = Get-Command ffprobe.exe -ErrorAction SilentlyContinue
if (-not $ffmpeg -or -not $ffprobe) { throw 'FFmpeg/FFprobe are not available on PATH. Restart the terminal or update FFmpeg.' }
$pythonLauncher = Get-PythonLauncher
if (-not $pythonLauncher) { throw 'Python 3.12 was not found. Restart the terminal or install Python 3.12, then rerun.' }
$git = Get-Command git.exe -ErrorAction SilentlyContinue
if (-not $git) { throw 'Git is not on PATH. Restart the terminal and rerun.' }
$ollama = Get-Command ollama.exe -ErrorAction SilentlyContinue
if (-not $ollama) { throw 'Ollama is not on PATH. Restart the terminal and rerun.' }

Write-Step 'Application dependencies'
Push-Location $repo
try { Invoke-Checked 'npm.cmd' @('ci') 'Install locked Node dependencies (npm ci)' }
finally { Pop-Location }

Write-Step 'ComfyUI runtime'
if (-not (Test-Path (Join-Path $comfySource 'main.py'))) {
  if (Test-Path $comfySource) { throw "ComfyUI path exists but is not a valid source checkout; preserving it: $comfySource" }
  Ensure-Dir $comfyRoot
  Invoke-Checked $git.Source @('clone','--branch','v0.27.0','--depth','1','https://github.com/Comfy-Org/ComfyUI.git',$comfySource) 'Clone ComfyUI v0.27.0'
} else { Write-Host "Existing ComfyUI source preserved: $comfySource" -ForegroundColor Green }
$comfyPython = Ensure-Venv $comfyVenv $pythonLauncher
$torchOk = $false
try { $torchVersion = & $comfyPython -c "import torch; print(torch.__version__)"; $torchOk = $torchVersion -eq '2.10.0+cu128' } catch { }
if (-not $torchOk) {
  if (Test-Yes 'Install the project-pinned PyTorch 2.10.0 CUDA 12.8 stack in the ComfyUI venv? This downloads several GB.' $true) {
    Invoke-Checked $comfyPython @('-m','pip','install','--upgrade','pip') 'Upgrade pip in ComfyUI venv'
    Invoke-Checked $comfyPython @('-m','pip','install','torch==2.10.0','torchvision==0.25.0','--index-url','https://download.pytorch.org/whl/cu128') 'Install PyTorch CUDA 12.8'
  } else { throw 'ComfyUI needs the pinned PyTorch CUDA stack; installation cancelled.' }
} else { Write-Host "PyTorch $torchVersion already installed" -ForegroundColor Green }
if (Test-Yes 'Install/update ComfyUI Python requirements in its isolated venv?' $true) {
  Invoke-Checked $comfyPython @('-m','pip','install','-r',(Join-Path $comfySource 'requirements.txt')) 'Install ComfyUI requirements'
  $torchAfterRequirements = & $comfyPython -c "import torch; print(torch.__version__)"
  if ($torchAfterRequirements -ne '2.10.0+cu128') {
    Write-Host 'ComfyUI requirements changed the pinned PyTorch version; restoring the validated CUDA 12.8 build.' -ForegroundColor Yellow
    Invoke-Checked $comfyPython @('-m','pip','install','torch==2.10.0','torchvision==0.25.0','--index-url','https://download.pytorch.org/whl/cu128') 'Restore pinned PyTorch CUDA 12.8'
  }
}
foreach ($folder in @('diffusion_models','text_encoders','vae','upscale_models','checkpoints')) { Ensure-Dir (Join-Path $modelRoot $folder) }

Write-Step 'Piper and Faster Whisper runtimes'
foreach ($pair in @(@{Path=$piperVenv; Package='piper-tts==1.9.0'; Label='Piper TTS'},@{Path=$whisperVenv; Package='faster-whisper==1.2.1'; Label='Faster Whisper'})) {
  $python = Ensure-Venv $pair.Path $pythonLauncher
  $module = if ($pair.Label -eq 'Piper TTS') { 'piper' } else { 'faster_whisper' }
  $ready = $false
  try { & $python -c "import $module"; $ready = $LASTEXITCODE -eq 0 } catch { }
  if ($ready) { Write-Host "$($pair.Label): already installed" -ForegroundColor Green }
  elseif (Test-Yes "Install $($pair.Package) in the isolated $($pair.Label) environment?" $true) {
    Invoke-Checked $python @('-m','pip','install','--upgrade','pip') "Upgrade pip for $($pair.Label)"
    if ($pair.Label -eq 'Faster Whisper') {
      Invoke-Checked $python @('-m','pip','install',$pair.Package,'av<19') 'Install Faster Whisper and compatible PyAV'
    } else { Invoke-Checked $python @('-m','pip','install',$pair.Package) 'Install Piper TTS' }
  } else { Write-Host "$($pair.Label) skipped by user." -ForegroundColor Yellow }
}
Ensure-Dir $voices
Ensure-Dir $whisperModels

Write-Step 'Model download plan'
$files = @(
  @{Name='Z-Image Turbo diffusion'; Repo='Comfy-Org/Z-Image-Turbo'; Rel='split_files/diffusion_models/z_image_turbo_int8_convrot.safetensors'; Dest=(Join-Path $modelRoot 'diffusion_models\z_image_turbo_int8_convrot.safetensors'); Hash='be517ebd47c912a5626a588e1aeea43e6be4a43c0cdcd2b48a2a780d9f358635'; Size=6201001296},
  @{Name='Z-Image Qwen encoder'; Repo='Comfy-Org/Z-Image-Turbo'; Rel='split_files/text_encoders/qwen_3_4b_fp8_mixed.safetensors'; Dest=(Join-Path $modelRoot 'text_encoders\qwen_3_4b_fp8_mixed.safetensors'); Hash='72450b19758172c5a7273cf7de729d1c17e7f434a104a00167624cba94f68f15'; Size=5631994051},
  @{Name='Z-Image VAE'; Repo='Comfy-Org/Z-Image-Turbo'; Rel='split_files/vae/ae.safetensors'; Dest=(Join-Path $modelRoot 'vae\ae.safetensors'); Hash='afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38'; Size=335304388},
  @{Name='FLUX.2 Klein diffusion'; Repo='Comfy-Org/Flux-2-Klein-4B'; Rel='split_files/diffusion_models/flux-2-klein-4b.safetensors'; Dest=(Join-Path $modelRoot 'diffusion_models\flux-2-klein-4b.safetensors'); Hash='ec3d4e733a771f61c052fb4856c48b336c55eaf2c65487c2a1faeb9bbda7a343'; Size=7751105712},
  @{Name='FLUX.2 Klein Qwen encoder'; Repo='Comfy-Org/Flux-2-Klein-4B'; Rel='split_files/text_encoders/qwen_3_4b_fp4_flux2.safetensors'; Dest=(Join-Path $modelRoot 'text_encoders\qwen_3_4b_fp4_flux2.safetensors'); Hash='3eab03a77adb0ee5304a4e677d5c10ac22f9049c1d7c894adca4f8bb39206ca8'; Size=3848213998},
  @{Name='FLUX.2 Klein VAE'; Repo='Comfy-Org/Flux-2-Klein-4B'; Rel='split_files/vae/flux2-vae.safetensors'; Dest=(Join-Path $modelRoot 'vae\flux2-vae.safetensors'); Hash='868fe7b343cc8f3a19dbcfcafbc3d5f888802be3f89bd81b65b3621a066ce8f3'; Size=336211292},
  @{Name='RealESRGAN x4plus'; Repo='Comfy-Org/Real-ESRGAN'; Rel='RealESRGAN_x4plus.safetensors'; Dest=(Join-Path $modelRoot 'upscale_models\RealESRGAN_x4plus.safetensors'); Hash='37f9a931c215f040aa6d50f711f2cb115f713c46df1d0d6469a8bd7bfe9a60bb'; Size=66857836}
)
$missingBytes = [int64]0
foreach ($file in $files) {
  if (Test-Path $file.Dest) {
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $file.Dest).Hash.ToLowerInvariant()
    if ($hash -ne $file.Hash) { throw "Existing model hash mismatch; file preserved: $($file.Dest)" }
    Write-Host "Verified: $($file.Name)" -ForegroundColor Green
  } else { $missingBytes += [int64]$file.Size; Write-Host "Missing: $($file.Name)" }
}
if ($missingBytes -gt 0) {
  $gb = [math]::Round($missingBytes / 1GB, 1)
  $driveName = (Get-Item -LiteralPath $modelRoot).PSDrive.Name
  $drive = Get-PSDrive -Name $driveName
  if ($drive.Free -lt $missingBytes) { throw "Not enough free disk space on $driveName`:; need at least $gb GiB for the missing ComfyUI weights." }
  if (Test-Yes "Download missing ComfyUI models ($gb GiB; Z-Image and FLUX.2 Klein, Apache-2.0 repacks)?" $true) {
    foreach ($file in $files) { Install-HfFile $file.Rel $file.Repo $file.Dest $file.Hash }
  } else { Write-Host 'ComfyUI model downloads skipped; ComfyUI will be incomplete until rerun.' -ForegroundColor Yellow }
} else { Write-Host 'All pinned ComfyUI models are already installed.' -ForegroundColor Green }

if (Test-Yes 'Download both Piper voices (Brazilian Portuguese Cadu and English LibriTTS-R)?' $true) {
  Install-Voice 'pt_BR-cadu-medium' 'pt/pt_BR/cadu/medium'
  Install-Voice 'en_US-libritts_r-medium' 'en/en_US/libritts_r/medium'
}

$whisperPython = Join-Path $whisperVenv 'Scripts\python.exe'
if ((Test-Path $whisperPython) -and (Test-Yes 'Download/validate the Faster Whisper base model locally (roughly 150 MiB)?' $true)) {
  $whisperModelPath = $whisperModels.Replace('\','/')
  $code = "from faster_whisper import WhisperModel; WhisperModel('base', device='cpu', compute_type='int8', download_root='$whisperModelPath'); print('Faster Whisper base model ready')"
  Invoke-Checked $whisperPython @('-c',$code) 'Download Faster Whisper base model'
}

Write-Step 'Ollama models'
$ollamaRunning = Test-OllamaApi
if (-not $ollamaRunning) {
  if (Test-Yes 'Ollama is installed but not serving locally. Start it in a hidden process for model downloads? It will remain running.' $true) {
    Start-Process -FilePath $ollama.Source -ArgumentList 'serve' -WindowStyle Hidden
    for ($i=0; $i -lt 30 -and -not (Test-OllamaApi); $i++) { Start-Sleep -Seconds 2 }
    $ollamaRunning = Test-OllamaApi
  }
}
if ($ollamaRunning -and (Test-Yes 'Pull the two local LLM models used by projects: gemma4:e4b and qwen3.5:4b (about 10+ GB)?' $true)) {
  Invoke-Checked $ollama.Source @('pull','gemma4:e4b') 'Download Ollama gemma4:e4b'
  Invoke-Checked $ollama.Source @('pull','qwen3.5:4b') 'Download Ollama qwen3.5:4b'
} elseif (-not $ollamaRunning) { Write-Host 'Ollama API unavailable; model pulls deferred.' -ForegroundColor Yellow }

if ($IncludeLegacySd15 -or (Test-Yes 'Install legacy SD 1.5 checkpoint? It has OpenRAIL-M restrictions and the project notes provenance uncertainty; review terms before commercial use.' $false)) {
  Install-HfFile 'v1-5-pruned-emaonly-fp16.safetensors' 'Comfy-Org/stable-diffusion-1.5' (Join-Path $modelRoot 'checkpoints\v1-5-pruned-emaonly-fp16.safetensors') 'e9476a13728cd75d8279f6ec8bad753a66a1957ca375a1464dc63b37db6e3916'
} else { Write-Host 'Legacy SD 1.5 skipped; existing projects/assets were not changed.' -ForegroundColor Yellow }

Write-Step 'Validation summary'
Write-Host "Node: $(& node.exe -p 'process.version')"
Write-Host "FFmpeg: $(& ffmpeg.exe -version | Select-Object -First 1)"
Write-Host "Python launcher: $($pythonLauncher.File) -3.12"
Write-Host "ComfyUI: $comfySource"
Write-Host "Piper runtime: $piperVenv"
Write-Host "Whisper runtime: $whisperVenv"
Write-Host "Model root: $modelRoot"
Write-Host 'Cloud providers (Gemini/Groq/OpenRouter) remain configured by .env; keys were not read, printed or modified.'
Write-Host 'Review INSTALL_WINDOWS.md for optional providers, legacy model limitations and next steps.'
Write-Host "`nSetup finished. Start the app with: .\start-dark-video-studio.ps1 -Task api / -Task ui"
