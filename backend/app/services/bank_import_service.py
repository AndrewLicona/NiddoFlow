"""Servicio del importador de movimientos bancarios.

Reglas de seguridad que este servicio garantiza:

1. `preview` NUNCA escribe. Solo analiza y devuelve qué habría que crear.
2. `commit` solo crea las filas marcadas como `selected`, y nunca las que son
   duplicadas o inválidas. Las dudosas (`conflict`) llegan sin marcar.
3. Ninguna operación borra movimientos existentes. Si un movimiento de la app no
   aparece en el archivo del banco, se reporta en `missing_in_bank` para que el
   usuario lo revise a mano.
"""

import logging
from datetime import datetime, timedelta
from typing import Dict, List, Optional, Tuple

from app.models.bank_import import (
    ImportCommitRequest,
    ImportCommitResponse,
    ImportPreviewResponse,
    ImportRow,
)
from fastapi.concurrency import run_in_threadpool
from postgrest.exceptions import APIError

from app.repositories.import_repository import ImportRepository
from app.services.categories_service import CategoriesService
from app.services.import_parsers import (
    compute_import_hash,
    infer_type,
    normalize_merchant,
    parse_amount,
    parse_csv_content,
    parse_date,
    parse_ofx_content,
    parse_xlsx_content,
)

logger = logging.getLogger(__name__)

INSERT_BATCH = 200

# Margen de días antes de la fecha más antigua del archivo para buscar duplicados.
DUPLICATE_LOOKBACK_DAYS = 3


