"""Registrar el pago de un compromiso recurrente."""

from datetime import date
from types import SimpleNamespace
from uuid import UUID

import pytest

from app.models.recurring_bill import RecurringBillCreate, RecurringBillPayment
from app.services.recurring_bills_service import BillAlreadyPaidError, RecurringBillsService

ACCOUNT = "11111111-1111-1111-1111-111111111111"


class FakeRepository:
    def __init__(self, owner=None, fail=False):
        self.bill = {"id": "bill", "name": "Luz", "cadence": "monthly", "day_of_month": 31,
                     "next_due_date": "2026-01-31", "category_id": "cat"}
        self.owner = owner
        self.fail = fail
        self.inserted = []

    async def get_user_profile(self, user_id):
        return SimpleNamespace(data=[{"family_id": "family"}])

    async def get_bill_by_id(self, bill_id, family_id):
        return dict(self.bill)

    async def get_account(self, account_id, family_id):
        return {"id": account_id, "user_id": self.owner}

    async def move_due_date(self, bill_id, family_id, current, new):
        if self.bill["next_due_date"] != current:
            return False
        self.bill["next_due_date"] = new
        return True

    async def insert_transaction(self, data):
        if self.fail:
            raise RuntimeError("sin conexión")
        self.inserted.append(data)
        return {"id": "tx"}

    async def insert_bill(self, data):
        self.inserted.append(data)
        return SimpleNamespace(data=[data])


def _payment(due=date(2026, 1, 31)):
    return RecurringBillPayment(account_id=UUID(ACCOUNT), amount=90000, date=date(2026, 2, 2), due_date=due)


@pytest.mark.asyncio
async def test_payment_creates_the_expense_and_moves_the_due_date():
    repo = FakeRepository()
    result = await RecurringBillsService(repo).pay_bill("user", "bill", _payment())
    assert result == {"next_due_date": "2026-02-28", "transaction_id": "tx"}
    assert repo.inserted[0]["amount"] == 90000
    assert repo.inserted[0]["type"] == "expense"
    assert repo.inserted[0]["account_id"] == ACCOUNT
    assert repo.inserted[0]["date"].startswith("2026-02-02")


@pytest.mark.asyncio
async def test_the_same_due_date_is_only_paid_once():
    repo = FakeRepository()
    service = RecurringBillsService(repo)
    await service.pay_bill("user", "bill", _payment())
    with pytest.raises(BillAlreadyPaidError):
        await service.pay_bill("user", "bill", _payment())
    assert len(repo.inserted) == 1


@pytest.mark.asyncio
async def test_a_failed_expense_leaves_the_bill_pending():
    repo = FakeRepository(fail=True)
    with pytest.raises(RuntimeError):
        await RecurringBillsService(repo).pay_bill("user", "bill", _payment())
    assert repo.bill["next_due_date"] == "2026-01-31"


@pytest.mark.asyncio
async def test_another_members_personal_account_is_rejected():
    repo = FakeRepository(owner="otra-persona")
    with pytest.raises(ValueError):
        await RecurringBillsService(repo).pay_bill("user", "bill", _payment())
    assert repo.inserted == []


@pytest.mark.asyncio
async def test_new_bill_sends_the_chosen_date_as_text():
    repo = FakeRepository()
    await RecurringBillsService(repo).create_bill("user", RecurringBillCreate(
        name="Luz", amount=1, next_due_date=date(2026, 12, 28), category_id=UUID(ACCOUNT),
    ))
    assert repo.inserted[0]["next_due_date"] == "2026-12-28"
    assert repo.inserted[0]["category_id"] == ACCOUNT
