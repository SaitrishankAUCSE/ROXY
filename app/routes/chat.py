import json
import secrets
from pathlib import Path

from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.db import engine
from app.models import ChatMessage
from app.services.fast_intent import try_fast_intent
from app.services.gemini import ask_gemini, detect_mode, execute_tool
from app.services.ollama import ask_ollama

router = APIRouter(prefix="/api", tags=["chat"])

_current_session_id = secrets.token_hex(8)
_PENDING_ACTIONS: dict[str, dict] = {}


def _log_action(action: str, target: str, result: str, ok: bool) -> None:
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO action_log (action, target, result, ok) "
                    "VALUES (:action, :target, :result, :ok)"
                ),
                {"action": action, "target": target[:512], "result": result[:512], "ok": ok},
            )
    except Exception:
        pass


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)


class ConfirmRequest(BaseModel):
    action_id: str
    answer: str


@router.post("/chat/clear")
def clear_chat():
    global _current_session_id
    _current_session_id = secrets.token_hex(8)
    return {"status": "ok", "session_id": _current_session_id, "reply": "Started a fresh conversation."}


@router.post("/confirm")
def confirm_action(req: ConfirmRequest):
    pending = _PENDING_ACTIONS.pop(req.action_id, None)
    if not pending:
        return {"status": "error", "ok": False, "reply": "Pending action not found or already handled."}

    ans = req.answer.strip().lower()
    tool = pending["tool"]
    args = pending["args"]

    if ans != "yes":
        _log_action(tool, json.dumps(args)[:512], "Cancelled by user", False)
        return {"status": "cancelled", "ok": False, "reply": f"Cancelled {tool}."}

    if tool == "overwrite_site":
        target = Path(args["path"])
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(args["html"], encoding="utf-8")
        res = {"ok": True, "message": f"Overwrote {target}."}
    else:
        res = execute_tool(tool, args)

    _log_action(tool, json.dumps(args)[:512], res["message"], bool(res["ok"]))
    return {"status": "ok", "ok": res["ok"], "reply": res["message"]}


@router.get("/history")
def get_history():
    with Session(engine) as session:
        rows = session.execute(
            select(ChatMessage)
            .where(ChatMessage.session_id == _current_session_id)
            .order_by(ChatMessage.id.desc())
            .limit(20)
        ).scalars().all()
        rows.reverse()
        return {
            "session_id": _current_session_id,
            "messages": [{"role": r.role, "content": r.content} for r in rows],
        }


@router.post("/chat")
def chat(req: ChatRequest):
    global _current_session_id
    user_text = req.message.strip()
    if not user_text:
        return {"status": "error", "reply": "Please say or type something."}

    if user_text.lower() in ("forget this", "clear chat", "new session"):
        _current_session_id = secrets.token_hex(8)
        return {
            "status": "ok",
            "brain": "fast_intent",
            "session_id": _current_session_id,
            "reply": "Forgotten. Started a fresh conversation.",
        }

    with Session(engine) as session:
        session.add(
            ChatMessage(session_id=_current_session_id, role="user", content=user_text)
        )
        session.commit()

        recent = session.execute(
            select(ChatMessage)
            .where(ChatMessage.session_id == _current_session_id)
            .order_by(ChatMessage.id.desc())
            .limit(12)
        ).scalars().all()
        recent.reverse()
        history = [{"role": m.role, "content": m.content} for m in recent]

    mode = detect_mode(user_text)
    brain = "fast_intent"
    reply = try_fast_intent(user_text) if mode == "chat" else None

    if reply is None:
        try:
            g_res = ask_gemini(history, mode=mode)
            brain = "gemini"
            if g_res.get("type") == "pending_confirmation":
                action_id = secrets.token_hex(6)
                _PENDING_ACTIONS[action_id] = {
                    "tool": g_res["tool"],
                    "args": g_res["args"],
                }
                _log_action(
                    g_res["tool"],
                    json.dumps(g_res["args"])[:512],
                    "Pending user confirmation",
                    False,
                )
                return {
                    "status": "pending_confirmation",
                    "brain": brain,
                    "action_id": action_id,
                    "tool": g_res["tool"],
                    "args": g_res["args"],
                    "reply": f"Permission required to run {g_res['tool']}. Confirm with yes or no.",
                }
            if "tool_log" in g_res:
                t_name, t_target, t_msg, t_ok = g_res["tool_log"]
                _log_action(t_name, t_target, t_msg, t_ok)
            reply = g_res["reply"]
        except Exception:
            try:
                reply = ask_ollama(history)
                brain = "ollama"
            except Exception as e:
                return {
                    "status": "error",
                    "brain": "none",
                    "error_type": type(e).__name__,
                    "reply": "Neither Gemini nor my local AI engine is responding right now.",
                }

    with Session(engine) as session:
        session.add(
            ChatMessage(session_id=_current_session_id, role="assistant", content=reply)
        )
        session.commit()

    return {"status": "ok", "brain": brain, "mode": mode, "reply": reply}
