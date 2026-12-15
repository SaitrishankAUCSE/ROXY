import json
import time
import urllib.error
import urllib.request

from app.config import GOOGLE_API_KEY

MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"]


def test_model(model: str) -> None:
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model}:generateContent?key={GOOGLE_API_KEY}"
    )
    payload = {
        "contents": [{"role": "user", "parts": [{"text": "What is 2 + 2?"}]}],
        "generationConfig": {"maxOutputTokens": 50},
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            ms = round((time.perf_counter() - t0) * 1000)
            print(f"{model}: HTTP {resp.status} ({ms} ms)")
    except urllib.error.HTTPError as e:
        ms = round((time.perf_counter() - t0) * 1000)
        err_status = "UNKNOWN"
        try:
            data = json.loads(e.read().decode("utf-8", errors="replace"))
            err_status = str(data.get("error", {}).get("status", "UNKNOWN"))
        except Exception:
            pass
        print(f"{model}: HTTP {e.code} status={err_status} ({ms} ms)")
    except Exception as e:
        ms = round((time.perf_counter() - t0) * 1000)
        print(f"{model}: {type(e).__name__} ({ms} ms)")


if __name__ == "__main__":
    for m in MODELS:
        test_model(m)
