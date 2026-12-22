'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Check, Plus, RotateCcw, ShoppingCart, SlidersHorizontal, Trash2, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/atoms/Button';
import { InputField } from '@/components/ui/molecules/InputField';
import { EmptyState, ListError, ListSkeleton } from '@/components/ui/molecules/ListState';
import { Modal } from '@/components/ui/molecules/Modal';
import { MoneyField } from '@/components/ui/molecules/MoneyField';
import { Segmented } from '@/components/ui/molecules/Segmented';
import { SelectField } from '@/components/ui/molecules/SelectField';
import { useAccounts } from '@/hooks/useAccounts';
import { useCategories } from '@/hooks/useCategories';
import { useShopping } from '@/hooks/useShopping';
import type { ShoppingItem, ShoppingPriority } from '@/lib/api/shopping.api';
import { formatDay, localDate } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import { formatQuantity } from '@/utils/numbers';

type Scope = 'family' | 'personal';
type Dialog = { kind: 'edit' | 'buy'; item: ShoppingItem } | null;

const PRIORITIES: { value: ShoppingPriority; label: string }[] = [
    { value: 'high', label: 'Urgente' },
    { value: 'normal', label: 'Normal' },
    { value: 'low', label: 'Sin prisa' },
];
const PRIORITY_ORDER: Record<ShoppingPriority, number> = { high: 0, normal: 1, low: 2 };

interface Details {
    category_id: string;
    quantity: string;
    estimated_price: string;
    priority: ShoppingPriority;
}

const NO_DETAILS: Details = { category_id: '', quantity: '1', estimated_price: '', priority: 'normal' };

const toPayload = (name: string, details: Details) => ({
    name: name.trim(),
    category_id: details.category_id || null,
    quantity: Number(details.quantity) || 1,
    estimated_price: details.estimated_price ? Number(details.estimated_price) : null,
    priority: details.priority,
});

export default function ShoppingClient({ scope = 'family' }: { scope?: Scope }) {
    const [view, setView] = useState<'pending' | 'purchased'>('pending');

    return (
        <section aria-label="Lista de compras" className="space-y-5">
            <Segmented
                label="Qué ver"
                value={view}
                onChange={setView}
                className="sm:w-fit"
                options={[{ value: 'pending', label: 'Pendientes' }, { value: 'purchased', label: 'Ya comprados' }]}
            />
            {view === 'pending' ? <PendingList scope={scope} /> : <PurchasedList scope={scope} />}
        </section>
    );
}

