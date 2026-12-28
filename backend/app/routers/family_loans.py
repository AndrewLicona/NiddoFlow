"""Préstamos entre miembros de la familia, con firma de todos.

El usuario sale siempre de la sesión, nunca del cuerpo: nadie firma por otro.
"""

from contextlib import contextmanager
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from postgrest.exceptions import APIError

from app.dependencies import get_current_user
from app.models.family_loan import FamilyLoanCreate, FamilyLoanPayment, FamilyLoanSignature
from app.repositories.family_loans_repository import FamilyLoansRepository
from app.services.family_loans_service import FamilyLoansService

router = APIRouter(prefix="/family-loans", tags=["family-loans"])


def get_family_loans_service() -> FamilyLoansService:
    return FamilyLoansService(FamilyLoansRepository())


@contextmanager
def _rule_errors():
    """Las reglas incumplidas llegan con el código 22023 y un mensaje para el usuario."""
    try:
        yield
    except APIError as error:
        if error.code == '22023':
            raise HTTPException(status_code=400, detail=error.message) from error
        raise


# Funciones síncronas a propósito: FastAPI las ejecuta fuera del bucle de eventos.
@router.get("/")
def list_loans(user=Depends(get_current_user), service: FamilyLoansService = Depends(get_family_loans_service)):
    return service.list(str(user.id))


@router.post("/", status_code=201)
def create_loan(
    loan: FamilyLoanCreate,
    user=Depends(get_current_user),
    service: FamilyLoansService = Depends(get_family_loans_service),
):
    with _rule_errors():
        return service.create(str(user.id), loan)


@router.post("/{loan_id}/sign")
def sign_loan(
    loan_id: UUID,
    data: FamilyLoanSignature,
    user=Depends(get_current_user),
    service: FamilyLoansService = Depends(get_family_loans_service),
):
    with _rule_errors():
        return service.sign(str(user.id), str(loan_id), data)


@router.post("/{loan_id}/decline")
def decline_loan(
    loan_id: UUID,
    user=Depends(get_current_user),
    service: FamilyLoansService = Depends(get_family_loans_service),
):
    with _rule_errors():
        return service.decline(str(user.id), str(loan_id))


@router.post("/{loan_id}/payments")
def pay_loan(
    loan_id: UUID,
    payment: FamilyLoanPayment,
    user=Depends(get_current_user),
    service: FamilyLoansService = Depends(get_family_loans_service),
):
    with _rule_errors():
        return service.pay(str(user.id), str(loan_id), payment)
