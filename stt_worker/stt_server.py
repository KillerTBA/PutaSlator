"""Local Whisper STT FastAPI worker for GTX 1080 (Pascal, compute_type=int8)."""

import ctypes
import glob
import io
import os
import time
import wave
from pathlib import Path

import numpy as np


def _preload_venv_cuda_libs() -> None:
    """Preload pip-installed CUDA/cuDNN shared libraries so ctranslate2 finds them."""
    venv_nvidia = Path(__file__).resolve().parent / ".venv" / "lib" / "python3.12" / "site-packages" / "nvidia"
    if not venv_nvidia.exists():
        return
    for pattern in ("cublas/lib/libcublas*.so*", "cudnn/lib/libcudnn*.so*"):
        for lib_path in sorted(glob.glob(str(venv_nvidia / pattern))):
            if os.path.isfile(lib_path):
                try:
                    ctypes.CDLL(lib_path, mode=ctypes.RTLD_GLOBAL)
                except OSError:
                    pass


_preload_venv_cuda_libs()

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile  # noqa: E402
from faster_whisper import WhisperModel  # noqa: E402

MODEL_NAME = os.environ.get("WHISPER_MODEL", "large-v3-turbo")
COMPUTE_TYPE = os.environ.get("WHISPER_COMPUTE_TYPE", "int8")
DEVICE = os.environ.get("WHISPER_DEVICE", "cuda")
API_TOKEN = os.environ.get("STT_TOKEN", "")

HALLUCINATION_SUBSTRINGS = (
    "subtítulos realizados por",
    "subtitulos realizados por",
    "amara.org",
    "gracias por ver el video",
    "gracias por ver este video",
    "suscríbete al canal",
    "suscribete al canal",
    "thanks for watching",
    "thank you for watching",
    "like and subscribe",
    "اشتركوا في القناة",
    "لا تنسوا الاشتراك",
)

HALLUCINATION_EXACT = {
    "suscríbete",
    "suscribete",
    "subscríbete",
    "subscribete",
    "subscribe",
}

# Whisper's top silence-prior words: require stricter VAD duration + confidence + RMS
HALLUCINATION_PRONE_EXACT = {
    "gracias",
    "muchas gracias",
    "de nada",
    "thank you",
    "thanks",
    "thank you very much",
    "bye",
    "goodbye",
    "you",
    "sola",
    "solo",
    "oh",
    "شكرا",
    "شكراً",
    "شكرا لكم",
    "شكراً لكم",
}

app = FastAPI(title="Whisper STT Worker")
model = WhisperModel(MODEL_NAME, device=DEVICE, compute_type=COMPUTE_TYPE)


def _is_hallucination(text: str, seg, duration_after_vad: float, rms: float) -> bool:
    lowered = text.lower().strip()
    stripped = lowered.strip("¡!¿?.,;:-\"' ")
    if len(stripped) < 2 or stripped in HALLUCINATION_EXACT:
        return True
    if any(marker in lowered for marker in HALLUCINATION_SUBSTRINGS):
        return True

    no_speech = getattr(seg, "no_speech_prob", 0.0)
    avg_logprob = getattr(seg, "avg_logprob", 0.0)

    if no_speech > 0.50:
        return True
    if avg_logprob < -0.90 and no_speech > 0.25:
        return True

    if stripped in HALLUCINATION_PRONE_EXACT:
        if no_speech > 0.25 or avg_logprob < -0.75 or duration_after_vad < 0.45 or rms < 0.008:
            return True

    return False


def _decode_wav_to_float32(raw_bytes: bytes):
    """Fast path for 16 kHz mono 16-bit PCM WAV; falls back to BytesIO for other formats."""
    try:
        with wave.open(io.BytesIO(raw_bytes), "rb") as wf:
            if wf.getnchannels() == 1 and wf.getsampwidth() == 2 and wf.getframerate() == 16000:
                pcm = wf.readframes(wf.getnframes())
                return np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0
    except wave.Error:
        pass
    return io.BytesIO(raw_bytes)


@app.get("/health")
def health() -> dict:
    """Return loaded model metadata."""
    return {
        "ok": True,
        "model": MODEL_NAME,
        "device": DEVICE,
        "compute_type": COMPUTE_TYPE,
    }


@app.post("/transcribe")
async def transcribe(
    audio: UploadFile = File(...),
    language: str = Form(default="es"),
    authorization: str = Header(default=""),
) -> dict:
    """Transcribe a 16 kHz mono WAV clip into text."""
    if API_TOKEN and authorization != f"Bearer {API_TOKEN}":
        raise HTTPException(status_code=401, detail="Unauthorized")

    raw_bytes = await audio.read()
    if not raw_bytes:
        return {"text": "", "language": language, "elapsed_ms": 0}

    started = time.perf_counter()
    lang_arg = None if language in ("", "auto") else language
    audio_input = _decode_wav_to_float32(raw_bytes)

    rms = 1.0
    if isinstance(audio_input, np.ndarray):
        if audio_input.size == 0:
            return {"text": "", "language": language, "elapsed_ms": 0}
        rms = float(np.sqrt(np.mean(np.square(audio_input))))
        if rms < 0.004:
            return {"text": "", "language": language, "elapsed_ms": round((time.perf_counter() - started) * 1000)}

    segments, info = model.transcribe(
        audio_input,
        language=lang_arg,
        task="transcribe",
        beam_size=5,
        vad_filter=True,
        vad_parameters={
            "threshold": 0.60,
            "min_speech_duration_ms": 250,
            "min_silence_duration_ms": 400,
            "speech_pad_ms": 200,
        },
        condition_on_previous_text=False,
        no_speech_threshold=0.45,
        log_prob_threshold=-0.8,
    )

    dur_vad = float(getattr(info, "duration_after_vad", info.duration) or 0.0)
    parts = []
    for seg in segments:
        piece = seg.text.strip()
        if not piece:
            continue
        if _is_hallucination(piece, seg, dur_vad, rms):
            print(
                f"[FILTERED] lang={language} text={piece!r} nsp={seg.no_speech_prob:.2f} "
                f"logprob={seg.avg_logprob:.2f} vad_dur={dur_vad:.2f}s rms={rms:.4f}",
                flush=True,
            )
            continue
        parts.append(piece)

    text = " ".join(parts).strip()
    elapsed_ms = round((time.perf_counter() - started) * 1000)

    return {
        "text": text,
        "language": info.language,
        "language_probability": round(float(info.language_probability), 3),
        "duration": round(float(info.duration), 2),
        "elapsed_ms": elapsed_ms,
    }
