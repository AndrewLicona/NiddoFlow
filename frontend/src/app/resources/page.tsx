import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarClock, ReceiptText, ShoppingCart } from "lucide-react";
import { createClient } from "@/utils/supabase/server";
import { PageHeader } from "@/components/ui/molecules/PageHeader";
import ShoppingClient from "../shopping/ShoppingClient";
import BillsClient from "../bills/BillsClient";
import { Purchases } from "./Purchases";

export const metadata = { title: "Recursos" };

const sections = [
    { id: "needs", label: "Por comprar", icon: ShoppingCart },
    { id: "payments", label: "Pagos fijos", icon: CalendarClock },
    { id: "purchases", label: "Precios", icon: ReceiptText },
] as const;

const scopes = [
    { id: "family", label: "De la familia" },
    { id: "personal", label: "Solo lo mío" },
] as const;

export default async function ResourcesPage({ searchParams }: {
    searchParams: Promise<{ scope?: string; section?: string }>;
}) {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) redirect("/login");

    const filters = await searchParams;
    const scope = filters.scope === "personal" ? "personal" : "family";
    const section = sections.find(item => item.id === filters.section)?.id ?? "needs";
    const href = (nextScope: string, nextSection: string) =>
        `/resources?scope=${nextScope}&section=${nextSection}`;
    const creatorId = scope === "personal" ? user.id : undefined;

    return (
        <main className="mx-auto max-w-4xl space-y-5 p-4 pb-32 md:p-8">
            <PageHeader
                title="Recursos"
                description="Lo que falta en casa, lo que hay que pagar y cuánto cuestan las cosas."
                backHref="/"
                actions={
                    <nav aria-label="De quién" className="flex w-full gap-1 rounded-xl bg-muted p-1 md:w-auto">
                        {scopes.map(item => (
                            <Link
                                key={item.id}
                                href={href(item.id, section)}
                                aria-current={scope === item.id ? "page" : undefined}
                                className={`inline-flex min-h-10 flex-1 items-center justify-center whitespace-nowrap rounded-lg px-4 text-sm font-semibold ${scope === item.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                            >
                                {item.label}
                            </Link>
                        ))}
                    </nav>
                }
            />
            <nav aria-label="Secciones de recursos" className="grid grid-cols-3 gap-2">
                {sections.map(({ id, label, icon: Icon }) => (
                    <Link
                        key={id}
                        href={href(scope, id)}
                        aria-current={section === id ? "page" : undefined}
                        className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl border px-2 text-center text-sm font-semibold sm:flex-row sm:gap-2 ${section === id
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-foreground/10 bg-card text-foreground hover:border-primary/45"}`}
                    >
                        <Icon size={18} aria-hidden="true" />
                        {label}
                    </Link>
                ))}
            </nav>
            {section === "needs" && <ShoppingClient key={scope} scope={scope} />}
            {section === "payments" && <BillsClient key={scope} creatorId={creatorId} />}
            {section === "purchases" && <Purchases key={scope} creatorId={creatorId} />}
        </main>
    );
}
