import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/atoms/Button';
import { InputField } from '@/components/ui/molecules/InputField';
import { MoneyField } from '@/components/ui/molecules/MoneyField';
import { formatCurrency } from '@/utils/format';
import { accountsApi } from '@/lib/api/accounts.api';

interface Props {
    cardId: string;
    debt: number;
    fundingAccounts: { id: string; name: string }[];
}

export default function CardPaymentForm({ cardId, debt, fundingAccounts }: Props) {
    const [open, setOpen] = useState(false);
    const [paid, setPaid] = useState(false);
    const paymentId = useRef<string | null>(null);
    const submitting = useRef(false);
    const client = useQueryClient();
    const payment = useMutation({
        mutationFn: (data: { id: string; amount: string; account_id: string }) =>
            accountsApi.payCreditCard(cardId, data),
        onSuccess: async () => {
            paymentId.current = null;
            setOpen(false);
            setPaid(true);
            await client.invalidateQueries({ predicate: ({ queryKey }) =>
                ['accounts', 'dashboard', 'transactions'].includes(String(queryKey[0])) });
        },
    });

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (submitting.current) return;
        submitting.current = true;
        const form = new FormData(event.currentTarget);
        paymentId.current ??= crypto.randomUUID();
        try {
            await payment.mutateAsync({
                id: paymentId.current,
                amount: String(form.get('amount')),
                account_id: String(form.get('account_id')),
            });
        } catch {
            // The mutation keeps the error and the same ID for a retry.
        } finally {
            submitting.current = false;
        }
    }

    return (
        <div className="mt-4 space-y-3">
            {paid && <p role="status" className="text-sm text-emerald-600">Abono registrado.</p>}
            {!open && debt > 0 && (fundingAccounts.length > 0
                ? <Button size="sm" type="button" onClick={() => { setPaid(false); setOpen(true); }}>Pagar tarjeta</Button>
                : <p className="text-sm text-foreground/60">Agrega una cuenta de origen para registrar un abono.</p>)}
            {open && (
                <form onSubmit={submit} className="space-y-3" onChange={() => { paymentId.current = null; payment.reset(); }}>
                    <fieldset disabled={payment.isPending} className="space-y-3">
                        <InputField label="Cuenta de origen" aria-label="Cuenta de origen" name="account_id" as="select" required>
                            <option value="">Elige una cuenta</option>
                            {fundingAccounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}
                        </InputField>
                        <MoneyField label="Monto del abono" name="amount" min={0.01} max={debt} hint={`Deuda actual: ${formatCurrency(debt)}`} required />
                        <div className="flex flex-wrap gap-2">
                            <Button size="sm" type="submit">{payment.isPending ? 'Registrando…' : 'Registrar abono'}</Button>
                            <Button size="sm" variant="ghost" type="button" onClick={() => { paymentId.current = null; payment.reset(); setOpen(false); }}>Cancelar</Button>
                        </div>
                    </fieldset>
                    {payment.error && <p role="alert" className="text-sm text-rose-600">{payment.error.message}</p>}
                </form>
            )}
        </div>
    );
}
