import { Check, Clock, X } from "lucide-react";
import type { Signature } from "@/lib/api/paymentReceipts.api";
import { SignatureDrawing } from "./SignaturePad";

export function SignatureList({ signatures }: { signatures: Signature[] }) {
    return (
        <ul className="grid gap-2 sm:grid-cols-2">
            {signatures.map(item => (
                <li key={item.user_id} className="rounded-2xl border border-foreground/10 p-3">
                    <p className="flex items-center gap-2 font-semibold">
                        {item.rejected_at ? <X size={15} className="text-rose-500" aria-hidden="true" /> : item.signed_at ? <Check size={15} className="text-emerald-600" aria-hidden="true" /> : <Clock size={15} className="text-muted-foreground" aria-hidden="true" />}
                        <span className="truncate">{item.name}</span>
                    </p>
                    {item.signature && <SignatureDrawing path={item.signature} className="h-16 w-full" />}
                    <p className="text-xs text-muted-foreground">
                        {item.rejected_at ? "Rechazó el préstamo" : item.signed_at ? `Firmó el ${new Date(item.signed_at).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}` : "Falta su firma"}
                    </p>
                </li>
            ))}
        </ul>
    );
}
