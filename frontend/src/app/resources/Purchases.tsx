"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ReceiptText, Search, TrendingDown, TrendingUp } from "lucide-react";
import { useTransactions } from "@/hooks/useTransactions";
import { useCategories } from "@/hooks/useCategories";
import { Button } from "@/components/ui/atoms/Button";
import { SelectField } from "@/components/ui/molecules/SelectField";
import { EmptyState, ListError, ListSkeleton } from "@/components/ui/molecules/ListState";
import { formatCurrency } from "@/utils/format";
import { formatDay } from "@/utils/date";
import { formatQuantity } from "@/utils/numbers";

type Item = { id: string; item_name: string; quantity: number; total_price: number; category_id?: string | null; category?: string | null };
type Movement = { id: string; type: string; user_id?: string; description: string; date: string; items?: Item[] };
type Purchase = { id: string; date: string; quantity: number; unitPrice: number; total: number; movementId: string; description: string };
type Product = { key: string; name: string; category: string; purchases: Purchase[]; total: number };

const PAGE = 40;

const SORTS = {
    recent: { label: "Más recientes", compare: (a: Product, b: Product) => b.purchases[0].date.localeCompare(a.purchases[0].date) },
    spent: { label: "Donde más gastas", compare: (a: Product, b: Product) => b.total - a.total },
    often: { label: "Los que más compras", compare: (a: Product, b: Product) => b.purchases.length - a.purchases.length },
    name: { label: "Por nombre", compare: (a: Product, b: Product) => a.name.localeCompare(b.name, "es") },
};

/** Mismo producto aunque la factura cambie mayúsculas, tildes o espacios. */
const productKey = (name: string) =>
    name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

function groupProducts(movements: Movement[], categoryNames: Map<string, string>, creatorId?: string): Product[] {
    const products = new Map<string, Product>();
    const ordered = [...movements].sort((a, b) => b.date.localeCompare(a.date));
    for (const movement of ordered) {
        if (movement.type !== "expense" || (creatorId && movement.user_id !== creatorId)) continue;
        for (const item of movement.items ?? []) {
            const key = productKey(item.item_name);
            // La compra más reciente decide el nombre y la categoría.
            const product = products.get(key) ?? {
                key,
                name: item.item_name,
                category: categoryNames.get(item.category_id ?? "") ?? (item.category?.trim() || "Sin categoría"),
                purchases: [],
                total: 0,
            };
            const quantity = Number(item.quantity) || 1;
            const total = Number(item.total_price) || 0;
            product.purchases.push({
                id: item.id, date: movement.date, quantity, total, unitPrice: total / quantity,
                movementId: movement.id, description: movement.description,
            });
            product.total += total;
            products.set(key, product);
        }
    }
    return [...products.values()];
}

/** Cambio del precio por unidad frente a la compra anterior, en %. */
function priceChange([last, previous]: Purchase[]) {
    if (!previous?.unitPrice || !last.unitPrice) return 0;
    return Math.round((last.unitPrice / previous.unitPrice - 1) * 100);
}

