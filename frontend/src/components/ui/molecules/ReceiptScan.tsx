'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Check, FileText, Sparkles } from 'lucide-react';

export type ScanState = 'queued' | 'reading' | 'done' | 'error';

const STATE_LABELS: Record<ScanState, string> = {
    queued: 'En espera',
    reading: 'Leyendo…',
    done: 'Leído',
    error: 'Sin leer',
};

/** A partir de este tiempo se avisa que la lectura está tardando. */
const SLOW_AFTER_SECONDS = 15;

/** Foto del comprobante; si es PDF o el navegador no la puede mostrar, un icono. */
function ReceiptImage({ src, alt, className }: { src: string | null; alt: string; className: string }) {
    const [failedSrc, setFailedSrc] = useState<string | null>(null);
    if (!src || failedSrc === src) {
        return (
            <div className="flex h-full w-full items-center justify-center text-primary">
                <FileText size={32} aria-hidden="true" />
            </div>
        );
    }
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} className={className} onError={() => setFailedSrc(src)} />
    );
}

/** Haz de luz y esquinas de enfoque que se superponen a la foto. */
function ScanOverlay() {
    const corner = 'absolute h-6 w-6 border-primary';
    return (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="receipt-beam absolute inset-0" />
            <span className={`${corner} left-3 top-3 rounded-tl-lg border-l-2 border-t-2`} />
            <span className={`${corner} right-3 top-3 rounded-tr-lg border-r-2 border-t-2`} />
            <span className={`${corner} bottom-3 left-3 rounded-bl-lg border-b-2 border-l-2`} />
            <span className={`${corner} bottom-3 right-3 rounded-br-lg border-b-2 border-r-2`} />
        </div>
    );
}

/** Se monta al empezar la lectura, así el contador arranca siempre en cero. */
function ElapsedTime() {
    const [seconds, setSeconds] = useState(0);
    useEffect(() => {
        const startedAt = Date.now();
        const timer = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000);
        return () => clearInterval(timer);
    }, []);
    return (
        <p className="text-xs text-muted-foreground">
            <span aria-hidden="true" className="tabular-nums">{seconds} s</span>
            {seconds >= SLOW_AFTER_SECONDS && <span role="status"> · Está tardando más de lo normal, sigue en proceso.</span>}
        </p>
    );
}

/** Vista de un comprobante mientras la IA lo lee. `src` es null para los PDF. */
export function ReceiptScan({ src, fileName }: { src: string | null; fileName?: string }) {
    return (
        <div className="grid gap-5 rounded-2xl border border-primary/30 bg-card p-4 sm:grid-cols-[minmax(0,13rem)_1fr] sm:items-center">
            <div className="relative h-60 overflow-hidden rounded-xl bg-muted">
                <ReceiptImage src={src} alt="Comprobante en lectura" className="h-full w-full object-contain" />
                <ScanOverlay />
            </div>
            <div className="min-w-0 space-y-4">
                <div className="space-y-1">
                    <p role="status" className="flex items-center gap-2 text-base font-bold text-foreground">
                        <Sparkles size={18} aria-hidden="true" className="shrink-0 text-primary" />
                        Leyendo tu comprobante
                    </p>
                    {fileName && <p className="truncate text-xs text-muted-foreground">{fileName}</p>}
                    <ElapsedTime />
                </div>
                <div aria-hidden="true" className="space-y-3">
                    {[['Comercio', 'w-3/4'], ['Monto', 'w-1/2'], ['Fecha', 'w-2/5'], ['Productos', 'w-full']].map(([label, width]) => (
                        <div key={label} className="flex items-center gap-3">
                            <span className="w-20 shrink-0 text-xs text-muted-foreground">{label}</span>
                            <span className="flex-1"><span className={`receipt-shimmer block h-3 rounded-full ${width}`} /></span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

/** Miniatura con su estado, para los lotes. */
export function ReceiptScanTile({ src, fileName, state }: { src: string | null; fileName: string; state: ScanState }) {
    const tone = {
        queued: 'border-border text-muted-foreground',
        reading: 'border-primary text-primary',
        done: 'border-emerald-500/50 text-emerald-600',
        error: 'border-rose-500/50 text-rose-600',
    }[state];
    return (
        <li className={`overflow-hidden rounded-2xl border bg-card ${tone}`}>
            <div className="relative h-32 bg-muted">
                <ReceiptImage
                    src={src}
                    alt=""
                    className={`h-full w-full object-cover transition-opacity ${state === 'queued' ? 'opacity-40' : ''}`}
                />
                {state === 'reading' && <ScanOverlay />}
            </div>
            <div className="px-3 py-2 text-left">
                <p className="truncate text-xs text-foreground">{fileName}</p>
                <p className="flex items-center gap-1 text-xs font-bold">
                    {state === 'done' && <Check size={12} aria-hidden="true" />}
                    {state === 'error' && <AlertTriangle size={12} aria-hidden="true" />}
                    {STATE_LABELS[state]}
                </p>
            </div>
        </li>
    );
}
