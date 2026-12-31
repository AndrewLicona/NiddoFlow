"use client";

import { useState, type FormEvent } from "react";
import { PenLine } from "lucide-react";
import { usePaymentReceipts } from "@/hooks/usePaymentReceipts";
import type { PaymentReceipt } from "@/lib/api/paymentReceipts.api";
import { formatCurrency } from "@/utils/format";
import { formatDay } from "@/utils/date";
import { Button } from "@/components/ui/atoms/Button";
import { Modal } from "@/components/ui/molecules/Modal";
import { SignatureList } from "./SignatureList";
import { SignaturePad, isSigned } from "./SignaturePad";

/** Recibos de una deuda o de un préstamo, cada uno con la firma de toda la familia. */
export function PaymentReceipts({ debtId, loanId }: { debtId?: string; loanId?: string }) {
    const { receipts: all } = usePaymentReceipts();
    const [signing, setSigning] = useState<PaymentReceipt | null>(null);
    const receipts = all.filter(item => debtId ? item.debt_id === debtId : item.loan_id === loanId);
    if (!receipts.length) return null;

    return (
        <div className="mt-4 text-sm">
            <h3 className="font-semibold">Recibos de pago</h3>
            <ul className="mt-1 divide-y divide-foreground/10">
                {receipts.map(receipt => (
                    <li key={receipt.id} className="py-2">
                        <details>
                            <summary className="cursor-pointer py-1">
                                <strong className="tabular-nums">{formatCurrency(receipt.amount)}</strong> el {formatDay(receipt.paid_on)}
                                <span className="text-muted-foreground"> · {receipt.signatures.filter(item => item.signed_at).length} de {receipt.signatures.length} firmas</span>
                            </summary>
                            <p className="my-2 text-muted-foreground">Lo registró {receipt.paid_by_name}.</p>
                            <SignatureList signatures={receipt.signatures} />
                        </details>
                        {receipt.can_sign && (
                            <Button size="sm" className="mt-2" onClick={() => setSigning(receipt)}>
                                <PenLine size={16} className="mr-2" /> Firmar recibo
                            </Button>
                        )}
                    </li>
                ))}
            </ul>
            {signing && <SignReceipt receipt={signing} onClose={() => setSigning(null)} />}
        </div>
    );
}

function SignReceipt({ receipt, onClose }: { receipt: PaymentReceipt; onClose: () => void }) {
    const { signReceipt } = usePaymentReceipts();
    const [signature, setSignature] = useState("");

    const submit = (event: FormEvent) => {
        event.preventDefault();
        signReceipt.mutateAsync({ id: receipt.id, signature }).then(onClose, () => undefined);
    };

    return (
        <Modal title="Firmar recibo" description={receipt.concept} onClose={onClose}>
            <form onSubmit={submit} className="space-y-4">
                <p>
                    Pago de <strong className="tabular-nums">{formatCurrency(receipt.amount)}</strong> del {formatDay(receipt.paid_on)}, registrado por {receipt.paid_by_name}.
                </p>
                <SignaturePad value={signature} onChange={setSignature} disabled={signReceipt.isPending} />
                <p className="text-xs text-muted-foreground">Con tu firma confirmas que este pago se hizo.</p>
                {signReceipt.error && <p role="alert" className="text-sm text-rose-500">{signReceipt.error.message}</p>}
                <Button type="submit" size="lg" className="w-full" disabled={!isSigned(signature) || signReceipt.isPending}>
                    {signReceipt.isPending ? "Firmando…" : "Firmar recibo"}
                </Button>
            </form>
        </Modal>
    );
}
