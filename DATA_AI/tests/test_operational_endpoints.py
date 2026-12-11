from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from sqlalchemy.exc import OperationalError

from app import main


class FakeResult:
    def __init__(self, row=None):
        self._row = row

    def first(self):
        return self._row


class FakeDB:
    def __init__(self, migration_row=None, fail_select_one=False, fail_flyway=False):
        self.migration_row = migration_row
        self.fail_select_one = fail_select_one
        self.fail_flyway = fail_flyway

    def execute(self, statement):
        sql = str(statement)
        if "SELECT 1" in sql and self.fail_select_one:
            raise OperationalError(sql, {}, Exception("connection refused"))
        if "flyway_schema_history" in sql:
            if self.fail_flyway:
                raise OperationalError(sql, {}, Exception("relation does not exist"))
            return FakeResult(self.migration_row)
        return FakeResult()


def test_health_reports_actual_application_version():
    result = main.health()
    assert result == {
        "status": "ok",
        "service": "data-ai",
        "version": main.app.version,
    }
    assert result["version"] != "1.0.0"


def test_ready_returns_503_when_database_is_unavailable():
    with pytest.raises(HTTPException) as exc:
        main.ready(FakeDB(fail_select_one=True))
    assert exc.value.status_code == 503
    assert exc.value.detail == "Database is unavailable"


def test_ready_returns_503_when_flyway_history_is_missing():
    with pytest.raises(HTTPException) as exc:
        main.ready(FakeDB(fail_flyway=True))
    assert exc.value.status_code == 503
    assert "Flyway migrations" in exc.value.detail


def test_ready_rejects_failed_latest_flyway_migration(monkeypatch):
    monkeypatch.setattr(main, "settings", SimpleNamespace(
        required_flyway_version="18", clamav_host="", app_env="development"
    ))
    monkeypatch.setattr(main, "production_configuration_issues", lambda _settings: [])
    with pytest.raises(HTTPException) as exc:
        main.ready(FakeDB(migration_row=SimpleNamespace(version="18", success=False)))
    assert exc.value.status_code == 503
    assert "not successful" in exc.value.detail


def test_ready_accepts_required_successful_flyway_migration(monkeypatch):
    monkeypatch.setattr(main, "settings", SimpleNamespace(
        required_flyway_version="18", clamav_host="", app_env="development"
    ))
    monkeypatch.setattr(main, "production_configuration_issues", lambda _settings: [])
    result = main.ready(FakeDB(migration_row=SimpleNamespace(version="18", success=True)))
    assert result["status"] == "ready"
    assert result["database"] == "reachable"
    assert result["flyway_latest_version"] == "18"
