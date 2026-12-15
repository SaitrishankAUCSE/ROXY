import base64

from fastapi import APIRouter, File, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import engine
from app.models import ChatMessage
from app.services.fast_intent import try_fast_intent
from app.services.gemini import ask_gemini
from app.services.ollama import ask_ollama
from app.services.voice import synthesize_speech, transcribe_audio

router = APIRouter(prefix="/api/voice", tags=["voice"])


class SpeakRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)


@router.post("/talk")
async def voice_talk(audio: UploadFile = File(...)):
    raw = await audio.read()
    if not raw:
        return {"status": "error", "error": "Empty audio"}

    try:
        transcript = transcribe_audio(raw)
    except Exception as e:
        return {"status": "error", "error_type": type(e).__name__, "reply": "Could not transcribe audio."}

    if not transcript:
        return {"status": "empty", "transcript": "", "reply": "I did not hear anything."}

    with Session(engine) as session:
        session.add(ChatMessage(role="user", content=transcript))
        session.commit()

        recent = session.execute(
            select(ChatMessage).order_by(ChatMessage.id.desc()).limit(12)
        ).scalars().all()
        recent.reverse()
        history = [{"role": m.role, "content": m.content} for m in recent]

    brain = "fast_intent"
    reply = try_fast_intent(transcript)
    if reply is None:
        try:
            g_res = ask_gemini(history)
            reply = g_res.get("reply") or f"Permission required for {g_res.get('tool')}."
            brain = "gemini"
        except Exception:
            try:
                reply = ask_ollama(history)
                brain = "ollama"
            except Exception as e:
                return {
                    "status": "error",
                    "brain": "none",
                    "transcript": transcript,
                    "error_type": type(e).__name__,
                    "reply": "Neither Gemini nor my local AI engine is responding right now.",
                }

    with Session(engine) as session:
        session.add(ChatMessage(role="assistant", content=reply))
        session.commit()

    wav_bytes = synthesize_speech(reply)
    audio_b64 = base64.b64encode(wav_bytes).decode("ascii") if wav_bytes else None

    return {
        "status": "ok",
        "brain": brain,
        "transcript": transcript,
        "reply": reply,
        "audio_wav_b64": audio_b64,
    }


@router.post("/wake")
async def voice_wake(audio: UploadFile = File(...)):
    raw = await audio.read()
    if not raw:
        return {"wake": False, "text": ""}
    try:
        text = transcribe_audio(raw).lower()
    except Exception:
        return {"wake": False, "text": ""}
    matched = "wake" in text or "roxy" in text
    return {"wake": matched, "text": text}


@router.post("/speak")
def voice_speak(req: SpeakRequest):
    wav_bytes = synthesize_speech(req.text.strip())
    if not wav_bytes:
        return {"status": "unavailable", "audio_wav_b64": None}
    return {
        "status": "ok",
        "audio_wav_b64": base64.b64encode(wav_bytes).decode("ascii"),
    }
