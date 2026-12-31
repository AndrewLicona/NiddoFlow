/** Estilo común de las gráficas: ejes legibles, cuadrícula discreta y el mismo globo de datos. */
export const AXIS = {
    axisLine: false,
    tickLine: false,
    tick: { fontSize: 11, fill: 'var(--muted-foreground)' },
} as const;

export const GRID = { vertical: false, stroke: 'currentColor', strokeOpacity: 0.08 } as const;

export const TOOLTIP = {
    contentStyle: {
        borderRadius: '12px',
        border: '1px solid var(--border)',
        backgroundColor: 'var(--card)',
        color: 'var(--foreground)',
        fontSize: '13px',
    },
    itemStyle: { color: 'var(--foreground)', padding: 0 },
    labelStyle: { color: 'var(--muted-foreground)', marginBottom: 4 },
    cursor: { stroke: 'currentColor', strokeOpacity: 0.2, fill: 'currentColor', fillOpacity: 0.05 },
} as const;

const number = (value: number) => value.toLocaleString('es-CO', { maximumFractionDigits: 1 });

/** Dinero corto para los ejes: "$ 850 mil", "$ 1,2 M". */
export function shortMoney(value: number): string {
    const size = Math.abs(value);
    if (size >= 1e6) return `$ ${number(value / 1e6)} M`;
    if (size >= 1e3) return `$ ${number(value / 1e3)} mil`;
    return `$ ${number(value)}`;
}

/** "2026-12-30" → "30 dic"; "2026-12" → "dic 2026". Sin desfase de zona horaria. */
export function shortDate(value: string): string {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(year, month - 1, day || 1);
    const name = date.toLocaleDateString('es-CO', { month: 'short' }).replace('.', '');
    return day ? `${day} ${name}` : `${name} ${year}`;
}

type Slice = { name: string; value: number; isOther?: boolean };

/** Las más grandes y el resto junto en una sola: así ningún color se repite. */
export function topWithOthers(items: Slice[], others: string, limit = 6): Slice[] {
    const sorted = items.filter(item => item.value > 0).sort((a, b) => b.value - a.value);
    const rows = sorted.slice(0, limit);
    const rest = sorted.slice(limit);
    if (rest.length === 1) return [...rows, rest[0]];
    return rest.length ? [...rows, { name: others, value: rest.reduce((sum, item) => sum + item.value, 0), isOther: true }] : rows;
}
