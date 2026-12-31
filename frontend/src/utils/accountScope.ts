/** `joint`: cuentas compartidas, igual para toda la familia. `personal`: solo las del usuario. */
export type AccountScope = 'joint' | 'personal';

export const SCOPE_OPTIONS = [
    { value: 'joint', label: 'Familia' },
    { value: 'personal', label: 'Solo yo' },
] as const;

interface ScopedTransaction { account_id: string; target_account_id?: string | null }

/** Cuentas y movimientos de un solo ámbito, para no mezclar gastos personales con los de todos. */
export function selectScope<A extends { id: string; type: string }, T extends ScopedTransaction>(
    accounts: A[], transactions: T[], scope: AccountScope,
) {
    const scoped = accounts.filter(account => account.type === scope);
    const ids = new Set(scoped.map(account => account.id));
    return {
        accounts: scoped,
        // Una transferencia que llega a estas cuentas también es suya.
        transactions: transactions.filter(tx => ids.has(tx.account_id) || (!!tx.target_account_id && ids.has(tx.target_account_id))),
    };
}
