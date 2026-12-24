"""Field encryption for customer profile names. Keys never live in PostgreSQL."""
from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from sqlalchemy.types import TypeDecorator, Text
from sqlalchemy.dialects.postgresql import JSONB
from app.config import settings

PREFIX = "enc:v1:"

def keyring():
    keys = [k.strip() for k in settings.customer_name_keys.split(",") if k.strip()]
    if not keys:
        raise RuntimeError("CUSTOMER_NAME_KEYS is required (Fernet keys; first is active)")
    try:
        return MultiFernet([Fernet(k.encode("ascii")) for k in keys])
    except (ValueError, UnicodeError) as exc:
        raise RuntimeError("Invalid CUSTOMER_NAME_KEYS") from exc

def encrypt_name(value: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Customer name must be a non-empty string")
    return PREFIX + keyring().encrypt(value.encode("utf-8")).decode("ascii")

def decrypt_name(value: str) -> str:
    if not value.startswith(PREFIX):
        raise RuntimeError("Legacy plaintext customer name; run the V28 backfill before service use")
    try:
        return keyring().decrypt(value[len(PREFIX):].encode("ascii")).decode("utf-8")
    except (InvalidToken, UnicodeError) as exc:
        raise RuntimeError("Customer name cannot be decrypted with configured keyring") from exc

class EncryptedName(TypeDecorator):
    impl = Text
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return encrypt_name(value) if value is not None else None

    def process_result_value(self, value, dialect):
        return decrypt_name(value) if value is not None else None

class ApplicantFormJSON(TypeDecorator):
    """Encrypt the top-level customer name on new form submissions.
    Historic immutable JSON snapshots must not be rewritten or rehashed.
    """
    impl = JSONB
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        data = dict(value)
        if data.get("full_name"):
            data["full_name"] = encrypt_name(data["full_name"])
        return data

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        data = dict(value)
        name = data.get("full_name")
        if isinstance(name, str) and name.startswith(PREFIX):
            data["full_name"] = decrypt_name(name)
        return data
