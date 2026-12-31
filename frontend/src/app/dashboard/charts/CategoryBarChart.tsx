// src/app/dashboard/charts/CategoryBarChart.tsx
'use client';

import React, { useMemo } from 'react';
import { formatCurrency } from '@/utils/format';
import { BALANCE_COLOR } from '../lib/chartColors';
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

    // Es un ranking: solo categorías reales, sin juntar el resto en una barra.
    const rows = chartData.filter(item => item.amount > 0).slice(0, 7);
    if (!rows.length) return <ChartMessage>No hay gastos para mostrar.</ChartMessage>;
    const max = rows[0].amount;

    return (
        <ul className="space-y-4">
            {rows.map(row => (
                <li key={row.category}>
                    <div className="mb-1 flex justify-between gap-3 text-sm">
                        <span className="truncate">{row.category}</span>
                        <strong className="shrink-0 tabular-nums">{formatCurrency(row.amount)}</strong>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-foreground/10" aria-hidden="true">
                        <div className="h-full rounded-full" style={{ width: `${row.amount * 100 / max}%`, backgroundColor: BALANCE_COLOR }} />
                    </div>
                </li>
            ))}
        </ul>
    );
};

export default CategoryBarChart;
