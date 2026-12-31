'use client';

import React, { useMemo } from 'react';
import DonutBreakdown from './DonutBreakdown';

interface Transaction {
    id: string;
    amount: number;
    user_id?: string;
    user_name?: string;
    type: 'income' | 'expense' | 'transfer';
}

interface Profile {
    id: string;
    full_name: string | null;
}

/** Gasto por miembro tal como lo devuelve el servidor (`/insights`). */
export type MemberDatum = {
    name: string;
    value: number;
};

interface Props {
    /** Datos del servidor. Si no se pasan, se calculan desde `transactions`. */
    data?: MemberDatum[];
    transactions?: Transaction[];
    profiles?: Profile[];
    showValues?: boolean;
}

const UserExpensesPieChart: React.FC<Props> = ({ data, transactions, profiles, showValues }) => {
    const chartData = useMemo<MemberDatum[]>(() => {
        if (data) return [...data].sort((a, b) => b.value - a.value);

        // Respaldo para las pantallas que aún no consumen `/insights`.
        const userMap: Record<string, number> = {};
        const profileMap: Record<string, string> = {};

        profiles?.forEach(p => {
            profileMap[p.id] = p.full_name || 'Usuario';
        });

        (transactions ?? [])
            .filter(t => t.type === 'expense')
            .forEach(t => {
                // Use profile map if available, otherwise user_name from transaction, or default
                const name = (profiles && profiles.length > 0 && t.user_id && profileMap[t.user_id])
                    ? profileMap[t.user_id]
                    : t.user_name || 'Desconocido';
                userMap[name] = (userMap[name] || 0) + Number(t.amount);
            });

        return Object.entries(userMap).map(([name, value]) => ({
            name,
            value,
        })).sort((a, b) => b.value - a.value);
    }, [data, transactions, profiles]);

    return <DonutBreakdown data={chartData} empty="No hay gastos de integrantes para mostrar." others="Otras personas" showValues={showValues} />;
};

export default UserExpensesPieChart;
