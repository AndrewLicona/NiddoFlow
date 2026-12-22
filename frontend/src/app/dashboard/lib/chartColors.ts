/**
 * Colores de los gráficos. Son hexadecimales fijos (no variables CSS) porque los
 * reportes se exportan a PDF con html2canvas. Validados para daltonismo y
 * contraste sobre las tarjetas claras (#F7F7F7) y oscuras (#121212).
 * El orden importa: separa los tonos que se confunden entre sí.
 */
export const CATEGORY_COLORS = ['#437FB8', '#B7763F', '#755FA5', '#3A9A73', '#994943', '#2C9BBD', '#8F5082', '#95923C'];

export const INCOME_COLOR = '#3B9A76';
export const EXPENSE_COLOR = '#A04A4D';
export const BALANCE_COLOR = '#76808D';
