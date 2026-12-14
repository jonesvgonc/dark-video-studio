import json
import os
import sys
from pathlib import Path

# Node reads and writes this JSON process channel as UTF-8. Python on Windows
# may otherwise inherit the active ANSI code page when stdout is redirected.
for channel in (sys.stdin, sys.stdout, sys.stderr):
    if hasattr(channel, "reconfigure"):
        channel.reconfigure(encoding="utf-8", errors="strict")


def main():
    if len(sys.argv) != 2:
        raise ValueError("Use check or transcribe")
    from faster_whisper import WhisperModel

    model_name = os.environ.get("DVS_WHISPER_MODEL", "base").strip()
    cache = Path(os.environ.get("DVS_WHISPER_CACHE", os.environ.get(
        "DVS_WHISPER_MODELS",
        Path(__file__).resolve().parents[3] / ".studio" / "whisper-runtime" / "models",
    )))
    device = os.environ.get("DVS_WHISPER_DEVICE", "cpu")
    compute_type = os.environ.get("DVS_WHISPER_COMPUTE_TYPE", "int8")
    if sys.argv[1] == "check":
        WhisperModel(
            model_name,
            device=device,
            compute_type=compute_type,
            download_root=str(cache),
            local_files_only=True,
        )
        print(json.dumps({"available": True, "model": model_name, "device": device}))
        return
    if sys.argv[1] != "transcribe":
        raise ValueError("Unknown action " + sys.argv[1])

    request = json.load(sys.stdin)
    audio = Path(request["file"]).resolve(strict=True)
    if not audio.is_file():
        raise ValueError("Audio path must reference an existing local file")
    requested_language = request.get("language", "auto")
    profile = request.get("profile", "balanced")
    profile_beam = {"fast": 1, "balanced": 5, "high-accuracy": 8, "custom": 5}
    beam_size = int(request.get("beamSize", profile_beam.get(profile, 5)))
    if profile not in profile_beam or not 1 <= beam_size <= 12:
        raise ValueError("Unsupported Faster Whisper profile or beam size")
    language = None if requested_language == "auto" else {"pt": "pt", "pt-BR": "pt", "en": "en", "en-US": "en", "es": "es"}.get(requested_language)
    if requested_language != "auto" and not language:
        raise ValueError("Unsupported transcription language")
    model = WhisperModel(model_name, device=device, compute_type=compute_type, download_root=str(cache))
    segments_iter, info = model.transcribe(
        str(audio), language=language, beam_size=beam_size, word_timestamps=True, vad_filter=False,
    )
    segments = []
    words = []
    for index, segment in enumerate(segments_iter):
        segment_words = [
            {
                "text": word.word.strip(),
                "startMs": round(word.start * 1000, 3),
                "endMs": round(word.end * 1000, 3),
                **({"confidence": max(0.0, min(1.0, float(word.probability)))} if word.probability is not None else {}),
            }
            for word in (segment.words or [])
            if word.word.strip() and word.end > word.start
        ]
        words.extend(segment_words)
        if segment.end > segment.start:
            confidence = max(0.0, min(1.0, float(__import__("math").exp(segment.avg_logprob))))
            segments.append({
                "text": segment.text.strip(),
                "startMs": round(segment.start * 1000, 3),
                "endMs": round(segment.end * 1000, 3),
                "confidence": confidence,
                "noSpeechProbability": max(0.0, min(1.0, float(segment.no_speech_prob))),
            })
    print(json.dumps({
        "text": " ".join(item["text"] for item in segments).strip(),
        "language": info.language,
        "languageProbability": max(0.0, min(1.0, float(info.language_probability))),
        "durationMs": round(float(info.duration) * 1000, 3),
        "segments": segments,
        "words": words,
    }, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(json.dumps({"error": str(error)}), file=sys.stderr)
        sys.exit(1)
