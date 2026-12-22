"""Formatos reales de extractos: Excel, débito/crédito y texto previo."""

from datetime import datetime
from io import BytesIO

import pytest
from openpyxl import Workbook
from postgrest.exceptions import APIError

from app.models.bank_import import ImportCommitRequest, ImportRow
from app.services.bank_import_service import ImportService
from app.services.import_parsers import detect_columns, parse_amount, parse_date
from tests.test_import_service import FakeRepository


def _xlsx(rows):
    book = Workbook()
    for row in rows:
        book.active.append(row)
    buffer = BytesIO()
    book.save(buffer)
    return buffer.getvalue()


async def _preview(content, existing=None):
    repo = FakeRepository(existing)
    return await ImportService(repo).preview("user-1", content, "archivo")


@pytest.mark.parametrize("text,value", [
    ("45,000", 45000.0), ("1,234,567", 1234567.0), ("1234,56", 1234.56), ("-45,000", -45000.0),
])
def test_comma_only_amounts(text, value):
    assert parse_amount(text) == value


def test_impossible_dates_are_rejected():
    assert parse_date("45/45/2026") is None
    assert parse_date("20269999") is None


def test_a_date_column_is_never_the_amount():
    assert detect_columns(["Fecha valor", "Concepto", "Valor"]) == {
        "date": 0, "description": 1, "amount": 2,
    }


def test_type_column_is_not_the_description():
    mapping = detect_columns(["Fecha", "Tipo de movimiento", "Descripción", "Monto"])
    assert mapping["type"] == 1
    assert mapping["description"] == 2


@pytest.mark.asyncio
async def test_excel_with_intro_and_split_columns():
    result = await _preview(_xlsx([
        ["Banco de Prueba"],
        ["Cuenta de ahorros", "123"],
        [],
        ["Fecha", "Descripción", "Débito", "Crédito", "Saldo"],
        [datetime(2026, 12, 1), "Gasolinera", 45000, None, 955000],
        [datetime(2026, 12, 2), "Abono recibido", None, 1234.5, 956234.5],
    ]))
    assert result.detected_format == "xlsx"
    assert result.errors == []
    assert [(r.date, r.amount, r.type) for r in result.rows] == [
        ("2026-12-01", -45000.0, "expense"),
        ("2026-12-02", 1234.5, "income"),
    ]


@pytest.mark.asyncio
async def test_csv_with_intro_lines():
    result = await _preview(
        "Extracto, diciembre, 2026\nCliente, Ana\n\nFecha;Detalle;Valor\n01/12/2026;Tienda;-20.000\n"
        "02/12/2026;Abono;30.000\n".encode("cp1252")
    )
    assert [(r.amount, r.type) for r in result.rows] == [(-20000.0, "expense"), (30000.0, "income")]


@pytest.mark.asyncio
async def test_negative_expense_matches_the_positive_one_in_the_app():
    content = b"Fecha,Descripcion,Monto\n2026-12-01,TIENDA,-20000\n"
    saved = {"id": "tx", "date": "2026-12-01T10:00:00", "amount": 20000, "merchant": None,
             "description": "Mercado", "type": "expense"}
    result = await _preview(content, [saved])
    assert result.rows[0].status == "conflict"
    assert "Mercado" in result.rows[0].duplicate_reason

    result = await _preview(content, [{**saved, "merchant": "Tienda"}])
    assert result.rows[0].status == "duplicate"

    result = await _preview(content, [{**saved, "type": "income"}])
    assert result.rows[0].status == "new"


@pytest.mark.asyncio
async def test_category_is_suggested_from_the_text():
    result = await _preview(b"Fecha,Descripcion,Monto\n2026-12-01,PAGO TRANSPORTE,-20000\n")
    assert result.rows[0].category_id == "cat-2"


@pytest.mark.asyncio
@pytest.mark.parametrize("content", [b"%PDF-1.7", b"\xd0\xcf\x11\xe0", b"PK\x03\x04roto", b"   "])
async def test_unsupported_files_explain_what_to_do(content):
    result = await _preview(content)
    assert result.rows == []
    assert result.errors


@pytest.mark.asyncio
async def test_other_members_personal_accounts_are_not_usable():
    repo = FakeRepository()

    async def accounts(_family_id):
        return [{"id": "mine", "user_id": "user-1"}, {"id": "theirs", "user_id": "user-2"}]

    repo.get_accounts_by_family = accounts
    service = ImportService(repo)
    preview = await service.preview("user-1", b"Fecha,Monto\n2026-12-01,10\n")
    assert [a["id"] for a in preview.accounts] == ["mine"]
    result = await service.commit("user-1", ImportCommitRequest(
        rows=[ImportRow(row_number=2, date="2026-12-01", amount=10, account_id="theirs")]
    ))
    assert result.created == 0
    assert repo.inserted == []


def _rows(count):
    return ImportCommitRequest(default_account_id="acc-1", rows=[
        ImportRow(row_number=n, date="2026-12-01", amount=n) for n in range(1, count + 1)
    ])


@pytest.mark.asyncio
async def test_a_rejected_row_does_not_stop_the_rest():
    repo = FakeRepository()
    save = repo.insert_transactions

    async def insert(rows):
        if any(row["amount"] == 2 for row in rows):
            raise APIError({"message": "no"})
        return await save(rows)

    repo.insert_transactions = insert
    result = await ImportService(repo).commit("user-1", _rows(3))
    assert (result.created, result.skipped) == (2, 1)
    assert result.errors == ["Fila 2: no se pudo guardar."]
    assert repo.inserted[0]["date"] == "2026-12-01T12:00:00+00:00"


@pytest.mark.asyncio
async def test_a_lost_connection_is_not_retried():
    repo = FakeRepository()
    calls = []

    async def insert(rows):
        calls.append(rows)
        raise TimeoutError

    repo.insert_transactions = insert
    result = await ImportService(repo).commit("user-1", _rows(3))
    assert len(calls) == 1
    assert result.created == 0
    assert "duplicado" in result.errors[0]
