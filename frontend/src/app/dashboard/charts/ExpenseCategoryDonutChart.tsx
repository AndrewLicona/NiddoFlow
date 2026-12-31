'use client';

import React, { useMemo } from 'react';
import DonutBreakdown from './DonutBreakdown';

interface Transaction {
    id: string;
    amount: number;
    category_name?: string;
    categories?: { name: string } | null;
    type: 'income' | 'expense' | 'transfer';
}

/** Desglose por categoría tal como lo devuelve el servidor (`/insights`). */
export type CategoryDatum = {
    name: string;
    value: number;
};

interface Props {
    /** Datos del servidor. Si no se pasan, se calculan desde `transactions`. */
    data?: CategoryDatum[];
    transactions?: Transaction[];
    showValues?: boolean;
}

const ExpenseCategoryDonutChart: React.FC<Props> = ({ data, transactions, showValues }) => {
    const chartData = useMemo<CategoryDatum[]>(() => {
        if (data) return [...data].sort((a, b) => b.value - a.value);

        // Respaldo para las pantallas que aún no consumen `/insights`.
        const map: Record<string, number> = {};
        (transactions ?? [])
            .filter(t => t.type === 'expense')
            .forEach(t => {
                const catName = t.category_name || t.categories?.name || 'Otros';
                map[catName] = (map[catName] || 0) + Number(t.amount);
            });

        return Object.entries(map)
            .map(([name, value]) => ({ name, value }))
            .sort((a, b) => b.value - a.value);
    }, [data, transactions]);

    return <DonutBreakdown data={chartData} empty="No hay gastos para mostrar." others="Otras categorías" showValues={showValues} />;
};

export default ExpenseCategoryDonutChart;
