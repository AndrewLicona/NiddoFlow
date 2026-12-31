"""Recibos de pagos de deudas y préstamos, con la firma de toda la familia.

El usuario sale siempre de la sesión: nadie firma por otro.
"""

from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.dependencies import get_current_user
from app.models.family_loan import SignatureStroke
from app.repositories.family_loans_repository import FamilyLoansRepository
from app.routers.family_loans import rule_errors

router = APIRouter(prefix="/payment-receipts", tags=["payment-receipts"])


class ReceiptSignature(BaseModel):
    signature: SignatureStroke


@router.get("/")
def list_receipts(user=Depends(get_current_user), repository: FamilyLoansRepository = Depends(FamilyLoansRepository)):
    return repository.call("list_payment_receipts", {"p_user_id": str(user.id)}) or []


@router.post("/{receipt_id}/sign")
def sign_receipt(
    receipt_id: UUID,
    data: ReceiptSignature,
    user=Depends(get_current_user),
    repository: FamilyLoansRepository = Depends(FamilyLoansRepository),
):
    with rule_errors():
        repository.call("sign_payment_receipt", {
            "p_user_id": str(user.id), "p_receipt_id": str(receipt_id), "p_signature": data.signature,
        })
    return {"status": "signed"}
