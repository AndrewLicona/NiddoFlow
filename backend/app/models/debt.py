from decimal import Decimal
from uuid import uuid4
from pydantic import BaseModel, Field, field_validator
from typing import Optional, Literal
from uuid import UUID
from datetime import date, datetime

class DebtBase(BaseModel):
    description: str
    total_amount: float
    remaining_amount: float
    type: Literal['to_pay', 'to_receive']
    status: Literal['active', 'paid'] = 'active'
    category_id: Optional[UUID] = None
    account_id: Optional[UUID] = None
    due_date: Optional[date] = None

class DebtCreate(DebtBase):
    account_id: Optional[UUID] = None

class DebtPayment(BaseModel):
    # Lo genera la app: si se reintenta el envío, no se paga dos veces.
    id: UUID = Field(default_factory=uuid4)
    amount: Decimal = Field(gt=0, max_digits=16, decimal_places=2)
    accountId: UUID
    categoryId: Optional[UUID] = None
    description: Optional[str] = Field(default=None, max_length=500)
    receiptUrl: Optional[str] = None

    @field_validator('categoryId', mode='before')
    @classmethod
    def _empty_is_none(cls, value):
        return value or None

class DebtResponse(DebtBase):
    id: UUID
    family_id: UUID
    created_at: datetime
