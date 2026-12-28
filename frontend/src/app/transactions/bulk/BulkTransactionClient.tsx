'use client';

import React, { useState, useRef } from 'react';
import { Card } from '@/components/ui/molecules/Card';
import { Typography } from '@/components/ui/atoms/Typography';
import { Button } from '@/components/ui/atoms/Button';
import { MoneyInput } from '@/components/ui/molecules/MoneyField';
import OcrItemsEditor, { type OcrItem } from '@/components/ui/molecules/OcrItemsEditor';
import { ReceiptScanTile, type ScanState } from '@/components/ui/molecules/ReceiptScan';
import { useCategories } from '@/hooks/useCategories';
import { useAccounts } from '@/hooks/useAccounts';
import { createBulkTransactions } from '../actions';
import {
    Upload,
    Trash2,
    CheckCircle2,
    AlertCircle,
    Loader2,
    RotateCcw,
    Save,
    ArrowLeft,
    ChevronDown
} from 'lucide-react';
import Link from 'next/link';
import { SelectField, selectStyles } from '@/components/ui/molecules/SelectField';
import { formatCurrency } from '@/utils/format';
import { normalizeQuantity, roundMoney } from '@/utils/numbers';
import { useOcrExtractBulk } from '@/hooks/useOcr';
import type { OcrExtractionResult, OcrInstallments } from '@/lib/api/ocr.api';
import { MAX_RECEIPT_BYTES, shrinkReceiptImage, uploadReceiptFile } from '@/utils/receipts';

interface Category {
    id: string;
    name: string;
    type: 'income' | 'expense' | 'transfer';
}

interface Account {
    id: string;
    name: string;
    balance: number;
    kind?: 'cash' | 'credit_card';
}

interface OCRResult {
    receiptFile: File;
    receiptUrl?: string;
    id_temp: string;
    amount: number | null;
    date: string | null;
    description: string | null;
    category: string | null;
    nature: string | null;
    status: 'pending' | 'processing' | 'success' | 'error';
    account_id: string;
    /** Solo en transferencias: otra cuenta o una tarjeta con deuda. */
    target_account_id: string;
    category_id: string;
    // Datos del OCR que ahora se conservan y se envían al backend.
    merchant: string | null;
    items: OcrItem[];
    installments: OcrInstallments | null;
    image_hash: string | null;
    is_duplicate: boolean;
}

interface ReceiptScanEntry {
    file: File;
    /** Vista previa local; null para los PDF. */
    url: string | null;
    state: ScanState;
}

interface Props {
    categories: Category[];
    accounts: Account[];
}

const receiptTypes: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    webp: 'image/webp', pdf: 'application/pdf',
};

async function expandReceipts(files: File[]) {
    const receipts: File[] = [];
    let totalBytes = 0;
    if (files.length > 20) throw new Error('Selecciona entre 1 y 20 recibos compatibles por lote.');
    for (const original of files) {
        // Una por una: abrir varias fotos grandes a la vez agota la memoria del celular.
        const file = await shrinkReceiptImage(original);
        if (!file.name.toLowerCase().endsWith('.zip')) {
            if (file.size > MAX_RECEIPT_BYTES) throw new Error('Cada recibo puede pesar hasta 9 MB.');
            totalBytes += file.size;
            if (totalBytes > 40 * 1024 * 1024) throw new Error('Divide el lote en grupos de hasta 40 MB.');
            receipts.push(file);
            continue;
        }
        if (file.size > 40 * 1024 * 1024) throw new Error('El ZIP puede pesar hasta 40 MB.');
        const { unzipSync } = await import('fflate');
        const contents = unzipSync(new Uint8Array(await file.arrayBuffer()), {
            filter: entry => {
                const type = receiptTypes[entry.name.split('.').pop()?.toLowerCase() ?? ''];
                if (!type || entry.name.endsWith('/')) return false;
                totalBytes += entry.originalSize;
                if (entry.originalSize > MAX_RECEIPT_BYTES || totalBytes > 40 * 1024 * 1024) {
                    throw new Error('El ZIP supera 9 MB por recibo o 40 MB en total.');
                }
                return true;
            },
        });
        for (const [name, data] of Object.entries(contents)) {
            const type = receiptTypes[name.split('.').pop()?.toLowerCase() ?? ''];
            receipts.push(await shrinkReceiptImage(new File([new Uint8Array(data)], name.split('/').pop() ?? 'recibo', { type })));
        }
    }
    if (!receipts.length || receipts.length > 20) throw new Error('Selecciona entre 1 y 20 recibos compatibles por lote.');
    return receipts;
}

