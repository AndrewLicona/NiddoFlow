// src/app/dashboard/charts/BalanceLineChart.tsx
'use client';

import React from 'react';
import {
    LineChart,
    Line,
    XAxis,
    YAxis,
    Tooltip,
    CartesianGrid,
    ResponsiveContainer,
} from 'recharts';
import { formatCurrency } from '@/utils/format';
import { BALANCE_COLOR } from '../lib/chartColors';
import { AXIS, GRID, TOOLTIP, shortDate, shortMoney } from '../lib/chartStyle';
import { ChartMessage } from './ChartMessage';

interface Account {
    id: string;
    balance: number;
    type: string;
    name?: string;
}
interface Transaction {
    id: string;
    amount: number;
    category?: string;
    date: string; // ISO string
    type: 'income' | 'expense' | 'transfer';
    account_id: string;
    target_account_id?: string | null;
}

interface Props {
    accounts: Account[];
    transactions: Transaction[];
}

// Build daily balance series from transactions
const buildBalanceData = (accounts: Account[], transactions: Transaction[]) => {
    const ids = new Set(accounts.map(account => account.id));
    const sorted = [...transactions].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    let cumulative = 0;
    const data: { date: string; balance: number }[] = [];
    sorted.forEach((tx) => {
        // Una transferencia solo cambia el balance si entra o sale de estas cuentas.
        if (tx.type === 'income') cumulative += tx.amount;
        else if (tx.type === 'expense') cumulative -= tx.amount;
        else {
            if (ids.has(tx.account_id)) cumulative -= tx.amount;
            if (tx.target_account_id && ids.has(tx.target_account_id)) cumulative += tx.amount;
        }
        // Un solo punto por día: el balance al cierre.
        const date = tx.date.slice(0, 10);
        if (data.at(-1)?.date === date) data[data.length - 1].balance = cumulative;
        else data.push({ date, balance: cumulative });
    });
    return data;
};

const BalanceLineChart: React.FC<Props> = ({ accounts, transactions }) => {
    const data = React.useMemo(() => buildBalanceData(accounts, transactions), [accounts, transactions]);

    if (!data.length) return <ChartMessage>Aún no hay movimientos en estas cuentas.</ChartMessage>;

    return (
        <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid {...GRID} />
                <XAxis dataKey="date" {...AXIS} minTickGap={32} tickFormatter={shortDate} />
                <YAxis {...AXIS} width={64} tickFormatter={shortMoney} />
                <Tooltip {...TOOLTIP} labelFormatter={label => shortDate(String(label))} formatter={(value: number | undefined) => [formatCurrency(value ?? 0), 'Balance']} />
                <Line type="linear" dataKey="balance" stroke={BALANCE_COLOR} strokeWidth={2.5} dot={data.length === 1} activeDot={{ r: 5 }} />
            </LineChart>
        </ResponsiveContainer>
    );
};

export default BalanceLineChart;
