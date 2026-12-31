import { createClient } from '@/utils/supabase/server';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui/molecules/PageHeader';
import ReportsClient from '@/app/reports/ReportsClient';

export default async function ReportsPage() {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) redirect("/login");

    return (
        <main className="max-w-4xl mx-auto p-4 md:p-8 space-y-8 pb-32">
            <div className="no-print">
                <PageHeader
                    title="Reportes y Exportación"
                    description="Resumen de tu actividad financiera y herramientas de exportación."
                    backHref="/"
                />
            </div>
            <ReportsClient />
        </main>
    );
}
