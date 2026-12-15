from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL

from app.config import DB_HOST, DB_NAME, DB_PASSWORD, DB_PORT, DB_USER

url = URL.create(
    "mysql+pymysql",
    username=DB_USER,
    password=DB_PASSWORD,
    host=DB_HOST,
    port=DB_PORT,
    database=DB_NAME,
    query={"charset": "utf8mb4"},
)

engine = create_engine(url, pool_pre_ping=True)


def check_connection() -> str:
    with engine.connect() as conn:
        return conn.execute(text("SELECT VERSION()")).scalar()
