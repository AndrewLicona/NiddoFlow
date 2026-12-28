"""Préstamos familiares: contrato HTTP. Las reglas de dinero se prueban en scripts/test_family_loans.sql."""

from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from postgrest.exceptions import APIError

from app.dependencies import get_current_user
from app.routers import family_loans
from app.services.family_loans_service import FamilyLoansService
from app.services.transactions_service import TransactionsService

USER = str(uuid4())
STROKE = "M10 10L20 20L30 15L40 40"


class FakeRepository:
    def __init__(self, error=None):
        self.error = error
        self.calls = []

    def call(self, function, params):
        self.calls.append((function, params))
        if self.error:
            raise self.error
        return "pending"


def _client(repo):
    app = FastAPI()
    app.include_router(family_loans.router)
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=USER)
    app.dependency_overrides[family_loans.get_family_loans_service] = lambda: FamilyLoansService(repo)
    return TestClient(app)


def _loan(**changes):
    return {"id": str(uuid4()), "account_id": str(uuid4()), "borrower_id": str(uuid4()), "reason": "Moto",
            "principal": 600000, "interest_rate": 10, "late_rate": 3, "installments": 3,
            "frequency": "monthly", "first_due_date": "2027-01-31", **changes}


def test_the_signer_is_always_the_session_user():
    repo = FakeRepository()
    response = _client(repo).post(f"/family-loans/{uuid4()}/sign",
                                  json={"signature": STROKE, "user_id": str(uuid4())})
    assert response.status_code == 200
    assert repo.calls[0][1]["p_user_id"] == USER


@pytest.mark.parametrize("signature", ["", "M1 1", '"/><script>alert(1)</script>', "M10 10L20 20 url(#x) L30 30"])
def test_only_a_drawn_stroke_is_a_signature(signature):
    repo = FakeRepository()
    response = _client(repo).post(f"/family-loans/{uuid4()}/sign", json={"signature": signature})
    assert response.status_code == 422
    assert repo.calls == []


@pytest.mark.parametrize("changes", [
    {"principal": 0}, {"principal": 1000.5}, {"interest_rate": -1}, {"late_rate": 101},
    {"installments": 0}, {"installments": 61}, {"frequency": "daily"}, {"reason": "  "},
])
def test_invalid_terms_never_reach_the_database(changes):
    repo = FakeRepository()
    assert _client(repo).post("/family-loans/", json=_loan(**changes)).status_code == 422
    assert repo.calls == []


def test_a_broken_rule_explains_why():
    error = APIError({"code": "22023", "message": "La cuenta no tiene saldo suficiente"})
    response = _client(FakeRepository(error)).post("/family-loans/", json=_loan())
    assert response.status_code == 400
    assert response.json()["detail"] == "La cuenta no tiene saldo suficiente"


class FakeTransactions:
    def __init__(self, target_kind):
        self.target_kind = target_kind
        self.paid = []
        self.inserted = []

    async def get_user_profile(self, user_id):
        return SimpleNamespace(data=[{"family_id": "family"}])

    async def get_account_by_id(self, account_id):
        return SimpleNamespace(data=[{"id": account_id, "kind": self.target_kind}])

    def pay_credit_card(self, params):
        self.paid.append(params)

    async def get_transaction_by_id(self, tx_id):
        return SimpleNamespace(data=[{"id": tx_id}])

    async def insert_transaction(self, data):
        self.inserted.append(data)
        return SimpleNamespace(data=[{"id": "tx"}])


def _transfer():
    return {"description": "Pago Visa", "amount": 40000.0, "type": "transfer", "account_id": "bank",
            "target_account_id": "card", "source": "ocr", "receipt_url": "r.jpg", "image_hash": "abc",
            "date": "2026-02-01T15:00:00+00:00", "items": []}


@pytest.mark.asyncio
async def test_a_scanned_transfer_to_a_card_is_a_card_payment():
    repo = FakeTransactions("credit_card")
    result = await TransactionsService(repo).create_transaction(USER, _transfer())
    assert repo.inserted == []
    assert result["is_card_payment"] is True
    params = repo.paid[0]
    assert (params["p_card_id"], params["p_account_id"], params["p_amount"]) == ("card", "bank", "40000.0")
    assert params["p_details"]["receipt_url"] == "r.jpg"


@pytest.mark.asyncio
async def test_a_transfer_between_accounts_stays_a_transfer():
    repo = FakeTransactions("cash")
    await TransactionsService(repo).create_transaction(USER, _transfer())
    assert repo.paid == []
    assert len(repo.inserted) == 1
