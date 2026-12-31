"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

export default function QueryProvider({ children }: { children: React.ReactNode }) {
    const [queryClient] = useState(
        () =>
            new QueryClient({
                defaultOptions: {
                    queries: {
                        // Al abrir una pantalla o volver a la app se piden los saldos de nuevo:
                        // otra persona de la familia pudo registrar algo. Los 5 s evitan repetir
                        // la misma consulta entre componentes.
                        staleTime: 5 * 1000,
                        refetchOnWindowFocus: true,
                    },
                },
            })
    );

    return (
        <QueryClientProvider client={queryClient}>
            {children}
        </QueryClientProvider>
    );
}
