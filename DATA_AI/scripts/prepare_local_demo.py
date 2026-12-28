"""Windows-friendly, explicit local V27/V28/V29 -> V30 preflight, backup and optional Flyway.
Credentials are taken from the existing .env, never printed or placed in argv.
"""
import argparse, os, shutil, subprocess
from datetime import datetime
from pathlib import Path
from sqlalchemy import text
from sqlalchemy.engine import make_url
from app.config import settings
from app.database import get_engine
from dotenv import set_key
from cryptography.fernet import Fernet
from app.pii import keyring

def locate_pg_dump(explicit):
    if explicit:
        return explicit
    p=shutil.which("pg_dump")
    if p: return p
    program_files=Path(os.environ.get("ProgramFiles",r"C:\Program Files"))
    for candidate in sorted((program_files/"PostgreSQL").glob("*/bin/pg_dump.exe"),reverse=True):
        if candidate.is_file(): return str(candidate)
    raise RuntimeError("pg_dump not found; pass --pg-dump with its full path")

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--show-db",action="store_true")
    parser.add_argument("--confirm-local-db")
    parser.add_argument("--pg-dump")
    parser.add_argument("--flyway",help="Full path to existing Flyway executable; if omitted, migrate separately")
    parser.add_argument("--backup-dir",type=Path,default=Path("../DATA_AI_local_backups"))
    args=parser.parse_args()
    url=make_url(settings.database_url)
    if url.host not in {"127.0.0.1","localhost","::1"} or settings.app_env.lower() not in {"development","test","testing"}:
        parser.error("Refusing non-loopback or non-development database")
    with get_engine().connect() as conn:
        name, version=conn.execute(text("SELECT current_database(), current_setting('server_version')")).one()
        latest=conn.execute(text("SELECT version FROM data_ai.flyway_schema_history WHERE success AND version IS NOT NULL ORDER BY installed_rank DESC LIMIT 1")).scalar()
        existing_ciphertexts = conn.execute(text("SELECT count(*) FROM data_ai.customer_profiles WHERE full_name LIKE 'enc:v1:%'")).scalar_one() if latest in {"28","29","30"} else 0
    print(f"Local PostgreSQL: {url.host}:{url.port or 5432}/{name}; PostgreSQL {version}; Flyway V{latest}")
    if args.show_db: return
    if args.confirm_local_db!=name or name!=url.database or latest not in {"27","28","29","30"}:
        parser.error("Confirm exact local database and migration version V27/V28/V29/V30")
    if latest in {"28","29","30"} and existing_ciphertexts and not settings.customer_name_keys:
        parser.error("Existing encrypted customer records require the ORIGINAL key; never generate a replacement")
    if not Path(".env").is_file():
        parser.error("Existing .env is required. Run from DATA_AI; do not overwrite configuration.")
    dump=locate_pg_dump(args.pg_dump)
    backup=(args.backup_dir/datetime.now().strftime("%Y%m%d-%H%M%S-%f")).resolve()
    backup.mkdir(parents=True,exist_ok=False,mode=0o700)
    # Keep backup outside repository; contains private data and original configuration.
    env=os.environ.copy()
    env["PGPASSWORD"]=url.password or ""
    subprocess.run([dump,"-h",url.host,"-p",str(url.port or 5432),"-U",url.username or "",
                    "-d",name,"--format=custom","--file",str(backup/"database.dump")],env=env,check=True)
    if (backup/"database.dump").stat().st_size==0: raise RuntimeError("Empty database backup")
    restore = Path(dump).with_name("pg_restore.exe" if os.name=="nt" else "pg_restore")
    if restore.is_file() or shutil.which(str(restore)):
        subprocess.run([str(restore),"--list",str(backup/"database.dump")],stdout=subprocess.DEVNULL,check=True)
    shutil.copy2(".env",backup/"env.private")
    if settings.storage_dir.is_dir(): shutil.copytree(settings.storage_dir,backup/"storage")
    print(f"Backup created: {backup}")
    # Preserve existing key; never rotate or replace it.
    if not settings.customer_name_keys:
        key=Fernet.generate_key().decode("ascii")
        set_key(".env","CUSTOMER_NAME_KEYS",key,quote_mode="never")
        settings.customer_name_keys=key
    else:
        keyring()
        # Persist an existing process-supplied key in the private .env so it survives restart.
        if os.environ.get("CUSTOMER_NAME_KEYS"):
            set_key(".env","CUSTOMER_NAME_KEYS",settings.customer_name_keys,quote_mode="never")
    set_key(".env","REQUIRED_FLYWAY_VERSION","30",quote_mode="never")
    shutil.copy2(".env",backup/"env-after-key.private")
    if args.flyway:
        host=f"[{url.host}]" if ":" in url.host else url.host
        fenv=os.environ.copy()
        fenv.update(FLYWAY_URL=f"jdbc:postgresql://{host}:{url.port or 5432}/{name}",
                    FLYWAY_USER=url.username or "",FLYWAY_PASSWORD=url.password or "",
                    FLYWAY_SCHEMAS="data_ai",FLYWAY_DEFAULT_SCHEMA="data_ai",FLYWAY_LOCATIONS="filesystem:"+str(Path("db/migration").resolve()),
                    FLYWAY_CLEAN_DISABLED="true",FLYWAY_TARGET="30",FLYWAY_VALIDATE_ON_MIGRATE="true")
        if latest == "27":
            fenv["FLYWAY_TARGET"]="28"
            subprocess.run([args.flyway,"migrate"],env=fenv,check=True)
        if latest != "30":
            from scripts.encrypt_customer_names import main as encrypt_current_names
            encrypt_current_names()
        if name.endswith("_v30_test"):
            from scripts.prepare_pending_v29_pg18 import prepare
            with get_engine().connect() as conn:
                print(prepare(conn))
        fenv["FLYWAY_TARGET"]="30"
        for cmd in ("info","migrate","validate"):
            subprocess.run([args.flyway,cmd],env=fenv,check=True)
        print("V30 applied. Verify schema and seed only if needed.")
    else:
        print("Backup and key ready. If V27, migrate to V28 first; encrypt_customer_names; then migrate to V30 and verify.")
if __name__=="__main__": main()
