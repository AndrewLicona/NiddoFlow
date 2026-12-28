"use client";

import { useState } from "react";
import { Check, Clock, Handshake, PenLine, Plus, X } from "lucide-react";
import { useFamilyLoans } from "@/hooks/useFamilyLoans";
import type { FamilyLoan } from "@/lib/api/familyLoans.api";
import { formatCurrency } from "@/utils/format";
import { formatDay } from "@/utils/date";
import { Button } from "@/components/ui/atoms/Button";
import { EmptyState, ListError, ListSkeleton } from "@/components/ui/molecules/ListState";
import { LoanForm, LoanTerms, PayLoan, SignLoan } from "./LoanDialogs";
import { SignatureDrawing } from "./SignaturePad";

type Dialog = { kind: "new" } | { kind: "sign" | "pay"; loan: FamilyLoan } | null;

const CLOSED_LABELS: Partial<Record<FamilyLoan["status"], string>> = {
    paid: "Pagado", rejected: "Rechazado", cancelled: "Cancelado",
};

export default function LoansClient() {
    const { loans, isLoading, error } = useFamilyLoans();
    const [dialog, setDialog] = useState<Dialog>(null);
    const close = () => setDialog(null);

    if (isLoading) return <ListSkeleton />;
    if (error) return <ListError>No se pudieron cargar los préstamos. Revisa tu conexión y vuelve a entrar.</ListError>;

    const groups = [
        { title: "Esperando firmas", loans: loans.filter(loan => loan.status === "pending") },
        { title: "Por pagar", loans: loans.filter(loan => loan.status === "active") },
        { title: "Terminados", loans: loans.filter(loan => loan.status in CLOSED_LABELS) },
    ].filter(group => group.loans.length > 0);
    const owed = loans.reduce((total, loan) => loan.status === "active" ? total + loan.remaining : total, 0);

    return (
        <section aria-label="Préstamos familiares" className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-foreground/10 bg-card p-5">
                <div>
                    <p className="text-sm text-muted-foreground">Dinero prestado por recuperar</p>
                    <p className="text-3xl font-black tabular-nums tracking-tight">{formatCurrency(owed)}</p>
                </div>
                <Button onClick={() => setDialog({ kind: "new" })} className="w-full sm:w-auto">
                    <Plus size={16} className="mr-2" /> Nuevo préstamo
                </Button>
            </div>

            {loans.length === 0 && (
                <EmptyState icon={Handshake} title="Aún no hay préstamos">
                    Elige de qué cuenta sale el dinero, acuerden cuotas e intereses y firmen todos desde su celular.
                </EmptyState>
            )}

            {groups.map(group => (
                <div key={group.title} className="space-y-2">
                    <h2 className="px-1 text-sm font-bold text-muted-foreground">{group.title}</h2>
                    <ul className="space-y-3">
                        {group.loans.map(loan => (
                            <LoanCard key={loan.id} loan={loan} onSign={() => setDialog({ kind: "sign", loan })} onPay={() => setDialog({ kind: "pay", loan })} />
                        ))}
                    </ul>
                </div>
            ))}

            {dialog?.kind === "new" && <LoanForm onClose={close} />}
            {dialog?.kind === "sign" && <SignLoan loan={dialog.loan} onClose={close} />}
            {dialog?.kind === "pay" && <PayLoan loan={dialog.loan} onClose={close} />}
        </section>
    );
}

