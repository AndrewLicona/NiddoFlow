'use client'

import { useState, useMemo } from 'react'
import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend,
    ResponsiveContainer
} from 'recharts'
import { EXPENSE_COLOR, INCOME_COLOR } from '../lib/chartColors'
import { AXIS, GRID, TOOLTIP, shortMoney } from '../lib/chartStyle'
import { Typography } from '@/components/ui/atoms/Typography'
import { formatCurrency } from '@/utils/format'
import { startOfMonth, endOfMonth, subMonths, format, parseISO, isWithinInterval } from 'date-fns'
import { es } from 'date-fns/locale'
import { Calendar as CalendarIcon, TrendingUp } from 'lucide-react'

interface Transaction {
    id: string
    amount: number
    type: 'income' | 'expense' | 'transfer'
    date: string
    description?: string
}

interface TrendPoint {
    date: string;
    income: number;
    expense: number;
}

interface Props {
    transactions?: Transaction[]
    data?: TrendPoint[] // Pre-aggregated data from backend
}

type Granularity = 'daily' | 'monthly'

export default function FinanceTrendChart({ transactions = [], data: preAggregatedData }: Props) {
    const [granularity, setGranularity] = useState<Granularity>('monthly')
    const [dateRange, setDateRange] = useState({
        start: startOfMonth(subMonths(new Date(), 5)).toISOString().split('T')[0], // Last 6 months
        end: endOfMonth(new Date()).toISOString().split('T')[0]
    })

    const data = useMemo(() => {
        if (preAggregatedData && preAggregatedData.length > 0) {
            return preAggregatedData.map(item => ({
                ...item,
                displayDate: format(parseISO(item.date + '-01'), 'MMM yyyy', { locale: es })
            }))
        }

        const start = new Date(dateRange.start)
        const end = new Date(dateRange.end)
        // ... rest of the existing logic for raw transactions ...
        const filtered = transactions.filter(t => isWithinInterval(parseISO(t.date), { start, end }))
        const grouped: Record<string, { date: string, income: number, expense: number }> = {}

        const getGroupKey = (dateStr: string) => {
            const date = parseISO(dateStr)
            if (granularity === 'daily') return format(date, 'yyyy-MM-dd')
            return format(date, 'yyyy-MM')
        }

        filtered.forEach(t => {
            const key = getGroupKey(t.date)
            if (!grouped[key]) {
                grouped[key] = { date: key, income: 0, expense: 0 }
            }
            if (t.type === 'income') grouped[key].income += Number(t.amount)
            if (t.type === 'expense') grouped[key].expense += Number(t.amount)
        })

        return Object.values(grouped).sort((a, b) => a.date.localeCompare(b.date)).map(item => ({
            ...item,
            displayDate: granularity === 'daily'
                ? format(parseISO(item.date), 'd MMM', { locale: es })
                : format(parseISO(item.date + '-01'), 'MMM yyyy', { locale: es })
        }))
    }, [transactions, preAggregatedData, granularity, dateRange])

    // Empty State Check
    if (!transactions || transactions.length === 0) {
        return (
            <div className="h-[300px] w-full flex flex-col items-center justify-center text-center p-6 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-800">
                <div className="p-4 bg-indigo-50 dark:bg-indigo-900/20 rounded-full mb-3">
                    <TrendingUp size={32} className="text-indigo-300" />
                </div>
                <Typography variant="h3" className="text-slate-500 font-bold mb-1">Sin datos suficientes</Typography>
                <Typography variant="small" className="text-slate-400">Registra tus primeros ingresos y gastos para ver la tendencia financiera.</Typography>
            </div>
        )
    }

    return (
        <div className="space-y-4">
            {!preAggregatedData && (
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                    <div className="flex space-x-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                        <button
                            onClick={() => setGranularity('daily')}
                            className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${granularity === 'daily'
                                ? 'bg-white dark:bg-slate-700 text-indigo-600 shadow-sm'
                                : 'text-slate-500 hover:text-slate-700'
                                }`}
                        >
                            Diario
                        </button>
                        <button
                            onClick={() => setGranularity('monthly')}
                            className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${granularity === 'monthly'
                                ? 'bg-white dark:bg-slate-700 text-indigo-600 shadow-sm'
                                : 'text-slate-500 hover:text-slate-700'
                                }`}
                        >
                            Mensual
                        </button>
                    </div>

                    <div className="flex items-center space-x-2">
                        <div className="relative">
                            <input
                                type="date"
                                value={dateRange.start}
                                onChange={(e) => setDateRange(prev => ({ ...prev, start: e.target.value }))}
                                className="pl-8 pr-2 py-1 text-xs font-bold bg-slate-100 dark:bg-slate-800 rounded-lg border-none focus:ring-2 focus:ring-indigo-500 outline-none text-slate-600"
                            />
                            <CalendarIcon size={12} className="absolute left-2.5 top-2 text-slate-400" />
                        </div>
                        <span className="text-slate-300">-</span>
                        <div className="relative">
                            <input
                                type="date"
                                value={dateRange.end}
                                onChange={(e) => setDateRange(prev => ({ ...prev, end: e.target.value }))}
                                className="pl-8 pr-2 py-1 text-xs font-bold bg-slate-100 dark:bg-slate-800 rounded-lg border-none focus:ring-2 focus:ring-indigo-500 outline-none text-slate-600"
                            />
                            <CalendarIcon size={12} className="absolute left-2.5 top-2 text-slate-400" />
                        </div>
                    </div>
                </div>
            )}

            <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <CartesianGrid {...GRID} />
                        <XAxis dataKey="displayDate" {...AXIS} minTickGap={16} />
                        <YAxis {...AXIS} width={64} tickFormatter={shortMoney} />
                        <Tooltip {...TOOLTIP} formatter={(value: number | undefined) => formatCurrency(value ?? 0)} />
                        <Legend verticalAlign="top" align="left" iconType="circle" iconSize={10} height={32} formatter={(value) => <span className="text-sm text-muted-foreground">{value}</span>} />
                        <Area type="linear" dataKey="income" name="Ingresos" stroke={INCOME_COLOR} strokeWidth={2.5} fill={INCOME_COLOR} fillOpacity={0.1} dot={data.length === 1} activeDot={{ r: 5 }} />
                        <Area type="linear" dataKey="expense" name="Gastos" stroke={EXPENSE_COLOR} strokeWidth={2.5} fill={EXPENSE_COLOR} fillOpacity={0.1} dot={data.length === 1} activeDot={{ r: 5 }} />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
        </div>
    )
}
