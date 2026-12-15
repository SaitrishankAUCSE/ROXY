import io
import os
import urllib.request
import wave
from pathlib import Path

_VOICES_DIR = Path(os.environ.get("LOCALAPPDATA", "/tmp")) / "ROXY" / "voices"
_PIPER_MODEL = _VOICES_DIR / "en_US-lessac-medium.onnx"
_PIPER_CONFIG = _VOICES_DIR / "en_US-lessac-medium.onnx.json"

_PIPER_MODEL_URL = (
    "https://huggingface.co/rhasspy/piper-voices/resolve/main/"
    "en/en_US/lessac/medium/en_US-lessac-medium.onnx"
)
_PIPER_CONFIG_URL = (
    "https://huggingface.co/rhasspy/piper-voices/resolve/main/"
    "en/en_US/lessac/medium/en_US-lessac-medium.onnx.json"
)

_LOCAL_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
_whisper_model = None
_piper_voice = None


def _get_whisper():
    global _whisper_model
    if _whisper_model is None:
        from faster_whisper import WhisperModel

        _whisper_model = WhisperModel("tiny", device="cpu", compute_type="int8")
    return _whisper_model


def _ensure_piper_files() -> bool:
    _VOICES_DIR.mkdir(parents=True, exist_ok=True)
    try:
        if not _PIPER_MODEL.exists():
            with _LOCAL_OPENER.open(_PIPER_MODEL_URL, timeout=60) as resp:
                _PIPER_MODEL.write_bytes(resp.read())
        if not _PIPER_CONFIG.exists():
            with _LOCAL_OPENER.open(_PIPER_CONFIG_URL, timeout=30) as resp:
                _PIPER_CONFIG.write_bytes(resp.read())
        return _PIPER_MODEL.exists() and _PIPER_CONFIG.exists()
    except Exception:
        return False


def _get_piper():
    global _piper_voice
    if _piper_voice is None:
        if not _ensure_piper_files():
            return None
        from piper import PiperVoice

        _piper_voice = PiperVoice.load(str(_PIPER_MODEL), config_path=str(_PIPER_CONFIG))
    return _piper_voice


def transcribe_audio(audio_bytes: bytes) -> str:
    model = _get_whisper()
    segments, _info = model.transcribe(
        io.BytesIO(audio_bytes),
        beam_size=1,
        vad_filter=True,
    )
    text = " ".join(seg.text.strip() for seg in segments).strip()
    return text


def synthesize_speech(text: str) -> bytes | None:
    voice = _get_piper()
    if voice is None:
        return None

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav_file:
        voice.synthesize_wav(text, wav_file)
    return buf.getvalue()
