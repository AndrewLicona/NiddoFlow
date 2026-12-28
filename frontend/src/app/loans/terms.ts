import type { FamilyLoan, LoanFrequency } from "@/lib/api/familyLoans.api";
import { formatCurrency } from "@/utils/format";
import { formatDay } from "@/utils/date";

export const FREQUENCY_LABELS: Record<LoanFrequency, string> = {
    weekly: "Cada semana",
    biweekly: "Cada 15 días",
    monthly: "Cada mes",
};

/** Mismo cálculo que `family_loan_schedule`: pesos enteros y la última cuota absorbe el redondeo. */
export function previewLoan(principal: number, interestRate: number, installments: number) {
    const total = Math.round(principal * (1 + interestRate / 100));
    const installment = Math.floor(total / installments);
    return { total, installment, last: total - installment * (installments - 1) };
}

/** Condiciones completas, tal como se firman. */
export function loanTerms(loan: FamilyLoan): [string, string][] {
    const { installment, last } = previewLoan(loan.principal, loan.interest_rate, loan.installments);
    return [
        ["Recibe", loan.borrower_name],
        ["Sale de", loan.source_name],
        ["Monto", formatCurrency(loan.principal)],
        ["Interés", `${loan.interest_rate} % (${formatCurrency(loan.agreed_total - loan.principal)})`],
        ["Total por devolver", formatCurrency(loan.agreed_total)],
        ...(loan.installments === 1
            ? [["Fecha de pago", formatDay(loan.first_due_date)] as [string, string]]
            : [
                ["Cuotas", `${loan.installments} de ${formatCurrency(installment)}${last === installment ? "" : ` (la última, ${formatCurrency(last)})`}`],
                ["Se paga", `${FREQUENCY_LABELS[loan.frequency]} desde el ${formatDay(loan.first_due_date)}`],
            ] as [string, string][]),
        ["Si se atrasa", loan.late_rate > 0
            ? `${loan.late_rate} % mensual sobre lo vencido, contado por días`
            : "Sin recargo"],
    ];
}
