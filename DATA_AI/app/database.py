"""PostgreSQL engine and request-scoped SQLAlchemy sessions."""
from functools import lru_cache

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker, DeclarativeBase

from app.config import settings


class Base(DeclarativeBase):
    pass


@lru_cache(maxsize=1)
def get_engine():
    # Lazy initialization keeps API schema/docs importable before PostgreSQL is ready.
    # SQLAlchemy's bare postgresql:// defaults to psycopg2; this project installs psycopg 3.
    database_url = make_url(settings.database_url)
    connect_args = {}
    if database_url.get_backend_name() == "postgresql":
        if database_url.drivername == "postgresql":
            database_url = database_url.set(drivername="postgresql+psycopg")
        connect_args["connect_timeout"] = settings.db_connect_timeout_seconds

    return create_engine(
        database_url,
        pool_pre_ping=True,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
        pool_timeout=settings.db_pool_timeout_seconds,
        pool_recycle=settings.db_pool_recycle_seconds,
        pool_use_lifo=True,
        connect_args=connect_args,
        hide_parameters=True,
        future=True,
    )


def get_session_factory():
    return sessionmaker(
        bind=get_engine(),
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )


def get_db():
    """Yield one session per request and always release its connection."""
    db = get_session_factory()()
    try:
        yield db
    except Exception:
        # Do not return a connection with an open/failed transaction to the pool.
        db.rollback()
        raise
    finally:
        db.close()
