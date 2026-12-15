import json
import urllib.error
import urllib.request

OLLAMA_URL = "http://127.0.0.1:11434/api/chat"
OLLAMA_MODEL = "qwen2.5:3b"
_LOCAL_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

SYSTEM_PROMPT = (
    "You are ROXY, a calm, intelligent, and concise personal AI assistant running locally on Windows. "
    "Speak naturally like a real-life JARVIS: direct, helpful, and brief (1 to 3 sentences unless asked for detail). "
    "Never use markdown formatting, bullet lists, or emojis when replying, because your replies are spoken aloud."
)


def ask_ollama(history: list[dict[str, str]]) -> str:
    payload = {
        "model": OLLAMA_MODEL,
        "stream": False,
        "keep_alive": "5m",
        "options": {"num_predict": 90, "num_ctx": 2048},
        "messages": [{"role": "system", "content": SYSTEM_PROMPT}, *history],
    }
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        OLLAMA_URL,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        with _LOCAL_OPENER.open(req, timeout=60) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            content = body.get("message", {}).get("content", "").strip()
            return content or "I am here, though I did not catch a response from my local model."
    except urllib.error.URLError:
        raise RuntimeError("OllamaUnreachable")
