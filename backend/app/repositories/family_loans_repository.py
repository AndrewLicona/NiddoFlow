from app.repositories.base import BaseRepository


class FamilyLoansRepository(BaseRepository):
    """Las reglas viven en la base de datos: firma, saldos y préstamo cambian juntos."""

    def call(self, function: str, params: dict):
        return self.db.rpc(function, params).execute().data
