"""Acceso a datos del importador de movimientos bancarios."""

from typing import List, Optional

from fastapi.concurrency import run_in_threadpool

from app.repositories.base import BaseRepository

PAGE_SIZE = 1000


class ImportRepository(BaseRepository):

    async def get_user_profile(self, user_id: str):
        profile = await self.prisma.profile.find_unique(where={"id": user_id})
        return type('obj', (object,), {'data': [profile.dict()] if profile else []})

    async def get_accounts_by_family(self, family_id: str) -> List[dict]:
        res = self.db.table("accounts").select("*") \
            .eq("family_id", family_id).execute()
        return [account for account in res.data or [] if account.get('kind') != 'credit_card']

    async def get_categories_by_family(self, family_id: str) -> List[dict]:
        """Categorías visibles para la familia: las globales por defecto y las propias."""
        res = self.db.table("categories").select("id, name, type, icon, is_default, family_id") \
            .or_(f"is_default.eq.true,family_id.eq.{family_id}").execute()
        return res.data or []

    async def get_existing_movements(self, family_id: str, since_date: Optional[str]) -> List[dict]:
        """Movimientos ya registrados en la familia, para detectar duplicados.

        Se limita a un rango razonable de fechas: comparar contra el histórico
        completo sería caro y no aporta (un movimiento de hace dos años no
        puede ser el mismo que uno de hoy con el mismo importe).
        """
        query = self.db.table("transactions") \
            .select("id, date, amount, description, merchant, import_hash, type, account_id") \
            .eq("family_id", family_id)
        if not since_date:
            return (await run_in_threadpool(query.execute)).data or []

        # Supabase devuelve como mucho 1000 filas por consulta: sin paginar, un
        # movimiento repetido podría pasar por nuevo.
        query = query.gte("date", since_date).order("date").order("id")
        rows: List[dict] = []
        while True:
            page = (await run_in_threadpool(
                query.range(len(rows), len(rows) + PAGE_SIZE - 1).execute
            )).data or []
            rows.extend(page)
            if len(page) < PAGE_SIZE:
                return rows

    async def insert_transactions(self, rows: List[dict]) -> List[str]:
        """Inserta el bloque en una sola sentencia: o entra entero o no entra."""
        res = await run_in_threadpool(self.db.table("transactions").insert(rows).execute)
        return [str(row["id"]) for row in res.data or []]

    async def get_transaction_by_id(self, tx_id: str) -> Optional[dict]:
        res = self.db.table("transactions").select("*").eq("id", tx_id).limit(1).execute()
        return (res.data or [None])[0]
