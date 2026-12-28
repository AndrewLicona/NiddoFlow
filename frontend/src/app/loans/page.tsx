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
                description="Préstense entre ustedes con cuotas, intereses y la firma de todos."
                backHref="/"
            />
            <LoansClient />
        </main>
    );
}
