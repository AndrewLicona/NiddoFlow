import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { PageHeader } from "@/components/ui/molecules/PageHeader";
import LoansClient from "./LoansClient";

export const metadata = { title: "Préstamos familiares" };

export default async function LoansPage() {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) redirect("/login");

    return (
        <main className="mx-auto max-w-4xl space-y-6 p-4 pb-32 md:p-8">
            <PageHeader
                title="Préstamos familiares"
                description="Dinero que se prestan entre ustedes, con cuotas y la firma de todos."
                backHref="/"
            />
            <p className="text-sm text-muted-foreground">
                ¿Le deben a alguien de afuera, o alguien de afuera les debe? Eso va en <Link href="/debts" className="font-semibold text-primary underline">Deudas</Link>.
            </p>
            <LoansClient />
        </main>
    );
}