class ImportService:

    def __init__(self, repository: ImportRepository):
        self.repository = repository

    # ------------------------------------------------------------------
    # Preview
    # ------------------------------------------------------------------

    async def preview(
        self,
        user_id: str,
        content: bytes,
        filename: str = "",
    ) -> ImportPreviewResponse:
        profile_res = await self.repository.get_user_profile(user_id)
        family_id = profile_res.data[0].get('family_id') if profile_res.data else None
        if not family_id:
            return ImportPreviewResponse(errors=["El usuario no pertenece a ninguna familia."])

        # El contenido manda sobre la extensión del archivo.
        if _looks_like_ofx(content):
            detected_format, parser = "ofx", parse_ofx_content
        elif content.startswith(b'PK\x03\x04'):
            detected_format, parser = "xlsx", parse_xlsx_content
        elif content.startswith(b'\xd0\xcf\x11\xe0'):
            return ImportPreviewResponse(detected_format="xls", errors=[
                "Este Excel es de un formato antiguo (.xls) o tiene contraseña. "
                "Ábrelo, guárdalo como .xlsx sin contraseña y vuelve a subirlo."
            ])
        elif content.startswith(b'%PDF'):
            return ImportPreviewResponse(detected_format="pdf", errors=[
                "Los extractos en PDF no se pueden importar. Descarga el archivo en Excel o CSV desde tu banco."
            ])
        else:
            detected_format, parser = "csv", parse_csv_content
        raw_rows, errors = await run_in_threadpool(parser, content)

        if errors and not raw_rows:
            return ImportPreviewResponse(
                detected_format=detected_format,
                errors=errors,
            )

        accounts = await self._get_usable_accounts(family_id, user_id)
        categories = await self.repository.get_categories_by_family(family_id)
        category_by_name = {c['name'].lower(): c for c in categories}

        # Si alguna salida viene en negativo, los importes positivos son entradas.
        signed = any((parse_amount(raw.get('amount')) or 0) < 0 for raw in raw_rows)
        rows = [self._build_row(raw, category_by_name, signed) for raw in raw_rows]
        self._suggest_categories(rows, categories)

        # Marca duplicados contra lo que ya está registrado
        await self._mark_duplicates(rows, family_id)

        new_count = sum(1 for r in rows if r.status == 'new')
        duplicate_count = sum(1 for r in rows if r.status == 'duplicate')
        conflict_count = sum(1 for r in rows if r.status == 'conflict')
        invalid_count = sum(1 for r in rows if r.status == 'invalid')

        return ImportPreviewResponse(
            rows=rows,
            total=len(rows),
            new_count=new_count,
            duplicate_count=duplicate_count,
            conflict_count=conflict_count,
            invalid_count=invalid_count,
            detected_format=detected_format,
            accounts=accounts,
            categories=categories,
            errors=errors,
        )

    # ------------------------------------------------------------------
    # Commit
    # ------------------------------------------------------------------

    async def commit(
        self,
        user_id: str,
        request: ImportCommitRequest,
    ) -> ImportCommitResponse:
        profile_res = await self.repository.get_user_profile(user_id)
        family_id = profile_res.data[0].get('family_id') if profile_res.data else None
        if not family_id:
            return ImportCommitResponse(errors=["El usuario no pertenece a ninguna familia."])

        accounts = await self._get_usable_accounts(family_id, user_id)
        valid_account_ids = {str(a['id']) for a in accounts}

        pending: List[Tuple[int, dict]] = []
        skipped = 0
        errors: List[str] = []

        for row in request.rows:
            if not row.selected or row.status in {'duplicate', 'invalid'}:
                skipped += 1
                continue

            account_id = row.account_id or request.default_account_id
            if not account_id:
                errors.append(f"Fila {row.row_number}: no tiene cuenta asignada.")
                skipped += 1
                continue
            if account_id not in valid_account_ids:
                errors.append(f"Fila {row.row_number}: la cuenta indicada no pertenece a tu familia.")
                skipped += 1
                continue

            if not row.date or row.amount is None:
                errors.append(f"Fila {row.row_number}: falta la fecha o el importe.")
                skipped += 1
                continue

            data = {
                "description": row.description or row.merchant or "Importado del banco",
                "amount": abs(float(row.amount)),
                "type": row.type,
                # A mediodía: a medianoche UTC en Colombia aún es el día anterior.
                "date": f"{row.date[:10]}T12:00:00+00:00",
                "category_id": row.category_id or request.default_category_id,
                "account_id": str(account_id),
                "user_id": str(user_id),
                "family_id": str(family_id),
                "merchant": row.merchant,
                "import_hash": row.import_hash,
                "source": "import",
            }
            pending.append((row.row_number, data))

        created_ids, insert_errors = await self._insert_all(pending)
        errors.extend(insert_errors)
        skipped += len(pending) - len(created_ids)

        # Lo que está en la app pero no llegó en el archivo del banco NO se borra:
        # solo se informa para revisión manual.
        missing = await self._find_missing_in_bank(created_ids, family_id)

        return ImportCommitResponse(
            created=len(created_ids),
            skipped=skipped,
            transaction_ids=created_ids,
            errors=errors,
            missing_in_bank=missing,
        )

    # ------------------------------------------------------------------
    # Auxiliares
    # ------------------------------------------------------------------

    async def _get_usable_accounts(self, family_id: str, user_id: str) -> List[dict]:
        """Cuentas compartidas y propias; no las personales de otros miembros."""
        accounts = await self.repository.get_accounts_by_family(family_id)
        return [
            account for account in accounts
            if not account.get('user_id') or str(account['user_id']) == str(user_id)
        ]

    async def _insert_all(self, pending: List[Tuple[int, dict]]) -> Tuple[List[str], List[str]]:
        """Guarda por bloques. Devuelve (ids creados, errores)."""
        created: List[str] = []
        errors: List[str] = []
        for start in range(0, len(pending), INSERT_BATCH):
            batch = pending[start:start + INSERT_BATCH]
            try:
                created.extend(await self.repository.insert_transactions([data for _, data in batch]))
                continue
            except APIError as exc:
                # La base de datos rechazó el bloque entero: no quedó nada
                # guardado, así que se reintenta fila a fila para aislar el fallo.
                logger.warning("Bloque de importación rechazado: %s", exc)
            except Exception as exc:
                # Sin respuesta no se sabe si se guardó: repetir podría duplicar.
                logger.error("Importación interrumpida: %s", exc)
                errors.append(
                    f"Se perdió la conexión a partir de la fila {batch[0][0]}. "
                    "Vuelve a subir el archivo: lo que ya se guardó saldrá como duplicado."
                )
                break

            for row_number, data in batch:
                try:
                    created.extend(await self.repository.insert_transactions([data]))
                except Exception as exc:
                    logger.error("Error importando la fila %s: %s", row_number, exc)
                    errors.append(f"Fila {row_number}: no se pudo guardar.")
        return created, errors

    def _suggest_categories(self, rows: List[ImportRow], categories: List[dict]) -> None:
        """Propone una categoría por el texto cuando el banco no la trae."""
        matcher = CategoriesService(None)
        by_type = {
            kind: [c for c in categories if c.get('type') == kind]
            for kind in ('income', 'expense')
        }
        for row in rows:
            if row.category_id:
                continue
            text = ' '.join(filter(None, [row.merchant, row.description]))
            row.category_id, row.category_name = matcher.match_category(text, by_type.get(row.type, []))

    def _build_row(self, raw: Dict, category_by_name: Dict[str, dict], signed: bool = False) -> ImportRow:
        row_number = raw.get('_row_number', 0)

        date_iso = parse_date(raw.get('date'))
        amount = parse_amount(raw.get('amount'))
        description = (raw.get('description') or '').strip() or None
        merchant, description = normalize_merchant(description, raw.get('merchant'))

        row_type = infer_type(amount, raw.get('type'), description or merchant, signed)

        category_id = None
        category_name = None
        raw_category = (raw.get('category') or '').strip()
        if raw_category:
            found = category_by_name.get(raw_category.lower())
            if found and found.get('type') in (None, row_type):
                category_id = found['id']
                category_name = found['name']

        warnings: List[str] = []
        if not date_iso:
            warnings.append("No se pudo interpretar la fecha.")
        if amount is None:
            warnings.append("No se pudo interpretar el importe.")
        if not description and not merchant:
            warnings.append("La fila no tiene descripción.")

        status = 'invalid' if (not date_iso or amount is None) else 'new'
        if status == 'invalid':
            warnings.append("Fila inválida: se omite.")

        return ImportRow(
            row_number=row_number,
            date=date_iso,
            description=description,
            merchant=merchant,
            amount=amount,
            type=row_type,
            category_id=category_id,
            category_name=category_name,
            import_hash=compute_import_hash(date_iso, amount, merchant),
            status=status,
            selected=(status == 'new'),
            warnings=warnings,
        )

    async def _mark_duplicates(self, rows: List[ImportRow], family_id: str):
        """Compara las filas del archivo contra los movimientos ya registrados."""
        valid_rows = [r for r in rows if r.date and r.amount is not None]
        if not valid_rows:
            return

        oldest = min(r.date for r in valid_rows)
        since = (datetime.fromisoformat(oldest) - timedelta(days=DUPLICATE_LOOKBACK_DAYS)).isoformat()

        try:
            existing = await self.repository.get_existing_movements(family_id, since)
        except Exception as exc:
            logger.warning(f"No se pudo consultar los movimientos existentes: {exc}")
            for row in valid_rows:
                row.status = 'conflict'
                row.selected = False
                row.duplicate_reason = 'No se pudo comprobar si ya estaba registrado.'
            return

        by_hash: Dict[str, dict] = {}
        by_key: Dict[Tuple, dict] = {}
        by_day: Dict[Tuple, List[dict]] = {}
        for tx in existing:
            if tx.get('import_hash'):
                by_hash[tx['import_hash']] = tx
            # En la app el importe se guarda siempre en positivo; en el extracto
            # los gastos pueden venir en negativo. Se comparan sin signo.
            day = (str(tx.get('date'))[:10], round(abs(float(tx.get('amount') or 0)), 2))
            by_key.setdefault((*day, (tx.get('merchant') or '').lower().strip()), tx)
            by_day.setdefault(day, []).append(tx)

        for row in valid_rows:
            if row.import_hash and row.import_hash in by_hash:
                row.status = 'duplicate'
                row.duplicate_of = str(by_hash[row.import_hash].get('id'))
                row.duplicate_reason = 'Coincide con un movimiento ya importado.'
                row.selected = False
                continue

            day = (row.date, round(abs(float(row.amount)), 2))
            match = by_key.get((*day, (row.merchant or '').lower().strip()))
            if match and _same_direction(match, row):
                row.status = 'duplicate'
                row.duplicate_of = str(match.get('id'))
                row.duplicate_reason = 'Ya existe un movimiento con la misma fecha, importe y comercio.'
                row.selected = False
                continue

            # Mismo importe y fecha, pero comercio distinto: posible conflicto.
            similar = next((tx for tx in by_day.get(day, []) if _same_direction(tx, row)), None)
            if similar:
                row.status = 'conflict'
                name = similar.get('description') or similar.get('merchant') or 'sin descripción'
                row.duplicate_reason = f'Ya registraste «{name}» ese día por el mismo valor. ¿Es el mismo?'
                row.selected = False

    async def _find_missing_in_bank(self, created_ids: List[str], family_id: str) -> List[dict]:
        """Movimientos registrados en la app que no vinieron en el archivo.

        NO se borran: se listan para que el usuario decida.
        """
        try:
            existing = await self.repository.get_existing_movements(family_id, None)
        except Exception:
            return []

        missing = []
        for tx in existing:
            if str(tx.get('id')) in created_ids:
                continue
            # Solo se reportan los que son suspectos: los que ya estaban
            # marcados como 'import' y no volvieron a aparecer en el archivo.
            if tx.get('source') == 'import' and tx.get('import_hash'):
                missing.append({
                    "id": str(tx.get('id')),
                    "date": str(tx.get('date'))[:10],
                    "description": tx.get('description'),
                    "amount": tx.get('amount'),
                    "note": "Estaba en la app pero no en el archivo del banco. No se ha borrado.",
                })
        return missing[:200]


def _same_direction(tx: dict, row: ImportRow) -> bool:
    """Un ingreso y un gasto del mismo valor no son el mismo movimiento."""
    return tx.get('type') not in ('income', 'expense') or tx['type'] == row.type


def _looks_like_ofx(content: bytes) -> bool:
    head = content[:2048].upper()
    return b'<OFX' in head or b'OFXHEADER' in head
