'use client';

import { useMemo } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCurrency } from '@/utils/format';
import { localDate } from '@/utils/date';
import { EXPENSE_COLOR, OTHER_COLOR } from '../lib/chartColors';
import { AXIS, GRID, TOOLTIP, shortMoney } from '../lib/chartStyle';
import { ChartMessage } from './ChartMessage';

interface Transaction { amount: number; date: string; type: 'income' | 'expense' | 'transfer' }

/** Gasto acumulado día a día: este mes frente al anterior. */
const buildData = (transactions: Transaction[]) => {
    const now = new Date();
    const today = now.getDate();
    const thisMonth = localDate(now).slice(0, 7);
    const lastMonth = localDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7);
    const lastMonthDays = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    const days = Math.max(lastMonthDays, new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate());

    const spent: Record<string, number> = {};
    for (const tx of transactions) {
        if (tx.type !== 'expense') continue;
        const day = tx.date.slice(0, 10);
        spent[day] = (spent[day] ?? 0) + Number(tx.amount);
    }
    let current = 0;
    let previous = 0;
    return Array.from({ length: days }, (_, index) => {
        const day = index + 1;
        const suffix = String(day).padStart(2, '0');
        current += spent[`${thisMonth}-${suffix}`] ?? 0;
        previous += spent[`${lastMonth}-${suffix}`] ?? 0;
        return { day, current: day <= today ? current : null, previous: day <= lastMonthDays ? previous : null };
    });
};

export default function ExpensesAreaChart({ transactions }: { transactions: Transaction[] }) {
    const data = useMemo(() => buildData(transactions), [transactions]);
    if (!data.some(row => row.current || row.previous)) return <ChartMessage>No hay gastos este mes ni el anterior.</ChartMessage>;

    return (
        <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid {...GRID} />
                <XAxis dataKey="day" {...AXIS} minTickGap={24} />
                <YAxis {...AXIS} width={64} tickFormatter={shortMoney} />
                <Tooltip {...TOOLTIP} labelFormatter={day => `Hasta el día ${day}`} formatter={(value: number | undefined) => formatCurrency(value ?? 0)} />
                <Legend verticalAlign="top" align="left" iconType="plainline" height={32} formatter={value => <span className="text-sm text-muted-foreground">{value}</span>} />
                <Line dataKey="current" name="Este mes" type="linear" stroke={EXPENSE_COLOR} strokeWidth={2.5} dot={false} activeDot={{ r: 5 }} />
                <Line dataKey="previous" name="Mes anterior" type="linear" stroke={OTHER_COLOR} strokeWidth={2} strokeDasharray="5 4" dot={false} activeDot={{ r: 4 }} />
            </LineChart>
        </ResponsiveContainer>
    );
}
