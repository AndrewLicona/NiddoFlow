'use client';

import { useQuery } from '@tanstack/react-query';
import { insightsApi } from '@/lib/api/insights.api';
import { formatCurrency } from '@/utils/format';
import { BALANCE_COLOR } from '../lib/chartColors';

/** Porcentaje del ahorro familiar que ha puesto cada miembro. */
export default function FamilySavingsChart() {
    // Bajo "insights": registrar o borrar un movimiento también lo actualiza.
    const { data, isLoading, error } = useQuery({ queryKey: ['insights', 'savings'], queryFn: insightsApi.getSavings });

    if (isLoading) return <div className="h-full w-full animate-pulse rounded-3xl bg-foreground/[0.02]" />;
    if (error || !data) return <p role="alert" className="text-sm text-muted-foreground">No se pudo cargar el ahorro de la familia. Revisa tu conexión.</p>;

    const total = data.reduce((sum, item) => sum + item.amount, 0);
    if (total === 0) {
        return (
            <p className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
                Aún no hay aportes. Aparecerán cuando alguien ponga dinero en una cuenta compartida o en una meta.
            </p>
        );
    }

    return (
        <div className="flex h-full flex-col gap-5">
            <p className="text-sm text-muted-foreground">
                Entre todos han aportado <strong className="text-foreground tabular-nums">{formatCurrency(total)}</strong>
            </p>
            <ul className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-1">
                {data.map(item => (
                    <li key={item.user_id ?? 'sin-asignar'}>
                        <div className="mb-1.5 flex items-baseline justify-between gap-3">
                            <span className="truncate font-semibold">{item.member}</span>
                            <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                                {formatCurrency(item.amount)} <strong className="ml-2 text-base text-foreground">{item.percent.toLocaleString('es-CO')} %</strong>
                            </span>
                        </div>
                        <div className="h-4 rounded-r bg-foreground/5" aria-hidden="true">
                            <div className="h-full rounded-r" style={{ width: `${item.percent}%`, backgroundColor: BALANCE_COLOR }} />
                        </div>
                    </li>
                ))}
            </ul>
            <p className="text-xs text-muted-foreground">
                Suma lo que cada uno ha puesto en cuentas compartidas y lo que ha aportado a metas desde su cuenta personal. No cuenta saldos iniciales ni préstamos.
            </p>
        </div>
    );
}
