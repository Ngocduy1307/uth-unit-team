"""Guard for local, disposable PostgreSQL acceptance commands."""
from pathlib import Path
from sqlalchemy import text
from sqlalchemy.engine import make_url
from app.config import settings

def check_test_db_name(confirmed):
    u=make_url(settings.database_url)
    if (settings.app_env.lower() not in {"development","test","testing"}
        or u.drivername not in {"postgresql","postgresql+psycopg"}
        or u.host not in {"localhost","127.0.0.1","::1"}
        or not confirmed or u.database != confirmed or not confirmed.endswith("_v30_test")):
        raise ValueError("Requires exact disposable loopback PostgreSQL DB ending _v30_test and non-production APP_ENV")
    return confirmed

def verify_connection(conn,confirmed):
    if conn.execute(text("SELECT current_database()")).scalar_one()!=confirmed:
        raise ValueError("Connected database differs from exact confirmation")
    latest=conn.execute(text("SELECT version,success FROM data_ai.flyway_schema_history ORDER BY installed_rank DESC LIMIT 1")).first()
    if latest is None or str(latest.version)!="30" or latest.success is not True:
        raise ValueError("Flyway V30 required")

def check_storage(confirmed):
    storage,export=settings.storage_dir.resolve(),settings.export_dir.resolve()
    # Explicit, distinct test paths must identify the disposable database by directory name.
    if (confirmed not in storage.parts or confirmed not in export.parts or storage==export
        or storage in export.parents or export in storage.parents):
        raise ValueError("STORAGE_DIR and EXPORT_DIR need distinct paths within a directory named for the exact test DB")
    return storage
