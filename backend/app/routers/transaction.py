from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response
from typing import List, Literal, Optional
from uuid import UUID
from pydantic import BaseModel, Field
from app.models.transaction import TransactionItemCreate
from app.dependencies import get_current_user
from app.models.transaction import TransactionCreate, TransactionResponse, TransactionUpdate
from app.models.transaction_item import (
    TransactionItemsCategoryRequest,
    TransactionItemCategoryResponse,
)
from app.repositories.transactions_repository import TransactionsRepository
from app.services.receipt_links import EXPORT_SECONDS, sign_receipt, sign_receipts
from app.date_ranges import date_filter
from app.services.transactions_export import build_pdf, build_xlsx
from app.services.transactions_service import TransactionsService

router = APIRouter(prefix="/transactions", tags=["transactions"])

def _error_detail(error: Exception) -> str:
    """Los rechazos de la base de datos traen su mensaje aparte (APIError)."""
    return getattr(error, "message", None) or str(error)


def get_transactions_service():
    repo = TransactionsRepository()
    return TransactionsService(repo)


@router.get("/{transaction_id}/receipt")
async def get_receipt_link(
    transaction_id: UUID,
    user=Depends(get_current_user),
    service: TransactionsService = Depends(get_transactions_service),
):
    """Enlace temporal para abrir el comprobante de un movimiento visible."""
    reference = await service.get_receipt_reference(str(user.id), str(transaction_id))
    url = await run_in_threadpool(sign_receipt, reference) if reference else None
    if not url:
        raise HTTPException(status_code=404, detail="No se encontró el comprobante.")
    return {"url": url}


class ReceiptRecoveryRequest(BaseModel):
    receipt_url: str = Field(min_length=1, max_length=2048)
    items: list[TransactionItemCreate] = Field(min_length=1, max_length=200)


@router.post("/{transaction_id}/recover-items")
async def recover_receipt_items(
    transaction_id: UUID,
    payload: ReceiptRecoveryRequest,
    user=Depends(get_current_user),
    service: TransactionsService = Depends(get_transactions_service),
):
    from math import isfinite

    if any(
        not item.item_name.strip()
        or not all(isfinite(value) for value in (item.quantity, item.unit_price, item.total_price))
        or item.quantity <= 0
        for item in payload.items
    ):
        raise HTTPException(status_code=422, detail="Revisa el nombre, las cantidades y los precios.")

    result = await service.recover_receipt_items(
        str(user.id), str(transaction_id), payload.receipt_url,
        [item.model_dump() for item in payload.items],
    )
    if result is None:
        raise HTTPException(status_code=404, detail="El recibo cambió o no está en una cuenta accesible.")
    return {"saved": result}

@router.post("/", response_model=TransactionResponse)
async def create_transaction(
    transaction: TransactionCreate, 
    user = Depends(get_current_user),
    service: TransactionsService = Depends(get_transactions_service)
):
    try:
        return await service.create_transaction(user.id, transaction.model_dump())
    except Exception as e:
        raise HTTPException(status_code=400, detail=_error_detail(e))

@router.post("/bulk", response_model=List[TransactionResponse])
async def create_bulk_transactions(
    transactions: List[TransactionCreate],
    user = Depends(get_current_user),
    service: TransactionsService = Depends(get_transactions_service)
):
    try:
        results = []
        for tx in transactions:
            res = await service.create_transaction(user.id, tx.model_dump())
            results.append(res)
        return results
    except Exception as e:
        raise HTTPException(status_code=400, detail=_error_detail(e))

@router.get("/", response_model=List[TransactionResponse])
async def get_transactions(
    scope: str = "family", 
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    limit: Optional[int] = None,
    user = Depends(get_current_user),
    service: TransactionsService = Depends(get_transactions_service)
):
    _check_dates(start_date, end_date)
    return await service.get_transactions(user.id, scope, start_date, end_date, limit)

@router.patch("/{transaction_id}", response_model=TransactionResponse)
@router.patch("/{transaction_id}/", response_model=TransactionResponse, include_in_schema=False)
async def update_transaction(
    transaction_id: str, 
    updates: TransactionUpdate, 
    user = Depends(get_current_user),
    service: TransactionsService = Depends(get_transactions_service)
):
    try:
        return await service.update_transaction(user.id, transaction_id, updates.model_dump(exclude_unset=True))
    except Exception as e:
        raise HTTPException(status_code=400, detail=_error_detail(e))

@router.patch("/{transaction_id}/items", response_model=List[TransactionItemCategoryResponse])
@router.patch("/{transaction_id}/items/", response_model=List[TransactionItemCategoryResponse], include_in_schema=False)
async def update_transaction_items_categories(
    transaction_id: str,
    payload: TransactionItemsCategoryRequest,
    user = Depends(get_current_user),
    service: TransactionsService = Depends(get_transactions_service)
):
    """Corrige la categoría de los productos de una factura ya registrada.

    Es el paso que faltaba para que el OCR "aprenda": el modelo propone y el
    usuario ajusta. Cada corrección se puede convertir en una regla
    (`/categories/rules/`) para que las próximas facturas salgan bien solas.
    """
    try:
        return await service.update_items_categories(
            user.id, transaction_id, [i.model_dump() for i in payload.items]
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=_error_detail(e))


@router.delete("/{transaction_id}")
@router.delete("/{transaction_id}/", include_in_schema=False)
async def delete_transaction(
    transaction_id: str, 
    user = Depends(get_current_user),
    service: TransactionsService = Depends(get_transactions_service)
):
    try:
        await service.delete_transaction(user.id, transaction_id)
        return {"status": "success", "message": "Transaction deleted"}
    except Exception as e:
        raise HTTPException(status_code=400, detail=_error_detail(e))

def _check_dates(start_date: Optional[str], end_date: Optional[str]) -> None:
    try:
        date_filter(start_date, end_date)
    except (ValueError, OverflowError):
        raise HTTPException(status_code=422, detail="Las fechas no son válidas.")
    if start_date and end_date and start_date[:10] > end_date[:10]:
        raise HTTPException(status_code=422, detail="La fecha inicial es posterior a la final.")


@router.get("/export")
async def export_transactions(
    scope: Literal["family", "personal"] = "family",
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    format: Literal["pdf", "xlsx"] = "pdf",
    user = Depends(get_current_user),
    service: TransactionsService = Depends(get_transactions_service)
):
    """Descarga el historial como PDF o como Excel."""
    _check_dates(start_date, end_date)
    transactions = await service.get_transactions(user.id, scope, start_date, end_date)

    if format == "xlsx":
        content = await run_in_threadpool(build_xlsx, transactions)
        media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    else:
        receipt_links = await run_in_threadpool(
            sign_receipts, [tx.get("receipt_url") for tx in transactions], EXPORT_SECONDS
        )
        content = await run_in_threadpool(
            build_pdf, transactions, receipt_links, scope, start_date, end_date
        )
        media_type = "application/pdf"

    return Response(
        content,
        media_type=media_type,
        headers={"Content-Disposition": f"attachment; filename=movimientos.{format}"},
    )
