"use client";

import { useState, type FormEvent } from "react";
import { CalendarClock, Pause, Play, Plus, Trash2, Wallet } from "lucide-react";
import { useRecurringBills } from "@/hooks/useRecurringBills";
import { useCategories } from "@/hooks/useCategories";
import { useAccounts } from "@/hooks/useAccounts";
import type { RecurringBill } from "@/lib/api/recurringBills.api";
import { formatCurrency } from "@/utils/format";
import { formatDay, localDate } from "@/utils/date";
import { Button } from "@/components/ui/atoms/Button";
import { InputField } from "@/components/ui/molecules/InputField";
import { MoneyField } from "@/components/ui/molecules/MoneyField";
import { Modal } from "@/components/ui/molecules/Modal";
import { SelectField } from "@/components/ui/molecules/SelectField";
import { EmptyState, ListError, ListSkeleton } from "@/components/ui/molecules/ListState";

const CADENCE_LABELS: Record<RecurringBill["cadence"], string> = {
    weekly: "Cada semana",
    biweekly: "Cada dos semanas",
    monthly: "Cada mes",
    quarterly: "Cada tres meses",
    yearly: "Cada año",
};

type Dialog = { kind: "form"; bill?: RecurringBill } | { kind: "pay"; bill: RecurringBill } | null;

function dueLabel(days: number | null) {
    if (days === null || days === undefined) return "Sin fecha";
    if (days < -1) return `Venció hace ${-days} días`;
    if (days === -1) return "Venció ayer";
    if (days === 0) return "Vence hoy";
    if (days === 1) return "Vence mañana";
    return `En ${days} días`;
}

