from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.db import check_connection
from app.models import init_db
from app.routes.chat import router as chat_router
from app.routes.mobile import router as mobile_router
from app.routes.system import router as system_router
from app.routes.voice import router as voice_router

STATIC_DIR = Path(__file__).resolve().parent / "static"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        init_db()
    except Exception:
        pass
    yield


app = FastAPI(title="ROXY", lifespan=lifespan)
app.include_router(chat_router)
app.include_router(mobile_router)
app.include_router(system_router)
app.include_router(voice_router)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
def index():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/health")
def health():
    return {"status": "ok", "name": "ROXY"}


@app.get("/health/db")
def health_db():
    try:
        version = check_connection()
        return {"status": "ok", "mysql_version": version}
    except Exception as e:
        # Report only the error type, so no passwords or connection details are shown
        return {"status": "error", "error_type": type(e).__name__}
