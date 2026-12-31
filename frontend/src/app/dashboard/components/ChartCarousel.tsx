'use client'

import { useState, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ChevronLeft, ChevronRight, TrendingUp, PieChart, BarChart3, LineChart, AreaChart, Users, PiggyBank } from 'lucide-react'
import { Card } from '@/components/ui/molecules/Card'
import { useTransactions } from '@/hooks/useTransactions';
import { useAccounts } from '@/hooks/useAccounts';
import { useFamily } from '@/hooks/useFamily';
import { useInsights } from '@/hooks/useInsights';
import { currentMonthKey } from '@/lib/api/insights.api';
import { Loader2 } from 'lucide-react';
import { Segmented } from '@/components/ui/molecules/Segmented';
import { SCOPE_OPTIONS, selectScope, type AccountScope } from '@/utils/accountScope';
import dynamic from 'next/dynamic';

const FinanceTrendChart = dynamic(() => import('../charts/FinanceTrendChart'), {
    ssr: false,
    loading: () => <div className="w-full h-full animate-pulse bg-foreground/[0.02] rounded-3xl" />
})
const ExpenseDistributionChart = dynamic(() => import('../charts/ExpenseDistributionChart'), { ssr: false })
const BalanceLineChart = dynamic(() => import('../charts/BalanceLineChart'), { ssr: false })
const IncomeExpenseBarChart = dynamic(() => import('../charts/IncomeExpenseBarChart'), { ssr: false })
const CategoryBarChart = dynamic(() => import('../charts/CategoryBarChart'), { ssr: false })
const ExpensesAreaChart = dynamic(() => import('../charts/ExpensesAreaChart'), { ssr: false })
const UserExpensesPieChart = dynamic(() => import('../charts/UserExpensesPieChart'), { ssr: false })
const FamilySavingsChart = dynamic(() => import('../charts/FamilySavingsChart'), { ssr: false })



import { ChartEmptyState } from './ChartEmptyState';

// ... (existing imports)

interface Account { id: string; name: string; type: string; balance: number }
interface Transaction {
    id: string;
    amount: number;
    date: string;
    type: 'income' | 'expense' | 'transfer';
    account_id: string;
    target_account_id?: string | null;
}

