param(
  [ValidateSet("api", "ui", "comfyui", "searxng", "ollama", "studio", "test", "lint", "build")]
  [string]$Task = "api"
)
$ErrorActionPreference = "Stop"
$repo = (Resolve-Path $PSScriptRoot).Path
$runtime = "D:\Codex"
if (-not (Test-Path -LiteralPath $runtime -PathType Container)) { throw "Runtime root is missing: $runtime" }
$env:DVS_RUNTIME_ROOT = $runtime
$env:TEMP = Join-Path $runtime "Temp"
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:npm_config_cache = Join-Path $runtime "Cache\npm"
$env:PIP_CACHE_DIR = Join-Path $runtime "Cache\pip"
$env:PYTHONPYCACHEPREFIX = Join-Path $runtime "Cache\Python\pycache"
$env:HF_HOME = Join-Path $runtime "HuggingFace"
$env:HF_HUB_CACHE = Join-Path $env:HF_HOME "hub"
$env:TORCH_HOME = Join-Path $runtime "Cache\PyTorch"
$env:XDG_CACHE_HOME = Join-Path $runtime "Cache"
$env:UV_CACHE_DIR = Join-Path $runtime "Cache\Python\uv"
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $runtime "Cache\Browser\playwright"
$env:DVS_TTS_PYTHON = Join-Path $runtime "Piper\venv\Scripts\python.exe"
$env:DVS_TTS_MODELS = Join-Path $runtime "Piper\Voices"
$env:DVS_WHISPER_PYTHON = Join-Path $runtime "Whisper\venv\Scripts\python.exe"
$env:DVS_WHISPER_MODELS = Join-Path $runtime "Whisper\models"
$env:DVS_WHISPER_CACHE = $env:DVS_WHISPER_MODELS
$env:DVS_COMFYUI_SOURCE = Join-Path $runtime "ComfyUI\source"
$env:DVS_COMFYUI_PYTHON = Join-Path $runtime "ComfyUI\venv\Scripts\python.exe"
$env:DVS_COMFYUI_MODELS_DIRECTORY = Join-Path $env:DVS_COMFYUI_SOURCE "models"
$env:DVS_COMFYUI_INPUT_DIRECTORY = Join-Path $runtime "ComfyUI\Input"
$env:DVS_COMFYUI_OUTPUT_DIRECTORY = Join-Path $runtime "ComfyUI\Output"
$env:DVS_COMFYUI_TEMP_DIRECTORY = Join-Path $runtime "ComfyUI\Temp"
foreach ($path in @($env:TEMP,$env:npm_config_cache,$env:PIP_CACHE_DIR,$env:PYTHONPYCACHEPREFIX,$env:HF_HOME,$env:TORCH_HOME,$env:UV_CACHE_DIR,$env:PLAYWRIGHT_BROWSERS_PATH,$env:DVS_COMFYUI_INPUT_DIRECTORY,$env:DVS_COMFYUI_OUTPUT_DIRECTORY,$env:DVS_COMFYUI_TEMP_DIRECTORY)) {
  New-Item -ItemType Directory -Path $path -Force | Out-Null
}
Set-Location -LiteralPath $repo
$script = switch ($Task) { api { "ui:api" } ui { "ui:dev" } studio { "studio" } test { "test" } lint { "lint" } build { "ui:build" } }
if ($Task -eq "comfyui") {
  $source = $env:DVS_COMFYUI_SOURCE
  $python = $env:DVS_COMFYUI_PYTHON
  if (-not (Test-Path -LiteralPath (Join-Path $source "main.py"))) { throw "ComfyUI source is missing: $source" }
  if (-not (Test-Path -LiteralPath $python)) { throw "ComfyUI Python is missing: $python" }
  Set-Location -LiteralPath $source
  & $python -B main.py --listen 127.0.0.1 --port 8188 --disable-all-custom-nodes --disable-auto-launch --disable-api-nodes
  exit $LASTEXITCODE
}
if ($Task -eq "searxng") {
  $service = Join-Path $repo ".studio\searxng"
  $python = Join-Path $service "venv\Scripts\python.exe"
  if (-not (Test-Path -LiteralPath $python)) { throw "SearXNG Python is missing: $python" }
  if (-not (Test-Path -LiteralPath (Join-Path $service "settings.yml"))) { throw "SearXNG settings are missing: $service" }
  $env:PYTHONPATH = Join-Path $service "source"
  $env:SEARXNG_SETTINGS_PATH = Join-Path $service "settings.yml"
  & $python -B -m waitress --listen=127.0.0.1:8888 searx.webapp:app
  exit $LASTEXITCODE
}
if ($Task -eq "ollama") {
  $ollama = Get-Command ollama.exe -ErrorAction SilentlyContinue
  if (-not $ollama) { throw "Ollama executable was not found on PATH" }
  & $ollama.Source serve
  exit $LASTEXITCODE
}
npm run $script
exit $LASTEXITCODE
