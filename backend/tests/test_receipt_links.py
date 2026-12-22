"""Enlaces temporales de comprobantes. No llaman a Supabase ni a la base de datos."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.dependencies import get_current_user
from app.repositories.transactions_repository import TransactionsRepository
from app.routers import transaction as transaction_router
from app.services import receipt_links

BASE = "https://demo.supabase.co/storage/v1/object/public/receipts/"
TX = "11111111-1111-1111-1111-111111111111"


@pytest.fixture
def bucket(monkeypatch):
    bucket = MagicMock()
    storage = SimpleNamespace(from_=lambda name: bucket)
    monkeypatch.setattr(receipt_links, "supabase", SimpleNamespace(storage=storage))
    return bucket


@pytest.mark.parametrize("reference,expected", [
    (BASE + "abc.jpg", "abc.jpg"),
    (BASE + "mi%20recibo.pdf?x=1", "mi recibo.pdf"),
    (BASE + "%2E%2E/otro/abc.jpg", None),
    (BASE, None),
    ("https://demo.supabase.co/storage/v1/object/public/avatars/abc.jpg", None),
    ("https://otro.com/abc.jpg", None),
    ("", None),
    (None, None),
])
def test_only_receipts_bucket_references_have_a_path(reference, expected):
    assert receipt_links.receipt_path(reference) == expected


def test_batch_skips_missing_files(bucket):
    bucket.create_signed_urls.return_value = [
        {"path": "a.jpg", "signedURL": "https://firmado/a", "error": None},
        {"path": "b.jpg", "signedURL": "", "error": "not found"},
    ]
    links = receipt_links.sign_receipts([BASE + "a.jpg", BASE + "b.jpg", None, "https://otro.com/c"], 60)
    assert links == {BASE + "a.jpg": "https://firmado/a"}


def test_batch_failure_falls_back_to_one_by_one(bucket):
    bucket.create_signed_urls.side_effect = ValueError("respuesta inválida")

    def sign(path, seconds):
        if path == "b.jpg":
            raise ValueError("not found")
        return {"signedURL": "https://firmado/" + path}

    bucket.create_signed_url.side_effect = sign
    links = receipt_links.sign_receipts([BASE + "a.jpg", BASE + "b.jpg"], 60)
    assert links == {BASE + "a.jpg": "https://firmado/a.jpg"}


def _client(reference):
    service = SimpleNamespace(get_receipt_reference=AsyncMock(return_value=reference))
    app = FastAPI()
    app.include_router(transaction_router.router)
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id="user")
    app.dependency_overrides[transaction_router.get_transactions_service] = lambda: service
    return TestClient(app), service


def test_endpoint_returns_a_short_lived_link(bucket):
    bucket.create_signed_url.return_value = {"signedURL": "https://firmado/a"}
    client, service = _client(BASE + "a.jpg")
    response = client.get(f"/transactions/{TX}/receipt")
    assert response.status_code == 200
    assert response.json() == {"url": "https://firmado/a"}
    service.get_receipt_reference.assert_awaited_once_with("user", TX)
    bucket.create_signed_url.assert_called_once_with("a.jpg", receipt_links.VIEW_SECONDS)


def test_endpoint_hides_receipts_the_user_cannot_see(bucket):
    client, _ = _client(None)
    assert client.get(f"/transactions/{TX}/receipt").status_code == 404
    bucket.create_signed_url.assert_not_called()


@pytest.mark.asyncio
async def test_repository_scopes_the_receipt_to_family_and_account():
    repo = TransactionsRepository.__new__(TransactionsRepository)
    repo.prisma = SimpleNamespace(query_raw=AsyncMock(return_value=[]))
    assert await repo.get_visible_receipt_url("user", TX) is None
    sql, *params = repo.prisma.query_raw.await_args.args
    assert params == [TX, "user"]
    assert "t.family_id = (SELECT family_id FROM profiles WHERE id = $2::uuid)" in sql
    assert "a.user_id = $2::uuid" in sql