export default function BillsClient({ creatorId }: { creatorId?: string }) {
    const { bills: allBills, isLoading, error } = useRecurringBills();
    const [dialog, setDialog] = useState<Dialog>(null);
    const close = () => setDialog(null);

    const bills = allBills.filter(bill => !creatorId || bill.created_by === creatorId);
    const active = bills.filter(bill => bill.is_active);
    const monthly = active.reduce((total, bill) => total + bill.monthly_equivalent, 0);
    const overdue = active.filter(bill => bill.is_overdue);
    const week = active.filter(bill => !bill.is_overdue && bill.days_until_due !== null && bill.days_until_due <= 7);
    const later = active.filter(bill => !overdue.includes(bill) && !week.includes(bill));
    const pending = [...overdue, ...week];
    const groups = [
        { title: "Vencidos", bills: overdue },
        { title: "Próximos 7 días", bills: week },
        { title: "Más adelante", bills: later },
        { title: "Pausados", bills: bills.filter(bill => !bill.is_active) },
    ].filter(group => group.bills.length > 0);

    if (isLoading) return <ListSkeleton />;
    if (error) return <ListError>No se pudieron cargar los pagos fijos. Revisa tu conexión y vuelve a entrar.</ListError>;

    return (
        <section aria-label="Pagos fijos" className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-foreground/10 bg-card p-5">
                <div>
                    <p className="text-sm text-muted-foreground">Tus pagos fijos cuestan al mes</p>
                    <p className="text-3xl font-black tabular-nums tracking-tight">{formatCurrency(monthly)}</p>
                    <p className={`mt-1 text-sm ${overdue.length ? "font-semibold text-rose-600 dark:text-rose-400" : "text-muted-foreground"}`}>
                        {pending.length
                            ? `${formatCurrency(pending.reduce((total, bill) => total + bill.amount, 0))} por pagar ${overdue.length ? "entre vencidos y esta semana" : "esta semana"}`
                            : "Nada por pagar esta semana"}
                    </p>
                </div>
                <Button onClick={() => setDialog({ kind: "form" })} className="w-full sm:w-auto">
                    <Plus size={16} className="mr-2" /> Agregar pago
                </Button>
            </div>

            {bills.length === 0 && (
                <EmptyState icon={CalendarClock} title="Aún no tienes pagos fijos">
                    Agrega el arriendo, los servicios o las suscripciones y te diremos qué vence y cuánto suma cada mes.
                </EmptyState>
            )}

            {groups.map(group => (
                <div key={group.title} className="space-y-2">
                    <h2 className="px-1 text-sm font-bold text-muted-foreground">{group.title}</h2>
                    <ul className="space-y-2">
                        {group.bills.map(bill => (
                            <li key={bill.id} className={`flex items-center gap-2 rounded-2xl border bg-card p-2 pl-4 ${bill.is_overdue && bill.is_active ? "border-rose-500/40" : "border-foreground/10"} ${bill.is_active ? "" : "opacity-70"}`}>
                                <button type="button" onClick={() => setDialog({ kind: "form", bill })} aria-label={`Editar ${bill.name}`} className="flex min-w-0 flex-1 items-center justify-between gap-3 py-2 text-left">
                                    <span className="min-w-0">
                                        <span className="block truncate font-bold">{bill.name}</span>
                                        <span className="block text-sm text-muted-foreground">
                                            {bill.is_active && (
                                                <span className={bill.is_overdue ? "font-semibold text-rose-600 dark:text-rose-400" : ""}>
                                                    {dueLabel(bill.days_until_due)} ·{" "}
                                                </span>
                                            )}
                                            {CADENCE_LABELS[bill.cadence]}
                                        </span>
                                    </span>
                                    <span className="shrink-0 font-bold tabular-nums">{formatCurrency(bill.amount)}</span>
                                </button>
                                {bill.is_active && (
                                    <Button size="sm" variant={bill.is_overdue ? "primary" : "secondary"} className="min-h-11 shrink-0" onClick={() => setDialog({ kind: "pay", bill })} aria-label={`Pagar ${bill.name}`}>
                                        Pagar
                                    </Button>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            ))}

            {dialog?.kind === "form" && <BillForm bill={dialog.bill} onClose={close} />}
            {dialog?.kind === "pay" && <PayForm bill={dialog.bill} onClose={close} />}
        </section>
    );
}

function BillForm({ bill, onClose }: { bill?: RecurringBill; onClose: () => void }) {
    const { createBill, updateBill, deleteBill } = useRecurringBills();
    const { categories } = useCategories();
    const [name, setName] = useState(bill?.name ?? "");
    const [amount, setAmount] = useState(bill ? String(bill.amount) : "");
    const [cadence, setCadence] = useState<RecurringBill["cadence"]>(bill?.cadence ?? "monthly");
    const [nextDate, setNextDate] = useState(bill?.next_due_date?.slice(0, 10) ?? localDate());
    const [categoryId, setCategoryId] = useState(bill?.category_id ?? "");
    const [confirming, setConfirming] = useState(false);
    const isPending = createBill.isPending || updateBill.isPending || deleteBill.isPending;
    const error = createBill.error || updateBill.error || deleteBill.error;

    // El error queda en la mutación y se muestra en el formulario.
    const run = (action: Promise<unknown>) => action.then(onClose, () => undefined);

    const submit = (event: FormEvent) => {
        event.preventDefault();
        const data = {
            name: name.trim(),
            amount: Number(amount),
            cadence,
            next_due_date: nextDate,
            day_of_month: Number(nextDate.slice(8, 10)),
            category_id: categoryId || null,
        };
        run(bill ? updateBill.mutateAsync({ id: bill.id, data }) : createBill.mutateAsync(data));
    };

    return (
        <Modal title={bill ? "Editar pago fijo" : "Nuevo pago fijo"} onClose={onClose}>
            <form onSubmit={submit} className="space-y-4">
                <InputField label="Nombre" aria-label="Nombre" value={name} onChange={event => setName(event.target.value)} placeholder="Arriendo, luz, internet…" maxLength={80} pattern=".*\S.*" required />
                <MoneyField label="Valor" value={amount} onValueChange={setAmount} min={0.01} required />
                <div className="grid grid-cols-2 gap-3">
                    <SelectField label="Se paga" aria-label="Se paga" value={cadence} onChange={event => setCadence(event.target.value as RecurringBill["cadence"])}>
                        {Object.entries(CADENCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </SelectField>
                    <InputField label="Próximo cobro" aria-label="Próximo cobro" type="date" value={nextDate} onChange={event => setNextDate(event.target.value)} required />
                </div>
                <SelectField label="Categoría" aria-label="Categoría" value={categoryId} onChange={event => setCategoryId(event.target.value)}>
                    <option value="">Sin categoría</option>
                    {categories.filter((category: { type: string }) => category.type === "expense").map((category: { id: string; name: string }) => (
                        <option key={category.id} value={category.id}>{category.name}</option>
                    ))}
                </SelectField>

                {error && <p role="alert" className="text-sm text-rose-500">No se pudo guardar: {error.message}</p>}

                <Button type="submit" size="lg" className="w-full" disabled={isPending}>{isPending ? "Guardando…" : "Guardar"}</Button>

                {bill && (
                    <div className="flex gap-2">
                        <Button type="button" variant="ghost" className="flex-1" disabled={isPending} onClick={() => run(updateBill.mutateAsync({ id: bill.id, data: { is_active: !bill.is_active } }))}>
                            {bill.is_active ? <Pause size={16} className="mr-2" /> : <Play size={16} className="mr-2" />}
                            {bill.is_active ? "Pausar" : "Reactivar"}
                        </Button>
                        <Button type="button" variant={confirming ? "danger" : "ghost"} className="flex-1" disabled={isPending} onClick={() => confirming ? run(deleteBill.mutateAsync(bill.id)) : setConfirming(true)}>
                            <Trash2 size={16} className="mr-2" /> {confirming ? "Sí, eliminar" : "Eliminar"}
                        </Button>
                    </div>
                )}
            </form>
        </Modal>
    );
}

function PayForm({ bill, onClose }: { bill: RecurringBill; onClose: () => void }) {
    const { payBill } = useRecurringBills();
    const { accounts } = useAccounts();
    const [amount, setAmount] = useState(String(bill.amount));
    const [chosenAccount, setAccount] = useState("");
    const [date, setDate] = useState(() => localDate());
    const accountId = chosenAccount || accounts[0]?.id || "";

    const submit = (event: FormEvent) => {
        event.preventDefault();
        payBill.mutateAsync({
            id: bill.id,
            data: { account_id: accountId, amount: Number(amount), date, due_date: bill.next_due_date?.slice(0, 10) ?? null },
        }).then(onClose, () => undefined);
    };

    return (
        <Modal
            title={`Pagar ${bill.name}`}
            description={bill.next_due_date ? `Cobro del ${formatDay(bill.next_due_date)}. Se registra el gasto y se programa el siguiente.` : "Se registra el gasto y se programa el siguiente cobro."}
            onClose={onClose}
        >
            <form onSubmit={submit} className="space-y-4">
                <MoneyField label="Valor pagado" value={amount} onValueChange={setAmount} min={0.01} required />
                <SelectField label="Cuenta" aria-label="Cuenta" value={accountId} onChange={event => setAccount(event.target.value)} required>
                    {!accounts.length && <option value="">No tienes cuentas</option>}
                    {accounts.map((account: { id: string; name: string }) => <option key={account.id} value={account.id}>{account.name}</option>)}
                </SelectField>
                <InputField label="Fecha del pago" aria-label="Fecha del pago" type="date" value={date} onChange={event => setDate(event.target.value)} required />
                {payBill.error && <p role="alert" className="text-sm text-rose-500">{payBill.error.message}</p>}
                <Button type="submit" size="lg" className="w-full" disabled={payBill.isPending || !accountId}>
                    <Wallet size={16} className="mr-2" /> {payBill.isPending ? "Registrando…" : "Registrar pago"}
                </Button>
            </form>
        </Modal>
    );
}
