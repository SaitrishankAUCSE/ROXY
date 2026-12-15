import base64
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Header, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import engine
from app.models import ActivityLog, ChatMessage, PairedDevice
from app.services.fast_intent import try_fast_intent
from app.services.ollama import ask_ollama
from app.services.voice import synthesize_speech

router = APIRouter(tags=["mobile"])
STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


class PairCompleteRequest(BaseModel):
    device_name: str = Field(default="iPhone", min_length=1, max_length=64)
    code: str = Field(..., min_length=6, max_length=6)


class MobileChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)


@router.get("/mobile")
def mobile_page():
    return FileResponse(STATIC_DIR / "mobile.html")


@router.post("/api/mobile/pair/start")
def start_pairing():
    code = f"{secrets.randbelow(1000000):06d}"
    with Session(engine) as session:
        session.add(
            PairedDevice(
                device_name="iPhone",
                pairing_code=code,
                paired=False,
            )
        )
        session.add(
            ActivityLog(
                action="mobile_pair_start",
                detail="Generated iPhone pairing code",
                status="ok",
            )
        )
        session.commit()
    return {"status": "ok", "code": code, "expires_minutes": 5}


@router.post("/api/mobile/pair/complete")
def complete_pairing(req: PairCompleteRequest):
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=5)
    with Session(engine) as session:
        row = session.execute(
            select(PairedDevice)
            .where(PairedDevice.pairing_code == req.code.strip())
            .where(PairedDevice.paired == False)  # noqa: E712
            .order_by(PairedDevice.id.desc())
        ).scalar_one_or_none()

        if row is None:
            raise HTTPException(status_code=400, detail="Invalid pairing code")

        created = row.created_at
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        if created < cutoff:
            raise HTTPException(status_code=400, detail="Pairing code expired")

        raw_token = secrets.token_urlsafe(32)
        row.device_name = req.device_name.strip()
        row.pairing_code = None
        row.token_hash = _hash_token(raw_token)
        row.paired = True
        row.last_seen = datetime.now(timezone.utc)
        session.add(
            ActivityLog(
                action="mobile_paired",
                detail=f"Paired device: {row.device_name}",
                status="ok",
            )
        )
        session.commit()

    return {"status": "ok", "token": raw_token, "device_name": req.device_name.strip()}


@router.get("/api/mobile/devices")
def list_devices():
    with Session(engine) as session:
        rows = session.execute(
            select(PairedDevice)
            .where(PairedDevice.paired == True)  # noqa: E712
            .order_by(PairedDevice.id.desc())
        ).scalars().all()
        return {
            "paired_count": len(rows),
            "devices": [
                {"id": r.id, "device_name": r.device_name} for r in rows
            ],
        }


@router.post("/api/mobile/chat")
def mobile_chat(
    req: MobileChatRequest,
    authorization: str | None = Header(default=None),
):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Unauthorized")

    token = authorization.removeprefix("Bearer ").strip()
    token_hash = _hash_token(token)

    with Session(engine) as session:
        device = session.execute(
            select(PairedDevice)
            .where(PairedDevice.token_hash == token_hash)
            .where(PairedDevice.paired == True)  # noqa: E712
        ).scalar_one_or_none()
        if device is None:
            raise HTTPException(status_code=401, detail="Invalid token")

        device.last_seen = datetime.now(timezone.utc)
        user_text = req.message.strip()
        session.add(ChatMessage(role="user", content=user_text))
        session.commit()

        recent = session.execute(
            select(ChatMessage).order_by(ChatMessage.id.desc()).limit(12)
        ).scalars().all()
        recent.reverse()
        history = [{"role": m.role, "content": m.content} for m in recent]

    reply = try_fast_intent(user_text) or ask_ollama(history)

    with Session(engine) as session:
        session.add(ChatMessage(role="assistant", content=reply))
        session.commit()

    wav_bytes = synthesize_speech(reply)
    audio_b64 = base64.b64encode(wav_bytes).decode("ascii") if wav_bytes else None
    return {"status": "ok", "reply": reply, "audio_wav_b64": audio_b64}
