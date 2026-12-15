import ctypes
import os
import shutil
import subprocess
import time
import urllib.request

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import engine
from app.models import ActivityLog

router = APIRouter(prefix="/api", tags=["system"])

_prev_cpu = None


class _FILETIME(ctypes.Structure):
    _fields_ = [("dwLowDateTime", ctypes.c_uint32), ("dwHighDateTime", ctypes.c_uint32)]


class _MEMORYSTATUSEX(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_uint32),
        ("dwMemoryLoad", ctypes.c_uint32),
        ("ullTotalPhys", ctypes.c_uint64),
        ("ullAvailPhys", ctypes.c_uint64),
        ("ullTotalPageFile", ctypes.c_uint64),
        ("ullAvailPageFile", ctypes.c_uint64),
        ("ullTotalVirtual", ctypes.c_uint64),
        ("ullAvailVirtual", ctypes.c_uint64),
        ("ullAvailExtendedVirtual", ctypes.c_uint64),
    ]


class _SYSTEM_POWER_STATUS(ctypes.Structure):
    _fields_ = [
        ("ACLineStatus", ctypes.c_byte),
        ("BatteryFlag", ctypes.c_byte),
        ("BatteryLifePercent", ctypes.c_byte),
        ("SystemStatusFlag", ctypes.c_byte),
        ("BatteryLifeTime", ctypes.c_uint32),
        ("BatteryFullLifeTime", ctypes.c_uint32),
    ]


def _ft_to_int(ft: _FILETIME) -> int:
    return (ft.dwHighDateTime << 32) | ft.dwLowDateTime


def _get_cpu_percent() -> int:
    global _prev_cpu
    idle, kernel, user = _FILETIME(), _FILETIME(), _FILETIME()
    if not ctypes.windll.kernel32.GetSystemTimes(
        ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)
    ):
        return 0

    cur = (_ft_to_int(idle), _ft_to_int(kernel), _ft_to_int(user))
    if _prev_cpu is None:
        _prev_cpu = cur
        time.sleep(0.05)
        ctypes.windll.kernel32.GetSystemTimes(
            ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)
        )
        cur = (_ft_to_int(idle), _ft_to_int(kernel), _ft_to_int(user))

    d_idle = cur[0] - _prev_cpu[0]
    d_total = (cur[1] - _prev_cpu[1]) + (cur[2] - _prev_cpu[2])
    _prev_cpu = cur
    if d_total <= 0:
        return 0
    return max(0, min(100, round((1.0 - d_idle / d_total) * 100)))


def _get_ram_percent() -> int:
    mem = _MEMORYSTATUSEX()
    mem.dwLength = ctypes.sizeof(_MEMORYSTATUSEX)
    if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(mem)):
        return int(mem.dwMemoryLoad)
    return 0


def _get_disk_percent() -> int:
    usage = shutil.disk_usage("C:\\")
    if usage.total <= 0:
        return 0
    return round((usage.used / usage.total) * 100)


def _get_battery_percent() -> tuple[int, bool]:
    ps = _SYSTEM_POWER_STATUS()
    if ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(ps)):
        pct = int(ps.BatteryLifePercent)
        charging = ps.ACLineStatus == 1
        return (pct if 0 <= pct <= 100 else 100), charging
    return 100, True


_LOCAL_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _check_ollama() -> bool:
    try:
        with _LOCAL_OPENER.open("http://127.0.0.1:11434/api/tags", timeout=1.5) as resp:
            return resp.status == 200
    except Exception:
        return False


@router.get("/system")
def system_status():
    battery_pct, charging = _get_battery_percent()
    return {
        "cpu_percent": _get_cpu_percent(),
        "ram_percent": _get_ram_percent(),
        "disk_percent": _get_disk_percent(),
        "battery_percent": battery_pct,
        "charging": charging,
        "ollama_ready": _check_ollama(),
        "model": "qwen2.5:3b",
        "memory": "MySQL",
    }


class ActionRequest(BaseModel):
    action: str
    confirm: bool = False


def _log_activity(action: str, detail: str, status: str = "ok") -> None:
    try:
        with Session(engine) as session:
            session.add(ActivityLog(action=action, detail=detail, status=status))
            session.commit()
    except Exception:
        pass


@router.get("/activity")
def get_activity():
    with Session(engine) as session:
        rows = session.execute(
            select(ActivityLog).order_by(ActivityLog.id.desc()).limit(8)
        ).scalars().all()
        return {
            "items": [
                {
                    "action": r.action,
                    "detail": r.detail,
                    "status": r.status,
                }
                for r in rows
            ]
        }


@router.post("/action")
def run_action(req: ActionRequest):
    act = req.action.strip().lower()

    if act == "open_browser":
        os.startfile("https://www.google.com")
        _log_activity(act, "Opened browser")
        return {"status": "ok", "message": "Opened browser."}

    if act == "open_files":
        proc = subprocess.Popen(["explorer.exe"])
        _log_activity(act, f"Opened File Explorer (pid {proc.pid})")
        return {"status": "ok", "message": "Opened File Explorer."}

    if act == "system_settings":
        os.startfile("ms-settings:")
        _log_activity(act, "Opened Windows Settings")
        return {"status": "ok", "message": "Opened Windows Settings."}

    if act == "check_updates":
        os.startfile("ms-settings:windowsupdate")
        _log_activity(act, "Opened Windows Update")
        return {"status": "ok", "message": "Opened Windows Update."}

    if act == "show_desktop":
        subprocess.run(
            [
                "powershell.exe",
                "-NoProfile",
                "-Command",
                "(New-Object -ComObject Shell.Application).MinimizeAll()",
            ],
            check=False,
            timeout=5,
        )
        _log_activity(act, "Minimized windows to show desktop")
        return {"status": "ok", "message": "Minimized windows to show desktop."}

    if act == "shutdown_pc":
        if not req.confirm:
            _log_activity(act, "Shutdown requested (awaiting confirmation)", "pending")
            return {
                "status": "confirm_required",
                "message": "Shutdown requires confirmation.",
            }
        subprocess.Popen(["shutdown", "/s", "/t", "5"])
        _log_activity(act, "Scheduled PC shutdown in 5 seconds")
        return {"status": "ok", "message": "PC will shut down in 5 seconds."}

    return {"status": "error", "message": "Unknown action."}
