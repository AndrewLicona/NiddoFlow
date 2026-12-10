from datetime import datetime
from typing import List, Optional
from app.services.base import BaseService
from app.repositories.accounts_repository import AccountsRepository

class AccountsService(BaseService):
    def __init__(self, repository: AccountsRepository):
        super().__init__(repository)

    async def get_my_accounts(self, user_id: str):
        profile_res = self.repository.get_user_profile(user_id)
        if not profile_res.data:
            return []

        family_id = profile_res.data[0].get('family_id')

        if not family_id:
            res = self.repository.get_accounts_by_user(user_id)
            return res.data or []

        res = self.repository.get_accounts_by_family(family_id)
        all_accounts = res.data or []

        return [
            self._with_card_balance(acc) for acc in all_accounts
            if acc['type'] == 'joint' or (acc['type'] == 'personal' and acc['user_id'] == str(user_id))
        ]

    @staticmethod
    def _with_card_balance(account: dict) -> dict:
        if account.get('kind') == 'credit_card':
            return {**account, 'balance': account['card_balance']}
        return account

    async def create_account(self, user_id: str, account_data: dict):
        profile_res = self.repository.get_user_profile(user_id)
        if not profile_res.data or not profile_res.data[0].get('family_id'):
             raise Exception("User does not belong to a family")

        family_id = profile_res.data[0]['family_id']

        data = {**account_data}
        data['family_id'] = family_id
        if data.get('type') == 'personal':
            data['user_id'] = str(user_id)
        else:
            data['user_id'] = None

        kind = data.pop('kind', 'cash')
        opening_debt = data.pop('opening_debt', 0)
        credit_limit = data.pop('credit_limit', None)
        statement_day = data.pop('statement_day', None)
        payment_day = data.pop('payment_day', None)
        if kind == 'credit_card':
            data.update(kind=kind, balance=0, card_balance=str(-opening_debt), credit_limit=str(credit_limit),
                        statement_day=statement_day, payment_day=payment_day)
            result = self.repository.create_account(data)
            if not result.data:
                raise ValueError('No se pudo crear la tarjeta')
            return self._with_card_balance(result.data[0])

        initial_balance = float(data.get('balance', 0) or 0)
        # Set initial account balance to 0 in DB if we record a "Saldo Inicial" transaction,
        # so the database trigger sets the balance once via the transaction.
        data['balance'] = 0

        res = self.repository.create_account(data)
        if not res.data:
            raise Exception("Failed to create account")

        new_account = res.data[0]

        if initial_balance > 0:
            tx_data = {
                "family_id": family_id,
                "user_id": str(user_id),
                "account_id": str(new_account['id']),
                "category_id": None,
                "description": "Saldo Inicial",
                "amount": initial_balance,
                "type": "income",
                "date": datetime.utcnow().isoformat()
            }
            self.repository.create_transaction(tx_data)
            new_account['balance'] = initial_balance

        return new_account

    async def pay_credit_card(self, user_id: str, card_id: str, payment):
        result = self.repository.pay_credit_card({
            'p_user_id': user_id,
            'p_card_id': card_id,
            'p_account_id': str(payment.account_id),
            'p_amount': str(payment.amount),
            'p_payment_id': str(payment.id),
            'p_reverse_payment_id': str(payment.reverse_payment_id) if payment.reverse_payment_id else None,
        })
        return {'id': result.data}
