"""Descarga del historial en PDF y Excel."""

from datetime import datetime, timezone
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.date_ranges import date_filter
from app.dependencies import get_current_user
from app.repositories.transactions_repository import TransactionsRepository
from app.routers import transaction as transaction_router
from app.services.transactions_export import format_cop

MOVEMENTS = [
    {"date": "2026-12-20T15:00:00+00:00", "type": "expense", "amount": 1234567.0,
     "description": "Pan & café <3 </b>", "category_name": "Alimentación",
     "account_name": "Banco", "user_name": "Ana", "receipt_url": None},
    {"date": "2026-12-19T15:00:00+00:00", "type": "income", "amount": 50.5,
     "description": '=HYPERLINK("http://x")', "category_name": None,
     "account_name": None, "user_name": None, "receipt_url": None},
    {"date": "2026-12-18T15:00:00+00:00", "type": "transfer", "amount": 10,
     "description": None, "category_name": None,
     "account_name": None, "user_name": None, "receipt_url": None},
]


def _client(movements=MOVEMENTS):
    service = SimpleNamespace(get_transactions=AsyncMock(return_value=movements))
    app = FastAPI()
    app.include_router(transaction_router.router)
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id="user")
    app.dependency_overrides[transaction_router.get_transactions_service] = lambda: service
    return TestClient(app), service


def test_date_only_becomes_a_full_datetime_and_includes_the_last_day():
    assert date_filter("2026-12-01", "2026-12-31") == {
        "gte": datetime(2026, 12, 1, tzinfo=timezone.utc),
        "lt": datetime(2027, 1, 1, tzinfo=timezone.utc),
    }


def test_full_datetimes_keep_their_hour():
    end = "2026-12-31T23:59:59.999999+00:00"
    assert date_filter(None, end) == {"lte": datetime.fromisoformat(end)}


@pytest.mark.asyncio
async def test_repository_never_sends_text_dates_to_prisma():
    table = SimpleNamespace(find_many=AsyncMock(return_value=[]))
    repo = TransactionsRepository.__new__(TransactionsRepository)
    repo.prisma = SimpleNamespace(transaction=table)
    await repo.get_transactions_prisma("family", ["account"], "2026-12-01", "2026-12-22")
    await repo.get_transfers_prisma("family", "2026-12-01", "2026-12-22")
    assert table.find_many.await_count == 2
    for call in table.find_many.await_args_list:
        assert all(isinstance(value, datetime) for value in call.kwargs["where"]["date"].values())


@pytest.mark.parametrize("movements", [MOVEMENTS, []])
def test_pdf_survives_special_characters_and_empty_ranges(movements):
    client, _ = _client(movements)
    response = client.get("/transactions/export?start_date=2026-12-01&end_date=2026-12-22")
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.content.startswith(b"%PDF")


def test_excel_keeps_numbers_dates_and_never_runs_formulas():
    client, _ = _client()
    response = client.get("/transactions/export?format=xlsx")
    assert response.status_code == 200
    sheet = load_workbook(BytesIO(response.content)).active
    assert sheet["A2"].value == datetime(2026, 12, 20)
    assert sheet["B2"].value == "Gasto"
    assert sheet["G2"].value == 1234567
    assert sheet["C3"].data_type == "s"


@pytest.mark.parametrize("query", [
    "start_date=ayer",
    "start_date=2026-12-22&end_date=2026-12-01",
    "format=doc",
])
def test_bad_requests_are_explained_before_reading_data(query):
    client, service = _client()
    assert client.get(f"/transactions/export?{query}").status_code == 422
    service.get_transactions.assert_not_awaited()


@pytest.mark.parametrize("amount,text", [
    (1234567, "$ 1.234.567"), (1234.5, "$ 1.234,50"), (-2000, "-$ 2.000"), (None, "$ 0"),
])
def test_amounts_use_colombian_format(amount, text):
    assert format_cop(amount) == text
