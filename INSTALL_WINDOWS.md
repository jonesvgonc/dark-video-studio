# Instalação local no Windows

Use `install-dark-video-studio.bat` na raiz do repositório. Ele chama o helper PowerShell ao lado, instala as dependências Node bloqueadas pelo `package-lock.json`, prepara runtimes Python isolados e oferece downloads dos modelos locais usados pelos projetos.

## O que o instalador prepara

- Node.js 24+, Git, Python 3.12, FFmpeg/FFprobe, eSpeak NG e Ollama (oferece instalação via winget quando ausentes).
- Dependências do app com `npm ci`.
- ComfyUI v0.27.0 em `D:\Codex\ComfyUI\source`, venv isolado e PyTorch 2.10.0 + CUDA 12.8, correspondente ao perfil validado para esta máquina.
- Piper TTS 1.9.0 e Faster Whisper 1.2.1 em venvs separados; voz pt-BR Cadu, voz inglesa LibriTTS-R e modelo Whisper `base`.
- Ollama `gemma4:e4b` e `qwen3.5:4b`.
- Modelos ComfyUI Z-Image Turbo INT8, FLUX.2 Klein 4B e Real-ESRGAN. O instalador verifica SHA-256 conhecido e baixa arquivos ausentes em partes retomáveis.

O conjunto de ComfyUI pode baixar cerca de 24,2 GB caso todos os sete arquivos estejam faltando; cada família/modelo e as vozes/LLMs têm confirmações próprias. Garanta espaço livre antes de aceitar. O caminho padrão é `D:\Codex`, igual ao runtime documentado. Para outro disco, defina `DVS_RUNTIME_ROOT` antes de executar o `.bat`.

## Execução

Abra o repositório no Explorer e execute `install-dark-video-studio.bat`, ou rode em PowerShell:

```powershell
.\install-dark-video-studio.bat
```

Para explicitamente incluir o checkpoint SD 1.5 legado:

```powershell
.\install-dark-video-studio.bat -IncludeLegacySd15
```

Esse checkpoint usa CreativeML OpenRAIL-M e o projeto registra incerteza de procedência. Revise os termos e a procedência antes de uso comercial. Sem essa opção, o modelo legado não é baixado nem removido se já estiver instalado.

O instalador preserva arquivos que já existem. Modelos ComfyUI com hash diferente interrompem a instalação sem substituí-los. Download incompleto fica em `.partial` para permitir retomada. O instalador não inicia produção, não chama APIs pagas, não acessa nem imprime chaves do `.env`, e não altera configurações de cobrança. Gemini, Groq e OpenRouter são serviços remotos e não têm pesos locais para instalar; configure suas credenciais separadamente no `.env` local.

Ele pode iniciar `ollama serve` em processo oculto para baixar os modelos, mas não encerra essa instância depois. A instalação de software via winget depende dos acordos de pacote da própria ferramenta.

## Após instalar

Se a instalação de ferramentas atualizou o PATH, abra um novo terminal. Inicie a API e a interface em dois PowerShells, conforme [RUNTIME_PATHS.md](RUNTIME_PATHS.md):

```powershell
.\start-dark-video-studio.ps1 -Task api
.\start-dark-video-studio.ps1 -Task ui
```

O runtime usa venvs dedicados para ComfyUI, Piper e Whisper. Confira os paths resolvidos no Configuration Center antes de produção. O instalador não valida uma geração de imagem/narração nem substitui a validação dos providers no app.

## Referências de distribuição

- [Ollama para Windows](https://github.com/ollama/ollama/blob/main/docs/windows.mdx) e [catálogo Gemma 4](https://ollama.com/library/gemma4/tags) / [Qwen 3.5](https://ollama.com/library/qwen3.5).
- [ComfyUI v0.27.0](https://github.com/Comfy-Org/ComfyUI/tree/v0.27.0) e [PyTorch CUDA 12.8 wheels](https://download.pytorch.org/whl/cu128/torch/).
- Modelos [Z-Image Turbo](https://huggingface.co/Comfy-Org/Z-Image-Turbo), [FLUX.2 Klein 4B](https://huggingface.co/Comfy-Org/Flux-2-Klein-4B) e [Real-ESRGAN](https://huggingface.co/Comfy-Org/Real-ESRGAN), repacks Comfy-Org indicados no guia de modelos.
- Vozes [Piper](https://huggingface.co/rhasspy/piper-voices/tree/main/pt/pt_BR/cadu/medium); Faster Whisper é obtido do [PyPI](https://pypi.org/project/faster-whisper/).
- SD 1.5 opcional: [repositório e licença](https://huggingface.co/Comfy-Org/stable-diffusion-1.5/tree/main).
- Pacote [eSpeak NG no catálogo winget](https://winget.tulio.org/pkg/eSpeak-NG.eSpeak-NG/).
