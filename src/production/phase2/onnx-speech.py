"""Run the optional local voice models using a UTF-8 JSON request on stdin."""

import json
import sys
import wave


def piper(request):
    from piper_tts import PiperVoice, SynthesisConfig

    voice = PiperVoice.load(request["model"], config_path=request["data"])
    settings = SynthesisConfig(length_scale=1 / request["rate"], volume=0.85)
    with wave.open(request["output"], "wb") as output:
        voice.synthesize_wav(request["text"], output, syn_config=settings)


def kokoro(request):
    import numpy as np
    import onnxruntime as ort
    from kokoro_onnx import Kokoro

    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(request["model"], options, providers=["CPUExecutionProvider"])
    engine = Kokoro.from_session(session, request["data"])
    samples, rate = engine.create(
        request["text"], voice=request["voice"], speed=request["rate"], lang=request["phonemizer"]
    )
    if samples.size == 0 or not np.isfinite(samples).all():
        raise ValueError("Kokoro returned no usable speech")
    pcm = np.rint(np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()
    with wave.open(request["output"], "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(rate)
        output.writeframes(pcm)


if __name__ == "__main__":
    request = json.load(sys.stdin)
    {"piper": piper, "kokoro": kokoro}[request["provider"]](request)
