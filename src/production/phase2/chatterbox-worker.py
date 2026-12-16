"""Persistent local Chatterbox Multilingual V3 worker (newline-delimited JSON)."""

import contextlib
import json
import os
import sys
import traceback
import wave

protocol_out = sys.stdout
model = None
device = None


def send(payload):
    protocol_out.write(json.dumps(payload, ensure_ascii=False) + "\n")
    protocol_out.flush()


def load_model(request_id):
    global model, device
    if model is not None:
        return
    send({"id": request_id, "event": "model-loading"})
    import torch
    send({"id": request_id, "event": "torch-imported"})
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS
    send({"id": request_id, "event": "chatterbox-imported"})

    device = "cuda" if torch.cuda.is_available() else "cpu"
    send({"id": request_id, "event": "model-load-started", "device": device})
    with contextlib.redirect_stdout(sys.stderr):
        model = ChatterboxMultilingualTTS.from_pretrained(device=device, t3_model="v3")
    send({"id": request_id, "event": "model-ready", "device": device})


def synthesize(request):
    request_id = request["id"]
    load_model(request_id)
    send({"id": request_id, "event": "inference-started", "device": device})
    import torch
    import torchaudio

    with contextlib.redirect_stdout(sys.stderr), torch.inference_mode():
        audio = model.generate(
            request["text"],
            language_id=request["languageId"],
            audio_prompt_path=request.get("audioPromptPath"),
            exaggeration=float(request.get("exaggeration", 0.5)),
            cfg_weight=float(request.get("cfgWeight", 0.5)),
        )
    if audio is None or audio.numel() == 0 or not torch.isfinite(audio).all():
        raise ValueError("Chatterbox produced no finite audio samples")
    pcm = audio.detach().to("cpu", dtype=torch.float32)
    if pcm.dim() == 1:
        pcm = pcm.unsqueeze(0)
    peak_before = float(pcm.abs().max().item())
    peak_ceiling = 10 ** (-1.0 / 20.0)  # Keep at least 1 dB of headroom in PCM output.
    peak_limited = peak_before > peak_ceiling
    if peak_limited:
        pcm.mul_(peak_ceiling / peak_before)
    os.makedirs(os.path.dirname(request["output"]), exist_ok=True)
    torchaudio.save(request["output"], pcm, int(model.sr), encoding="PCM_S", bits_per_sample=16)
    with wave.open(request["output"], "rb") as stream:
        if stream.getnframes() < int(stream.getframerate() * 0.2) or stream.getnchannels() < 1:
            raise ValueError("Chatterbox output failed WAV validation")
    send({"id": request_id, "ok": True, "sampleRate": int(model.sr), "device": device,
          "peakBefore": peak_before, "peakAfter": float(pcm.abs().max().item()), "peakLimited": peak_limited})


def health(request):
    import importlib.metadata
    import torch
    send({"id": request["id"], "ok": True, "ready": model is not None,
          "device": "cuda" if torch.cuda.is_available() else "cpu",
          "torch": torch.__version__,
          "chatterbox": importlib.metadata.version("chatterbox-tts")})


for line in sys.stdin:
    try:
        item = json.loads(line)
        if item.get("action") == "health":
            health(item)
        elif item.get("action") == "synthesize":
            synthesize(item)
        elif item.get("action") == "shutdown":
            send({"id": item["id"], "ok": True})
            break
        else:
            raise ValueError("Unsupported Chatterbox worker action")
    except Exception as error:
        request_id = item.get("id", "unknown") if isinstance(item, dict) else "unknown"
        # Details stay on stderr for local diagnosis; the JSON protocol never
        # includes narration, reference paths, prompts or credentials.
        traceback.print_exc(file=sys.stderr)
        send({"id": request_id, "ok": False, "errorType": type(error).__name__})