export default function BulkTransactionClient({ categories: initialCategories, accounts: initialAccounts }: Props) {
    const [results, setResults] = useState<OCRResult[]>([]);
    const [isProcessing, setIsProcessing] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [showSuccess, setShowSuccess] = useState(false);
    const [scans, setScans] = useState<ReceiptScanEntry[]>([]);
    const [uploadError, setUploadError] = useState('');
    const [isDragging, setIsDragging] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // React Query para todo el fetching (categorías y cuentas).
    const { categories: fetchedCategories, createCategoryRule } = useCategories();
    const { accounts: fetchedAccounts } = useAccounts();
    const extractBulk = useOcrExtractBulk();

    const categories: Category[] = fetchedCategories.length > 0 ? fetchedCategories : initialCategories;
    const accounts: Account[] = fetchedAccounts?.length > 0 ? fetchedAccounts : initialAccounts;

    const setScanState = (from: number, to: number, stateAt: (index: number) => ScanState) => {
        setScans(prev => prev.map((scan, index) => index >= from && index < to ? { ...scan, state: stateAt(index - from) } : scan));
    };

    /**
     * Lee los archivos en grupos pequeños. Cada grupo se añade al terminar:
     * si uno falla, los demás se conservan y los fallidos se pueden reintentar.
     */
    const processFiles = async (files: File[]) => {
        if (files.length === 0 || isProcessing || isSaving) return;

        setIsProcessing(true);
        setUploadError('');
        try {
            const receipts = await expandReceipts(files);
            scans.forEach(scan => { if (scan.url) URL.revokeObjectURL(scan.url); });
            setScans(receipts.map(file => ({
                file,
                url: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
                state: 'queued',
            })));

            for (let offset = 0; offset < receipts.length;) {
                const batch: File[] = [];
                let bytes = 0;
                while (offset + batch.length < receipts.length && batch.length < 3) {
                    const file = receipts[offset + batch.length];
                    if (bytes + file.size > MAX_RECEIPT_BYTES) break;
                    batch.push(file);
                    bytes += file.size;
                }
                const end = offset + batch.length;
                setScanState(offset, end, () => 'reading');
                try {
                    const rows = mapResults(await extractBulk.mutateAsync(batch), batch, offset);
                    const readFiles = new Set(rows.map(row => row.receiptFile));
                    setResults(prev => [...prev, ...rows]);
                    setScanState(offset, end, index => readFiles.has(batch[index]) ? 'done' : 'error');
                } catch (error) {
                    console.error('Error in bulk processing:', error);
                    setScanState(offset, end, () => 'error');
                }
                offset = end;
            }
        } catch (error) {
            setUploadError(error instanceof Error ? error.message : 'Error al procesar los archivos.');
        } finally {
            setIsProcessing(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    // Convierte la respuesta del OCR en filas editables e intenta asociar la categoría.
    const mapResults = (data: OcrExtractionResult[], batch: File[], offset: number): OCRResult[] =>
            data.map((res, index) => {
                const receiptFile = res.source_file_index == null ? undefined : batch[res.source_file_index];
                if (!receiptFile) throw new Error('No se pudo asociar el resultado con su archivo original.');
                const nature = res.nature || 'Gasto';
                const type = nature === 'Ingreso' ? 'income' : 'expense';
                
                // Match category
                let matchedId = '';
                const detectedCategory = res.category?.toLowerCase();
                if (detectedCategory) {
                    const found = categories.find(c => 
                        c.type === type && 
                        (c.name.toLowerCase().includes(detectedCategory) ||
                         detectedCategory.includes(c.name.toLowerCase()))
                    );
                    if (found) matchedId = found.id;
                }

                return {
                    receiptFile,
                    id_temp: `temp_${Date.now()}_${offset + index}`,
                    amount: res.amount,
                    // Sin fecha en el recibo se usa la hora local: en UTC, de noche ya sería mañana.
                    date: res.date
                        ? res.date.slice(0, 16)
                        : new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16),
                    description: res.description,
                    category: res.category,
                    nature: nature,
                    status: 'success',
                    account_id: (nature === 'Transferencia' ? accounts.find(a => a.kind !== 'credit_card') : accounts[0])?.id || '',
                    target_account_id: '',
                    category_id: matchedId,
                    merchant: res.merchant ?? null,
                    installments: res.installments ?? null,
                    image_hash: res.image_hash ?? null,
                    is_duplicate: !!res.duplicate,
                    items: Array.isArray(res.items)
                        ? res.items
                            .filter((item: any) => item && item.item_name)
                            .map((item: any) => ({
                                item_name: String(item.item_name),
                                quantity: normalizeQuantity(item.quantity, 1),
                                unit_price: roundMoney(Number(item.unit_price) || 0),
                                total_price: roundMoney(Number(item.total_price) || 0),
                                category: item.category ?? null,
                                category_id: item.category_id ?? null,
                                confidence: item.confidence ?? null,
                            }))
                        : [],
                };
            });

    const updateResult = (id: string, field: keyof OCRResult, value: any) => {
        setResults(prev => prev.map(r => r.id_temp === id ? { ...r, [field]: value } : r));
    };

    const updateItems = (id: string, items: OcrItem[]) => {
        setResults(prev => prev.map(r => r.id_temp === id ? { ...r, items } : r));
    };

    /**
     * El usuario corrige la categoría de un producto → guardamos la regla aprendida.
     * Best-effort: si falla, no molestamos al usuario.
     */
    const handleCategoryCorrected = async (id: string, item: OcrItem, categoryId: string) => {
        const result = results.find(r => r.id_temp === id);
        const categoryName = categories.find(c => c.id === categoryId)?.name;
        const merchantKey = (result?.merchant || result?.description || '').trim();
        if (!categoryName || !merchantKey || !item.item_name) return;

        try {
            await createCategoryRule.mutateAsync({
                merchant: merchantKey,
                raw_keyword: item.item_name,
                category: categoryName,
            });
        } catch {
            // Silencioso a propósito: la regla es una mejora, no un requisito.
        }
    };

    const removeResult = (id: string) => {
        setResults(prev => prev.filter(r => r.id_temp !== id));
    };

    const handleSaveAll = async () => {
        if (results.length === 0) return;
        
        // Validate
        const missingAccount = results.find(r => !r.account_id);
        if (missingAccount) {
            alert('Todas las transacciones deben tener una cuenta seleccionada.');
            return;
        }
        const missingAmount = results.find(r => !r.amount);
        if (missingAmount) {
            alert(`Falta el monto de «${missingAmount.description || missingAmount.receiptFile.name}».`);
            return;
        }

        const transfers = results.filter(r => r.nature === 'Transferencia');
        const badTransfer = transfers.find(r => !r.target_account_id || r.target_account_id === r.account_id
            || accounts.find(a => a.id === r.account_id)?.kind === 'credit_card');
        if (badTransfer) {
            alert(`Elige de qué cuenta sale y a cuál llega «${badTransfer.description || badTransfer.receiptFile.name}».`);
            return;
        }
        for (const card of accounts.filter(a => a.kind === 'credit_card')) {
            const paid = transfers.reduce((sum, r) => r.target_account_id === card.id ? sum + (r.amount || 0) : sum, 0);
            if (paid > Math.max(0, -card.balance)) {
                alert(`Los abonos a ${card.name} suman ${formatCurrency(paid)} y la deuda es ${formatCurrency(Math.max(0, -card.balance))}.`);
                return;
            }
        }

        setIsSaving(true);
        try {
            const ready = [];
            for (const row of results) {
                if (row.receiptUrl) {
                    ready.push(row);
                    continue;
                }
                const receiptUrl = await uploadReceiptFile(row.receiptFile).catch(() => {
                    throw new Error('No se pudo guardar el soporte de «' + (row.description || row.receiptFile.name) + '».');
                });
                ready.push({ ...row, receiptUrl });
                setResults(previous => previous.map(result => result.id_temp === row.id_temp ? { ...result, receiptUrl } : result));
            }
            const payload = ready.map(r => ({
                description: r.description || 'Transacción Masiva',
                amount: r.amount || 0,
                type: r.nature === 'Ingreso' ? 'income' : (r.nature === 'Transferencia' ? 'transfer' : 'expense'),
                category_id: r.category_id || null,
                account_id: r.account_id,
                target_account_id: r.nature === 'Transferencia' ? r.target_account_id : null,
                date: r.date,
                receipt_url: r.receiptUrl,
                // Datos del OCR: comercio, productos, cuotas y huella de la imagen.
                merchant: r.merchant || null,
                source: 'ocr' as const,
                image_hash: r.image_hash,
                installments: r.installments,
                items: r.items.map(item => ({
                    item_name: item.item_name,
                    quantity: item.quantity,
                    unit_price: item.unit_price,
                    total_price: item.total_price,
                    category: item.category ?? null,
                    category_id: item.category_id ?? null,
                    confidence: item.confidence ?? null,
                })),
            }));

            await createBulkTransactions(payload as any);
            setShowSuccess(true);
            setResults([]);
            // Los que no se leyeron siguen disponibles para reintentarlos con «Cargar más».
            scans.forEach(scan => { if (scan.url && scan.state !== 'error') URL.revokeObjectURL(scan.url); });
            setScans(prev => prev.filter(scan => scan.state === 'error'));
        } catch (error) {
            console.error('Error saving bulk transactions:', error);
            alert(error instanceof Error ? error.message : 'Error al guardar las transacciones.');
        } finally {
            setIsSaving(false);
        }
    };

    const failedFiles = scans.filter(scan => scan.state === 'error').map(scan => scan.file);
    const finishedScans = scans.filter(scan => scan.state === 'done' || scan.state === 'error').length;

    if (showSuccess) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] text-center animate-in zoom-in duration-500">
                <div className="h-24 w-24 rounded-full bg-green-500/10 flex items-center justify-center text-green-600 mb-8 shadow-2xl shadow-green-500/20">
                    <CheckCircle2 size={48} className="animate-bounce" />
                </div>
                <Typography variant="h2" className="font-black text-4xl mb-4">¡Todo guardado con éxito!</Typography>
                <Typography variant="body" className="text-foreground/60 max-w-md mb-10">
                    Tus transacciones han sido procesadas y registradas correctamente en NiddoFlow.
                </Typography>
                <div className="flex gap-4">
                    <Link href="/transactions">
                        <Button variant="primary" className="h-14 px-8 text-lg rounded-2xl shadow-xl shadow-blue-500/20">
                            Ver historial
                        </Button>
                    </Link>
                    <Button variant="ghost" className="h-14 px-8 text-lg rounded-2xl" onClick={() => setShowSuccess(false)}>
                        Cargar más
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-8">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <Link href="/transactions" className="flex items-center text-sm text-foreground/40 hover:text-blue-500 mb-2 transition-colors">
                        <ArrowLeft size={16} className="mr-1" /> Volver
                    </Link>
                    <Typography variant="h2" className="font-black tracking-tight text-3xl md:text-4xl">
                        Carga Masiva <span className="text-blue-600">IA</span>
                    </Typography>
                    <Typography variant="body" className="text-sm md:text-base text-foreground/60 mt-1 md:mt-2">
                        Sube tus facturas (fotos, PDFs o ZIP) y deja que la IA haga el trabajo.
                    </Typography>
                </div>
            </div>

            {/* Dropzone */}
            <Card
                variant="flat"
                className={`border-dashed border-2 p-6 md:p-10 ${isDragging ? 'border-primary bg-primary/10' : 'border-blue-500/30'}`}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDragging(false); }}
                onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    processFiles(Array.from(e.dataTransfer.files));
                }}
            >
                <div className="flex flex-col items-center text-center">
                    {scans.length > 0 ? (
                        <div className="mb-6 w-full">
                            <Typography variant="h3" role="status" className="mb-4">
                                {isProcessing
                                    ? `Leyendo tus facturas: ${finishedScans} de ${scans.length}`
                                    : failedFiles.length > 0
                                        ? `No se pudieron leer ${failedFiles.length} de ${scans.length}`
                                        : 'Lectura terminada. Revisa los datos abajo.'}
                            </Typography>
                            <div
                                role="progressbar"
                                aria-label="Facturas procesadas"
                                aria-valuemin={0}
                                aria-valuemax={scans.length}
                                aria-valuenow={finishedScans}
                                className="mb-5 h-1.5 overflow-hidden rounded-full bg-muted"
                            >
                                <div
                                    className="h-full rounded-full bg-primary transition-all duration-500"
                                    style={{ width: `${(finishedScans / scans.length) * 100}%` }}
                                />
                            </div>
                            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                                {scans.map((scan, index) => (
                                    <ReceiptScanTile key={index} src={scan.url} fileName={scan.file.name} state={scan.state} />
                                ))}
                            </ul>
                            {!isProcessing && failedFiles.length > 0 && (
                                <Button variant="secondary" className="mt-5" disabled={isSaving} onClick={() => processFiles(failedFiles)}>
                                    <RotateCcw size={16} className="mr-2" />
                                    Leer de nuevo las fallidas
                                </Button>
                            )}
                        </div>
                    ) : (
                        <>
                            <div className="h-16 w-16 md:h-20 md:w-20 rounded-2xl md:rounded-3xl bg-blue-500/10 flex items-center justify-center text-blue-600 mb-4 md:mb-6">
                                {isProcessing ? <Loader2 className="animate-spin" size={32} /> : <Upload size={32} />}
                            </div>
                            <Typography variant="h3" className="text-xl md:text-2xl font-bold mb-2">
                                {isProcessing ? 'Preparando archivos…' : 'Arrastra tus facturas'}
                            </Typography>
                            <Typography variant="body" className="text-xs md:text-sm text-muted-foreground mb-6 md:mb-8 max-w-sm">
                                JPG, PNG, PDF y ZIP, hasta 20 por lote. Extraemos monto, fecha y tipo automáticamente.
                            </Typography>
                        </>
                    )}
                    {uploadError && (
                        <p role="alert" className="mb-4 flex items-center gap-2 text-sm font-bold text-rose-600">
                            <AlertCircle size={16} className="shrink-0" /> {uploadError}
                        </p>
                    )}

                    <input
                        type="file"
                        multiple
                        accept="image/*,application/pdf,application/zip,.zip"
                        className="hidden"
                        ref={fileInputRef}
                        onChange={(e) => processFiles(Array.from(e.target.files ?? []))}
                        disabled={isProcessing}
                    />
                    
                    <Button 
                        variant="primary" 
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isProcessing}
                        className="w-full md:w-auto px-10 h-12 md:h-14 text-base md:text-lg shadow-xl shadow-blue-500/20"
                    >
                        {isProcessing ? 'Analizando...' : 'Seleccionar Archivos'}
                    </Button>
                </div>
            </Card>

            {/* Results Table */}
            {results.length > 0 && (
                <div className="space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-500">
                    <div className="flex flex-col md:flex-row items-center justify-between gap-4 bg-card p-4 rounded-2xl border border-foreground/5 shadow-sm sticky top-20 z-10">
                        <div className="flex items-center gap-3 w-full md:w-auto">
                            <div className="h-10 w-10 rounded-xl bg-green-500/10 flex items-center justify-center text-green-600 flex-shrink-0">
                                <CheckCircle2 size={24} />
                            </div>
                            <div>
                                <Typography variant="body" className="font-bold text-sm md:text-base">Listas para guardar</Typography>
                                <Typography variant="small" className="text-foreground/40 text-xs">{results.length} transacciones detectadas</Typography>
                            </div>
                        </div>
                        <Button 
                            variant="primary" 
                            onClick={handleSaveAll}
                            disabled={isSaving || isProcessing}
                            className="w-full md:w-auto"
                        >
                            {isSaving ? <Loader2 className="animate-spin mr-2" size={18} /> : <Save size={18} className="mr-2" />}
                            Guardar {results.length === 1 ? 'Factura' : 'Todas'}
                        </Button>
                    </div>

                    <div className="grid grid-cols-1 gap-4">
                        {results.map((res) => (
                            <Card key={res.id_temp} className="p-0 overflow-hidden border-foreground/5 hover:border-blue-500/30 transition-all group">
                                <div className="p-4 md:p-5 grid grid-cols-2 md:grid-cols-13 gap-4 md:gap-5 items-start md:items-end">
                                    <div className="col-span-2 md:col-span-2">
                                        <Typography variant="small" className="font-bold uppercase tracking-widest text-[10px] text-foreground/30 mb-1 block">Descripción</Typography>
                                        <input 
                                            value={res.description || ''} 
                                            onChange={(e) => updateResult(res.id_temp, 'description', e.target.value)}
                                            placeholder="Concepto..."
                                            className="w-full bg-transparent border-none p-0 focus:ring-0 font-bold text-sm text-foreground/90 placeholder-foreground/20"
                                        />
                                    </div>
                                    <div className="col-span-1 md:col-span-2">
                                        <Typography variant="small" className="font-bold uppercase tracking-widest text-[10px] text-foreground/30 mb-1 block">Monto</Typography>
                                        <div className="relative group">
                                            <span className="absolute left-0 top-1/2 -translate-y-1/2 text-blue-500 font-bold text-lg opacity-50">$</span>
                                            <MoneyInput
                                                aria-label="Monto"
                                                placeholder="0"
                                                value={res.amount}
                                                onValueChange={(value) => updateResult(res.id_temp, 'amount', value === '' ? null : Number(value))}
                                                className="w-full bg-transparent border-none pl-4 p-0 focus:ring-0 font-black text-xl text-blue-600 dark:text-blue-400"
                                            />
                                        </div>
                                    </div>
                                    <div className="col-span-1 md:col-span-2">
                                        <Typography variant="small" className="font-bold uppercase tracking-widest text-[10px] text-foreground/30 mb-1 block">Tipo</Typography>
                                        <div className="relative">
                                            <select
                                                value={res.nature || 'Gasto'}
                                                onChange={(e) => updateResult(res.id_temp, 'nature', e.target.value)}
                                                className={`${selectStyles} w-full border-2 py-2 pl-2 pr-8 text-[11px] font-bold`}
                                            >
                                                <option value="Gasto">Gasto</option>
                                                <option value="Ingreso">Ingreso</option>
                                                <option value="Transferencia">Trans.</option>
                                            </select>
                                            <ChevronDown
                                                size={14}
                                                aria-hidden="true"
                                                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                                            />
                                        </div>
                                    </div>
                                    <div className="col-span-1 md:col-span-2">
                                        <Typography variant="small" className="font-bold uppercase tracking-widest text-[10px] text-foreground/30 mb-1 block">Fecha</Typography>
                                        <input 
                                            type="date" 
                                            value={res.date ? res.date.split('T')[0] : ''} 
                                            onChange={(e) => updateResult(res.id_temp, 'date', e.target.value)}
                                            className="w-full bg-zinc-100 dark:bg-zinc-900/50 border-2 border-zinc-200 dark:border-white/10 rounded-xl px-2 py-2.5 text-xs text-foreground/60 dark:text-foreground/80 focus:ring-2 focus:ring-blue-500"
                                        />
                                    </div>
                                    <div className="col-span-1 md:col-span-2">
                                        <Typography variant="small" className="font-bold uppercase tracking-widest text-[10px] text-foreground/30 mb-1 block">Cuenta</Typography>
                                        <div className="relative">
                                            <select
                                                value={res.account_id}
                                                onChange={(e) => updateResult(res.id_temp, 'account_id', e.target.value)}
                                                className={`${selectStyles} w-full border-2 py-2 font-bold`}
                                            >
                                                <option value="">Seleccionar...</option>
                                                {accounts.filter(a => res.nature === 'Gasto' || a.kind !== 'credit_card').map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                                            </select>
                                            <ChevronDown
                                                size={16}
                                                aria-hidden="true"
                                                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                                            />
                                        </div>
                                    </div>
                                    <div className="col-span-1 md:col-span-2">
                                        <Typography variant="small" className="font-bold uppercase tracking-widest text-[10px] text-foreground/30 mb-1 block">Categoría</Typography>
                                        <div className="relative">
                                            <select
                                                value={res.category_id}
                                                onChange={(e) => updateResult(res.id_temp, 'category_id', e.target.value)}
                                                className={`${selectStyles} w-full border-2 py-2 font-bold`}
                                            >
                                                <option value="">Categoría...</option>
                                                {categories
                                                    .filter(c => c.type === (res.nature === 'Ingreso' ? 'income' : 'expense'))
                                                    .map(c => <option key={c.id} value={c.id}>{c.name}</option>)
                                                }
                                            </select>
                                            <ChevronDown
                                                size={16}
                                                aria-hidden="true"
                                                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                                            />
                                        </div>
                                    </div>
                                    <div className="col-span-1 md:col-span-1 flex justify-end">
                                        <Button 
                                            variant="ghost" 
                                            size="sm" 
                                            aria-label="Quitar factura"
                                            onClick={() => removeResult(res.id_temp)}
                                            className="text-rose-500 hover:bg-rose-500/10 p-2"
                                        >
                                            <Trash2 size={18} />
                                        </Button>
                                    </div>
                                </div>

                                {res.nature === 'Transferencia' && (
                                    <div className="px-4 pb-4 md:px-5 md:pb-5">
                                        <SelectField
                                            label="Cuenta de destino"
                                            aria-label="Cuenta de destino"
                                            value={res.target_account_id}
                                            onChange={(e) => updateResult(res.id_temp, 'target_account_id', e.target.value)}
                                        >
                                            <option value="">Seleccionar...</option>
                                            {accounts.filter(a => a.id !== res.account_id && (a.kind !== 'credit_card' || a.balance < 0)).map(a => (
                                                <option key={a.id} value={a.id}>
                                                    {a.kind === 'credit_card' ? `Pagar ${a.name} (debes ${formatCurrency(-a.balance)})` : a.name}
                                                </option>
                                            ))}
                                        </SelectField>
                                    </div>
                                )}

                                {/* Productos detectados por el OCR */}
                                {(res.items.length > 0 || res.installments || res.is_duplicate) && (
                                    <div className="px-4 md:px-5 pb-4 md:pb-5 space-y-3">
                                        {res.is_duplicate && (
                                            <div className="rounded-2xl border border-amber-500/20 bg-amber-50 dark:bg-amber-900/10 px-3 py-2 flex items-center gap-2">
                                                <AlertCircle size={16} className="text-amber-500 shrink-0" />
                                                <Typography variant="small" className="text-amber-700 dark:text-amber-300">
                                                    Posible factura duplicada · revisa antes de guardar
                                                </Typography>
                                            </div>
                                        )}

                                        {res.installments && (
                                            <div className="rounded-xl border border-amber-100 dark:border-amber-500/20 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                                                <Typography variant="small" className="text-amber-700 dark:text-amber-300">
                                                    Cuota {res.installments.current} de {res.installments.total}
                                                </Typography>
                                                <Typography variant="body" className="font-black text-amber-800 dark:text-amber-200">
                                                    Total de la compra: {res.installments.purchase_total_amount == null ? 'Sin dato' : formatCurrency(res.installments.purchase_total_amount)}
                                                </Typography>
                                            </div>
                                        )}

                                        {res.items.length > 0 && (
                                            <OcrItemsEditor
                                                items={res.items}
                                                categories={categories}
                                                onChange={(next) => updateItems(res.id_temp, next)}
                                                onCategoryCorrected={(item, categoryId) =>
                                                    handleCategoryCorrected(res.id_temp, item, categoryId)
                                                }
                                            />
                                        )}
                                    </div>
                                )}
                            </Card>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
