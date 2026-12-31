"""Recibos de pago y gráficas por alcance. Las reglas de dinero se prueban en scripts/test_payment_receipts.sql."""

import asyncio
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from postgrest.exceptions import APIError

from app.dependencies import get_current_user
from app.repositories.family_loans_repository import FamilyLoansRepository
from app.repositories.insights_repository import InsightsRepository
from app.routers import debt, payment_receipts
from app.services.debts_service import DebtsService
from app.services.insights_service import InsightsService

USER = str(uuid4())
STROKE = "M10 10L20 20L30 15L40 40"


class FakeRepository:
    def __init__(self, error=None):
        self.error = error
        self.calls = []

    def call(self, function, params):
        self.calls.append(params)
        if self.error:
            raise self.error

    def pay_debt(self, params):
        self.call("pay_family_debt", params)
        return 50


def _client(repo):
    app = FastAPI()
    app.include_router(debt.router)
    app.include_router(payment_receipts.router)
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=USER)
    app.dependency_overrides[FamilyLoansRepository] = lambda: repo
    app.dependency_overrides[debt.get_debts_service] = lambda: DebtsService(repo)
    return TestClient(app)


def test_the_receipt_signer_is_always_the_session_user():
    repo = FakeRepository()
    response = _client(repo).post(f"/payment-receipts/{uuid4()}/sign", json={"signature": STROKE, "user_id": str(uuid4())})
    assert response.status_code == 200
    assert repo.calls[0]["p_user_id"] == USER


def test_only_a_drawn_stroke_signs_a_receipt():
    repo = FakeRepository()
    assert _client(repo).post(f"/payment-receipts/{uuid4()}/sign", json={"signature": "<script>alert(1)</script>"}).status_code == 422
    assert repo.calls == []


def test_a_debt_payment_keeps_its_id_and_accepts_an_empty_category():
    repo, payment_id = FakeRepository(), str(uuid4())
    response = _client(repo).post(f"/debts/{uuid4()}/pay", json={
        "id": payment_id, "amount": 100.5, "accountId": str(uuid4()), "categoryId": "", "type": "to_pay"})
    assert response.json() == {"status": "success", "new_remaining": 50}
    params = repo.calls[0]
    assert (params["p_payment_id"], params["p_amount"], params["p_category_id"]) == (payment_id, "100.5", None)


@pytest.mark.parametrize("amount", [0, -5, 1.234])
def test_an_invalid_debt_payment_never_reaches_the_database(amount):
    repo = FakeRepository()
    assert _client(repo).post(f"/debts/{uuid4()}/pay", json={"amount": amount, "accountId": str(uuid4())}).status_code == 422
    assert repo.calls == []


def test_a_broken_payment_rule_explains_why():
    repo = FakeRepository(APIError({"code": "22023", "message": "Esta deuda ya está pagada"}))
    response = _client(repo).post(f"/debts/{uuid4()}/pay", json={"amount": 1, "accountId": str(uuid4())})
    assert (response.status_code, response.json()["detail"]) == (400, "Esta deuda ya está pagada")


def _insights_repository(accounts):
    query = SimpleNamespace(execute=lambda: SimpleNamespace(data=accounts))
    query.select = query.eq = lambda *args: query
    repo = InsightsRepository()
    repo.db = SimpleNamespace(table=lambda name: query)
    return repo


def test_family_charts_leave_personal_accounts_out():
    repo = _insights_repository([
        {"id": "fund", "type": "joint", "user_id": None}, {"id": "mine", "type": "personal", "user_id": USER},
        {"id": "theirs", "type": "personal", "user_id": "other"}])
    ids = lambda scope: [a["id"] for a in asyncio.run(repo.get_accounts("family", USER, scope))]
    assert ids("joint") == ["fund"]
    assert ids("family") == ["fund", "mine"]


def test_a_credit_card_is_debt_and_never_available_money():
    repo = _insights_repository([
        {"id": "bank", "type": "joint", "user_id": None, "kind": "cash", "balance": 1000},
        {"id": "card", "type": "joint", "user_id": None, "kind": "credit_card", "balance": 700, "card_balance": -50}])
    accounts = asyncio.run(repo.get_accounts("family", USER, "family"))
    assert [a["balance"] for a in accounts] == [1000, -50]
    cashflow = InsightsService(repo)._compute_cashflow(accounts, [], [], 2020, 1)
    assert cashflow.projected_end_of_month == 1000
