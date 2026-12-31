'use client';

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { formatCurrency } from '@/utils/format';
import { CATEGORY_COLORS, OTHER_COLOR } from '../lib/chartColors';
import { TOOLTIP, topWithOthers } from '../lib/chartStyle';
import { ChartMessage } from './ChartMessage';

/** Partes de un total: anillo con el total al centro y lista con valores y porcentajes. */
export default function DonutBreakdown({ data, empty }: { data: { name: string; value: number }[]; empty: string }) {
    const rows = topWithOthers(data);
    if (!rows.length) return <ChartMessage>{empty}</ChartMessage>;

    const total = rows.reduce((sum, row) => sum + row.value, 0);
    const colorOf = (index: number) => rows[index].isOther ? OTHER_COLOR : CATEGORY_COLORS[index];

    return (
        <div className="flex h-full w-full flex-col gap-4">
            <div className="relative min-h-36 flex-1">
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <p className="text-xs text-muted-foreground">Total</p>
                    <p className="text-sm font-bold tabular-nums">{formatCurrency(total)}</p>
                </div>
                <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                        <Pie data={rows} dataKey="value" nameKey="name" innerRadius="74%" outerRadius="100%" paddingAngle={rows.length > 1 ? 2 : 0} startAngle={90} endAngle={-270} stroke="none">
                            {rows.map((row, index) => <Cell key={row.name} fill={colorOf(index)} />)}
                        </Pie>
                        <Tooltip {...TOOLTIP} wrapperStyle={{ zIndex: 1 }} formatter={(value: number | undefined) => formatCurrency(value ?? 0)} />
                    </PieChart>
                </ResponsiveContainer>
            </div>
            <ul className="space-y-1.5 text-sm">
                {rows.map((row, index) => (
                    <li key={row.name} className="flex items-center gap-2">
                        <i aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: colorOf(index) }} />
                        <span className="min-w-0 flex-1 truncate">{row.name}</span>
                        <span className="tabular-nums text-muted-foreground">{formatCurrency(row.value)}</span>
                        <strong className="w-11 text-right tabular-nums">{Math.round(row.value * 100 / total)} %</strong>
                    </li>
                ))}
            </ul>
        </div>
    );
}
