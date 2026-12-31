// src/app/dashboard/charts/CategoryBarChart.tsx
'use client';

import React, { useMemo } from 'react';
import { formatCurrency } from '@/utils/format';
import { BALANCE_COLOR } from '../lib/chartColors';
import { topWithOthers } from '../lib/chartStyle';
import { ChartMessage } from './ChartMessage';

interface Transaction {
    id: string;
    amount: number;
    category?: string;
    date: string;
    type: 'income' | 'expense' | 'transfer';
    category_name?: string;
    categories?: { name: string } | null;
}

/** Ranking por categoría tal como lo devuelve el servidor (`/insights`). */
export type CategoryBarDatum = {
    category: string;
    amount: number;
};

interface Props {
    /** Datos del servidor. Si no se pasan, se calculan desde `transactions`. */
    data?: CategoryBarDatum[];
    transactions?: Transaction[];
}

const CategoryBarChart: React.FC<Props> = ({ data, transactions }) => {
    const chartData = useMemo<CategoryBarDatum[]>(() => {
        if (data) return [...data].sort((a, b) => b.amount - a.amount);

        // Respaldo para las pantallas que aún no consumen `/insights`.
        const map: Record<string, number> = {};
        (transactions ?? [])
            .filter(t => t.type === 'expense')
            .forEach(t => {
                const catName = t.category_name || t.categories?.name || 'Varios';
                map[catName] = (map[catName] || 0) + Number(t.amount);
            });

        return Object.entries(map)
            .map(([category, amount]) => ({ category, amount }))
            .sort((a, b) => b.amount - a.amount);
    }, [data, transactions]);

    const rows = topWithOthers(chartData.map(item => ({ name: item.category, value: item.amount })));
    if (!rows.length) return <ChartMessage>No hay gastos para mostrar.</ChartMessage>;
    const max = Math.max(...rows.map(row => row.value));

    return (
        <ul className="flex h-full flex-col justify-start gap-3 overflow-y-auto pr-1">
            {rows.map(row => (
                <li key={row.name}>
                    <div className="mb-1 flex justify-between gap-3 text-sm">
                        <span className="truncate">{row.name}</span>
                        <strong className="shrink-0 tabular-nums">{formatCurrency(row.value)}</strong>
                    </div>
                    <div className="h-2.5 rounded-r bg-foreground/5" aria-hidden="true">
                        <div className="h-full rounded-r" style={{ width: `${row.value * 100 / max}%`, backgroundColor: BALANCE_COLOR }} />
                    </div>
                </li>
            ))}
        </ul>
    );
};

export default CategoryBarChart;
