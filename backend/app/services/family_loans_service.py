from app.models.family_loan import FamilyLoanCreate, FamilyLoanPayment, FamilyLoanSignature
from app.repositories.family_loans_repository import FamilyLoansRepository


class FamilyLoansService:
    def __init__(self, repository: FamilyLoansRepository):
        self.repository = repository

    def list(self, user_id: str) -> list:
        return self.repository.call('list_family_loans', {'p_user_id': user_id}) or []

    def create(self, user_id: str, loan: FamilyLoanCreate) -> dict:
        loan_id = self.repository.call('create_family_loan', {
            'p_user_id': user_id,
            'p_loan_id': str(loan.id),
            'p_account_id': str(loan.account_id),
            'p_borrower_id': str(loan.borrower_id),
            'p_reason': loan.reason,
            'p_principal': str(loan.principal),
            'p_interest_rate': str(loan.interest_rate),
            'p_late_rate': str(loan.late_rate),
            'p_installments': loan.installments,
            'p_frequency': loan.frequency,
            'p_first_due_date': loan.first_due_date.isoformat(),
        })
        return {'id': loan_id}

    def sign(self, user_id: str, loan_id: str, data: FamilyLoanSignature) -> dict:
        status = self.repository.call('sign_family_loan', {
            'p_user_id': user_id,
            'p_loan_id': loan_id,
            'p_signature': data.signature,
            'p_borrower_account_id': str(data.borrower_account_id) if data.borrower_account_id else None,
        })
        return {'status': status}

    def decline(self, user_id: str, loan_id: str) -> dict:
        status = self.repository.call('decline_family_loan', {'p_user_id': user_id, 'p_loan_id': loan_id})
        return {'status': status}

    def pay(self, user_id: str, loan_id: str, payment: FamilyLoanPayment) -> dict:
        remaining = self.repository.call('pay_family_loan', {
            'p_user_id': user_id,
            'p_loan_id': loan_id,
            'p_account_id': str(payment.account_id),
            'p_amount': str(payment.amount),
            'p_payment_id': str(payment.id),
        })
        return {'remaining': remaining}
