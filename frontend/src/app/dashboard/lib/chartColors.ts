/**
 * Colores de los gráficos. Son hexadecimales fijos (no variables CSS) porque los
 * reportes se exportan a PDF con html2canvas. Validados para daltonismo y
 * contraste sobre las tarjetas claras (#F7F7F7) y oscuras (#121212).
 * El orden importa: separa los tonos que se confunden entre sí.
 */
export const CATEGORY_COLORS = ['#3B7DF6', '#E06A00', '#10A17F', '#8B5CF6', '#DB2F3F', '#0899C2', '#A08400', '#C93FA0'];

/** Neutro: el resto agrupado o la serie de comparación. */
export const OTHER_COLOR = '#808080';

export const INCOME_COLOR = '#10A17F';
export const EXPENSE_COLOR = '#DB2F3F';
export const BALANCE_COLOR = '#3B7DF6';
