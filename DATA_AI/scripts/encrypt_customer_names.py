"""Run once AFTER V28, BEFORE starting updated API. No keys or names printed."""
from sqlalchemy import text
from hashlib import md5
from app.database import get_engine
from app.pii import encrypt_name, decrypt_name, keyring, PREFIX

def main():
    keyring()
    counts = {}
    with get_engine().begin() as conn:
        for table, column, constraint in (
            ("customer_profiles", "full_name", "ck_customer_name_ciphertext_v28"),
            ("customer_salary_accounts", "account_holder_name", "ck_salary_holder_ciphertext_v28"),
        ):
            rows = conn.execute(text(f"SELECT id,{column} FROM data_ai.{table} WHERE {column} IS NOT NULL FOR UPDATE")).all()
            n = 0
            for row in rows:
                if row[1].startswith(PREFIX):
                    decrypt_name(row[1])
                    continue
                conn.execute(text(f"UPDATE data_ai.{table} SET {column}=:name WHERE id=:id"), {"name": encrypt_name(row[1]), "id": row[0]})
                n += 1
            physical = conn.execute(text("SELECT to_regclass('data_ai.customer_declarations')")).scalar()
            target = "customer_declarations" if table == "customer_salary_accounts" and physical else table
            if table == "customer_profiles" and conn.execute(text("SELECT to_regclass('data_ai.customer_records')")).scalar():
                target = "customer_records"
                constraint = "v30_ck_" + md5((table + constraint).encode()).hexdigest()[:24]
            conn.execute(text(f"ALTER TABLE data_ai.{target} VALIDATE CONSTRAINT {constraint}"))
            counts[table] = n
    print("Encrypted legacy name rows:", counts)

if __name__ == "__main__":
    main()
