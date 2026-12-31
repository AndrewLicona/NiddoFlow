import { fetchWithAuth } from "./client";

export interface Signature {
    user_id: string;
    name: string;
    signature: string | null;
    signed_at: string | null;
    /** Solo en préstamos: un recibo no se rechaza, el pago ya está hecho. */
    rejected_at?: string | null;
}

/** Recibo de un pago de deuda o de un abono a un préstamo familiar. */
export interface PaymentReceipt {
    id: string;
    debt_id: string | null;
    loan_id: string | null;
    concept: string;
    amount: number;
    paid_on: string;
    paid_by_name: string;
    can_sign: boolean;
    signatures: Signature[];
}

export const paymentReceiptsApi = {
    list: (): Promise<PaymentReceipt[]> => fetchWithAuth("/payment-receipts/"),
    sign: (id: string, signature: string) =>
        fetchWithAuth(`/payment-receipts/${id}/sign`, { method: "POST", body: JSON.stringify({ signature }) }),
};
