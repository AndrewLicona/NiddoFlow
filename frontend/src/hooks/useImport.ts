"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { importApi, ImportPreview, ImportRow } from "@/lib/api/import.api";

/** Las filas repetidas o ilegibles no se pueden importar; las dudosas, sí. */
export const canImport = (row: ImportRow) => row.status === "new" || row.status === "conflict";

/**
 * Importador de movimientos bancarios.
 *
 * El flujo es deliberadamente de dos pasos: primero se analiza el archivo
 * (`preview`, que no escribe nada) y el usuario revisa; solo después se
 * confirman las filas (`commit`).
 */
export function useImport() {
    const queryClient = useQueryClient();
    const [preview, setPreview] = useState<ImportPreview | null>(null);
    const [rows, setRows] = useState<ImportRow[]>([]);
    const [accountId, setAccountId] = useState("");

    const previewMutation = useMutation({
        mutationFn: (file: File) => importApi.preview(file),
        onSuccess: (data) => {
            setPreview(data);
            setRows(data.rows);
            // Con varias cuentas hay que elegir: acertar por casualidad mezclaría saldos.
            setAccountId(data.accounts.length === 1 ? data.accounts[0].id : "");
        },
    });

    const commitMutation = useMutation({
        mutationFn: () => importApi.commit(rows.filter((row) => row.selected && canImport(row)), accountId),
        onSuccess: () => {
            setPreview(null);
            setRows([]);
            for (const key of ["transactions", "accounts", "dashboard", "budgets", "insights"]) {
                queryClient.invalidateQueries({ queryKey: [key] });
            }
        },
    });

    /** Aplica un cambio a las filas que cumplan la condición. */
    const updateRows = (matches: (row: ImportRow) => boolean, patch: Partial<ImportRow>) =>
        setRows((current) => current.map((row) => (canImport(row) && matches(row) ? { ...row, ...patch } : row)));

    const reset = () => {
        setPreview(null);
        setRows([]);
        previewMutation.reset();
        commitMutation.reset();
    };

    return {
        preview,
        rows,
        updateRows,
        accountId,
        setAccountId,
        isAnalyzing: previewMutation.isPending,
        isImporting: commitMutation.isPending,
        error: previewMutation.error || commitMutation.error,
        result: commitMutation.data,
        analyze: (file: File) => {
            reset();
            previewMutation.mutate(file);
        },
        commit: () => commitMutation.mutate(),
        reset,
    };
}
