'use client';

import React, { useState, useMemo } from 'react';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    Tooltip,
    Legend,
    CartesianGrid,
    ResponsiveContainer,
} from 'recharts';
import { Segmented } from '@/components/ui/molecules/Segmented';
import { formatCurrency } from '@/utils/format';
import { EXPENSE_COLOR, INCOME_COLOR } from '../lib/chartColors';
import { AXIS, GRID, TOOLTIP, shortDate, shortMoney } from '../lib/chartStyle';
import { ChartMessage } from './ChartMessage';

interface Transaction {
    id: string;
    amount: number;
    category?: string;
    date: string; // ISO string
    type: 'income' | 'expense' | 'transfer';
}

interface Props {
    transactions: Transaction[];
}

const aggregateMonthly = (transactions: Transaction[]) => {
    const map: Record<string, { income: number; expense: number }> = {};
    transactions.forEach((tx) => {
        if (tx.type === 'transfer') return; // no es ingreso ni gasto
        const month = tx.date.slice(0, 7); // YYYY-MM
        if (!map[month]) {
            map[month] = { income: 0, expense: 0 };
        }
        if (tx.type === 'income') {
            map[month].income += Number(tx.amount);
        } else {
            map[month].expense += Number(tx.amount);
        }
    });
    return Object.entries(map)
        .map(([label, values]) => ({ label, income: values.income, expense: values.expense }))
        .sort((a, b) => a.label.localeCompare(b.label));
};

const aggregateDaily = (transactions: Transaction[]) => {
    const map: Record<string, { income: number; expense: number }> = {};
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    transactions.forEach((tx) => {
        if (tx.type === 'transfer') return; // no es ingreso ni gasto
        const txDate = new Date(tx.date);
        if (txDate >= thirtyDaysAgo) {
            const day = tx.date.slice(0, 10); // YYYY-MM-DD
            if (!map[day]) {
                map[day] = { income: 0, expense: 0 };
            }
            if (tx.type === 'income') {
                map[day].income += Number(tx.amount);
            } else {
                map[day].expense += Number(tx.amount);
            }
        }
    });
    return Object.entries(map)
        .map(([label, values]) => ({ label, income: values.income, expense: values.expense }))
        .sort((a, b) => a.label.localeCompare(b.label));
};

const IncomeExpenseBarChart: React.FC<Props> = ({ transactions }) => {
    const [view, setView] = useState<'daily' | 'monthly'>('daily');

    const data = useMemo(() => {
        return view === 'daily' ? aggregateDaily(transactions) : aggregateMonthly(transactions);
    }, [transactions, view]);

    return (
        <div className="flex h-full flex-col gap-4">
            <Segmented label="Agrupar por" value={view} onChange={setView} options={[{ value: 'daily', label: 'Últimos 30 días' }, { value: 'monthly', label: 'Por mes' }]} />
            <div className="min-h-0 flex-1">
                {data.length === 0 ? <ChartMessage>No hay ingresos ni gastos en este período.</ChartMessage> : (
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data} margin={{ top: 0, right: 8, left: 0, bottom: 0 }} barGap={2}>
                            <CartesianGrid {...GRID} />
                            <XAxis dataKey="label" {...AXIS} minTickGap={16} tickFormatter={shortDate} />
                            <YAxis {...AXIS} width={64} tickFormatter={shortMoney} />
                            <Tooltip {...TOOLTIP} labelFormatter={label => shortDate(String(label))} formatter={(value: number | undefined) => formatCurrency(value ?? 0)} />
                            <Legend verticalAlign="top" align="left" iconType="circle" iconSize={10} height={32} formatter={(value) => <span className="text-sm text-muted-foreground">{value}</span>} />
                            <Bar dataKey="income" name="Ingresos" fill={INCOME_COLOR} radius={[4, 4, 0, 0]} maxBarSize={24} />
                            <Bar dataKey="expense" name="Gastos" fill={EXPENSE_COLOR} radius={[4, 4, 0, 0]} maxBarSize={24} />
                        </BarChart>
                    </ResponsiveContainer>
                )}
            </div>
        </div>
    );
};

export default IncomeExpenseBarChart;
