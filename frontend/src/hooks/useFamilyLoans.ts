"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { familyLoansApi, type FamilyLoanPayload } from "@/lib/api/familyLoans.api";

export function useFamilyLoans() {
    const queryClient = useQueryClient();
    const { data, isLoading, error } = useQuery({ queryKey: ["family-loans"], queryFn: familyLoansApi.list });

    // Firmar puede entregar el dinero, así que también cambian saldos e historial.
    const onSuccess = () => Promise.all(
        ["family-loans", "payment-receipts", "accounts", "transactions", "dashboard"].map(key => queryClient.invalidateQueries({ queryKey: [key] }))
    );

    return {
        loans: data ?? [],
        isLoading,
        error,
        createLoan: useMutation({ mutationFn: (loan: FamilyLoanPayload) => familyLoansApi.create(loan), onSuccess }),
        signLoan: useMutation({
            mutationFn: ({ id, ...data }: { id: string; signature: string; borrower_account_id?: string }) => familyLoansApi.sign(id, data),
            onSuccess,
        }),
        declineLoan: useMutation({ mutationFn: (id: string) => familyLoansApi.decline(id), onSuccess }),
        payLoan: useMutation({
            mutationFn: ({ loanId, ...data }: { loanId: string; id: string; account_id: string; amount: number }) => familyLoansApi.pay(loanId, data),
            onSuccess,
        }),
    };
}
