import { fetchWithAuth } from "./client";

export type LoanStatus = "pending" | "active" | "paid" | "rejected" | "cancelled";
export type LoanFrequency = "weekly" | "biweekly" | "monthly";

export interface FamilyLoan {
    id: string;
    reason: string;
    status: LoanStatus;
    principal: number;
    /** Porcentaje único sobre el monto. */
    interest_rate: number;
    /** Porcentaje mensual sobre las cuotas atrasadas. */
    late_rate: number;
    agreed_total: number;
    installments: number;
    frequency: LoanFrequency;
    first_due_date: string;
    created_at: string;
    approved_at: string | null;
    source_name: string;
    borrower_name: string;
    is_borrower: boolean;
    can_cancel: boolean;
    can_sign: boolean;
    late_interest: number;
    paid: number;
    remaining: number;
    overdue: number;
    schedule: { number: number; due_date: string; amount: number; paid: number }[];
    signatures: { user_id: string; name: string; signature: string | null; signed_at: string | null; rejected_at: string | null }[];
    payments: { id: string; amount: number; paid_on: string }[];
}

export interface FamilyLoanPayload {
    id: string;
    account_id: string;
    borrower_id: string;
    reason: string;
    principal: number;
    interest_rate: number;
    late_rate: number;
    installments: number;
    frequency: LoanFrequency;
    first_due_date: string;
}

const post = (url: string, data: unknown = {}) => fetchWithAuth(url, { method: "POST", body: JSON.stringify(data) });

export const familyLoansApi = {
    list: (): Promise<FamilyLoan[]> => fetchWithAuth("/family-loans/"),
    create: (data: FamilyLoanPayload) => post("/family-loans/", data),
    sign: (id: string, data: { signature: string; borrower_account_id?: string }) => post(`/family-loans/${id}/sign`, data),
    decline: (id: string) => post(`/family-loans/${id}/decline`),
    pay: (id: string, data: { id: string; account_id: string; amount: number }) => post(`/family-loans/${id}/payments`, data),
};
