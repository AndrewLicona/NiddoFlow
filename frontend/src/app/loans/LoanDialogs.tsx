"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useAccounts } from "@/hooks/useAccounts";
import { useFamily } from "@/hooks/useFamily";
import { useFamilyLoans } from "@/hooks/useFamilyLoans";
import type { FamilyLoan, LoanFrequency } from "@/lib/api/familyLoans.api";
import { formatCurrency } from "@/utils/format";
import { formatDay, localDate } from "@/utils/date";
import { Button } from "@/components/ui/atoms/Button";
import { InputField } from "@/components/ui/molecules/InputField";
import { Modal } from "@/components/ui/molecules/Modal";
import { MoneyField } from "@/components/ui/molecules/MoneyField";
import { Segmented } from "@/components/ui/molecules/Segmented";
import { SelectField } from "@/components/ui/molecules/SelectField";
import { SignaturePad, isSigned } from "./SignaturePad";
import { FREQUENCY_LABELS, loanTerms, previewLoan } from "./terms";

interface Account { id: string; name: string; type: "personal" | "joint"; balance: number; user_id: string | null; kind?: string }
interface Member { id: string; full_name: string | null; email: string | null }

const tomorrow = () => {
    const date = new Date();
    date.setDate(date.getDate() + 1);
    return localDate(date);
};

function useCashAccounts() {
    const { accounts, isLoading } = useAccounts();
    const cash = (accounts as Account[]).filter(account => account.kind !== "credit_card");
    return { cash, personal: cash.filter(account => account.type === "personal"), isLoading };
}

function FormError({ error }: { error: Error | null }) {
    return error && <p role="alert" className="text-sm text-rose-500">{error.message}</p>;
}

