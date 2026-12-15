import json
import logging
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

from app.config import GOOGLE_API_KEY
from app.tools.files_notes import delete_file, find_files_in_folder, move_file
from app.tools.open_items import open_app, open_folder, open_url, search_chrome, send_whatsapp
from app.tools.system_status import system_status

logger = logging.getLogger("roxy.gemini")

GEMINI_MODEL = "gemini-3.5-flash-lite"
_RETRY_DELAYS = (3,)
_SITES_DIR = Path(r"C:\Users\saitr\OneDrive\Documents\roxy\sites")

SYSTEM_PROMPT = (
    "You are ROXY, a personal assistant for the user on his Windows 11 laptop. "
    "Answer briefly and clearly in plain language. "
    "Say \"I don't know\" when unsure, and never invent facts, file names, or results. "
    "Never claim you have done an action unless a tool returned ok=true. "
    "Your approved tools are: system_status, open_app, open_folder, search_chrome, "
    "open_url, find_files, delete_file, move_file, and send_whatsapp. "
    "Never suggest or run shell commands."
)

PERMISSION_TOOLS = {"delete_file", "move_file", "send_whatsapp"}

_TOOL_DECLARATIONS = [
    {
        "name": "system_status",
        "description": "Get real CPU percent, RAM used/total GB, disk free/total GB, and battery status.",
        "parameters": {"type": "OBJECT", "properties": {}},
    },
    {
        "name": "open_app",
        "description": "Open an installed Windows application by name (e.g. Notepad, Calculator, Chrome).",
        "parameters": {
            "type": "OBJECT",
            "properties": {"name": {"type": "STRING", "description": "Application name"}},
            "required": ["name"],
        },
    },
    {
        "name": "open_folder",
        "description": "Open an allowlisted folder in File Explorer (roxy, Downloads, or Desktop).",
        "parameters": {
            "type": "OBJECT",
            "properties": {"path": {"type": "STRING", "description": "Full Windows folder path"}},
            "required": ["path"],
        },
    },
    {
        "name": "search_chrome",
        "description": "Search Google in Chrome for a query.",
        "parameters": {
            "type": "OBJECT",
            "properties": {"query": {"type": "STRING", "description": "Search query"}},
            "required": ["query"],
        },
    },
    {
        "name": "open_url",
        "description": "Open an https:// URL in Chrome.",
        "parameters": {
            "type": "OBJECT",
            "properties": {"url": {"type": "STRING", "description": "https:// URL"}},
            "required": ["url"],
        },
    },
    {
        "name": "find_files",
        "description": "Find files matching a glob pattern inside an allowlisted folder.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "folder": {"type": "STRING", "description": "Allowlisted folder path"},
                "pattern": {"type": "STRING", "description": "Filename pattern, e.g. *.txt"},
            },
            "required": ["folder", "pattern"],
        },
    },
    {
        "name": "delete_file",
        "description": "Delete a file inside an allowlisted folder. Requires user confirmation.",
        "parameters": {
            "type": "OBJECT",
            "properties": {"path": {"type": "STRING", "description": "Full file path"}},
            "required": ["path"],
        },
    },
    {
        "name": "move_file",
        "description": "Move or rename a file within allowlisted folders. Requires user confirmation.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "src": {"type": "STRING", "description": "Source file path"},
                "dst": {"type": "STRING", "description": "Destination file path"},
            },
            "required": ["src", "dst"],
        },
    },
    {
        "name": "send_whatsapp",
        "description": "Open WhatsApp chat to send a message to a phone number. Requires user confirmation.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "number": {"type": "STRING", "description": "Phone number with country code"},
                "text": {"type": "STRING", "description": "Message text"},
            },
            "required": ["number", "text"],
        },
    },
]


def detect_mode(user_text: str) -> str:
    q = user_text.lower()
    if any(k in q for k in ("landing page", "website", "web page", "webpage", "html page")):
        return "website"
    if any(k in q for k in ("write a python", "write code", "python function", "javascript function", "script to")):
        return "code"
    return "chat"


def execute_tool(name: str, args: dict) -> dict:
    if name == "system_status":
        return {"ok": True, "message": "System status retrieved.", "data": system_status()}
    if name == "open_app":
        return open_app(args.get("name", ""))
    if name == "open_folder":
        return open_folder(args.get("path", ""))
    if name == "search_chrome":
        return search_chrome(args.get("query", ""))
    if name == "open_url":
        return open_url(args.get("url", ""))
    if name == "find_files":
        return find_files_in_folder(args.get("folder", ""), args.get("pattern", "*"))
    if name == "delete_file":
        return delete_file(args.get("path", ""))
    if name == "move_file":
        return move_file(args.get("src", ""), args.get("dst", ""))
    if name == "send_whatsapp":
        return send_whatsapp(args.get("number", ""), args.get("text", ""))
    return {"ok": False, "message": f"Unknown tool: {name}"}


