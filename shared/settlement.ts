import type { SettlementTransfer } from "./types.ts";

export interface NetBalanceInput {
  userId: string;
  displayName: string;
  net: number;
}

/**
 * Computes a minimal set of peer-to-peer transfers to settle all net positive/negative balances.
 */
export function computeMinimalTransfers(balances: NetBalanceInput[]): SettlementTransfer[] {
  const debtors = balances
    .filter((b) => b.net < 0)
    .map((b) => ({ ...b, remaining: -b.net }))
    .sort((a, b) => b.remaining - a.remaining);

  const creditors = balances
    .filter((b) => b.net > 0)
    .map((b) => ({ ...b, remaining: b.net }))
    .sort((a, b) => b.remaining - a.remaining);

  const transfers: SettlementTransfer[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const amount = Math.min(debtor.remaining, creditor.remaining);

    if (amount > 0) {
      transfers.push({
        fromUserId: debtor.userId,
        fromDisplayName: debtor.displayName,
        toUserId: creditor.userId,
        toDisplayName: creditor.displayName,
        amount,
      });
    }

    debtor.remaining -= amount;
    creditor.remaining -= amount;

    if (debtor.remaining === 0) i++;
    if (creditor.remaining === 0) j++;
  }

  return transfers;
}