export function LoanForm({ onClose }: { onClose: () => void }) {
    const { createLoan } = useFamilyLoans();
    const { cash } = useCashAccounts();
    const { members } = useFamily();
    // El mismo id en cada reintento evita crear el préstamo dos veces.
    const [id] = useState(() => crypto.randomUUID());
    const [chosenAccount, setAccount] = useState("");
    const [borrowerId, setBorrower] = useState("");
    const [reason, setReason] = useState("");
    const [principal, setPrincipal] = useState("");
    const [interest, setInterest] = useState("");
    const [lateRate, setLateRate] = useState("");
    const [plan, setPlan] = useState<"installments" | "single">("installments");
    const [count, setCount] = useState("3");
    const [frequency, setFrequency] = useState<LoanFrequency>("monthly");
    const [firstDate, setFirstDate] = useState("");

    const account = cash.find(item => item.id === chosenAccount) ?? cash.find(item => item.type === "joint") ?? cash[0];
    // De una cuenta personal solo puede salir dinero para otra persona.
    const borrowers = (members as Member[]).filter(member => account?.type !== "personal" || member.id !== account.user_id);
    const borrower = borrowers.find(member => member.id === borrowerId);
    const installments = plan === "single" ? 1 : Math.min(60, Math.max(1, Math.trunc(Number(count)) || 1));
    const amount = Number(principal) || 0;
    const preview = previewLoan(amount, Number(interest) || 0, installments);

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!account || !borrower) return;
        createLoan.mutateAsync({
            id,
            account_id: account.id,
            borrower_id: borrower.id,
            reason: reason.trim(),
            principal: amount,
            interest_rate: Number(interest) || 0,
            late_rate: Number(lateRate) || 0,
            installments,
            frequency,
            first_due_date: firstDate,
        }).then(onClose, () => undefined);
    };

    return (
        <Modal title="Nuevo préstamo" description="Se entrega el dinero cuando firmen todos los miembros." onClose={onClose}>
            <form onSubmit={submit} className="space-y-4">
                <SelectField label="Sale de" aria-label="Sale de" value={account?.id ?? ""} onChange={event => setAccount(event.target.value)} required>
                    {!cash.length && <option value="">No tienes cuentas</option>}
                    {cash.map(item => (
                        <option key={item.id} value={item.id}>
                            {item.name} · {item.type === "joint" ? "compartida" : "tuya"} ({formatCurrency(item.balance)})
                        </option>
                    ))}
                </SelectField>
                <SelectField label="Lo recibe" aria-label="Lo recibe" value={borrower?.id ?? ""} onChange={event => setBorrower(event.target.value)} required>
                    <option value="">Elige a una persona</option>
                    {borrowers.map(member => <option key={member.id} value={member.id}>{member.full_name || member.email}</option>)}
                </SelectField>
                <InputField label="Para qué es" aria-label="Para qué es" value={reason} onChange={event => setReason(event.target.value)} placeholder="Arreglo de la moto" maxLength={200} pattern=".*\S.*" required />
                <MoneyField label="Monto" value={principal} onValueChange={value => setPrincipal(value.split(".")[0])} min={1} max={account ? Math.max(0, Math.floor(account.balance)) : undefined} required />

                <Segmented label="Forma de pago" value={plan} onChange={setPlan} options={[{ value: "installments", label: "En cuotas" }, { value: "single", label: "En una fecha" }]} />
                {plan === "installments" && (
                    <div className="grid grid-cols-2 gap-3">
                        <InputField label="Cuotas" aria-label="Cuotas" type="number" inputMode="numeric" min={2} max={60} step={1} value={count} onChange={event => setCount(event.target.value)} required />
                        <SelectField label="Se paga" aria-label="Se paga" value={frequency} onChange={event => setFrequency(event.target.value as LoanFrequency)}>
                            {Object.entries(FREQUENCY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </SelectField>
                    </div>
                )}
                <InputField label={plan === "single" ? "Fecha de pago" : "Primera cuota"} aria-label={plan === "single" ? "Fecha de pago" : "Primera cuota"} type="date" min={tomorrow()} value={firstDate} onChange={event => setFirstDate(event.target.value)} required />

                <div className="grid grid-cols-2 gap-3">
                    <InputField label="Interés total %" aria-label="Interés total en porcentaje" type="number" inputMode="decimal" min={0} max={100} step={0.01} placeholder="0" value={interest} onChange={event => setInterest(event.target.value)} />
                    <InputField label="Mora mensual %" aria-label="Mora mensual en porcentaje" type="number" inputMode="decimal" min={0} max={100} step={0.01} placeholder="0" value={lateRate} onChange={event => setLateRate(event.target.value)} />
                </div>
                <p className="text-xs text-muted-foreground">
                    El interés se cobra una sola vez sobre el monto. La mora solo se suma si una cuota se atrasa, por cada día de atraso.
                </p>

                {amount > 0 && (
                    <div className="space-y-1 rounded-2xl bg-muted p-4 text-sm" aria-live="polite">
                        <p>Devuelve <strong className="tabular-nums">{formatCurrency(preview.total)}</strong>
                            {installments > 1 && <> en {installments} cuotas de <strong className="tabular-nums">{formatCurrency(preview.installment)}</strong></>}.
                        </p>
                        {Number(lateRate) > 0 && (
                            <p className="text-muted-foreground">
                                Si se atrasa 10 días en un pago, se suman {formatCurrency(Math.round(preview.installment * Number(lateRate) / 300))}.
                            </p>
                        )}
                    </div>
                )}

                <FormError error={createLoan.error} />
                <Button type="submit" size="lg" className="w-full" disabled={createLoan.isPending || !account}>
                    {createLoan.isPending ? "Enviando…" : "Pedir firmas"}
                </Button>
            </form>
        </Modal>
    );
}

export function SignLoan({ loan, onClose }: { loan: FamilyLoan; onClose: () => void }) {
    const { signLoan } = useFamilyLoans();
    const { personal, isLoading } = useCashAccounts();
    const [signature, setSignature] = useState("");
    const [chosenAccount, setAccount] = useState("");
    const accountId = chosenAccount || personal[0]?.id || "";
    const isLast = loan.signatures.filter(item => !item.signed_at).length === 1;
    const needsAccount = loan.is_borrower && !isLoading && !accountId;

    const submit = (event: FormEvent) => {
        event.preventDefault();
        signLoan.mutateAsync({ id: loan.id, signature, ...(loan.is_borrower ? { borrower_account_id: accountId } : {}) })
            .then(onClose, () => undefined);
    };

    return (
        <Modal title="Firmar préstamo" description={loan.reason} onClose={onClose}>
            <form onSubmit={submit} className="space-y-4">
                <LoanTerms loan={loan} />
                {loan.is_borrower && (needsAccount
                    ? <p className="text-sm">Necesitas una cuenta personal para recibir el dinero. <Link href="/accounts/new" className="font-semibold text-primary underline">Crear cuenta</Link></p>
                    : (
                        <SelectField label="Recibes el dinero en" aria-label="Recibes el dinero en" value={accountId} onChange={event => setAccount(event.target.value)} required>
                            {personal.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
                        </SelectField>
                    ))}
                <SignaturePad value={signature} onChange={setSignature} disabled={signLoan.isPending} />
                <p className="text-xs text-muted-foreground">
                    Al firmar aceptas estas condiciones. {isLast ? "Es la última firma: el dinero se moverá de inmediato." : "El dinero se mueve cuando firmen todos."}
                </p>
                <FormError error={signLoan.error} />
                <Button type="submit" size="lg" className="w-full" disabled={!isSigned(signature) || signLoan.isPending || (loan.is_borrower && !accountId)}>
                    {signLoan.isPending ? "Firmando…" : isLast ? "Firmar y entregar el dinero" : "Firmar"}
                </Button>
            </form>
        </Modal>
    );
}

export function PayLoan({ loan, onClose }: { loan: FamilyLoan; onClose: () => void }) {
    const { payLoan } = useFamilyLoans();
    const { personal } = useCashAccounts();
    const next = loan.schedule.find(item => item.paid < item.amount);
    const [payment, setPayment] = useState(() => ({
        id: crypto.randomUUID() as string,
        amount: String(Math.min(loan.remaining, loan.overdue || (next ? next.amount - next.paid : loan.remaining))),
        account: "",
    }));
    const accountId = payment.account || personal[0]?.id || "";
    // Otro monto u otra cuenta es otro abono; el mismo id solo sirve para reintentar.
    const change = (patch: Partial<typeof payment>) => setPayment(current => ({ ...current, ...patch, id: crypto.randomUUID() }));

    const submit = (event: FormEvent) => {
        event.preventDefault();
        payLoan.mutateAsync({ loanId: loan.id, id: payment.id, account_id: accountId, amount: Number(payment.amount) })
            .then(onClose, () => undefined);
    };

    return (
        <Modal title="Abonar al préstamo" description={`Faltan ${formatCurrency(loan.remaining)} de «${loan.reason}».`} onClose={onClose}>
            <form onSubmit={submit} className="space-y-4">
                <MoneyField label="Monto del abono" value={payment.amount} onValueChange={value => change({ amount: value.split(".")[0] })} min={1} max={loan.remaining} required
                    hint={next ? `Cuota ${next.number}: ${formatCurrency(next.amount - next.paid)}, vence el ${formatDay(next.due_date)}` : undefined} />
                <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="secondary" onClick={() => change({ amount: String(loan.remaining) })}>Pagar todo</Button>
                    {loan.overdue > 0 && loan.overdue < loan.remaining && (
                        <Button type="button" size="sm" variant="secondary" onClick={() => change({ amount: String(loan.overdue) })}>Ponerme al día</Button>
                    )}
                </div>
                <SelectField label="Pagas desde" aria-label="Pagas desde" value={accountId} onChange={event => change({ account: event.target.value })} required>
                    {!personal.length && <option value="">No tienes cuentas personales</option>}
                    {personal.map(account => <option key={account.id} value={account.id}>{account.name} ({formatCurrency(account.balance)})</option>)}
                </SelectField>
                <p className="text-xs text-muted-foreground">Revisa el monto: un abono registrado no se puede deshacer.</p>
                <FormError error={payLoan.error} />
                <Button type="submit" size="lg" className="w-full" disabled={payLoan.isPending || !accountId}>
                    {payLoan.isPending ? "Registrando…" : "Registrar abono"}
                </Button>
            </form>
        </Modal>
    );
}

export function LoanTerms({ loan }: { loan: FamilyLoan }) {
    return (
        <dl className="divide-y divide-foreground/10 rounded-2xl border border-foreground/10 px-4 text-sm">
            {loanTerms(loan).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 py-2.5">
                    <dt className="shrink-0 text-muted-foreground">{label}</dt>
                    <dd className="text-right font-semibold">{value}</dd>
                </div>
            ))}
        </dl>
    );
}
