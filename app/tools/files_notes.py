import re
from pathlib import Path

from app.tools.open_items import ALLOWED_FOLDERS, _is_allowed_folder

_NOTES_DIR = ALLOWED_FOLDERS[0] / "notes"
_READABLE_EXTS = {".txt", ".md", ".json", ".csv", ".log"}


def _safe_name(name: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_\- ]+", "", name).strip().replace(" ", "_")
    return cleaned[:60] or "note"


def find_files(query: str, limit: int = 10) -> dict:
    q = (query or "").strip().lower()
    if not q:
        return {"ok": False, "message": "Search query cannot be empty.", "files": []}

    matches: list[str] = []
    for base in ALLOWED_FOLDERS:
        if not base.exists():
            continue
        try:
            for p in base.rglob("*"):
                if p.is_file() and q in p.name.lower():
                    matches.append(str(p))
                    if len(matches) >= limit:
                        return {
                            "ok": True,
                            "message": f"Found {len(matches)} file(s).",
                            "files": matches,
                        }
        except OSError:
            continue

    return {
        "ok": True,
        "message": f"Found {len(matches)} file(s)." if matches else f"No files matching '{query}' found.",
        "files": matches,
    }


def create_note(title: str, content: str) -> dict:
    t = (title or "").strip()
    c = (content or "").strip()
    if not t or not c:
        return {"ok": False, "message": "Note title and content are required."}

    _NOTES_DIR.mkdir(parents=True, exist_ok=True)
    target = _NOTES_DIR / f"{_safe_name(t)}.txt"
    target.write_text(c + "\n", encoding="utf-8")
    if not target.exists():
        return {"ok": False, "message": "Failed to verify note creation."}
    return {"ok": True, "message": f"Created note {target.name}.", "path": str(target)}


def read_document(path: str) -> dict:
    raw = (path or "").strip()
    if not raw:
        return {"ok": False, "message": "File path cannot be empty."}

    target = Path(raw)
    if not _is_allowed_folder(target):
        return {"ok": False, "message": f"Refused: '{raw}' is outside the allowed folders."}
    if not target.is_file():
        return {"ok": False, "message": f"File not found: '{raw}'."}
    if target.suffix.lower() not in _READABLE_EXTS:
        return {"ok": False, "message": f"Refused: unsupported file type '{target.suffix}'."}

    text = target.read_text(encoding="utf-8", errors="replace")[:4000]
    return {"ok": True, "message": f"Read {target.name}.", "content": text}
