"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowUpLeft, CheckCircle2, ChevronDown, Download, FileSpreadsheet, Loader2, ShieldCheck, UploadCloud } from "lucide-react";
import { canImport, useImport } from "@/hooks/useImport";
import type { ImportPreview, ImportRow } from "@/lib/api/import.api";
import { Button } from "@/components/ui/atoms/Button";
import { ListError } from "@/components/ui/molecules/ListState";
import { SelectField, selectStyles } from "@/components/ui/molecules/SelectField";
import { formatCurrency } from "@/utils/format";
import { formatDay } from "@/utils/date";

const ACCEPT = ".csv,.txt,.xlsx,.ofx,.qfx";
const MAX_BYTES = 10 * 1024 * 1024;
const PAGE = 100;

const VIEWS = [
    { id: "new", label: "Nuevos" },
    { id: "conflict", label: "Por revisar" },
    { id: "duplicate", label: "Ya registrados" },
    { id: "invalid", label: "Con errores" },
] as const;
type View = (typeof VIEWS)[number]["id"];

function downloadTemplate() {
    // El BOM hace que Excel muestre bien las tildes.
    const content = "\uFEFFFecha;Descripción;Valor\n22/12/2026;Mercado;-85.000\n20/12/2026;Nómina;2.500.000\n";
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "plantilla_movimientos.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function ImportClient() {
    const state = useImport();
    const { preview, result, isAnalyzing, error, analyze, reset } = state;
    const [fileName, setFileName] = useState("");
    const [fileError, setFileError] = useState("");

    const handleFile = (file: File) => {
        setFileName(file.name);
        if (file.size > MAX_BYTES) {
            setFileError("El archivo supera los 10 MB. Descarga un periodo más corto.");
            return;
        }
        setFileError("");
        analyze(file);
    };

    if (result) return (
        <section className="space-y-5 rounded-2xl border border-foreground/10 bg-card px-6 py-10 text-center">
            <CheckCircle2 size={40} aria-hidden="true" className="mx-auto text-emerald-500" />
            <div role="status">
                <h2 className="text-xl font-bold">
                    {result.created === 1 ? "1 movimiento importado" : `${result.created} movimientos importados`}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">Ya cuentan en tu saldo, tus presupuestos y tus reportes.</p>
            </div>
            {result.errors.length > 0 && (
                <div className="mx-auto max-w-lg text-left">
                    <ListError>
                        <strong className="block">Algunas filas no se guardaron</strong>
                        {result.errors.slice(0, 10).map((message, index) => <span key={index} className="block">{message}</span>)}
                        {result.errors.length > 10 && <span className="block">Y {result.errors.length - 10} más.</span>}
                    </ListError>
                </div>
            )}
            <div className="flex flex-col justify-center gap-2 sm:flex-row">
                <Link href="/transactions" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-6 text-sm font-bold text-primary-foreground hover:opacity-90">Ver en el historial</Link>
                <Button variant="ghost" onClick={reset}>Importar otro archivo</Button>
            </div>
        </section>
    );

    if (preview && preview.rows.length > 0) return <Review state={state} preview={preview} fileName={fileName} />;

    const problems = fileError ? [fileError] : error ? [error.message] : preview?.errors ?? [];
    return (
        <div className="space-y-5">
            {problems.length > 0 && !isAnalyzing && (
                <ListError>
                    <strong className="block">No pudimos leer {fileName || "el archivo"}</strong>
                    {problems.map((message, index) => <span key={index} className="block">{message}</span>)}
                </ListError>
            )}
            <DropZone isAnalyzing={isAnalyzing} fileName={fileName} onFile={handleFile} />
            <Guide />
        </div>
    );
}

function DropZone({ isAnalyzing, fileName, onFile }: { isAnalyzing: boolean; fileName: string; onFile: (file: File) => void }) {
    const input = useRef<HTMLInputElement>(null);
    const [isOver, setIsOver] = useState(false);

    return (
        <div
            onDragOver={(event) => { event.preventDefault(); setIsOver(true); }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setIsOver(false); }}
            onDrop={(event) => {
                event.preventDefault();
                setIsOver(false);
                const file = event.dataTransfer.files[0];
                if (file && !isAnalyzing) onFile(file);
            }}
            className={`rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors ${isOver ? "border-primary bg-primary/10" : "border-foreground/20 bg-card"}`}
        >
            <input
                ref={input}
                type="file"
                accept={ACCEPT}
                aria-label="Archivo del banco"
                className="hidden"
                onChange={(event) => {
                    const file = event.target.files?.[0];
                    // Vaciarlo permite volver a elegir el mismo archivo ya corregido.
                    event.target.value = "";
                    if (file) onFile(file);
                }}
            />
            {isAnalyzing
                ? <Loader2 size={36} aria-hidden="true" className="mx-auto animate-spin text-primary" />
                : <UploadCloud size={36} aria-hidden="true" className="mx-auto text-primary" />}
            <h2 className="mt-4 text-lg font-bold">{isAnalyzing ? `Leyendo ${fileName}…` : "Sube el archivo de tu banco"}</h2>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
                {isAnalyzing ? "Buscamos los movimientos y revisamos cuáles ya tienes." : "Excel (.xlsx), CSV u OFX. También puedes arrastrarlo hasta aquí."}
            </p>
            {!isAnalyzing && <Button onClick={() => input.current?.click()} size="lg" className="mt-5"><FileSpreadsheet size={18} className="mr-2" /> Elegir archivo</Button>}
            <p className="mt-5 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <ShieldCheck size={16} aria-hidden="true" className="shrink-0 text-emerald-500" /> Verás todo antes de guardar nada.
            </p>
        </div>
    );
}