export default function ChartCarousel() {
    const [scope, setScope] = useState<AccountScope>('joint');
    const { transactions: allTransactions, isLoading: txLoading } = useTransactions();
    const { accounts: allAccounts, isLoading: accountsLoading } = useAccounts();
    const { accounts, transactions } = useMemo(
        () => selectScope(allAccounts as Account[], allTransactions as Transaction[], scope),
        [allAccounts, allTransactions, scope]
    );
    const { isLoading: profilesLoading } = useFamily();
    const { byCategory, byMember, isLoading: insightsLoading } = useInsights(scope);
    const [page, setPage] = useState(0)

    // Helper to check if we have enough data to show interesting charts
    const hasData = allTransactions.length > 0 || allAccounts.length > 0;

    /**
     * Los desgloses por categoría y por miembro los calcula el servidor
     * (`/insights`) solo con las cuentas del ámbito elegido. Las tarjetas de
     * ingresos y gastos del mes suman los dos ámbitos.
     */
    const distributionData = useMemo(
        () => byCategory.map((c) => ({ name: c.category, value: Number(c.amount) })),
        [byCategory]
    );

    const trends = useMemo(() => {
        const months = new Map<string, { date: string; income: number; expense: number }>();
        const start = new Date();
        start.setMonth(start.getMonth() - 5, 1);
        const first = currentMonthKey(start);
        for (const tx of transactions) {
            const date = tx.date.slice(0, 7);
            if (date < first || (tx.type !== 'income' && tx.type !== 'expense')) continue;
            const month = months.get(date) ?? { date, income: 0, expense: 0 };
            month[tx.type] += Number(tx.amount);
            months.set(date, month);
        }
        return [...months.values()].sort((a, b) => a.date.localeCompare(b.date));
    }, [transactions]);

    const categoryRanking = useMemo(
        () => byCategory.map((c) => ({ category: c.category, amount: Number(c.amount) })),
        [byCategory]
    );

    const memberDistribution = useMemo(
        () => byMember.map((m) => ({ name: m.member, value: Number(m.amount) })),
        [byMember]
    );

    if (txLoading || accountsLoading || profilesLoading) {
        return (
            <Card variant="elevated" className="flex items-center justify-center min-h-[450px]">
                <Loader2 className="animate-spin text-indigo-600" size={40} />
            </Card>
        );
    }

    if (!hasData) {
        return <ChartEmptyState />;
    }

    const charts = [
        ...(scope === 'joint' ? [{
            id: 'savings',
            title: 'Ahorro por persona',
            icon: <PiggyBank className="text-blue-500" size={24} />,
            component: <FamilySavingsChart />
        }] : []),
        {
            id: 'trend',
            title: 'Ingresos y gastos por mes',
            icon: <TrendingUp className="text-indigo-500" size={24} />,
            component: <FinanceTrendChart data={trends} transactions={transactions} />
        },
        {
            id: 'distribution',
            title: 'En qué se gastó este mes',
            icon: <PieChart className="text-emerald-500" size={24} />,
            component: <ExpenseDistributionChart data={distributionData} />
        },
        {
            id: 'balance',
            title: 'Balance en el tiempo',
            icon: <LineChart className="text-blue-500" size={24} />,
            component: <BalanceLineChart accounts={accounts} transactions={transactions} />
        },
        {
            id: 'net-flow',
            title: 'Ingresos y gastos por día',
            icon: <BarChart3 className="text-orange-500" size={24} />,
            component: <IncomeExpenseBarChart transactions={transactions} />
        },
        {
            id: 'ranking',
            title: 'Categorías con más gasto',
            icon: <BarChart3 className="text-purple-500" size={24} />,
            component: <CategoryBarChart data={categoryRanking} />
        },
        {
            id: 'area',
            title: 'Gasto frente al mes anterior',
            icon: <AreaChart className="text-pink-500" size={24} />,
            component: <ExpensesAreaChart transactions={transactions} />
        },
        ...(scope === 'joint' ? [{
            id: 'users',
            title: 'Gastos por persona este mes',
            icon: <Users className="text-cyan-500" size={24} />,
            component: <UserExpensesPieChart data={memberDistribution} />
        }] : [])
    ]

    const activeChart = charts[page]

    const paginate = (newDirection: number) => {
        let newPage = page + newDirection
        if (newPage < 0) newPage = charts.length - 1
        if (newPage >= charts.length) newPage = 0
        setPage(newPage)
    }

    return (
        <Card variant="elevated" className="overflow-hidden relative min-h-[450px]">
            <div className="mb-5 space-y-2">
                <Segmented label="Cuentas de las gráficas" value={scope} options={SCOPE_OPTIONS} onChange={(value) => { setScope(value); setPage(0); }} />
                <p className="text-xs text-muted-foreground">
                    {scope === 'joint' ? 'Solo cuentas compartidas: toda la familia ve lo mismo.' : 'Solo tus cuentas personales: nadie más ve esto.'}
                </p>
            </div>
            {/* Header */}
            <div className="mb-5 flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2 [&>svg]:shrink-0">
                    {activeChart.icon}
                    <h3 className="font-bold leading-tight sm:text-lg" aria-live="polite">{activeChart.title}</h3>
                </div>
                <div className="flex shrink-0 items-center">
                    <button type="button" aria-label="Gráfica anterior" onClick={() => paginate(-1)} className="rounded-full p-2.5 text-muted-foreground hover:bg-foreground/5 hover:text-foreground">
                        <ChevronLeft size={20} />
                    </button>
                    <span className="text-xs tabular-nums text-muted-foreground">{page + 1} de {charts.length}</span>
                    <button type="button" aria-label="Gráfica siguiente" onClick={() => paginate(1)} className="rounded-full p-2.5 text-muted-foreground hover:bg-foreground/5 hover:text-foreground">
                        <ChevronRight size={20} />
                    </button>
                </div>
            </div>

            {/* Content Area */}
            <div className="relative">
                <AnimatePresence mode="wait">
                    <motion.div
                        key={activeChart.id + scope}
                        initial={{ opacity: 0, x: 20 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -20 }}
                        transition={{ duration: 0.2 }}
                        className={`w-full ${activeChart.id === 'savings' || activeChart.id === 'ranking' ? 'min-h-[350px]' : 'h-[350px]'}`}
                    >
                        {insightsLoading ? <Loader2 className="mx-auto mt-32 animate-spin text-indigo-600" size={40} /> : activeChart.component}
                    </motion.div>
                </AnimatePresence>
            </div>
        </Card>
    )
}
