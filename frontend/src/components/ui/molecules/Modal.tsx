'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

/**
 * Ventana sobre la página: hoja inferior en móvil y tarjeta centrada en PC.
 * Se abre al montarse; quien la usa la quita en `onClose`.
 */
export function Modal({ title, description, onClose, children }: {
    title: string;
    description?: string;
    onClose: () => void;
    children: ReactNode;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const titleId = useId();

    useEffect(() => {
        if (!dialog.current?.open) dialog.current?.showModal();
    }, []);

    return (
        <dialog
            ref={dialog}
            aria-labelledby={titleId}
            onClose={onClose}
            onClick={(event) => {
                if (event.target === event.currentTarget) dialog.current?.close();
            }}
            className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[90dvh] w-full max-w-none overflow-auto rounded-t-3xl border border-foreground/15 bg-card p-0 text-foreground backdrop:bg-black/60 sm:inset-0 sm:m-auto sm:h-fit sm:w-[28rem] sm:rounded-3xl"
        >
            <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6">
                <div className="mb-5 flex items-start justify-between gap-3">
                    <div>
                        <h2 id={titleId} className="text-lg font-bold">{title}</h2>
                        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
                    </div>
                    <button type="button" aria-label="Cerrar" onClick={() => dialog.current?.close()} className="-mr-2 -mt-2 rounded-xl p-3 text-muted-foreground hover:bg-muted hover:text-foreground">
                        <X size={18} />
                    </button>
                </div>
                {children}
            </div>
        </dialog>
    );
}
