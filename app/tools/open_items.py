import difflib
import os
import subprocess
import urllib.parse
from pathlib import Path

ALLOWED_FOLDERS = [
    Path(r"C:\Users\saitr\OneDrive\Documents\roxy").resolve(),
    Path(r"C:\Users\saitr\Downloads").resolve(),
    Path(r"C:\Users\saitr\Desktop").resolve(),
]

_BLOCKED_APP_WORDS = ("uninstall", "install", "setup", "update")
_BUILTIN_APPS = {
    "notepad": "notepad.exe",
    "calculator": "calc.exe",
    "paint": "mspaint.exe",
}


def _find_chrome() -> Path | None:
    candidates = [
        Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
        Path(r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"),
    ]
    for p in candidates:
        if p.is_file():
            return p
    return None


def _is_allowed_folder(target: Path) -> bool:
    try:
        resolved = target.resolve()
    except Exception:
        return False
    for allowed in ALLOWED_FOLDERS:
        if resolved == allowed or allowed in resolved.parents:
            return True
    return False


def open_app(name: str) -> dict:
    raw = (name or "").strip()
    if not raw:
        return {"ok": False, "message": "App name cannot be empty."}
    if "\\" in raw or "/" in raw or ":" in raw:
        return {"ok": False, "message": "Refused: raw file paths are not allowed."}

    lowered = raw.lower()
    if any(w in lowered for w in _BLOCKED_APP_WORDS):
        return {"ok": False, "message": f"Refused: '{raw}' matches a blocked installer/updater term."}

    start_dirs = [
        Path(r"C:\ProgramData\Microsoft\Windows\Start Menu\Programs"),
        Path(os.environ.get("APPDATA", "")) / r"Microsoft\Windows\Start Menu\Programs",
    ]
    shortcuts: list[Path] = []
    for base in start_dirs:
        if base.exists():
            for lnk in base.rglob("*.lnk"):
                stem_l = lnk.stem.lower()
                if any(w in stem_l for w in _BLOCKED_APP_WORDS):
                    continue
                shortcuts.append(lnk)

    if not shortcuts:
        return {"ok": False, "message": "No Start menu shortcuts found."}

    exact = [s for s in shortcuts if s.stem.lower() == lowered]
    partial = [s for s in shortcuts if lowered in s.stem.lower()]
    chosen = exact[0] if exact else (partial[0] if partial else None)
    if chosen is None:
        names = [s.stem.lower() for s in shortcuts]
        close = difflib.get_close_matches(lowered, names, n=1, cutoff=0.6)
        if close:
            chosen = next(s for s in shortcuts if s.stem.lower() == close[0])

    if chosen is None:
        if lowered in _BUILTIN_APPS:
            try:
                proc = subprocess.Popen([_BUILTIN_APPS[lowered]], shell=False)
                if proc.poll() is None or proc.pid > 0:
                    return {"ok": True, "message": f"Opened {raw} (pid {proc.pid})."}
            except Exception as e:
                return {"ok": False, "message": f"Failed to open {raw}: {type(e).__name__}"}
        return {"ok": False, "message": f"No Start menu app matching '{raw}' was found."}

    try:
        os.startfile(str(chosen))
        return {"ok": True, "message": f"Opened {chosen.stem}."}
    except Exception as e:
        return {"ok": False, "message": f"Failed to open {chosen.stem}: {type(e).__name__}"}


def open_folder(path: str) -> dict:
    raw = (path or "").strip()
    if not raw:
        return {"ok": False, "message": "Folder path cannot be empty."}

    target = Path(raw)
    if not _is_allowed_folder(target):
        return {"ok": False, "message": f"Refused: '{raw}' is outside the allowed folders."}
    if not target.exists() or not target.is_dir():
        return {"ok": False, "message": f"Folder not found: '{raw}'."}

    try:
        proc = subprocess.Popen(["explorer.exe", str(target.resolve())], shell=False)
        if proc.poll() is None or proc.pid > 0:
            return {"ok": True, "message": f"Opened folder {target.resolve()} (pid {proc.pid})."}
        return {"ok": False, "message": "File Explorer did not start."}
    except Exception as e:
        return {"ok": False, "message": f"Failed to open folder: {type(e).__name__}"}


def open_url(url: str) -> dict:
    raw = (url or "").strip()
    if not raw.lower().startswith("https://"):
        return {"ok": False, "message": "Refused: only https:// URLs are allowed."}

    chrome = _find_chrome()
    if chrome:
        try:
            proc = subprocess.Popen([str(chrome), raw], shell=False)
            if proc.poll() is None or proc.pid > 0:
                return {"ok": True, "message": f"Opened in Chrome (pid {proc.pid})."}
            return {"ok": False, "message": "Chrome did not start."}
        except Exception as e:
            return {"ok": False, "message": f"Failed to launch Chrome: {type(e).__name__}"}

    try:
        os.startfile(raw)
        return {"ok": True, "message": "Chrome not found; opened in default browser."}
    except Exception as e:
        return {"ok": False, "message": f"Failed to open URL: {type(e).__name__}"}


def search_chrome(query: str) -> dict:
    q = (query or "").strip()
    if not q:
        return {"ok": False, "message": "Search query cannot be empty."}
    encoded = urllib.parse.quote_plus(q)
    return open_url(f"https://www.google.com/search?q={encoded}")


def send_whatsapp(number: str, text: str) -> dict:
    digits = "".join(ch for ch in (number or "") if ch.isdigit())
    msg = (text or "").strip()
    if not digits or not msg:
        return {"ok": False, "message": "Phone number and message text are required."}
    encoded = urllib.parse.quote(msg)
    return open_url(f"https://wa.me/{digits}?text={encoded}")
