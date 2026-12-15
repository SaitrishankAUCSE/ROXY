import re
from pathlib import Path

_USER_HOME = Path.home()
_APPROVED_SEARCH_DIRS = [
    _USER_HOME / "Documents",
    _USER_HOME / "Downloads",
    _USER_HOME / "Desktop",
]
_NOTES_DIR = _USER_HOME / "Documents" / "ROXY Notes"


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