function LoanCard({ loan, onSign, onPay }: { loan: FamilyLoan; onSign: () => void; onPay: () => void }) {
    const { declineLoan } = useFamilyLoans();
    const [confirming, setConfirming] = useState(false);
    const isActive = loan.status === "active";
    const signed = loan.signatures.filter(item => item.signed_at).length;
    const next = isActive ? loan.schedule.find(item => item.paid < item.amount) : undefined;
    const progress = Math.min(100, (loan.paid / (loan.agreed_total + loan.late_interest)) * 100);
    const canDecline = loan.status === "pending" && (loan.can_sign || loan.can_cancel);

    return (
        <li className={`rounded-2xl border bg-card p-4 sm:p-5 ${loan.overdue > 0 && isActive ? "border-rose-500/40" : "border-foreground/10"}`}>
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="font-bold">{loan.reason}</p>
                    <p className="text-sm text-muted-foreground">Para {loan.borrower_name} · {loan.source_name}</p>
                </div>
                <div className="shrink-0 text-right">
                    <p className="font-bold tabular-nums">{formatCurrency(isActive ? loan.remaining : loan.principal)}</p>
                    <p className="text-sm text-muted-foreground">{isActive ? "por pagar" : CLOSED_LABELS[loan.status] ?? `${signed} de ${loan.signatures.length} firmas`}</p>
                </div>
            </div>

            {isActive && (
                <div className="mt-4 space-y-2 text-sm">
                    <div role="progressbar" aria-label="Pagado" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)} className="h-2 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
                    </div>
                    {loan.overdue > 0
                        ? <p className="font-semibold text-rose-600 dark:text-rose-400">{formatCurrency(loan.overdue)} en atraso</p>
                        : next && <p className="text-muted-foreground">Próximo pago: {formatCurrency(next.amount - next.paid)} el {formatDay(next.due_date)}</p>}
                    {loan.late_interest > 0 && <p className="text-muted-foreground">Mora sumada al total: {formatCurrency(loan.late_interest)}</p>}
                </div>
            )}

            <details className="mt-3 text-sm">
                <summary className="cursor-pointer py-2 font-semibold text-primary">Condiciones, firmas y pagos</summary>
                <div className="mt-2 space-y-4">
                    <LoanTerms loan={loan} />
                    <ul className="grid gap-2 sm:grid-cols-2">
                        {loan.signatures.map(item => (
                            <li key={item.user_id} className="rounded-2xl border border-foreground/10 p-3">
                                <p className="flex items-center gap-2 font-semibold">
                                    {item.rejected_at ? <X size={15} className="text-rose-500" aria-hidden="true" /> : item.signed_at ? <Check size={15} className="text-emerald-600" aria-hidden="true" /> : <Clock size={15} className="text-muted-foreground" aria-hidden="true" />}
                                    <span className="truncate">{item.name}</span>
                                </p>
                                {item.signature && <SignatureDrawing path={item.signature} className="h-16 w-full" />}
                                <p className="text-xs text-muted-foreground">
                                    {item.rejected_at ? "Rechazó el préstamo" : item.signed_at ? `Firmó el ${new Date(item.signed_at).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}` : "Falta su firma"}
                                </p>
                            </li>
                        ))}
                    </ul>
                    {(isActive || loan.status === "paid") && (
                        <ul aria-label="Cuotas" className="divide-y divide-foreground/10 rounded-2xl border border-foreground/10 px-4">
                            {loan.schedule.map(item => (
                                <li key={item.number} className="flex justify-between gap-3 py-2.5">
                                    <span>Cuota {item.number} · {formatDay(item.due_date)}</span>
                                    <span className="text-right tabular-nums">
                                        {formatCurrency(item.amount)}
                                        <span className="block text-xs text-muted-foreground">
                                            {item.paid >= item.amount ? "Pagada" : item.paid > 0 ? `Faltan ${formatCurrency(item.amount - item.paid)}` : "Pendiente"}
                                        </span>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                    {loan.payments.length > 0 && (
                        <ul aria-label="Abonos" className="space-y-1 text-muted-foreground">
                            {loan.payments.map(item => <li key={item.id}>Abono de {formatCurrency(item.amount)} el {formatDay(item.paid_on)}</li>)}
                        </ul>
                    )}
                </div>
            </details>

            {(loan.can_sign || canDecline || (isActive && loan.is_borrower)) && (
                <div className="mt-3 flex flex-wrap gap-2">
                    {loan.can_sign && <Button onClick={onSign}><PenLine size={16} className="mr-2" /> Revisar y firmar</Button>}
                    {isActive && loan.is_borrower && <Button onClick={onPay}>Abonar</Button>}
                    {canDecline && (
                        <Button variant={confirming ? "danger" : "ghost"} disabled={declineLoan.isPending} onClick={() => confirming ? declineLoan.mutate(loan.id) : setConfirming(true)}>
                            {loan.can_cancel ? (confirming ? "Sí, cancelar solicitud" : "Cancelar solicitud") : (confirming ? "Sí, rechazar" : "Rechazar")}
                        </Button>
                    )}
                </div>
            )}
            {declineLoan.error && <p role="alert" className="mt-2 text-sm text-rose-500">{declineLoan.error.message}</p>}
        </li>
    );
}
