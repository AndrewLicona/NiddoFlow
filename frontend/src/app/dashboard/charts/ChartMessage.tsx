export function ChartMessage({ children }: { children: string }) {
    return <p className="flex h-full min-h-48 w-full items-center justify-center px-6 text-center text-sm text-muted-foreground">{children}</p>;
}
