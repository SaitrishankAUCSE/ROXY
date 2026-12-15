import os
from pathlib import Path

from dotenv import dotenv_values

_local_app_data = os.environ.get("LOCALAPPDATA")
ENV_FILE = (
    Path(_local_app_data) / "ROXY" / "roxy.env"
    if _local_app_data
    else Path("/tmp/roxy.env")
)

_values = dotenv_values(ENV_FILE) if ENV_FILE.exists() else {}

DB_HOST = _values.get("ROXY_DB_HOST", "127.0.0.1")
DB_PORT = int(_values.get("ROXY_DB_PORT", "3306"))
DB_NAME = _values.get("ROXY_DB_NAME", "roxy_db")
DB_USER = _values.get("ROXY_DB_USER", "roxy_user")
DB_PASSWORD = _values.get("ROXY_DB_PASSWORD", "")
GOOGLE_API_KEY = _values.get("ROXY_GEMINI_API_KEY") or _values.get("ROXY_GOOGLE_API_KEY", "")
