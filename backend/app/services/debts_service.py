from datetime import datetime
from typing import List, Optional
from app.models.debt import DebtPayment
from app.services.base import BaseService
from app.repositories.debts_repository import DebtsRepository

class DebtsService(BaseService):
    def __init__(self, repository: DebtsRepository):
        super().__init__(repository)

    async def get_debts(self, user_id: str):
        profile_res = self.repository.get_user_profile(user_id)
        if not profile_res.data or not profile_res.data[0].get('family_id'):
            return []

        family_id = profile_res.data[0]['family_id']
        res = self.repository.get_debts_by_family(family_id)
        return res.data or []

    async def create_debt(self, user_id: str, debt_id_data: dict):
        # Implementation for creating debt without manual balance update since insert_transaction handles it via trigger
        profile_res = self.repository.get_user_profile(user_id)
        if not profile_res.data or not profile_res.data[0].get('family_id'):
            raise Exception("User not in a family")

        family_id = profile_res.data[0]['family_id']

        data = {**debt_id_data}
        data['family_id'] = family_id
        if data.get('due_date') and isinstance(data['due_date'], datetime):
            data['due_date'] = data['due_date'].isoformat()

        if not data.get('category_id'):
            default_name = 'Préstamos Recibidos' if data.get('type') == 'to_pay' else 'Préstamos Otorgados'
            cat_res = self.repository.get_default_category(default_name)
            if cat_res.data:
                data['category_id'] = cat_res.data[0]['id']

        res = self.repository.insert_debt(data)
        if not res.data:
            raise Exception("Failed to create debt")

        new_debt = res.data[0]
        account_id = data.get('account_id')

        if account_id:
            tx_type = 'income' if new_debt['type'] == 'to_pay' else 'expense'
            tx_data = {
                "family_id": family_id,
                "user_id": str(user_id),
                "account_id": str(account_id),
                "category_id": str(new_debt['category_id']) if new_debt.get('category_id') else None,
                "description": f"[{'PRESTAMO RECIBIDO' if new_debt['type'] == 'to_pay' else 'PRESTAMO OTORGADO'}] {new_debt['description']}",
                "amount": new_debt['total_amount'],
                "type": tx_type,
                "date": datetime.utcnow().isoformat()
            }
            self.repository.insert_transaction(tx_data)

        return new_debt

    async def update_debt(self, user_id: str, debt_id: str, updates: dict):
        profile_res = self.repository.get_user_profile(user_id)
        family_id = profile_res.data[0].get('family_id')
        res = self.repository.update_debt(debt_id, family_id, updates)
        if not res.data:
            raise Exception("Debt not found or unauthorized")
        return res.data[0]

    async def delete_debt(self, user_id: str, debt_id: str):
        profile_res = self.repository.get_user_profile(user_id)
        family_id = profile_res.data[0].get('family_id')
        self.repository.delete_debt(debt_id, family_id)
        return True

    def pay_debt(self, user_id: str, debt_id: str, payment: DebtPayment):
        """La base de datos mueve el dinero, baja la deuda y crea el recibo por firmar."""
        remaining = self.repository.pay_debt({
            "p_user_id": str(user_id),
            "p_debt_id": debt_id,
            "p_account_id": str(payment.accountId),
            "p_amount": str(payment.amount),
            "p_payment_id": str(payment.id),
            "p_category_id": str(payment.categoryId) if payment.categoryId else None,
            "p_description": payment.description,
            "p_receipt_url": payment.receiptUrl,
        })
        return {"status": "success", "new_remaining": remaining}
