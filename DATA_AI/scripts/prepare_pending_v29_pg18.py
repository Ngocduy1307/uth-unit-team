"""Only for pending V29 on PG18+: adapt prior catalog check to NOT NULL constraints.
Do not modify an applied migration. Preserve the chosen local V29 file after applying.
"""
from pathlib import Path
from sqlalchemy import text
from app.database import get_engine

def prepare(conn):
    version=int(conn.execute(text("SHOW server_version_num")).scalar_one())
    if version < 180000:
        return "PostgreSQL <18: original V29 retained"
    applied=conn.execute(text("SELECT EXISTS(SELECT 1 FROM data_ai.flyway_schema_history WHERE version='29' AND success)")).scalar_one()
    p=Path("db/migration/V29__lean_maker_case_history_audit_consent.sql")
    if applied:
        return "V29 already applied: local V29 retained unchanged; Flyway validate will check its checksum"
    old="ELSIF k.contype NOT IN ('p','u') THEN"
    new="ELSIF k.contype NOT IN ('p','u','n') THEN"
    sql=p.read_text(encoding="utf-8")
    if new in sql:
        return "Pending V29 already PG18+ compatible"
    if sql.count(old)!=1:
        raise RuntimeError("Unknown V29 source; refusing automated modification")
    p.write_text(sql.replace(old,new),encoding="utf-8")
    return "Pending V29 adapted for PG18+; keep this exact file after migrate"

def main():
    import argparse
    from sqlalchemy.engine import make_url
    from app.config import settings
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--confirm-test-db",required=True)
    args=p.parse_args()
    url=make_url(settings.database_url)
    if (url.host not in {"127.0.0.1","localhost","::1"} or url.database!=args.confirm_test_db
            or not str(url.database).endswith("_v30_test")):
        p.error("Use this on a named local V30 test clone only")
    with get_engine().connect() as conn:
        assert conn.execute(text("SELECT current_database()")).scalar_one()==url.database
        print(prepare(conn))
if __name__=="__main__": main()
