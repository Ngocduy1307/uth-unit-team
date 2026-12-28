from types import SimpleNamespace

from app import repository


class RecordingSession:
    def __init__(self):
        self.added = []
        self.flush_calls = 0
        self.commit_calls = 0
        self.refresh_calls = 0

    def execute(self, statement, params=None):
        # Transaction-local actor attribution is not committed independently.
        self.last_execute = (statement, params)

    def add(self, obj):
        self.added.append(obj)

    def flush(self):
        self.flush_calls += 1

    def commit(self):
        self.commit_calls += 1

    def refresh(self, obj):
        self.refresh_calls += 1


def test_create_case_stages_insert_but_does_not_commit():
    db = RecordingSession()

    case = repository.create_case(db, "EXT-CASE-001", "BANK-001")

    assert case in db.added
    assert case.external_case_id == "EXT-CASE-001"
    assert case.bank_id == "BANK-001"
    assert db.flush_calls == 1
    assert db.commit_calls == 0
    assert db.refresh_calls == 0


def test_get_case_uses_session_primary_key_lookup():
    expected = SimpleNamespace(id="case-id")

    class SessionWithGet:
        def __init__(self):
            self.args = None

        def get(self, model, key):
            self.args = (model, key)
            return expected

    db = SessionWithGet()
    result = repository.get_case(db, "case-id")

    assert result is expected
    assert db.args[1] == "case-id"


def test_create_case_endpoint_commits_at_api_boundary(monkeypatch):
    from app import main
    from app.schemas import CaseCreate

    class EmptyQuery:
        def filter_by(self, **kwargs):
            return self

        def first(self):
            return None

    class EndpointSession(RecordingSession):
        def query(self, model):
            return EmptyQuery()

    db = EndpointSession()
    monkeypatch.setattr(
        main.repository,
        "create_case",
        lambda session, external_case_id, bank_id, analysis_date: SimpleNamespace(
            id="case-id", external_case_id=external_case_id, bank_id=bank_id,
            analysis_date=analysis_date, status="NEW", created_at=None,
        ),
    )

    result = main.create_case(
        CaseCreate(external_case_id="EXT-CASE-002", bank_id="BANK-001"),
        db=db,
        x_actor_id="maker-1",
        x_actor_roles="MAKER",
        x_bank_id="BANK-001",
    )

    assert result.external_case_id == "EXT-CASE-002"
    assert db.commit_calls == 1
    assert db.refresh_calls == 1


def test_create_case_endpoint_rolls_back_when_commit_fails(monkeypatch):
    import pytest
    from sqlalchemy.exc import IntegrityError
    from fastapi import HTTPException
    from app import main
    from app.schemas import CaseCreate

    class EmptyQuery:
        def filter_by(self, **kwargs):
            return self

        def first(self):
            return None

    class FailingEndpointSession(RecordingSession):
        def query(self, model):
            return EmptyQuery()

        def commit(self):
            self.commit_calls += 1
            raise IntegrityError("insert", {}, Exception("unique violation"))

        def rollback(self):
            self.rollback_calls = getattr(self, "rollback_calls", 0) + 1

    db = FailingEndpointSession()
    monkeypatch.setattr(
        main.repository,
        "create_case",
        lambda *args, **kwargs: SimpleNamespace(id="case-id"),
    )

    with pytest.raises(HTTPException) as exc:
        main.create_case(
            CaseCreate(external_case_id="EXT-CASE-003", bank_id="BANK-001"),
            db=db,
            x_actor_id="maker-1",
            x_actor_roles="MAKER",
            x_bank_id="BANK-001",
        )

    assert exc.value.status_code == 409
    assert db.commit_calls == 1
    assert db.rollback_calls == 1
