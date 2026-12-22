/**
 * Dinero en formularios.
 *
 * - Texto visible: "1.500.000,50" (punto para los miles, coma para los centavos).
 * - Valor simple: "1500000.5", lo que entienden `Number()` y el backend.
 */

/** Da formato a lo que se está escribiendo. Los puntos se recalculan siempre. */
export function formatMoneyText(raw: string, allowNegative = false): string {
    const sign = allowNegative && raw.trimStart().startsWith('-') ? '-' : '';
    const clean = raw.replace(/[^\d,]/g, '');
    const comma = clean.indexOf(',');
    const whole = (comma < 0 ? clean : clean.slice(0, comma)).replace(/^0+(?=\d)/, '');
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    if (comma < 0) return sign + grouped;
    return `${sign}${grouped || '0'},${clean.slice(comma + 1).replace(/,/g, '').slice(0, 2)}`;
}

/** "1.500.000,50" → "1500000.50"; vacío si no hay ningún número. */
export function moneyTextToPlain(text: string): string {
    const plain = text.replace(/\./g, '').replace(',', '.').replace(/\.$/, '');
    return plain === '-' ? '' : plain;
}

/** 1500000.5 → "1.500.000,5" */
export function plainToMoneyText(value: string | number | null | undefined): string {
    if (value === null || value === undefined || value === '') return '';
    const number = Number(value);
    if (!Number.isFinite(number)) return '';
    const rounded = Math.round(number * 100) / 100;
    return formatMoneyText(String(rounded).replace('.', ','), true);
}

/** Lectura rápida de cifras largas: "25,5 millones". Vacío por debajo del millón. */
export function describeMoney(value: string | number | null | undefined): string {
    const number = Math.abs(Number(value || 0));
    if (!Number.isFinite(number) || number < 1_000_000) return '';
    const millions = Math.round(number / 10_000) / 100;
    const text = plainToMoneyText(millions);
    const about = Math.round(millions * 1_000_000) === number ? '' : 'Cerca de ';
    return `${about}${text} ${millions === 1 ? 'millón' : 'millones'}`;
}
