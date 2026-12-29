import { computeMinimalTransfers } from "../../shared/settlement.ts";
import type {
  HandHistoryRecord,
  PublicTableState,
  SettlementTransfer,
} from "../../shared/types.ts";

export interface SummaryRow {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  buyIn: number;
  /** Chips now plus chips already taken home. */
  out: number;
  net: number;
  hands: number;
}

export interface NightSummary {
  rows: SummaryRow[];
  transfers: SettlementTransfer[];
  hands: number;
  handRunning: boolean;
  biggestPot: { names: string; amount: number; handName?: string } | null;
  mostWins: { name: string; count: number } | null;
  boldest: { name: string; percent: number } | null;
}

/** Too few hands say nothing about how someone plays. */
const MIN_HANDS_FOR_STYLE = 10;

export function buildNightSummary(
  table: Pick<PublicTableState, "ledger" | "seats" | "street" | "handNumber">,
  histories: HandHistoryRecord[]
): NightSummary {
  const handRunning = table.street !== "idle" && table.street !== "showdown";
  const seatOf = new Map(table.seats.flatMap((s) => (s ? [[s.userId, s] as const] : [])));

  const rows = table.ledger
    .filter((e) => e.totalBuyIn > 0 || e.handsPlayed > 0)
    .map((e): SummaryRow => {
      const seat = seatOf.get(e.userId);
      // Chips bet in a running hand still belong to the player until it ends
      const inPot = handRunning ? (seat?.totalCommittedThisHand ?? 0) : 0;
      return {
        userId: e.userId,
        displayName: e.displayName,
        avatarUrl: seat?.avatarUrl ?? null,
        buyIn: e.totalBuyIn,
        out: e.currentStack + e.totalBuyOut + inPot,
        net: e.netChips + inPot,
        hands: e.handsPlayed,
      };
    })
    .sort((a, b) => b.net - a.net);

  let biggest: HandHistoryRecord | null = null;
  const wins = new Map<string, { name: string; count: number }>();
  for (const hand of histories) {
    if (hand.winners.length > 0 && hand.potTotal > (biggest?.potTotal ?? 0)) biggest = hand;
    for (const userId of new Set(hand.winners.map((w) => w.userId))) {
      const name = hand.winners.find((w) => w.userId === userId)!.displayName;
      wins.set(userId, { name, count: (wins.get(userId)?.count ?? 0) + 1 });
    }
  }

  const boldest = table.ledger
    .filter((e) => e.handsPlayed >= MIN_HANDS_FOR_STYLE)
    .map((e) => ({
      name: e.displayName,
      percent: Math.round((e.vpipHands / e.handsPlayed) * 100),
    }))
    .sort((a, b) => b.percent - a.percent)[0];

  return {
    rows,
    transfers: computeMinimalTransfers(rows),
    hands: table.handNumber,
    handRunning,
    biggestPot: biggest && {
      names: [...new Set(biggest.winners.map((w) => w.displayName))].join(", "),
      amount: biggest.potTotal,
      handName: biggest.winners[0].handName,
    },
    mostWins: [...wins.values()].sort((a, b) => b.count - a.count)[0] ?? null,
    boldest: boldest ?? null,
  };
}
