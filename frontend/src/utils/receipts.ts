import { createClient } from '@/utils/supabase/client';

/** El servidor rechaza envíos de 10 MB; se deja margen para el resto del formulario. */
export const MAX_RECEIPT_BYTES = 9 * 1024 * 1024;

/** El lector trabaja a 1400 px: con 1800 se conserva detalle para consultar la copia. */
const MAX_IMAGE_SIDE = 1800;
const JPEG_QUALITY = 0.85;
/** Por debajo de este peso no compensa volver a comprimir. */
const SMALL_ENOUGH_BYTES = 600 * 1024;

/**
 * Reduce una foto antes de enviarla para ahorrar datos y tiempo de subida.
 * Devuelve el archivo original si es un PDF, ya es liviano o el navegador no
 * puede abrirlo (por ejemplo, HEIC fuera de Safari).
 */
export async function shrinkReceiptImage(file: File): Promise<File> {
    if (!file.type.startsWith('image/') || file.size <= SMALL_ENOUGH_BYTES) return file;
    try {
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
        // Ya está a su tamaño (o ya pasó por aquí): recomprimir solo quitaría calidad.
        if (scale === 1 && file.type === 'image/jpeg') {
            bitmap.close();
            return file;
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        const context = canvas.getContext('2d');
        if (!context) return file;
        // JPEG no admite transparencia: sin fondo, las zonas vacías saldrían negras.
        context.fillStyle = '#FFFFFF';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.imageSmoothingQuality = 'high';
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();

        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
        if (!blob || blob.size >= file.size) return file;
        return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
    } catch {
        return file;
    }
}

/**
 * Sube un comprobante y devuelve la referencia que se guarda en el movimiento.
 * No sirve para abrirlo: el almacén es privado y los enlaces se piden con
 * `transactionsApi.getReceiptLink`.
 */
export async function uploadReceiptFile(file: File): Promise<string> {
    const prepared = await shrinkReceiptImage(file);
    if (prepared.size > MAX_RECEIPT_BYTES) throw new Error('El comprobante pesa más de 9 MB.');
    const extension = prepared.name.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? '';
    const storage = createClient().storage.from('receipts');
    const { data, error } = await storage.upload(crypto.randomUUID() + extension, prepared);
    if (error) throw new Error('No se pudo subir el comprobante. Inténtalo de nuevo.');
    return storage.getPublicUrl(data.path).data.publicUrl;
}