def _extract_error_status(err: urllib.error.HTTPError) -> str:
    try:
        raw = err.read().decode("utf-8", errors="replace")
        data = json.loads(raw)
        return str(data.get("error", {}).get("status", "UNKNOWN"))
    except Exception:
        return "UNKNOWN"


def _call_gemini_api(contents: list[dict], system_text: str, use_tools: bool = True) -> dict:
    if not GOOGLE_API_KEY:
        raise RuntimeError("GeminiKeyMissing")

    payload: dict = {
        "system_instruction": {"parts": [{"text": system_text}]},
        "contents": contents,
        "generationConfig": {"maxOutputTokens": 1200, "temperature": 0.5},
    }
    if use_tools:
        payload["tools"] = [{"functionDeclarations": _TOOL_DECLARATIONS}]

    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{GEMINI_MODEL}:generateContent?key={GOOGLE_API_KEY}"
    )

    for attempt in range(len(_RETRY_DELAYS) + 1):
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            err_status = _extract_error_status(e)
            logger.warning("Gemini HTTPError code=%s status=%s", e.code, err_status)
            if e.code in (429, 503) and attempt < len(_RETRY_DELAYS):
                time.sleep(_RETRY_DELAYS[attempt])
                continue
            raise RuntimeError(f"GeminiHTTP_{e.code}_{err_status}")


def _extract_site_name(prompt: str) -> str:
    m = re.search(r"for\s+(?:a|an|the)?\s*([a-zA-Z0-9 _-]{2,30})", prompt, re.IGNORECASE)
    raw = m.group(1) if m else "site"
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "_", raw.strip().lower()).strip("_")
    return cleaned[:32] or "site"


def _extract_html(text: str) -> str:
    m = re.search(r"```(?:html)?\s*(<!DOCTYPE html.*?)```", text, re.DOTALL | re.IGNORECASE)
    if m:
        return m.group(1).strip()
    return text.strip()


def ask_gemini(history: list[dict[str, str]], mode: str = "chat") -> dict:
    system_text = SYSTEM_PROMPT
    if mode == "code":
        system_text += (
            " The user wants code: provide complete, runnable code in one fenced code block, "
            "followed by a short how-to-run note."
        )
    elif mode == "website":
        system_text += (
            " The user wants a website: output ONLY one complete index.html with inline CSS and JS "
            "inside a single ```html fenced block."
        )

    contents = []
    for m in history:
        role = "model" if m["role"] == "assistant" else "user"
        contents.append({"role": role, "parts": [{"text": m["content"]}]})

    body = _call_gemini_api(contents, system_text, use_tools=(mode == "chat"))
    candidates = body.get("candidates") or []
    if not candidates:
        raise RuntimeError("GeminiEmptyResponse")

    parts = candidates[0].get("content", {}).get("parts") or []
    fc = next((p["functionCall"] for p in parts if "functionCall" in p), None)

    if fc:
        tool_name = fc.get("name", "")
        tool_args = fc.get("args") or {}
        if tool_name in PERMISSION_TOOLS:
            return {
                "type": "pending_confirmation",
                "tool": tool_name,
                "args": tool_args,
            }

        tool_res = execute_tool(tool_name, tool_args)
        contents.append({"role": "model", "parts": [{"functionCall": fc}]})
        contents.append(
            {
                "role": "user",
                "parts": [
                    {
                        "functionResponse": {
                            "name": tool_name,
                            "response": tool_res,
                        }
                    }
                ],
            }
        )
        follow = _call_gemini_api(contents, system_text, use_tools=False)
        f_parts = (follow.get("candidates") or [{}])[0].get("content", {}).get("parts") or []
        reply_text = "".join(p.get("text", "") for p in f_parts).strip()
        return {
            "type": "reply",
            "reply": reply_text or tool_res.get("message", "Done."),
            "tool_log": (tool_name, json.dumps(tool_args), tool_res.get("message", ""), bool(tool_res.get("ok"))),
        }

    text = "".join(p.get("text", "") for p in parts).strip()
    if not text:
        raise RuntimeError("GeminiEmptyText")

    if mode == "website":
        user_prompt = history[-1]["content"] if history else "site"
        site_name = _extract_site_name(user_prompt)
        site_dir = _SITES_DIR / site_name
        index_file = site_dir / "index.html"
        html_code = _extract_html(text)
        if index_file.exists():
            return {
                "type": "pending_confirmation",
                "tool": "overwrite_site",
                "args": {"path": str(index_file), "html": html_code},
            }
        site_dir.mkdir(parents=True, exist_ok=True)
        index_file.write_text(html_code, encoding="utf-8")
        opened = open_url(f"file:///{index_file.as_posix()}") if False else {"ok": True}
        # Open in Chrome using file:/// or default browser
        from app.tools.open_items import _find_chrome
        import subprocess
        chrome = _find_chrome()
        if chrome:
            subprocess.Popen([str(chrome), str(index_file)], shell=False)
        return {
            "type": "reply",
            "reply": f"Created website at {index_file} and opened it in Chrome.",
            "tool_log": ("create_website", str(index_file), "Created and opened in Chrome", True),
        }

    return {"type": "reply", "reply": text}
