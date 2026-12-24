from types import SimpleNamespace

import pytest
from app import database


def _settings(database_url):
    return SimpleNamespace(
        database_url=database_url,
        db_pool_size=3,
        db_max_overflow=2,
        db_pool_timeout_seconds=7,
        db_pool_recycle_seconds=900,
        db_connect_timeout_seconds=4,
    )


def test_postgresql_url_uses_psycopg3_and_bounded_pool(monkeypatch):
    monkeypatch.setattr(
        database,
        "settings",
        _settings("postgresql://user:pass@localhost:5432/sample_db"),
    )
    captured = {}

    def fake_create_engine(url, **kwargs):
        captured["url"] = url
        captured["kwargs"] = kwargs
        return object()

    monkeypatch.setattr(database, "create_engine", fake_create_engine)
    database.get_engine.cache_clear()
    try:
        database.get_engine()
        assert captured["url"].drivername == "postgresql+psycopg"
        assert captured["kwargs"]["pool_size"] == 3
        assert captured["kwargs"]["max_overflow"] == 2
        assert captured["kwargs"]["connect_args"] == {"connect_timeout": 4}
        assert captured["kwargs"]["pool_pre_ping"] is True
    finally:
        database.get_engine.cache_clear()


def test_sqlite_url_does_not_receive_postgresql_connect_timeout(monkeypatch, tmp_path):
    db_path = tmp_path / "test.db"
    monkeypatch.setattr(database, "settings", _settings(f"sqlite:///{db_path}"))
    database.get_engine.cache_clear()
    try:
        engine = database.get_engine()
        with engine.connect() as connection:
            assert connection.exec_driver_sql("SELECT 1").scalar_one() == 1
    finally:
        database.get_engine.cache_clear()


def test_get_db_rolls_back_on_error_and_always_closes(monkeypatch):
    calls = []

    class FakeSession:
        def rollback(self):
            calls.append("rollback")

        def close(self):
            calls.append("close")

    class FakeFactory:
        def __call__(self):
            return FakeSession()

    monkeypatch.setattr(database, "get_session_factory", lambda: FakeFactory())
    generator = database.get_db()
    next(generator)
    with pytest.raises(RuntimeError):
        generator.throw(RuntimeError("request failed"))
    assert calls == ["rollback", "close"]


def test_compose_uses_separate_docker_database_url_and_flyway_environment():
    from pathlib import Path

    compose = Path(__file__).resolve().parents[1].joinpath("docker-compose.yml").read_text(encoding="utf-8")
    assert "DATABASE_URL_DOCKER" in compose
    assert "FLYWAY_PASSWORD:" in compose
    assert "command: migrate" in compose
    assert "service_completed_successfully" in compose
