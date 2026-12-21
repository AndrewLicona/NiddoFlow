export interface BalanceAccount {
    type: 'personal' | 'joint';
    kind?: 'cash' | 'credit_card';
    balance: number;
}

/** Dinero disponible y deuda en tarjetas de un solo ámbito; nunca se compensan entre sí. */
export function summarizeAccounts(accounts: BalanceAccount[], type: BalanceAccount['type']) {
    const summary = { cash: 0, cardDebt: 0, hasCards: false };
    for (const account of accounts) {
        if (account.type !== type) continue;
        if (account.kind === 'credit_card') {
            summary.hasCards = true;
            summary.cardDebt += Math.max(0, -Number(account.balance));
        } else {
            summary.cash += Number(account.balance);
        }
    }
    return summary;
}
