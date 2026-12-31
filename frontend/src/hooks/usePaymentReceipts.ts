"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { paymentReceiptsApi } from "@/lib/api/paymentReceipts.api";

export function usePaymentReceipts() {
    const queryClient = useQueryClient();
    const { data, error } = useQuery({ queryKey: ["payment-receipts"], queryFn: paymentReceiptsApi.list });

    return {
        receipts: data ?? [],
        error,
        signReceipt: useMutation({
            mutationFn: ({ id, signature }: { id: string; signature: string }) => paymentReceiptsApi.sign(id, signature),
            onSuccess: () => queryClient.invalidateQueries({ queryKey: ["payment-receipts"] }),
        }),
    };
}
