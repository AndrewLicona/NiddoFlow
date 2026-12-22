'use client';

import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { describeMoney, formatMoneyText, moneyTextToPlain, plainToMoneyText } from '@/utils/money';
import { formatCurrency } from '@/utils/format';
import { Typography } from '../atoms/Typography';

interface MoneyInputProps extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'value' | 'defaultValue' | 'onChange' | 'type' | 'min' | 'max'
> {
    /** Valor simple: 1500000 o "1500000.5". */
    value?: string | number | null;
    defaultValue?: string | number;
    /** Recibe el valor simple ("1500000.5"), o "" si está vacío. */
    onValueChange?: (value: string) => void;
    min?: number;
    max?: number;
    allowNegative?: boolean;
}

/**
 * Campo de dinero que pone los puntos de miles mientras se escribe.
 *
 * Con `name`, el formulario recibe el número simple (sin puntos de miles) en
 * un campo oculto, así que quien lee el formulario no tiene que limpiarlo.
 */
export function MoneyInput({
    value,
    defaultValue,
    onValueChange,
    name,
    min,
    max,
    allowNegative = false,
    onKeyDown,
    ...props
}: MoneyInputProps) {
    const inputRef = useRef<HTMLInputElement>(null);
    const caretFromEnd = useRef<number | null>(null);
    const [draft, setDraft] = useState(() => plainToMoneyText(value ?? defaultValue));

    // El borrador conserva lo escrito ("1.234," a medias) mientras represente
    // el mismo número; si el valor cambia desde fuera, manda el valor.
    const controlled = value !== undefined;
    const outside = plainToMoneyText(value);
    const text = controlled && plainToMoneyText(moneyTextToPlain(draft)) !== outside ? outside : draft;
    const plain = moneyTextToPlain(text);

    useLayoutEffect(() => {
        const input = inputRef.current;
        if (!input || caretFromEnd.current === null) return;
        const position = Math.max(0, input.value.length - caretFromEnd.current);
        input.setSelectionRange(position, position);
        caretFromEnd.current = null;
    }, [text]);

    useEffect(() => {
        const amount = Number(plain);
        let message = '';
        if (plain !== '' && min !== undefined && amount < min) {
            message = min > 0 && min < 1 ? 'Escribe un valor mayor que cero.' : `El mínimo es ${formatCurrency(min)}.`;
        } else if (plain !== '' && max !== undefined && amount > max) {
            message = `El máximo es ${formatCurrency(max)}.`;
        }
        inputRef.current?.setCustomValidity(message);
    }, [plain, min, max]);

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const { value: typed, selectionStart } = event.target;
        const next = formatMoneyText(typed, allowNegative);
        caretFromEnd.current = typed.length - (selectionStart ?? typed.length);
        setDraft(next);
        onValueChange?.(moneyTextToPlain(next));
    };

    // Borrar justo después de un punto debe quitar la cifra anterior: el punto
    // se vuelve a poner solo y parecería que la tecla no hace nada.
    const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        const input = event.currentTarget;
        const { selectionStart: start, selectionEnd: end } = input;
        if (event.key === 'Backspace' && start !== null && start === end && input.value[start - 1] === '.') {
            input.setSelectionRange(start - 1, start - 1);
        }
        onKeyDown?.(event);
    };

    return (
        <>
            <input
                autoComplete="off"
                {...props}
                ref={inputRef}
                type="text"
                // El teclado decimal del iPhone no tiene signo menos.
                inputMode={allowNegative ? 'text' : 'decimal'}
                value={text}
                onChange={handleChange}
                onKeyDown={handleKeyDown}
            />
            {name && <input type="hidden" name={name} value={plain} disabled={props.disabled} />}
        </>
    );
}

interface MoneyFieldProps extends MoneyInputProps {
    label: string;
    hint?: string;
    error?: string;
}

/** Campo de dinero con etiqueta, signo $ y lectura en millones. */
export function MoneyField({ label, hint, error, className = '', id, onValueChange, ...props }: MoneyFieldProps) {
    const generatedId = useId();
    const fieldId = id ?? generatedId;
    const [typed, setTyped] = useState(String(props.defaultValue ?? ''));
    const reading = describeMoney(props.value !== undefined ? props.value : typed);
    const help = error || reading || hint;

    return (
        <div className="w-full space-y-1.5">
            <label htmlFor={fieldId} className="block">
                <Typography as="span" variant="small" className="ml-1 block text-foreground/60">{label}</Typography>
            </label>
            <div className="relative">
                <span aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 font-semibold text-muted-foreground">$</span>
                <MoneyInput
                    placeholder="0"
                    {...props}
                    id={fieldId}
                    aria-describedby={help ? `${fieldId}-help` : undefined}
                    aria-invalid={error ? true : undefined}
                    onValueChange={(next) => {
                        setTyped(next);
                        onValueChange?.(next);
                    }}
                    className={`w-full rounded-xl border bg-card py-3 pl-9 pr-4 text-base font-semibold tabular-nums outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:opacity-50 ${error ? 'border-rose-500' : 'border-foreground/10'} ${className}`}
                />
            </div>
            {help && (
                <p id={`${fieldId}-help`} className={`ml-1 text-xs ${error ? 'text-rose-500' : 'text-muted-foreground'}`}>
                    {help}
                </p>
            )}
        </div>
    );
}
