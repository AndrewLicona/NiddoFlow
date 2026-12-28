"use client";

import { useRef, type PointerEvent } from "react";
import { Eraser } from "lucide-react";

const WIDTH = 320;
const HEIGHT = 140;
/** Un toque o una raya mínima no cuentan como firma. */
const MIN_POINTS = 8;
const MAX_LENGTH = 20000;

export const isSigned = (path: string) => (path.match(/[ML]/g)?.length ?? 0) >= MIN_POINTS;

export function SignatureDrawing({ path, className = "" }: { path: string; className?: string }) {
    return (
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true" className={className}>
            <path d={path} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

/** Recuadro para firmar con el dedo o el mouse. Entrega el trazo como ruta SVG. */
export function SignaturePad({ value, onChange, disabled }: { value: string; onChange: (path: string) => void; disabled?: boolean }) {
    const drawing = useRef(false);
    // Entre dos renders pueden llegar varios puntos: se acumulan aquí para no perderlos.
    const path = useRef(value);

    const add = (event: PointerEvent<SVGSVGElement>, command: "M" | "L") => {
        const box = event.currentTarget.getBoundingClientRect();
        const clamp = (point: number, max: number) => Math.round(Math.min(max, Math.max(0, point)));
        const x = clamp(((event.clientX - box.left) / box.width) * WIDTH, WIDTH);
        const y = clamp(((event.clientY - box.top) / box.height) * HEIGHT, HEIGHT);
        const point = `${command}${x} ${y}`;
        if (path.current.length + point.length > MAX_LENGTH || path.current.endsWith(point)) return;
        path.current += point;
        onChange(path.current);
    };
    const stop = () => { drawing.current = false; };

    return (
        <div className="space-y-1.5">
            <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">Firma aquí</p>
                <button type="button" disabled={disabled || !value} onClick={() => { path.current = ""; onChange(""); }} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground disabled:opacity-40">
                    <Eraser size={15} aria-hidden="true" /> Borrar
                </button>
            </div>
            <svg
                viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
                role="img"
                aria-label={isSigned(value) ? "Recuadro de firma, firmado" : "Recuadro de firma, vacío"}
                className={`aspect-[16/7] w-full touch-none select-none rounded-2xl border-2 border-dashed border-foreground/20 bg-background text-foreground ${disabled ? "pointer-events-none opacity-60" : "cursor-crosshair"}`}
                onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    drawing.current = true;
                    add(event, "M");
                }}
                onPointerMove={(event) => { if (drawing.current) add(event, "L"); }}
                onPointerUp={stop}
                onPointerCancel={stop}
            >
                <line x1={24} x2={WIDTH - 24} y1={HEIGHT - 30} y2={HEIGHT - 30} stroke="currentColor" strokeOpacity={0.15} />
                <path d={value} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        </div>
    );
}
