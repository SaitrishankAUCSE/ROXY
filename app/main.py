from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy import text

from app.db import check_connection, engine
from app.models import init_db
from app.routes.chat import router as chat_router
from app.routes.mobile import router as mobile_router
from app.routes.voice import router as voice_router
from app.tools.files_notes import create_note, find_files, read_document
from app.tools.open_items import open_app, open_folder, search_chrome
from app.tools.system_status import system_status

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
app.include_router(voice_router)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


def _write_action_log(action: str, target: str, result: str, ok: bool) -> None:
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO action_log (action, target, result, ok) "
                    "VALUES (:action, :target, :result, :ok)"
                ),
                {"action": action, "target": target[:512], "result": result[:512], "ok": ok},
            )
    except Exception:
        pass


class AppRequest(BaseModel):
    name: str


class FolderRequest(BaseModel):
    path: str


class SearchRequest(BaseModel):
    query: str


@app.get("/api/system")
def api_system():
    data = system_status()
    _write_action_log("system_status", "system", "ok", True)
    return data


@app.post("/api/open/app")
def api_open_app(req: AppRequest):
    res = open_app(req.name)
    _write_action_log("open_app", req.name, res["message"], res["ok"])
    return res


@app.post("/api/open/folder")
def api_open_folder(req: FolderRequest):
    res = open_folder(req.path)
    _write_action_log("open_folder", req.path, res["message"], res["ok"])
    return res


@app.post("/api/open/search")
def api_open_search(req: SearchRequest):
    res = search_chrome(req.query)
    _write_action_log("search_chrome", req.query, res["message"], res["ok"])
    return res


class FindFilesRequest(BaseModel):
    query: str


class CreateNoteRequest(BaseModel):
    title: str
    content: str


class ReadDocRequest(BaseModel):
    path: str


@app.post("/api/files/find")
def api_find_files(req: FindFilesRequest):
    res = find_files(req.query)
    _write_action_log("find_files", req.query, res["message"], res["ok"])
    return res


@app.post("/api/notes/create")
def api_create_note(req: CreateNoteRequest):
    res = create_note(req.title, req.content)
    _write_action_log("create_note", req.title, res["message"], res["ok"])
    return res


@app.post("/api/files/read")
def api_read_doc(req: ReadDocRequest):
    res = read_document(req.path)
    _write_action_log("read_document", req.path, res["message"], res["ok"])
    return res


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
