import { PageHeader } from '@/components/ui/molecules/PageHeader';
import ImportClient from './ImportClient';

export const metadata = {
    title: 'Importar movimientos | NiddoFlow',
};

export default function ImportPage() {
    return (
        <main className="max-w-4xl mx-auto p-4 md:p-8 space-y-6 pb-32">
            <PageHeader
                title="Importar movimientos"
                description="Pasa los movimientos de tu banco a NiddoFlow sin escribirlos uno por uno."
                backHref="/transactions"
            />

            <ImportClient />
        </main>
    );
}
