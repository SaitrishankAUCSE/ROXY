import os
import re
import subprocess
from pathlib import Path

_USER_HOME = Path.home()
_APPROVED_SEARCH_DIRS = [
    _USER_HOME / "Documents",
    _USER_HOME / "Downloads",
    _USER_HOME / "Desktop",
    _USER_HOME / "Pictures",
    _USER_HOME / "Videos",
    _USER_HOME / "Music",
]
_NOTES_DIR = _USER_HOME / "Documents" / "ROXY Notes"

_KNOWN_APPS = {
    "notepad": "notepad.exe",
    "calculator": "calc.exe",
    "calc": "calc.exe",
    "paint": "mspaint.exe",
    "cmd": "cmd.exe",
    "terminal": "wt.exe",
    "powershell": "powershell.exe",
    "explorer": "explorer.exe",
    "files": "explorer.exe",
    "file explorer": "explorer.exe",
    "task manager": "taskmgr.exe",
    "settings": "ms-settings:",
    "chrome": "chrome.exe",
    "edge": "msedge.exe",
    "browser": "https://www.google.com",
    "whatsapp": "whatsapp:",
    "instagram": "https://www.instagram.com",
    "youtube": "https://www.youtube.com",
    "gmail": "https://mail.google.com",
    "spotify": "spotify:",
    "vscode": "code",
    "vs code": "code",
    "code": "code",
}


def open_app(name: str) -> str | None:
    key = name.strip().lower()
    if not key:
        return None
    if key in _KNOWN_APPS:
        target = _KNOWN_APPS[key]
        if target.startswith("ms-") or target.startswith("http") or target.endswith(":"):
            os.startfile(target)
        else:
            subprocess.Popen([target], shell=False)
        return f"Opening {name.strip()}."

    start_dirs = [
        Path(os.environ.get("ProgramData", r"C:\ProgramData")) / r"Microsoft\Windows\Start Menu\Programs",
        Path(os.environ.get("APPDATA", "")) / r"Microsoft\Windows\Start Menu\Programs",
    ]
    for base in start_dirs:
        if not base.exists():
            continue
        for lnk in base.rglob("*.lnk"):
            if key in lnk.stem.lower():
                os.startfile(str(lnk))
                return f"Opening {lnk.stem}."
    return None


def _safe_filename(name: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_\- ]+", "", name).strip().replace(" ", "_")
    return cleaned[:60] or "note"


def find_files(query: str, limit: int = 8) -> list[str]:
    q = query.strip().lower()
    if not q:
        return []
    matches: list[str] = []
    for base in _APPROVED_SEARCH_DIRS:
        if not base.exists():
            continue
        try:
            for path in base.rglob("*"):
                if path.is_file() and q in path.name.lower():
                    matches.append(str(path))
                    if len(matches) >= limit:
                        return matches
        except OSError:
            continue
    return matches


def create_note(title: str, content: str) -> Path:
    _NOTES_DIR.mkdir(parents=True, exist_ok=True)
    file_path = _NOTES_DIR / f"{_safe_filename(title)}.txt"
    file_path.write_text(content.strip() + "\n", encoding="utf-8")
    if not file_path.exists():
        raise RuntimeError("NoteVerificationFailed")
    return file_path


def read_note(title: str) -> str | None:
    file_path = _NOTES_DIR / f"{_safe_filename(title)}.txt"
    if not file_path.exists():
        return None
    return file_path.read_text(encoding="utf-8").strip()