function PendingList({ scope }: { scope: Scope }) {
    const { items, isLoading, error } = useShopping(scope);
    const { categories } = useCategories();
    const [dialog, setDialog] = useState<Dialog>(null);

    const categoryNames = new Map<string, string>(categories.map((category: { id: string; name: string }) => [category.id, category.name]));
    const groups = new Map<string, ShoppingItem[]>();
    for (const item of [...items].sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority])) {
        const name = categoryNames.get(item.category_id ?? '') ?? '';
        groups.set(name, [...(groups.get(name) ?? []), item]);
    }
    const sorted = [...groups].sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b, 'es'));
    const total = items.reduce((sum, item) => sum + Number(item.estimated_price || 0), 0);
    const withoutPrice = items.filter(item => !item.estimated_price).length;

    return (
        <>
            <QuickAdd scope={scope} />
            {error && <ListError>No se pudo cargar la lista. Revisa tu conexión y vuelve a entrar.</ListError>}
            {isLoading && <ListSkeleton />}
            {!isLoading && !error && items.length === 0 && (
                <EmptyState icon={ShoppingCart} title="No falta nada">
                    Escribe arriba lo que se acabe y todos en casa lo verán en esta lista.
                </EmptyState>
            )}

            {items.length > 0 && (
                <p className="px-1 text-sm text-muted-foreground">
                    <strong className="text-foreground">{items.length} {items.length === 1 ? 'cosa' : 'cosas'}</strong>
                    {total > 0 && <> · cerca de <strong className="text-foreground tabular-nums">{formatCurrency(total)}</strong></>}
                    {total > 0 && withoutPrice > 0 && ` (${withoutPrice} sin precio)`}
                </p>
            )}

            {sorted.map(([name, groupItems]) => (
                <div key={name} className="space-y-2">
                    {(name || sorted.length > 1) && <h2 className="px-1 text-sm font-bold text-muted-foreground">{name || 'Sin categoría'}</h2>}
                    <ul className="overflow-hidden rounded-2xl border border-foreground/10 bg-card">
                        {groupItems.map(item => (
                            <li key={item.id} className="flex items-center border-b border-foreground/[0.07] last:border-0">
                                <button
                                    type="button"
                                    onClick={() => setDialog({ kind: 'buy', item })}
                                    aria-label={`Marcar ${item.name} como comprado`}
                                    className="group flex h-16 w-14 shrink-0 items-center justify-center"
                                >
                                    <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-foreground/30 text-transparent transition-colors group-hover:border-emerald-500 group-hover:text-emerald-500">
                                        <Check size={16} strokeWidth={3} />
                                    </span>
                                </button>
                                <button type="button" onClick={() => setDialog({ kind: 'edit', item })} aria-label={`Editar ${item.name}`} className="flex min-w-0 flex-1 items-center justify-between gap-3 py-3 pr-4 text-left">
                                    <span className="min-w-0">
                                        <span className="block truncate font-semibold">{item.name}</span>
                                        {(item.priority === 'high' || Number(item.quantity) !== 1) && (
                                            <span className="block text-sm text-muted-foreground">
                                                {item.priority === 'high' && <span className="font-semibold text-rose-600 dark:text-rose-400">Urgente</span>}
                                                {item.priority === 'high' && Number(item.quantity) !== 1 && ' · '}
                                                {Number(item.quantity) !== 1 && `${formatQuantity(Number(item.quantity))} unidades`}
                                            </span>
                                        )}
                                    </span>
                                    {item.estimated_price ? <span className="shrink-0 text-sm font-semibold tabular-nums text-muted-foreground">{formatCurrency(item.estimated_price)}</span> : null}
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
            ))}

            {dialog?.kind === 'edit' && <EditItem scope={scope} item={dialog.item} onClose={() => setDialog(null)} />}
            {dialog?.kind === 'buy' && <BuyItem scope={scope} item={dialog.item} onClose={() => setDialog(null)} />}
        </>
    );
}

function DetailFields({ details, onChange }: { details: Details; onChange: (details: Details) => void }) {
    const { categories } = useCategories();
    return (
        <>
            <Segmented label="Prioridad" value={details.priority} onChange={priority => onChange({ ...details, priority })} options={PRIORITIES} />
            <SelectField label="Categoría" aria-label="Categoría" value={details.category_id} onChange={event => onChange({ ...details, category_id: event.target.value })}>
                <option value="">Sin categoría</option>
                {categories.filter((category: { type: string }) => category.type === 'expense').map((category: { id: string; name: string }) => (
                    <option key={category.id} value={category.id}>{category.name}</option>
                ))}
            </SelectField>
            <div className="grid grid-cols-[6rem_1fr] items-start gap-3">
                <InputField label="Cantidad" aria-label="Cantidad" type="number" inputMode="decimal" min="0.001" step="0.001" value={details.quantity} onChange={event => onChange({ ...details, quantity: event.target.value })} />
                <MoneyField label="Precio total aproximado" value={details.estimated_price} onValueChange={estimated_price => onChange({ ...details, estimated_price })} />
            </div>
        </>
    );
}

function QuickAdd({ scope }: { scope: Scope }) {
    const { createItem } = useShopping(scope);
    const nameInput = useRef<HTMLInputElement>(null);
    const [name, setName] = useState('');
    const [details, setDetails] = useState(NO_DETAILS);
    const [showDetails, setShowDetails] = useState(false);

    const add = async (event: FormEvent) => {
        event.preventDefault();
        if (!name.trim() || createItem.isPending) return;
        try {
            await createItem.mutateAsync(toPayload(name, details));
            setName('');
            // La categoría se conserva: lo normal es anotar varias cosas seguidas.
            setDetails({ ...NO_DETAILS, category_id: details.category_id });
            nameInput.current?.focus();
        } catch {
            // El error queda en la mutación y se muestra abajo.
        }
    };

    return (
        <form onSubmit={add} className="space-y-4 rounded-2xl border border-foreground/10 bg-card p-3">
            <div className="flex gap-2">
                <input
                    ref={nameInput}
                    aria-label="Qué falta"
                    value={name}
                    onChange={event => setName(event.target.value)}
                    placeholder="¿Qué falta en casa?"
                    maxLength={80}
                    enterKeyHint="done"
                    autoComplete="off"
                    className="min-h-12 min-w-0 flex-1 rounded-xl bg-transparent px-3 text-base outline-none placeholder:text-muted-foreground"
                />
                <button type="button" aria-label="Más detalles" aria-expanded={showDetails} onClick={() => setShowDetails(!showDetails)} className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl hover:bg-muted ${showDetails ? 'bg-muted text-primary' : 'text-muted-foreground'}`}>
                    <SlidersHorizontal size={18} />
                </button>
                <Button type="submit" aria-label="Añadir a la lista" disabled={!name.trim() || createItem.isPending} className="h-12 shrink-0 !px-4">
                    <Plus size={20} /> <span className="ml-1 hidden sm:inline">Añadir</span>
                </Button>
            </div>
            {showDetails && <div className="space-y-4 px-1 pb-1"><DetailFields details={details} onChange={setDetails} /></div>}
            {createItem.error && <p role="alert" className="px-1 text-sm text-rose-500">No se pudo añadir: {createItem.error.message}</p>}
        </form>
    );
}

function EditItem({ scope, item, onClose }: { scope: Scope; item: ShoppingItem; onClose: () => void }) {
    const { updateItem, deleteItem } = useShopping(scope);
    const [name, setName] = useState(item.name);
    const [details, setDetails] = useState<Details>({
        category_id: item.category_id ?? '',
        quantity: String(item.quantity || 1),
        estimated_price: item.estimated_price ? String(item.estimated_price) : '',
        priority: item.priority,
    });
    const isPending = updateItem.isPending || deleteItem.isPending;
    const error = updateItem.error || deleteItem.error;

    const save = (event: FormEvent) => {
        event.preventDefault();
        updateItem.mutateAsync({ id: item.id, data: toPayload(name, details) }).then(onClose, () => undefined);
    };

    return (
        <Modal title="Editar" onClose={onClose}>
            <form onSubmit={save} className="space-y-4">
                <InputField label="Nombre" aria-label="Nombre" value={name} onChange={event => setName(event.target.value)} maxLength={80} pattern=".*\S.*" required />
                <DetailFields details={details} onChange={setDetails} />
                {error && <p role="alert" className="text-sm text-rose-500">No se pudo guardar: {error.message}</p>}
                <div className="flex gap-2">
                    <Button type="button" variant="ghost" disabled={isPending} onClick={() => deleteItem.mutateAsync(item.id).then(onClose, () => undefined)}>
                        <Trash2 size={16} className="mr-2" /> Quitar
                    </Button>
                    <Button type="submit" className="flex-1" disabled={isPending}>{isPending ? 'Guardando…' : 'Guardar'}</Button>
                </div>
            </form>
        </Modal>
    );
}

function BuyItem({ scope, item, onClose }: { scope: Scope; item: ShoppingItem; onClose: () => void }) {
    const { purchaseItem, updateItem } = useShopping(scope);
    const { accounts } = useAccounts();
    const [amount, setAmount] = useState(item.estimated_price ? String(item.estimated_price) : '');
    const [chosenAccount, setAccount] = useState('');
    const [date, setDate] = useState(() => localDate());
    const accountId = chosenAccount || accounts[0]?.id || '';
    const isPending = purchaseItem.isPending || updateItem.isPending;
    const error = purchaseItem.error || updateItem.error;

    const buy = (event: FormEvent) => {
        event.preventDefault();
        purchaseItem.mutateAsync({
            id: item.id,
            // A mediodía: a medianoche UTC en Colombia aún es el día anterior.
            data: { account_id: accountId, amount: Number(amount), date: `${date}T12:00:00Z` },
        }).then(onClose, () => undefined);
    };

    return (
        <Modal title={`Compraste ${item.name}`} description="Registra el gasto, o solo táchalo si ya está en una factura." onClose={onClose}>
            <form onSubmit={buy} className="space-y-4">
                <MoneyField label="Cuánto costó" value={amount} onValueChange={setAmount} min={0.01} required />
                <SelectField label="Cuenta" aria-label="Cuenta" value={accountId} onChange={event => setAccount(event.target.value)} required>
                    {!accounts.length && <option value="">No tienes cuentas</option>}
                    {accounts.map((account: { id: string; name: string }) => <option key={account.id} value={account.id}>{account.name}</option>)}
                </SelectField>
                <InputField label="Fecha" aria-label="Fecha" type="date" value={date} onChange={event => setDate(event.target.value)} required />
                {error && <p role="alert" className="text-sm text-rose-500">No se pudo guardar: {error.message}</p>}
                <Button type="submit" size="lg" className="w-full" disabled={isPending || !accountId}>
                    <Wallet size={16} className="mr-2" /> {isPending ? 'Guardando…' : 'Registrar gasto'}
                </Button>
                <Button type="button" variant="ghost" className="w-full" disabled={isPending} onClick={() => updateItem.mutateAsync({ id: item.id, data: { status: 'purchased' } }).then(onClose, () => undefined)}>
                    Solo tachar de la lista
                </Button>
            </form>
        </Modal>
    );
}

function PurchasedList({ scope }: { scope: Scope }) {
    const { items, isLoading, error, createItem } = useShopping(scope, 'purchased');
    const [added, setAdded] = useState<string[]>([]);

    const again = async (item: ShoppingItem) => {
        try {
            await createItem.mutateAsync({
                name: item.name,
                category_id: item.category_id,
                quantity: item.quantity,
                estimated_price: item.estimated_price,
                priority: 'normal',
            });
            setAdded(ids => [...ids, item.id]);
        } catch {
            // El error queda en la mutación y se muestra abajo.
        }
    };

    if (isLoading) return <ListSkeleton />;
    if (error) return <ListError>No se pudo cargar lo comprado. Revisa tu conexión y vuelve a entrar.</ListError>;
    if (!items.length) return <EmptyState icon={Check} title="Todavía no has comprado nada de la lista">Lo que taches aparecerá aquí, para volver a pedirlo con un toque.</EmptyState>;

    return (
        <>
            {createItem.error && <ListError>No se pudo añadir: {createItem.error.message}</ListError>}
            <ul className="overflow-hidden rounded-2xl border border-foreground/10 bg-card">
                {items.map(item => {
                    const done = added.includes(item.id);
                    return (
                        <li key={item.id} className="flex items-center justify-between gap-3 border-b border-foreground/[0.07] p-3 pl-4 last:border-0">
                            <div className="min-w-0">
                                <p className="truncate font-semibold">{item.name}</p>
                                {item.purchased_at && <p className="text-sm text-muted-foreground">{formatDay(localDate(new Date(item.purchased_at)))}</p>}
                            </div>
                            <Button size="sm" variant="secondary" className="min-h-11 shrink-0" disabled={done || createItem.isPending} onClick={() => again(item)} aria-label={`Volver a pedir ${item.name}`}>
                                {done ? <Check size={14} className="mr-1.5" /> : <RotateCcw size={14} className="mr-1.5" />}
                                {done ? 'En la lista' : 'Volver a pedir'}
                            </Button>
                        </li>
                    );
                })}
            </ul>
        </>
    );
}
