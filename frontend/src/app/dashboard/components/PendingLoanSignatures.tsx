"use client";

import Link from "next/link";
import { PenLine } from "lucide-react";
import { useFamilyLoans } from "@/hooks/useFamilyLoans";

/** Avisa a cada miembro que falta su firma: sin ella el préstamo no avanza. */
export default function PendingLoanSignatures() {
    const { loans } = useFamilyLoans();
    const pending = loans.filter(loan => loan.can_sign);
    if (!pending.length) return null;

    return (
        <Link href="/loans" className="flex items-center gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4 text-sm hover:bg-primary/15">
            <PenLine size={18} aria-hidden="true" className="shrink-0 text-primary" />
            <span>
                <strong className="block">{pending.length === 1 ? "Falta tu firma en un préstamo" : `Falta tu firma en ${pending.length} préstamos`}</strong>
                <span className="text-muted-foreground">{pending.map(loan => loan.reason).join(", ")}</span>
            </span>
        </Link>
    );
}
