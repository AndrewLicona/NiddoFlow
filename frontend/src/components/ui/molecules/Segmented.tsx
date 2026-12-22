'use client';

/** Elección entre pocas opciones, siempre visibles. */
export function Segmented<T extends string>({ label, value, options, onChange, className = '' }: {
    label: string;
    value: T;
    options: readonly { value: T; label: string }[];
    onChange: (value: T) => void;
    className?: string;
}) {
    return (
        <div role="group" aria-label={label} className={`flex gap-1 rounded-xl bg-muted p-1 ${className}`}>
            {options.map((option) => (
                <button
                    key={option.value}
                    type="button"
                    aria-pressed={option.value === value}
                    onClick={() => onChange(option.value)}
                    className={`min-h-10 flex-1 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-colors ${option.value === value
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'}`}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}