function Guide() {
    return (
        <details className="group rounded-2xl border border-foreground/10 bg-card">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 font-semibold [&::-webkit-details-marker]:hidden">
                ¿De dónde saco el archivo?
                <ChevronDown size={18} aria-hidden="true" className="text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-4 px-5 pb-5 text-sm">
                <ol className="list-decimal space-y-2 pl-5 marker:font-bold marker:text-primary">
                    <li>Entra a la página web de tu banco desde un computador. Las apps del celular casi nunca lo permiten.</li>
                    <li>Abre tu cuenta y busca «Movimientos» o «Extractos».</li>
                    <li>Elige las fechas y descarga en <strong>Excel</strong> o <strong>CSV</strong>. El PDF no sirve.</li>
                    <li>Súbelo aquí. Reconocemos las columnas de fecha, descripción y valor.</li>
                </ol>
                <p className="text-muted-foreground">¿Tu banco no lo ofrece? Llena esta plantilla en Excel: los gastos van con signo menos.</p>
                <Button variant="secondary" size="sm" className="min-h-11" onClick={downloadTemplate}><Download size={16} className="mr-2" /> Descargar plantilla</Button>
            </div>
        </details>
    );
}

function Review({ state, preview, fileName }: { state: ReturnType<typeof useImport>; preview: ImportPreview; fileName: string }) {
    const { rows, updateRows, accountId, setAccountId, isImporting, error, commit, reset } = state;
    const count = (view: View) => rows.filter((row) => row.status === view).length;
    const views = VIEWS.filter(({ id }) => count(id) > 0);
    const [view, setView] = useState<View>(views[0].id);
    const [limit, setLimit] = useState(PAGE);

    const visible = rows.filter((row) => row.status === view);
    const selected = rows.filter((row) => row.selected && canImport(row));
    const sum = (type: ImportRow["type"]) => selected.filter((row) => row.type === type).reduce((total, row) => total + Math.abs(row.amount ?? 0), 0);
    const editable = view === "new" || view === "conflict";
    const allSelected = editable && visible.every((row) => row.selected);
    const inView = (row: ImportRow) => row.status === view && row.selected;
    const uncategorized = selected.filter((row) => row.type === "expense" && !row.category_id).length;
    const expenseCategories = preview.categories.filter((category) => category.type === "expense");

    return (
        <section aria-label="Revisar movimientos" className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                    <h2 className="text-lg font-bold">Revisa antes de guardar</h2>
                    <p className="truncate text-sm text-muted-foreground">{fileName} · {rows.length} filas</p>
                </div>
                <Button variant="ghost" size="sm" className="min-h-11" onClick={reset} disabled={isImporting}>Cambiar archivo</Button>
            </div>

            <div className="grid gap-4 rounded-2xl border border-foreground/10 bg-card p-5 sm:grid-cols-2">
                <SelectField label="¿De qué cuenta es este archivo?" aria-label="Cuenta" value={accountId} onChange={(event) => setAccountId(event.target.value)}
                    hint={preview.accounts.length ? undefined : "Primero crea una cuenta desde el menú Cuentas."}>
                    <option value="">Elige una cuenta</option>
                    {preview.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                </SelectField>
                <dl className="grid grid-cols-2 gap-3">
                    <div>
                        <dt className="text-sm text-muted-foreground">Entradas</dt>
                        <dd className="font-bold tabular-nums text-emerald-600 dark:text-emerald-400">+{formatCurrency(sum("income"))}</dd>
                    </div>
                    <div>
                        <dt className="text-sm text-muted-foreground">Salidas</dt>
                        <dd className="font-bold tabular-nums text-rose-600 dark:text-rose-400">−{formatCurrency(sum("expense"))}</dd>
                    </div>
                </dl>
            </div>

            <div role="group" aria-label="Qué filas ver" className="flex flex-wrap gap-2">
                {views.map(({ id, label }) => (
                    <button key={id} type="button" aria-pressed={view === id} onClick={() => { setView(id); setLimit(PAGE); }}
                        className={`min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold ${view === id ? "border-primary bg-primary text-primary-foreground" : "border-foreground/15 bg-card text-muted-foreground hover:text-foreground"}`}>
                        {label} <span className="tabular-nums">{count(id)}</span>
                    </button>
                ))}
            </div>

            {view === "conflict" && <p className="text-sm text-muted-foreground">Se parecen a algo que ya registraste. Marca solo los que de verdad falten.</p>}
            {view === "duplicate" && <p className="text-sm text-muted-foreground">Ya están en tu historial, así que no se vuelven a guardar.</p>}
            {view === "invalid" && <p className="text-sm text-muted-foreground">No tienen una fecha o un valor que podamos leer. No se guardan.</p>}

            <div className="overflow-hidden rounded-2xl border border-foreground/10 bg-card">
                {editable && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-foreground/10 px-4 py-2 text-sm">
                        <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
                            <input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={allSelected} onChange={(event) => updateRows((row) => row.status === view, { selected: event.target.checked })} />
                            Todos
                        </label>
                        <span className="ml-auto flex items-center text-muted-foreground">
                            Pasar a
                            <button type="button" className="min-h-11 px-2 font-semibold text-primary hover:underline" onClick={() => updateRows((row) => inView(row) && row.type !== "expense", { type: "expense", category_id: null })}>gastos</button>
                            o
                            <button type="button" className="min-h-11 px-2 font-semibold text-primary hover:underline" onClick={() => updateRows((row) => inView(row) && row.type !== "income", { type: "income", category_id: null })}>ingresos</button>
                        </span>
                    </div>
                )}
                <ul>
                    {visible.slice(0, limit).map((row) => (
                        <Row key={row.row_number} row={row} categories={preview.categories} onChange={(patch) => updateRows((other) => other.row_number === row.row_number, patch)} />
                    ))}
                </ul>
                {visible.length > limit && <Button variant="ghost" className="w-full !rounded-none" onClick={() => setLimit(limit + PAGE)}>Ver {Math.min(PAGE, visible.length - limit)} más</Button>}
            </div>

            {uncategorized > 0 && (
                <SelectField label={`Categoría para ${uncategorized === 1 ? "el gasto" : `los ${uncategorized} gastos`} sin categoría`} aria-label="Categoría para los gastos sin categoría" value=""
                    onChange={(event) => updateRows((row) => row.selected && row.type === "expense" && !row.category_id, { category_id: event.target.value || null })}>
                    <option value="">Dejar sin categoría</option>
                    {expenseCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </SelectField>
            )}

            {error && <ListError>No se pudo guardar: {error.message}</ListError>}

            <div className="flex flex-col items-center gap-2 sm:flex-row sm:justify-end">
                {!accountId && selected.length > 0 && <p className="text-sm text-muted-foreground">Elige la cuenta para continuar.</p>}
                <Button size="lg" className="w-full sm:w-auto" onClick={commit} isLoading={isImporting} disabled={!accountId || selected.length === 0}>
                    {isImporting ? "Guardando…" : selected.length === 1 ? "Importar 1 movimiento" : `Importar ${selected.length} movimientos`}
                </Button>
            </div>
        </section>
    );
}

function Row({ row, categories, onChange }: { row: ImportRow; categories: ImportPreview["categories"]; onChange: (patch: Partial<ImportRow>) => void }) {
    const editable = canImport(row);
    const income = row.type === "income";
    const name = row.description || row.merchant || "Sin descripción";
    const note = row.duplicate_reason || (row.status === "invalid" ? row.warnings.join(" ") : "");

    return (
        <li className={`flex items-start gap-3 border-b border-foreground/[0.07] px-4 py-3 last:border-0 ${editable && !row.selected ? "opacity-60" : ""}`}>
            {editable && (
                <input type="checkbox" checked={row.selected} onChange={(event) => onChange({ selected: event.target.checked })} aria-label={`Importar ${name}`} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--primary)]" />
            )}
            <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_11rem] sm:items-center">
                <div className="min-w-0">
                    <p className="break-words font-semibold">{name}</p>
                    <p className="text-sm text-muted-foreground">{row.date ? formatDay(row.date) : `Fila ${row.row_number}`}</p>
                    {note && <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">{note}</p>}
                </div>
                {editable && (
                    <div className="relative">
                        <select value={row.category_id ?? ""} onChange={(event) => onChange({ category_id: event.target.value || null })} aria-label={`Categoría de ${name}`} className={`${selectStyles} w-full !py-2 !pl-3 !pr-8`}>
                            <option value="">Sin categoría</option>
                            {categories.filter((category) => category.type === row.type).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                        </select>
                        <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    </div>
                )}
            </div>
            <button
                type="button"
                disabled={!editable}
                onClick={() => onChange({ type: income ? "expense" : "income", category_id: null })}
                aria-label={`${name}: ${income ? "ingreso" : "gasto"}${editable ? ". Cambiar" : ""}`}
                title={editable ? `Cambiar a ${income ? "gasto" : "ingreso"}` : undefined}
                className={`flex shrink-0 flex-col items-end rounded-lg px-2 py-0.5 sm:w-36 enabled:hover:bg-muted ${income ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}
            >
                <span className="font-bold tabular-nums">{row.amount === null ? "—" : `${income ? "+" : "−"}${formatCurrency(Math.abs(row.amount))}`}</span>
                <span className="flex items-center gap-1 text-xs font-semibold">
                    {income ? <ArrowDownRight size={12} aria-hidden="true" /> : <ArrowUpLeft size={12} aria-hidden="true" />}
                    {income ? "Ingreso" : "Gasto"}
                </span>
            </button>
        </li>
    );
}
