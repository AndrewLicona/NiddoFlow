'use client';

import React, { useRef, useState, useMemo } from 'react';
import { Card } from '@/components/ui/molecules/Card';
import { Typography } from '@/components/ui/atoms/Typography';
import { Button } from '@/components/ui/atoms/Button';
import { InputField } from '@/components/ui/molecules/InputField';
import { MoneyInput } from '@/components/ui/molecules/MoneyField';
import { SelectField } from '@/components/ui/molecules/SelectField';
import { TrendingUp, AlertCircle, Info, Printer, Calendar, Share2, Filter, RotateCcw } from 'lucide-react';
import { formatCurrency } from '@/utils/format';
import { useAccounts } from '@/hooks/useAccounts';
import { useTransactions } from '@/hooks/useTransactions';
import { summarizeAccounts } from '@/utils/accountBalances';
import { formatDay, localDate } from '@/utils/date';
import { Segmented } from '@/components/ui/molecules/Segmented';
import { SCOPE_OPTIONS, selectScope, type AccountScope } from '@/utils/accountScope';
import ExpenseCategoryDonutChart from '@/app/dashboard/charts/ExpenseCategoryDonutChart';
import UserExpensesPieChart from '@/app/dashboard/charts/UserExpensesPieChart';

interface Transaction {
    id: string;
    amount: number;
    type: 'income' | 'expense' | 'transfer';
    date: string;
    account_id: string;
    target_account_id?: string | null;
    description: string;
    category_name?: string;
    user_id?: string;
    user_name?: string;
    merchant?: string | null;
}

