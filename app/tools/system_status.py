import shutil

import psutil


def system_status() -> dict:
    try:
        cpu_percent = psutil.cpu_percent(interval=0.1)
    except Exception:
        cpu_percent = None

    try:
        vm = psutil.virtual_memory()
        ram_used_gb = round(vm.used / (1024**3), 2)
        ram_total_gb = round(vm.total / (1024**3), 2)
        ram_percent = vm.percent
    except Exception:
        ram_used_gb = None
        ram_total_gb = None
        ram_percent = None

    try:
        du = shutil.disk_usage("C:\\")
        disk_free_gb = round(du.free / (1024**3), 2)
        disk_total_gb = round(du.total / (1024**3), 2)
        disk_percent = round((du.used / du.total) * 100, 1) if du.total else None
    except Exception:
        disk_free_gb = None
        disk_total_gb = None
        disk_percent = None

    try:
        bat = psutil.sensors_battery()
        if bat is None:
            battery_percent = None
            plugged_in = "no battery"
        else:
            battery_percent = round(bat.percent, 1)
            plugged_in = bool(bat.power_plugged)
    except Exception:
        battery_percent = None
        plugged_in = None

    return {
        "cpu_percent": cpu_percent,
        "ram_used_gb": ram_used_gb,
        "ram_total_gb": ram_total_gb,
        "ram_percent": ram_percent,
        "disk_free_gb": disk_free_gb,
        "disk_total_gb": disk_total_gb,
        "disk_percent": disk_percent,
        "battery_percent": battery_percent,
        "plugged_in": plugged_in,
    }
