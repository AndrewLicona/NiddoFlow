'use client';

import { useQuery } from '@tanstack/react-query';
import { insightsApi } from '@/lib/api/insights.api';
import { formatCurrency } from '@/utils/format';
import { BALANCE_COLOR } from '../lib/chartColors';
import { ChartMessage } from './ChartMessage';

/** Porcentaje del ahorro familiar que ha puesto cada miembro. Crece con la familia: no usa scroll. */
export default function FamilySavingsChart() {
    // Bajo "insights": registrar o borrar un movimiento también lo actualiza.
    const { data, isLoading, error } = useQuery({ queryKey: ['insights', 'savings'], queryFn: insightsApi.getSavings });

    if (isLoading) return <div className="h-80 w-full animate-pulse rounded-3xl bg-foreground/[0.02]" />;
    if (error || !data) return <p role="alert" className="text-sm text-muted-foreground">No se pudo cargar el ahorro de la familia. Revisa tu conexión.</p>;

    const total = data.reduce((sum, item) => sum + item.amount, 0);
    if (total === 0) {
        return <ChartMessage>Aún no hay aportes. Aparecerán cuando alguien ponga dinero en una cuenta compartida o en una meta.</ChartMessage>;
    }

    return (
        <div className="space-y-6">
            <div>
                <p className="text-sm text-muted-foreground">Entre todos han aportado</p>
                <p className="text-2xl font-bold tabular-nums">{formatCurrency(total)}</p>
            </div>
            <ul className="space-y-5">
                {data.map(item => (
                    <li key={item.user_id ?? 'sin-asignar'}>
                        <div className="flex items-end justify-between gap-3">
                            <div className="min-w-0">
                                <p className="truncate font-semibold leading-tight">{item.member}</p>
                                <p className="text-sm tabular-nums text-muted-foreground">{formatCurrency(item.amount)}</p>
                            </div>
                            <strong className="shrink-0 text-xl leading-none tabular-nums">{item.percent.toLocaleString('es-CO')} %</strong>
                        </div>
                        <div className="mt-2 h-3 overflow-hidden rounded-full bg-foreground/10" aria-hidden="true">
                            <div className="h-full rounded-full" style={{ width: `${item.percent}%`, backgroundColor: BALANCE_COLOR }} />
                        </div>
                    </li>
                ))}
            </ul>
            <p className="text-xs text-muted-foreground">Dinero puesto en cuentas compartidas y metas, sin saldos iniciales ni préstamos.</p>
        </div>
    );
}
