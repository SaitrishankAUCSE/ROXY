from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import engine
from app.models import ChatMessage
from app.services.fast_intent import try_fast_intent
from app.services.ollama import ask_ollama

router = APIRouter(prefix="/api", tags=["chat"])


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)


@router.get("/history")
def get_history():
    with Session(engine) as session:
        rows = session.execute(
            select(ChatMessage).order_by(ChatMessage.id.desc()).limit(20)
        ).scalars().all()
        rows.reverse()
        return {
            "messages": [
                {"role": r.role, "content": r.content} for r in rows
            ]
        }


@router.post("/chat")
def chat(req: ChatRequest):
    user_text = req.message.strip()
    if not user_text:
        return {"status": "error", "reply": "Please say or type something."}

    with Session(engine) as session:
        session.add(ChatMessage(role="user", content=user_text))
        session.commit()

        recent = session.execute(
            select(ChatMessage).order_by(ChatMessage.id.desc()).limit(12)
        ).scalars().all()
        recent.reverse()
        history = [{"role": m.role, "content": m.content} for m in recent]

    try:
        reply = try_fast_intent(user_text) or ask_ollama(history)
    except Exception as e:
        return {
            "status": "error",
            "error_type": type(e).__name__,
            "reply": "My local AI engine is not responding right now. Please make sure Ollama is running.",
        }

    with Session(engine) as session:
        session.add(ChatMessage(role="assistant", content=reply))
        session.commit()

    return {"status": "ok", "reply": reply}