export default function ReportsClient() {
    // El reporte se imprime y se comparte: por defecto, sin gastos personales.
    const [scope, setScope] = useState<AccountScope>('joint');
    // Mismos datos que el inicio y Cuentas, para que los saldos siempre coincidan.
    const { accounts, isLoading: accountsLoading, error: accountsError } = useAccounts();
    const { transactions: allTransactions, isLoading: transactionsLoading, error: transactionsError } = useTransactions();
    const available = summarizeAccounts(accounts, scope);
    const transactions = useMemo(() => selectScope(accounts, allTransactions as Transaction[], scope).transactions, [accounts, allTransactions, scope]);
    const reportRef = useRef<HTMLDivElement>(null);

    // Date Range State
    const today = new Date();
    const [startDate, setStartDate] = useState(localDate(new Date(today.getFullYear(), today.getMonth(), 1)));
    const [endDate, setEndDate] = useState(localDate(new Date(today.getFullYear(), today.getMonth() + 1, 0)));

    // Filtros adicionales
    const [categoryFilter, setCategoryFilter] = useState('all');
    const [memberFilter, setMemberFilter] = useState('all');
    const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
    const [minAmount, setMinAmount] = useState('');
    const [maxAmount, setMaxAmount] = useState('');
    const [searchText, setSearchText] = useState('');

    // Opciones derivadas de los propios movimientos
    const availableCategories = useMemo(() => {
        const set = new Set<string>();
        transactions.forEach(t => { if (t.category_name) set.add(t.category_name); });
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [transactions]);

    const availableMembers = useMemo(() => {
        const map = new Map<string, string>();
        transactions.forEach(t => {
            if (t.user_id) map.set(t.user_id, t.user_name || 'Sin nombre');
        });
        return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
    }, [transactions]);

    const hasActiveFilters =
        categoryFilter !== 'all' || memberFilter !== 'all' || typeFilter !== 'all' ||
        minAmount !== '' || maxAmount !== '' || searchText.trim() !== '';

    const resetFilters = () => {
        setCategoryFilter('all');
        setMemberFilter('all');
        setTypeFilter('all');
        setMinAmount('');
        setMaxAmount('');
        setSearchText('');
    };

    // Filter Data
    const filteredTransactions = useMemo(() => {
        const min = minAmount ? Number(minAmount) : null;
        const max = maxAmount ? Number(maxAmount) : null;
        const needle = searchText.trim().toLowerCase();

        return transactions.filter(t => {
            // Se compara el día tal como se guardó, igual que en las gráficas.
            const day = t.date.slice(0, 10);
            if ((startDate && day < startDate) || (endDate && day > endDate)) return false;

            if (typeFilter !== 'all' && t.type !== typeFilter) return false;

            if (categoryFilter !== 'all' && (t.category_name || 'Otros') !== categoryFilter) return false;

            if (memberFilter !== 'all' && t.user_id !== memberFilter) return false;

            const amount = Math.abs(Number(t.amount || 0));
            if (min !== null && !Number.isNaN(min) && amount < min) return false;
            if (max !== null && !Number.isNaN(max) && amount > max) return false;

            if (needle) {
                const haystack = `${t.description || ''} ${t.merchant || ''} ${t.category_name || ''}`.toLowerCase();
                if (!haystack.includes(needle)) return false;
            }

            return true;
        });
    }, [transactions, startDate, endDate, categoryFilter, memberFilter, typeFilter, minAmount, maxAmount, searchText]);

    // Financial Analysis (Insights)
    const [reportId] = useState(() => Math.random().toString(36).substring(2, 8).toUpperCase());

    const insights = useMemo(() => {
        const income = filteredTransactions.filter((t: Transaction) => t.type === 'income').reduce((acc, curr) => acc + curr.amount, 0);
        const expense = filteredTransactions.filter((t: Transaction) => t.type === 'expense').reduce((acc, curr) => acc + curr.amount, 0);
        const balance = income - expense;

        // Categoría de mayor gasto
        const catMap: Record<string, number> = {};
        filteredTransactions.filter(t => t.type === 'expense').forEach(t => {
            const cat = t.category_name || 'Otros';
            catMap[cat] = (catMap[cat] || 0) + Number(t.amount);
        });
        const topCategory = Object.entries(catMap).sort((a, b) => b[1] - a[1])[0] || ['N/A', 0];

        // Promedio diario
        const days = Math.max(1, Math.ceil((new Date(endDate).getTime() - new Date(startDate).getTime()) / (1000 * 60 * 60 * 24)) + 1);
        const dailyAvg = expense / days;

        // Tasa de ahorro
        const savingsRate = income > 0 ? (balance / income) * 100 : 0;

        return { income, expense, balance, topCategory, dailyAvg, savingsRate, txCount: filteredTransactions.length };
    }, [filteredTransactions, startDate, endDate]);

    const [containerHeight, setContainerHeight] = useState<string | number>('auto');

    // Dynamic height adjustment for mobile preview scaling
    React.useEffect(() => {
        const updateLayout = () => {
            if (!reportRef.current) return;

            const container = document.querySelector('.report-preview-container') as HTMLElement;
            const wrapper = document.querySelector('.printable-wrapper') as HTMLElement;
            if (!container || !wrapper) return;

            const containerWidth = container.offsetWidth;
            const isMobile = window.innerWidth <= 768;

            const targetWidth = isMobile ? containerWidth - 32 : 900;
            const scale = isMobile ? targetWidth / 900 : 1;

            wrapper.style.transform = `scale(${scale})`;

            const scaledHeight = reportRef.current.scrollHeight * scale;
            const headerHeight = 60;
            setContainerHeight(Math.max(400, scaledHeight + headerHeight + 80));
        };

        updateLayout();
        window.addEventListener('resize', updateLayout);
        const timer = setTimeout(updateLayout, 1000);

        return () => {
            window.removeEventListener('resize', updateLayout);
            clearTimeout(timer);
        };
    }, [filteredTransactions, startDate, endDate]);

    const shareReport = async () => {
        const text = `📊 *Reporte ${scope === 'joint' ? 'familiar' : 'personal'} NiddoFlow (${formatDay(startDate)} - ${formatDay(endDate)})*\n\n` +
            `💰 Ingresos: ${formatCurrency(insights.income)}\n` +
            `💸 Gastos: ${formatCurrency(insights.expense)}\n` +
            `⚖️ Diferencia: ${formatCurrency(insights.balance)}\n` +
            `🏦 Disponible hoy: ${formatCurrency(available.cash)}\n\n` +
            `🏆 Categoría Top: ${insights.topCategory[0]}\n` +
            `📅 Gasto Diario: ${formatCurrency(insights.dailyAvg)}\n\n` +
            `Generado desde la App.`;

        if (navigator.share) {
            try {
                await navigator.share({ title: 'Reporte NiddoFlow', text: text });
            } catch {
                window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
            }
        } else {
            window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
        }
    };

    return (
        <div className="reports-page space-y-8 pb-20">
            {/* Global Styles for PDF & Mobile Preview */}
            <style jsx global>{`
                .force-light-report {
                    background-color: white !important;
                    color: #0F172A !important;
                    font-family: 'Inter', sans-serif;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }
                .force-light-report h1, 
                .force-light-report h2, 
                .force-light-report h3, 
                .force-light-report p, 
                .force-light-report span, 
                .force-light-report td, 
                .force-light-report th,
                .force-light-report strong {
                    color: #0F172A !important;
                }
                
                /* EXCEPTION: Dark cards should keep white text and visible percentage */
                .force-light-report .bg-slate-900,
                .force-light-report .bg-slate-900 h1,
                .force-light-report .bg-slate-900 h2,
                .force-light-report .bg-slate-900 h3,
                .force-light-report .bg-slate-900 p,
                .force-light-report .bg-slate-900 span,
                .force-light-report .bg-slate-900 div {
                    color: #FFFFFF !important;
                }

                .force-light-report .bg-white { background-color: #FFFFFF !important; }
                .force-light-report .border-slate-200 { border-color: #E2E8F0 !important; }
                
                /* FIX: Chart Labels and Tooltips in Dark Mode */
                .force-light-report .recharts-cartesian-axis-tick text {
                    fill: #64748B !important;
                }
                .force-light-report .recharts-legend-item-text {
                    color: #0F172A !important;
                }
                .force-light-report .recharts-default-tooltip {
                    background-color: #FFFFFF !important;
                    border: 1px solid #E2E8F0 !important;
                    color: #0F172A !important;
                    box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1) !important;
                }
                .force-light-report .recharts-tooltip-item,
                .force-light-report .recharts-tooltip-item * {
                    color: #0F172A !important;
                }
                .force-light-report .recharts-tooltip-label {
                    color: #64748B !important;
                    font-weight: bold !important;
                }
                
                /* FIX: Legend Alignment globally */
                .recharts-legend-item {
                    display: inline-flex !important;
                    align-items: center !important;
                    margin-right: 12px !important;
                }
                .recharts-legend-item svg {
                    display: inline-block !important;
                    vertical-align: middle !important;
                    margin-right: 4px !important;
                }
                .recharts-surface {
                    overflow: visible !important;
                }
                
                /* Global Preview Container */
                .report-preview-container {
                    width: 100%;
                    background: #F8FAFC; 
                    border: 1px solid #E2E8F0;
                    border-radius: 2rem;
                    position: relative; /* REQUIRED for absolute scaling child */
                    overflow: hidden;
                    transition: height 0.3s ease;
                }

                .printable-wrapper {
                    position: absolute;
                    left: 50%;
                    top: 0;
                    width: 900px !important;
                    margin-left: -450px; /* Center 900px base */
                    background: white;
                    transform-origin: top center;
                    transition: transform 0.3s ease;
                }

                /* PC Preview: Full Centered Sheet View */
                @media screen and (min-width: 769px) {
                    .report-preview-container {
                        background: #F1F5F9;
                    }
                    .printable-wrapper {
                        box-shadow: 0 20px 25px -5px rgba(0,0,0,0.1);
                        border: 1px solid #E2E8F0;
                        margin-top: 40px;
                        margin-bottom: 40px;
                    }
                }
                
                /* Mobile Preview: Perfectly Scaled Sheet */
                @media screen and (max-width: 768px) {
                    .report-preview-container {
                        background: #F1F5F9;
                    }
                    .printable-wrapper {
                        margin-top: 16px;
                        box-shadow: 0 10px 20px rgba(0,0,0,0.05);
                    }
                }
                
                @media print {
                    body > *:not(main),
                    main > *:not(.reports-page),
                    .reports-page > *:not(.report-preview-container),
                    .report-preview-container > *:not(.printable-wrapper),
                    nav, header, footer, .no-print {
                        display: none !important;
                    }

                    html, body, main, .antialiased, .reports-page, .report-preview-container, .printable-wrapper {
                        margin: 0 !important;
                        padding: 0 !important;
                        background: white !important;
                        height: auto !important;
                        min-height: 0 !important;
                        display: block !important;
                        overflow: visible !important;
                        width: 100% !important;
                        min-width: 21cm !important;
                        max-width: none !important;
                        box-shadow: none !important;
                        border: none !important;
                        transform: none !important;
                        position: absolute !important;
                        left: 0 !important;
                        top: 0 !important;
                    }

                    svg, svg * {
                        display: block !important;
                        visibility: visible !important;
                    }

                    .bg-emerald-50 { background-color: #ECFDF5 !important; }
                    .bg-rose-50 { background-color: #FFF1F2 !important; }
                    .bg-blue-50 { background-color: #EFF6FF !important; }
                    .bg-slate-900 { background-color: #0F172A !important; }
                    .text-white { color: #FFFFFF !important; }

                    .break-avoid {
                        break-inside: avoid !important;
                        page-break-inside: avoid !important;
                    }

                    #printable-report-content {
                        width: 100% !important; 
                        max-width: none !important;
                        padding: 0 !important;
                        margin: 0 !important;
                        display: block !important;
                        background: white !important;
                        min-height: 100vh !important;
                    }
                    
                    .recharts-text {
                        fill: #0F172A !important;
                        font-weight: 600 !important;
                        font-size: 10px !important; 
                    }
                    .recharts-legend-item-text {
                        font-size: 11px !important;
                        line-height: 1 !important;
                        color: #334155 !important;
                        white-space: nowrap !important;
                    }
                    .recharts-legend-item {
                        display: inline-flex !important;
                        align-items: center !important;
                    }
                    .recharts-cartesian-axis-tick-value {
                        font-size: 10px !important;
                        font-weight: bold !important;
                    }

                    @page {
                        size: A4 portrait;
                        margin: 1.5cm;
                    }
                }
            `}</style>

            {/* Config & Actions */}
            <section className="config-section">
                <Segmented label="Cuentas del reporte" value={scope} options={SCOPE_OPTIONS} onChange={setScope} />
                <p className="mt-2 text-xs text-muted-foreground">
                    {scope === 'joint' ? 'El reporte usa solo cuentas compartidas.' : 'El reporte usa solo tus cuentas personales.'}
                </p>
            </section>
            <section className="config-section" aria-live="polite">
                <Card variant="elevated" className="p-6">
                    {accountsError || transactionsError ? (
                        <p role="alert" className="text-sm text-muted-foreground">No se pudieron cargar tus cuentas o movimientos. Revisa tu conexión y vuelve a abrir el reporte.</p>
                    ) : accountsLoading || transactionsLoading ? (
                        <p className="text-sm text-muted-foreground">Cargando saldos…</p>
                    ) : (
                        <>
                            <p className="text-sm text-muted-foreground">Dinero disponible hoy</p>
                            <p className="text-3xl font-bold tabular-nums">{formatCurrency(available.cash)}</p>
                            {available.hasCards && <p className="mt-1 text-sm text-muted-foreground">Deuda en tarjetas: {formatCurrency(available.cardDebt)}</p>}
                            <dl className="mt-5 space-y-2 border-t border-border pt-4 text-sm">
                                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Ingresos del período</dt><dd className="font-semibold tabular-nums">{formatCurrency(insights.income)}</dd></div>
                                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Gastos del período</dt><dd className="font-semibold tabular-nums">{formatCurrency(insights.expense)}</dd></div>
                                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Ingresos menos gastos</dt><dd className="font-semibold tabular-nums">{formatCurrency(insights.balance)}</dd></div>
                            </dl>
                            <p className="mt-3 text-xs text-muted-foreground">El dinero disponible incluye lo que ya tenías antes del período y las transferencias entre cuentas.</p>
                        </>
                    )}
                </Card>
            </section>
            <section className="config-section grid grid-cols-1 md:grid-cols-2 gap-6">
                <Card variant="flat" className="p-6 bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-slate-900/50 dark:to-slate-800/50 border-blue-100 dark:border-slate-700">
                    <Typography variant="h3" className="flex items-center gap-2 mb-4 text-blue-800 dark:text-blue-300">
                        <Calendar size={18} /> Fecha del Reporte
                    </Typography>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <InputField label="Desde" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                        <InputField label="Hasta" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                    </div>
                </Card>

                <div className="grid grid-cols-2 gap-4">
                    <Button onClick={() => window.print()} className="h-full flex flex-col gap-2 bg-blue-600 hover:bg-blue-700 text-white shadow-xl shadow-blue-500/20 py-6" variant="primary">
                        <Printer size={24} />
                        <span className="font-bold">Imprimir Reporte</span>
                    </Button>
                    <div className="flex items-center">
                        <Button onClick={shareReport} className="w-full h-full flex flex-col gap-2 bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200 py-6" variant="outline">
                            <Share2 size={24} />
                            <span className="font-bold">Compartir</span>
                        </Button>
                    </div>
                </div>
            </section>

            {/* Filtros avanzados */}
            <section className="config-section">
                <Card variant="outline" className="p-5">
                    <div className="flex items-center justify-between gap-3 mb-4">
                        <Typography variant="h3" className="flex items-center gap-2">
                            <Filter size={16} /> Filtros
                        </Typography>
                        {hasActiveFilters && (
                            <Button variant="ghost" size="sm" onClick={resetFilters} className="text-slate-500">
                                <RotateCcw size={14} className="mr-1" /> Limpiar
                            </Button>
                        )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        <SelectField
                            label="Categoría"
                            value={categoryFilter}
                            onChange={(e) => setCategoryFilter(e.target.value)}
                        >
                            <option value="all">Todas las categorías</option>
                            {availableCategories.map(c => <option key={c} value={c}>{c}</option>)}
                        </SelectField>

                        <SelectField
                            label="Integrante"
                            value={memberFilter}
                            onChange={(e) => setMemberFilter(e.target.value)}
                        >
                            <option value="all">Todo el hogar</option>
                            {availableMembers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </SelectField>

                        <SelectField
                            label="Tipo"
                            value={typeFilter}
                            onChange={(e) => setTypeFilter(e.target.value as 'all' | 'income' | 'expense')}
                        >
                            <option value="all">Ingresos y gastos</option>
                            <option value="expense">Solo gastos</option>
                            <option value="income">Solo ingresos</option>
                        </SelectField>

                        <label className="block">
                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">Monto mínimo</span>
                            <MoneyInput
                                value={minAmount}
                                onValueChange={setMinAmount}
                                placeholder="0"
                                className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground"
                            />
                        </label>

                        <label className="block">
                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">Monto máximo</span>
                            <MoneyInput
                                value={maxAmount}
                                onValueChange={setMaxAmount}
                                placeholder="Sin límite"
                                className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground"
                            />
                        </label>

                        <label className="block">
                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">Buscar</span>
                            <input
                                type="text"
                                value={searchText}
                                onChange={(e) => setSearchText(e.target.value)}
                                placeholder="Descripción o comercio"
                                className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground"
                            />
                        </label>
                    </div>

                    <p className="mt-3 text-[11px] text-slate-500 font-medium">
                        {filteredTransactions.length} de {transactions.length} movimientos incluidos en el reporte.
                    </p>
                </Card>
            </section>

            {/* Mobile Insight Cards (Quick View) */}
            <div className="mobile-insights md:hidden grid grid-cols-2 gap-3">
                <Card variant="outline" className="p-3 text-center">
                    <Typography variant="small" className="opacity-50 text-[10px] uppercase">Gasto Diario</Typography>
                    <Typography variant="h3" className="text-sm">{formatCurrency(insights.dailyAvg)}</Typography>
                </Card>
                <Card variant="outline" className="p-3 text-center">
                    <Typography variant="small" className="opacity-50 text-[10px] uppercase">Top Categoría</Typography>
                    <Typography variant="h3" className="text-sm truncate px-2">{insights.topCategory[0]}</Typography>
                </Card>
            </div>

            {/* The Report Preview */}
            <div className="report-preview-container shadow-2xl dark:bg-slate-950" style={{ height: containerHeight }}>
                <div className="preview-header bg-white dark:bg-slate-900 p-4 border-b dark:border-slate-700 flex flex-col sm:flex-row justify-between items-center gap-2">
                    <Typography variant="h3" className="text-sm font-black tracking-tight flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-emerald-500"></div>
                        VISTA PREVIA DE IMPRESIÓN
                    </Typography>
                    <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[10px] px-3 py-1 rounded-full font-bold uppercase tracking-widest shrink-0">
                        Formato A4 Estándar
                    </span>
                </div>

                <div className="printable-wrapper">
                    <div
                        ref={reportRef}
                        id="printable-report-content"
                        className="force-light-report p-10 bg-white space-y-10 w-[900px] mx-auto"
                        style={{ minHeight: '1200px' }}
                    >
                        {/* Header */}
                        <div className="flex justify-between items-center border-b-2 border-slate-100 pb-8 break-avoid">
                            <div className="space-y-1">
                                <h1 className="text-4xl font-black tracking-tighter text-blue-600">NiddoFlow</h1>
                                <p className="text-sm font-medium text-slate-400 uppercase tracking-widest">Resumen Financiero Ejecutivo</p>
                            </div>
                            <div className="text-right">
                                <p className="text-xl font-bold">{formatDay(startDate)} – {formatDay(endDate)}</p>
                                <p className="text-xs font-bold text-slate-400 tracking-wider">GENERADO: {new Date().toLocaleDateString()}</p>
                                <p className="text-sm font-bold mt-1">Disponible hoy: {formatCurrency(available.cash)}</p>
                                <p className="text-[10px] text-blue-500 font-bold mt-1">ID: REF-{reportId}</p>
                            </div>
                        </div>

                        {/* Insights & Metrics Dashboard */}
                        <div className="grid grid-cols-4 gap-4 break-avoid">
                            <div className="col-span-1 p-5 rounded-3xl bg-emerald-50 border border-emerald-100/50 flex flex-col justify-between">
                                <p className="text-[10px] font-black uppercase tracking-tighter text-emerald-700 opacity-70">Total Ingresos</p>
                                <p className="text-2xl font-black text-emerald-600 tracking-tighter">{formatCurrency(insights.income)}</p>
                            </div>
                            <div className="col-span-1 p-5 rounded-3xl bg-rose-50 border border-rose-100/50 flex flex-col justify-between">
                                <p className="text-[10px] font-black uppercase tracking-tighter text-rose-700 opacity-70">Total Gastos</p>
                                <p className="text-2xl font-black text-rose-600 tracking-tighter">{formatCurrency(insights.expense)}</p>
                            </div>
                            <div className="col-span-1 p-5 rounded-3xl bg-blue-50 border border-blue-100/50 flex flex-col justify-between">
                                <p className="text-[10px] font-black uppercase tracking-tighter text-blue-700 opacity-70">Ingresos menos gastos</p>
                                <p className="text-2xl font-black text-blue-600 tracking-tighter">{formatCurrency(insights.balance)}</p>
                            </div>
                            <div className="col-span-1 p-5 rounded-3xl bg-slate-900 text-white flex flex-col justify-between">
                                <p className="text-[10px] font-black uppercase tracking-tighter text-slate-400">Ahorro (%)</p>
                                <p className="text-2xl font-black tracking-tighter text-white">{insights.savingsRate.toFixed(1)}%</p>
                            </div>
                        </div>

                        {/* Automatic Interpretation */}
                        <div className="bg-slate-50 rounded-3xl p-6 border border-slate-100 flex gap-6 items-center break-avoid">
                            <div className="w-12 h-12 bg-blue-600 rounded-2xl flex items-center justify-center text-white shrink-0">
                                <TrendingUp size={24} />
                            </div>
                            <div className="space-y-1">
                                <h3 className="font-bold text-slate-900">Análisis Inteligente</h3>
                                <p className="text-sm text-slate-600 leading-relaxed">
                                    En este período, tu categoría de mayor impacto fue <strong className="text-slate-900">{insights.topCategory[0]}</strong> con un total de <strong>{formatCurrency(insights.topCategory[1] as number)}</strong>.
                                    Tu promedio de gasto diario es de <strong>{formatCurrency(insights.dailyAvg)}</strong>.
                                    {insights.balance > 0 ? ' ¡Vas por buen camino, mantienes un balance positivo!' : ' Se recomienda revisar los gastos preventivos para el próximo ciclo.'}
                                </p>
                            </div>
                        </div>

                        {/* Chart Grid */}
                        <div className="grid grid-cols-2 gap-10">
                            <div className="space-y-6 break-avoid">
                                <div className="space-y-1 border-l-4 border-rose-500 pl-4">
                                    <h3 className="font-bold text-xl tracking-tight leading-none text-slate-900">Gastos por Categoría</h3>
                                    <p className="text-xs text-slate-400 font-bold uppercase tracking-widest">Distribución del Capital</p>
                                </div>
                                <div className="h-96 w-full p-4 bg-slate-50/50 rounded-3xl border border-slate-100 flex items-center justify-center">
                                    <ExpenseCategoryDonutChart transactions={filteredTransactions} showValues />
                                </div>
                                <div className="bg-slate-50 p-4 rounded-xl text-sm text-slate-500 font-medium">
                                    <AlertCircle size={14} className="inline mr-1 mb-1" />
                                    Este gráfico agrupa tus gastos por las categorías configuradas. Ayuda a visualizar dónde se está &quot;yendo el dinero&quot;.
                                </div>
                            </div>

                            <div className="space-y-6 break-avoid">
                                <div className="space-y-1 border-l-4 border-purple-500 pl-4">
                                    <h3 className="font-bold text-xl tracking-tight leading-none text-slate-900">Gasto por Integrante</h3>
                                    <p className="text-xs text-slate-400 font-bold uppercase tracking-widest">Participación del Hogar</p>
                                </div>
                                <div className="h-96 w-full p-4 bg-slate-50/50 rounded-3xl border border-slate-100 flex items-center justify-center">
                                    <UserExpensesPieChart transactions={filteredTransactions} showValues />
                                </div>
                                <div className="bg-slate-50 p-4 rounded-xl text-sm text-slate-500 font-medium">
                                    <Info size={14} className="inline mr-1 mb-1" />
                                    Muestra el porcentaje de gastos registrados por cada persona en el grupo familiar.
                                </div>
                            </div>
                        </div>

                        {/* Recent Table */}
                        <div className="space-y-6 break-avoid">
                            <div className="flex justify-between items-end">
                                <div className="space-y-1 border-l-4 border-slate-900 pl-4">
                                    <h3 className="font-bold text-xl tracking-tight leading-none text-slate-900">Detalle de Operaciones</h3>
                                    <p className="text-xs text-slate-400 font-bold uppercase tracking-widest">Movimientos del Período</p>
                                </div>
                                <p className="text-[10px] font-bold text-slate-400 italic">Registros en reporte: {Math.min(filteredTransactions.length, 30)} de {filteredTransactions.length}</p>
                            </div>
                            <div className="border border-slate-200 rounded-[2rem] overflow-hidden">
                                <table className="w-full text-sm text-left border-collapse">
                                    <thead className="bg-slate-100 text-slate-600 font-black text-[11px] uppercase tracking-tighter">
                                        <tr>
                                            <th className="p-4 pl-6">Fecha</th>
                                            <th className="p-4">Descripción / Categoría</th>
                                            <th className="p-4 pr-6 text-right">Monto</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {filteredTransactions.slice(0, 30).map((t, i) => (
                                            <tr key={i} className="hover:bg-slate-50 transition-colors">
                                                <td className="p-4 pl-6 text-slate-500 font-medium">{formatDay(t.date)}</td>
                                                <td className="p-4">
                                                    <div className="font-bold text-slate-800 truncate max-w-[300px]">{t.description}</div>
                                                    <div className="text-[10px] text-slate-400 font-black uppercase tracking-widest">{t.category_name || 'Sin Categoría'}</div>
                                                </td>
                                                <td className={`p-4 pr-6 text-right font-mono font-black border-l border-slate-50/50 ${t.type === 'income' ? 'text-emerald-600' : t.type === 'expense' ? 'text-rose-600' : 'text-slate-500'}`}>
                                                    {t.type === 'income' ? '+' : t.type === 'expense' ? '-' : ''}{formatCurrency(t.amount)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Footer */}
                        <div className="pt-20 border-t border-slate-100 flex justify-between items-center opacity-30 italic text-[10px] font-bold uppercase tracking-[0.2em] break-avoid">
                            <p>© {new Date().getFullYear()} NiddoFlow Systems</p>
                            <p>Autenticado y Verificado</p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
