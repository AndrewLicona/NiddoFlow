import { createClient } from "@/utils/supabase/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import DebtClient from "./DebtClient";
import { PageHeader } from "@/components/ui/molecules/PageHeader";

export default async function DebtsPage() {
    const supabase = await createClient();
    const {
        data: { user },
    } = await supabase.auth.getUser();

    if (!user) redirect("/login");

    return (
        <main className="max-w-4xl mx-auto p-4 md:p-8">
            <PageHeader
                title="Deudas"
                description="Lo que deben o les deben personas y empresas de afuera."
                backHref="/"
            />

            <p className="mb-6 text-sm text-muted-foreground">
                ¿El dinero es entre ustedes? Eso va en <Link href="/loans" className="font-semibold text-primary underline">Préstamos familiares</Link>.
            </p>

            <DebtClient />
        </main>
    );
}