export function Purchases({ creatorId }: { creatorId?: string }) {
    const [search, setSearch] = useState("");
    const [category, setCategory] = useState("");
    const [sort, setSort] = useState<keyof typeof SORTS>("recent");
    const [limit, setLimit] = useState(PAGE);
    const { categories } = useCategories();
    const { transactions, isLoading, error } = useTransactions();

    if (isLoading) return <ListSkeleton />;
    if (error) return <ListError>No se pudieron cargar los productos. Revisa tu conexión y vuelve a entrar.</ListError>;

    const categoryNames = new Map<string, string>(categories.map((item: { id: string; name: string }) => [item.id, item.name]));
    const products = groupProducts(transactions as Movement[], categoryNames, creatorId);
    if (!products.length) return (
        <EmptyState icon={ReceiptText} title="Aún no hay productos">
            Escanea una factura al registrar un gasto y aquí verás cuánto pagas por cada cosa.{" "}
            <Link href="/transactions/new" className="font-semibold text-primary underline">Escanear factura</Link>
        </EmptyState>
    );

    const options = [...new Set(products.map(product => product.category))].sort((a, b) => a.localeCompare(b, "es"));
    const term = productKey(search);
    const matches = products
        .filter(product => (!category || product.category === category)
            && (product.key.includes(term) || product.purchases.some(purchase => productKey(purchase.description).includes(term))))
        .sort(SORTS[sort].compare);

    return (
        <section className="space-y-4" aria-label="Precios de productos">
            <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
                <div className="relative">
                    <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input type="search" aria-label="Buscar producto o tienda" placeholder="Buscar producto o tienda" value={search}
                        onChange={event => { setSearch(event.target.value); setLimit(PAGE); }}
                        className="min-h-12 w-full rounded-xl border border-foreground/15 bg-card pl-11 pr-3 text-base outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20" />
                </div>
                <SelectField aria-label="Categoría" value={category} onChange={event => { setCategory(event.target.value); setLimit(PAGE); }}>
                    <option value="">Todas las categorías</option>
                    {options.map(name => <option key={name} value={name}>{name}</option>)}
                </SelectField>
                <SelectField aria-label="Ordenar" value={sort} onChange={event => setSort(event.target.value as keyof typeof SORTS)}>
                    {Object.entries(SORTS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
                </SelectField>
            </div>

            <p role="status" className="px-1 text-sm text-muted-foreground">
                {matches.length
                    ? <><strong className="text-foreground">{matches.length} {matches.length === 1 ? "producto" : "productos"}</strong> · {formatCurrency(matches.reduce((sum, product) => sum + product.total, 0))} en total</>
                    : "Ningún producto coincide con la búsqueda."}
            </p>

            <ul className="space-y-2">
                {matches.slice(0, limit).map(product => {
                    const [last] = product.purchases;
                    const change = priceChange(product.purchases);
                    return (
                        <li key={product.key}>
                            <details className="group rounded-2xl border border-foreground/10 bg-card">
                                <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate font-bold">{product.name}</span>
                                        <span className="block truncate text-sm text-muted-foreground">
                                            {product.category} · {product.purchases.length === 1 ? "1 compra" : `${product.purchases.length} compras`}
                                        </span>
                                    </span>
                                    <span className="shrink-0 text-right">
                                        <span className="block font-bold tabular-nums">{formatCurrency(last.unitPrice)}</span>
                                        {change !== 0 && (
                                            <span className={`flex items-center justify-end gap-1 text-xs font-semibold ${change > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                                                {change > 0 ? <TrendingUp size={13} aria-hidden="true" /> : <TrendingDown size={13} aria-hidden="true" />}
                                                {change > 0 ? "Subió" : "Bajó"} {Math.abs(change)}%
                                            </span>
                                        )}
                                    </span>
                                    <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                                </summary>
                                <ul className="border-t border-foreground/10 px-4 py-2 text-sm">
                                    {product.purchases.map(purchase => (
                                        <li key={purchase.id} className="flex items-center justify-between gap-3 py-2">
                                            <span className="min-w-0">
                                                <Link className="block truncate font-semibold text-primary hover:underline" href={`/transactions?movement=${encodeURIComponent(purchase.movementId)}`}>{purchase.description}</Link>
                                                <span className="text-muted-foreground">{formatDay(purchase.date)}</span>
                                            </span>
                                            <span className="shrink-0 text-right tabular-nums">
                                                <span className="block font-semibold">{formatCurrency(purchase.total)}</span>
                                                {purchase.quantity !== 1 && <span className="text-muted-foreground">{formatQuantity(purchase.quantity)} × {formatCurrency(purchase.unitPrice)}</span>}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </details>
                        </li>
                    );
                })}
            </ul>
            {matches.length > limit && (
                <Button variant="secondary" className="w-full" onClick={() => setLimit(limit + PAGE)}>Ver más productos</Button>
            )}
        </section>
    );
}
