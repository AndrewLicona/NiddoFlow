from pydantic import BaseModel, Field, UUID4, model_validator
from decimal import Decimal
from typing import Literal, Optional
from enum import Enum

class AccountType(str, Enum):
    PERSONAL = "personal"
    JOINT = "joint"

class AccountBase(BaseModel):
    name: str
    type: AccountType
    balance: float = 0.0
    kind: Literal['cash', 'credit_card'] = 'cash'
    credit_limit: Optional[Decimal] = Field(default=None, gt=0, max_digits=16, decimal_places=2)
    statement_day: Optional[int] = Field(default=None, ge=1, le=31)
    payment_day: Optional[int] = Field(default=None, ge=1, le=31)

class AccountCreate(AccountBase):
    family_id: Optional[UUID4] = None
    user_id: Optional[UUID4] = None
    opening_debt: Decimal = Field(default=Decimal(0), ge=0, max_digits=16, decimal_places=2)

    @model_validator(mode='after')
    def validate_card(self):
        card_fields = (self.credit_limit, self.statement_day, self.payment_day)
        if self.kind == 'credit_card':
            if any(value is None for value in card_fields) or self.balance != 0:
                raise ValueError('Indica el cupo, los días de corte y pago y la deuda inicial de la tarjeta')
        elif any(value is not None for value in card_fields) or self.opening_debt:
            raise ValueError('Los campos de crédito requieren una tarjeta')
        return self

class CardPayment(BaseModel):
    id: UUID4
    account_id: UUID4
    amount: Decimal = Field(gt=0, max_digits=16, decimal_places=2)
    reverse_payment_id: Optional[UUID4] = None

class AccountResponse(AccountBase):
    id: UUID4
    family_id: UUID4
    user_id: Optional[UUID4]

    class Config:
        from_attributes = True
