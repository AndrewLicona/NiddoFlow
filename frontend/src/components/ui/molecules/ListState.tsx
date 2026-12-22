import type { ReactNode } from 'react';
import { AlertTriangle, type LucideIcon } from 'lucide-react';

/** Filas grises mientras llega una lista. */
export function ListSkeleton({ rows = 4 }: { rows?: number }) {
    return (
        <div role="status" aria-label="Cargando" className="space-y-2">
            {Array.from({ length: rows }, (_, index) => (
                <div key={index} className="h-16 animate-pulse rounded-2xl bg-foreground/[0.06]" />
            ))}
        </div>
    );
}

export function ListError({ children }: { children: ReactNode }) {
    return (
        <p role="alert" className="flex items-start gap-3 rounded-2xl bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
            <AlertTriangle size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>{children}</span>
        </p>
    );
}

export function EmptyState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
    return (
        <div className="rounded-2xl border border-dashed border-foreground/15 px-6 py-12 text-center">
            <Icon size={28} aria-hidden="true" className="mx-auto mb-3 text-muted-foreground" />
            <p className="font-bold">{title}</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">{children}</p>
        </div>
    );
}
