'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/atoms/Button';
import { InputField } from '@/components/ui/molecules/InputField';
import { Modal } from '@/components/ui/molecules/Modal';
import { Segmented } from '@/components/ui/molecules/Segmented';
import { transactionsApi } from '@/lib/api/transactions.api';
import { localDate } from '@/utils/date';

type Scope = 'family' | 'personal';
type Format = 'pdf' | 'xlsx';

function ranges() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    return [
        { label: 'Este mes', start: localDate(new Date(year, month, 1)), end: localDate(now) },
        { label: 'Mes pasado', start: localDate(new Date(year, month - 1, 1)), end: localDate(new Date(year, month, 0)) },
        { label: 'Este año', start: localDate(new Date(year, 0, 1)), end: localDate(now) },
        { label: 'Todo', start: '', end: '' },
    ];
}

export function ExportDialog({ onClose }: { onClose: () => void }) {
    const [presets] = useState(ranges);
    const [scope, setScope] = useState<Scope>('family');
    const [format, setFormat] = useState<Format>('pdf');
    const [range, setRange] = useState({ start: presets[0].start, end: presets[0].end });
    const exportTransactions = useMutation({ mutationFn: transactionsApi.exportTransactions });
    const reversed = Boolean(range.start && range.end && range.start > range.end);

    const download = async () => {
        try {
            const response = await exportTransactions.mutateAsync({
                scope,
                format,
                start_date: range.start || undefined,
                end_date: range.end || undefined,
            });
            const url = URL.createObjectURL(await response.blob());
            const link = document.createElement('a');
            const period = range.start || range.end ? `${range.start || 'inicio'}_a_${range.end || localDate()}` : 'completo';
            link.href = url;
            link.download = `movimientos_${period}.${format}`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            // Safari aún está leyendo el archivo justo después del clic.
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
            onClose();
        } catch (error) {
            // La mutación conserva el error y se muestra abajo.
            console.error('Error exporting transactions:', error);
        }
    };

    return (
        <Modal title="Exportar historial" description="Descarga tus movimientos para guardarlos o compartirlos." onClose={onClose}>
            <div className="space-y-5">
                <Segmented
                    label="Formato"
                    value={format}
                    onChange={setFormat}
                    options={[{ value: 'pdf', label: 'PDF' }, { value: 'xlsx', label: 'Excel' }]}
                />
                <Segmented
                    label="Movimientos"
                    value={scope}
                    onChange={setScope}
                    options={[{ value: 'family', label: 'De la familia' }, { value: 'personal', label: 'Solo los míos' }]}
                />

                <div className="space-y-3">
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Periodo">
                        {presets.map((preset) => {
                            const active = preset.start === range.start && preset.end === range.end;
                            return (
                                <button
                                    key={preset.label}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => setRange({ start: preset.start, end: preset.end })}
                                    className={`min-h-10 rounded-full border px-4 text-sm font-semibold ${active
                                        ? 'border-primary bg-primary/10 text-primary'
                                        : 'border-foreground/15 text-muted-foreground hover:text-foreground'}`}
                                >
                                    {preset.label}
                                </button>
                            );
                        })}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <InputField label="Desde" aria-label="Desde" type="date" value={range.start} onChange={(event) => setRange({ ...range, start: event.target.value })} />
                        <InputField label="Hasta" aria-label="Hasta" type="date" value={range.end} onChange={(event) => setRange({ ...range, end: event.target.value })} />
                    </div>
                    {reversed && <p role="alert" className="text-sm text-rose-500">La fecha inicial es posterior a la final.</p>}
                </div>

                {exportTransactions.error && (
                    <p role="alert" className="rounded-xl bg-rose-500/10 p-3 text-sm text-rose-600 dark:text-rose-300">
                        No se pudo descargar: {exportTransactions.error.message}
                    </p>
                )}

                <Button className="w-full" size="lg" onClick={download} isLoading={exportTransactions.isPending} disabled={reversed}>
                    {!exportTransactions.isPending && <Download size={18} className="mr-2" />}
                    {exportTransactions.isPending ? 'Preparando el archivo…' : `Descargar ${format === 'pdf' ? 'PDF' : 'Excel'}`}
                </Button>
            </div>
        </Modal>
    );
}
