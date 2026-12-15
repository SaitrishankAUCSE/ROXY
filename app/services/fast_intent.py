import os
import re
import subprocess
from datetime import datetime

from app.routes.system import (
    _get_battery_percent,
    _get_cpu_percent,
    _get_ram_percent,
)
from app.services.tools import create_note, find_files, open_app, read_note


def try_fast_intent(text: str) -> str | None:
    """Handle common local queries and approved actions in <50ms without waiting for LLM."""
    q = re.sub(r"[^\w\s']", "", text.lower()).strip()

    if any(p in q for p in ("what time", "whats the time", "what's the time", "current time", "tell me the time")) or q == "time":
        now = datetime.now()
        return f"It is {now.strftime('%I:%M %p').lstrip('0')}."

    if any(p in q for p in ("what date", "whats the date", "what's the date", "todays date", "today's date", "what day is it")) or q == "date":
        now = datetime.now()
        return f"Today is {now.strftime('%A, %B %d, %Y')}."

    if "battery" in q:
        pct, charging = _get_battery_percent()
        state = "and charging" if charging else "on battery"
        return f"Battery is at {pct} percent, {state}."

    if any(p in q for p in ("system status", "cpu usage", "ram usage", "memory usage")):
        cpu = _get_cpu_percent()
        ram = _get_ram_percent()
        return f"CPU is at {cpu} percent, and RAM is at {ram} percent."

    if "open browser" in q or "open chrome" in q:
        os.startfile("https://www.google.com")
        return "Opening your browser."

    if "open files" in q or "open explorer" in q:
        subprocess.Popen(["explorer.exe"])
        return "Opening File Explorer."

    if "open settings" in q or "system settings" in q:
        os.startfile("ms-settings:")
        return "Opening Windows Settings."

    if "show desktop" in q or "minimize all" in q:
        subprocess.Popen(
            [
                "powershell.exe",
                "-NoProfile",
                "-Command",
                "(New-Object -ComObject Shell.Application).MinimizeAll()",
            ]
        )
        return "Showing your desktop."

    m_find = re.match(r"^(?:find|search)\s+(?:file|files)\s+(?:named|called)?\s*(.+)$", q)
    if m_find:
        term = m_find.group(1).strip()
        hits = find_files(term, limit=5)
        if not hits:
            return f"I found no files matching {term} in your approved folders."
        names = ", ".join(os.path.basename(p) for p in hits)
        return f"Found {len(hits)} file{'s' if len(hits) != 1 else ''}: {names}."

    m_note = re.match(r"^(?:create|take|make|save)\s+(?:a\s+)?note\s+(.+)$", text.strip(), re.IGNORECASE)
    if m_note:
        body = m_note.group(1).strip()
        title = body.split()[0] if body else "note"
        path = create_note(title, body)
        return f"Saved your note to {path.name}."

    m_read = re.match(r"^read\s+(?:note|the\s+note)\s+(.+)$", q)
    if m_read:
        title = m_read.group(1).strip()
        content = read_note(title)
        if content is None:
            return f"I could not find a note named {title}."
        return f"Here is your note {title}: {content}"

    m_open = re.match(r"^(?:open|launch|start)\s+(.+)$", q)
    if m_open:
        app_name = m_open.group(1).strip()
        opened = open_app(app_name)
        if opened:
            return opened

    return None
