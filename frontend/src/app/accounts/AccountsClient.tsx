"use client";

import { useAccounts } from "@/hooks/useAccounts";
import { formatCurrency } from "@/utils/format";
import { summarizeAccounts } from "@/utils/accountBalances";
import { PageHeader } from "@/components/ui/molecules/PageHeader";
import { Card } from "@/components/ui/molecules/Card";
import { Typography } from "@/components/ui/atoms/Typography";
import { Button } from "@/components/ui/atoms/Button";
import { Plus, CreditCard, Wallet, Banknote } from "lucide-react";
import Link from "next/link";
import CardPaymentForm from './CardPaymentForm';

interface Account {
    id: string;
    name: string;
    type: 'personal' | 'joint';
    kind?: 'cash' | 'credit_card';
    balance: number;
    credit_limit?: string | number;
    statement_day?: number;
    payment_day?: number;
}

const GROUPS = [
    { type: 'personal', title: 'Personal' },
    { type: 'joint', title: 'Familiar' },
] as const;

export default function AccountsClient() {
    const { accounts, isLoading } = useAccounts();
    const fundingAccounts = (accounts as Account[]).filter(account => account.kind !== 'credit_card');
    const groups = GROUPS.map(group => ({
        ...group,
        ...summarizeAccounts(accounts, group.type),
        items: (accounts as Account[]).filter(account => account.type === group.type),
    })).filter(group => group.items.length > 0);

    if (isLoading) {
        return (
            <div className="flex items-center justify-center min-h-screen">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
            </div>
        );
    }

    return (
        <main className="max-w-5xl mx-auto p-4 md:p-8 space-y-8 min-h-screen pb-24">
            <PageHeader
                title="Mis Cuentas"
                description="Administra tus cuentas y tarjetas de crédito."
                backHref="/"
                actions={
                    <div className="flex flex-wrap gap-2">
                        <Link href="/accounts/new?kind=credit_card">
                            <Button size="sm" variant="outline">
                                <CreditCard size={16} className="mr-2" />
                                Nueva tarjeta
                            </Button>
                        </Link>
                        <Link href="/accounts/new">
                            <Button size="sm">
                                <Plus size={16} className="mr-2" />
                                Nueva Cuenta
                            </Button>
                        </Link>
                    </div>
                }
            />

            {groups.map(group => (
                <section key={group.type} aria-labelledby={`accounts-${group.type}`} className="space-y-4">
                    <div className="flex flex-wrap items-end justify-between gap-2">
                        <h2 id={`accounts-${group.type}`} className="text-lg font-bold">{group.title}</h2>
                        <div className="text-right text-sm text-foreground/60">
                            <p>Balance <strong className="text-lg text-foreground">{formatCurrency(group.cash)}</strong></p>
                            {group.hasCards && <p>Deuda en tarjetas {formatCurrency(group.cardDebt)}</p>}
                        </div>
                    </div>
                    <div className="grid gap-6 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
                        {group.items.map(account => (
                            <Card
                                key={account.id}
                                variant="elevated"
                                className={`group hover:scale-[1.01] transition-all duration-300 border-l-4 ${account.type === "personal"
                                        ? "border-l-indigo-500 border-indigo-500/10"
                                        : "border-l-emerald-500 border-emerald-500/10"
                                    }`}
                            >
                                <div className="flex justify-between items-start mb-6">
                                    <div
                                        className={`p-3 rounded-2xl shadow-sm border ${account.type === "personal"
                                                ? "bg-indigo-500/10 text-indigo-600 border-indigo-500/10"
                                                : "bg-emerald-500/10 text-emerald-600 border-emerald-500/10"
                                            }`}
                                    >
                                        {account.kind === 'credit_card' || account.type === 'joint' ? <CreditCard size={24} /> : <Wallet size={24} />}
                                    </div>
                                    <span
                                        className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest ${account.type === "personal"
                                                ? "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
                                                : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                            }`}
                                    >
                                        {account.type === "personal" ? "Personal" : "Familiar"}
                                    </span>
                                </div>

                                <div className="space-y-1">
                                    <Typography variant="body" className="font-bold opacity-40 uppercase tracking-tighter text-[9px]">
                                        {account.kind === 'credit_card' ? 'Tarjeta de crédito' : account.type === 'personal' ? 'Billetera' : 'Cuenta de Ahorros'}
                                    </Typography>
                                    <Typography variant="h3" className="truncate text-foreground font-black tracking-tight">
                                        {account.name}
                                    </Typography>
                                </div>

                                <Typography variant="h1" className="mt-4 text-foreground tracking-tighter font-black">
                                    {formatCurrency(account.kind === 'credit_card' ? Math.max(0, -account.balance) : account.balance)}
                                </Typography>
                                {account.kind === 'credit_card' && (
                                    <>
                                        <p className="text-sm text-foreground/60">Deuda actual</p>
                                        <dl className="mt-4 space-y-1 text-sm">
                                            <div className="flex justify-between gap-2"><dt>Cupo disponible</dt><dd>{formatCurrency(Math.max(0, Number(account.credit_limit) + account.balance))}</dd></div>
                                            <div className="flex justify-between gap-2"><dt>Día de corte</dt><dd>{account.statement_day}</dd></div>
                                            <div className="flex justify-between gap-2"><dt>Día límite de pago</dt><dd>{account.payment_day}</dd></div>
                                        </dl>
                                        <CardPaymentForm cardId={account.id} debt={Math.max(0, -account.balance)} fundingAccounts={fundingAccounts} />
                                        <Link href={`/transactions?account=${account.id}`} className="mt-3 inline-block text-sm font-semibold text-primary underline">Ver movimientos</Link>
                                    </>
                                )}
                            </Card>
                        ))}
                    </div>
                </section>
            ))}

            {accounts.length === 0 && (
                <Card variant="outline" padding="lg" className="text-center py-24 border-dashed border-foreground/10 bg-foreground/[0.01]">
                    <div className="mx-auto h-20 w-20 text-foreground/10 mb-6 bg-foreground/[0.02] rounded-full flex items-center justify-center">
                        <Banknote size={40} />
                    </div>
                    <Typography variant="h3" className="mb-2">Organiza tus finanzas</Typography>
                    <Typography variant="body" className="text-foreground/40 mb-10 max-w-sm mx-auto">
                        Registra tus cuentas bancarias o efectivo para empezar a rastrear tus movimientos hoy mismo.
                    </Typography>
                    <Link href="/accounts/new">
                        <Button size="lg" className="shadow-blue-500/20 shadow-xl">
                            <Plus size={18} className="mr-2" />
                            Crear Primera Cuenta
                        </Button>
                    </Link>
                </Card>
            )}
        </main>
    );
}
