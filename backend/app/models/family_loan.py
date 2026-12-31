from datetime import date
from decimal import Decimal
from typing import Annotated, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator


# Trazo de la firma como ruta SVG. El patrón impide guardar otra cosa.
SignatureStroke = Annotated[str, Field(min_length=20, max_length=20000, pattern=r'^(?:[ML]\d{1,3} \d{1,3})+$')]


class FamilyLoanCreate(BaseModel):
    # Lo genera la app: si se reintenta el envío, no se crea otro préstamo.
    id: UUID
    account_id: UUID
    borrower_id: UUID
    reason: str = Field(min_length=1, max_length=200)
    principal: Decimal = Field(gt=0, max_digits=12, decimal_places=0)
    interest_rate: Decimal = Field(ge=0, le=100, decimal_places=2)
    late_rate: Decimal = Field(ge=0, le=100, decimal_places=2)
    installments: int = Field(ge=1, le=60)
    frequency: Literal['weekly', 'biweekly', 'monthly'] = 'monthly'
    first_due_date: date

    @field_validator('reason')
    @classmethod
    def _reason_has_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError('Escribe para qué es el préstamo')
        return value.strip()


class FamilyLoanSignature(BaseModel):
    signature: SignatureStroke
    # Solo lo envía quien recibe el préstamo.
    borrower_account_id: Optional[UUID] = None


class FamilyLoanPayment(BaseModel):
    id: UUID
    account_id: UUID
    amount: Decimal = Field(gt=0, max_digits=16, decimal_places=0)
