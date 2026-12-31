"use client";

import Link from "next/link";
import { PenLine } from "lucide-react";
import { useFamilyLoans } from "@/hooks/useFamilyLoans";
import { usePaymentReceipts } from "@/hooks/usePaymentReceipts";

/** Avisa a cada miembro qué le falta firmar: préstamos nuevos y recibos de pago. */
export default function PendingSignatures() {
    const { loans } = useFamilyLoans();
    const { receipts } = usePaymentReceipts();
    const toSign = receipts.filter(receipt => receipt.can_sign);
    const notices = [
        { href: "/loans", one: "un préstamo", many: "préstamos", names: loans.filter(loan => loan.can_sign).map(loan => loan.reason) },
        { href: "/loans", one: "un recibo de préstamo", many: "recibos de préstamos", names: toSign.filter(item => item.loan_id).map(item => item.concept) },
        { href: "/debts", one: "un recibo de deuda", many: "recibos de deudas", names: toSign.filter(item => item.debt_id).map(item => item.concept) },
    ].filter(notice => notice.names.length > 0);
    if (!notices.length) return null;

    return (
        <div className="space-y-2">
            {notices.map(({ href, one, many, names }) => (
                <Link key={many} href={href} className="flex items-center gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4 text-sm hover:bg-primary/15">
                    <PenLine size={18} aria-hidden="true" className="shrink-0 text-primary" />
                    <span>
                        <strong className="block">Falta tu firma en {names.length === 1 ? one : `${names.length} ${many}`}</strong>
                        <span className="text-muted-foreground">{[...new Set(names)].join(", ")}</span>
                    </span>
                </Link>
            ))}
        </div>
    );
}
