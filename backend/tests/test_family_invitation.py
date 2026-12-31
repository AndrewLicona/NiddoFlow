"""La invitación solo revela el nombre de la familia."""

from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.dependencies import get_current_user
from app.routers import family
from app.services.family_service import FamilyService


class FakeRepository:
    def find_family_by_code(self, code):
        rows = [{"id": "f1", "name": "Los Pérez", "invite_code": "ABC1234"}] if code == "ABC1234" else []
        return SimpleNamespace(data=rows)


def _client(signed_in=True):
    app = FastAPI()
    app.include_router(family.router)
    app.dependency_overrides[family.get_family_service] = lambda: FamilyService(FakeRepository())
    if signed_in:
        app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id="u1")
    return TestClient(app)


def test_only_returns_the_family_name():
    response = _client().get("/families/invite/ABC1234")
    assert response.status_code == 200
    assert response.json() == {"name": "Los Pérez"}


def test_unknown_code_is_not_found():
    assert _client().get("/families/invite/NOPE").status_code == 404


def test_requires_a_session():
    assert _client(signed_in=False).get("/families/invite/ABC1234").status_code in (401, 403)
