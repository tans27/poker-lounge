import type { PublicTableState } from "../../shared/types.ts";

const STREET_LOG = /^(Flop|Turn|River):/;
const BOARD_SIZE = { Flop: 3, Turn: 4, River: 5 } as const;

/**
 * The server sends a finished showdown in one go. Until the reveal has played
 * out, this removes everything that would give the result away: cards, stacks,
 * ledger totals and log lines.
 *
 * @param hiddenCards keys `${seatIndex}:${cardIndex}` still face down
 */
export function hideUnrevealed(
  table: PublicTableState,
  hiddenCards: Set<string>,
  boardCount: number
): PublicTableState {
  const wonBySeat = new Map<number, number>();
  const wonByUser = new Map<string, number>();
  for (const w of table.winners) {
    wonBySeat.set(w.seatIndex, (wonBySeat.get(w.seatIndex) ?? 0) + w.amount);
    wonByUser.set(w.userId, (wonByUser.get(w.userId) ?? 0) + w.amount);
  }

  return {
    ...table,
    seats: table.seats.map((seat) =>
      seat
        ? {
            ...seat,
            stack: seat.stack - (wonBySeat.get(seat.seatIndex) ?? 0),
            visibleCards:
              seat.visibleCards?.map((card, i) =>
                hiddenCards.has(`${seat.seatIndex}:${i}`) ? null : card
              ) ?? null,
          }
        : seat
    ),
    ledger: table.ledger.map((entry) => {
      const won = wonByUser.get(entry.userId) ?? 0;
      return won > 0
        ? { ...entry, currentStack: entry.currentStack - won, netChips: entry.netChips - won }
        : entry;
    }),
    recentLog: table.recentLog.filter((line) => {
      if (line.handNumber !== table.handNumber) return true;
      if (line.type === "pot") return false;
      const street = line.type === "deal" ? STREET_LOG.exec(line.text)?.[1] : undefined;
      return !street || BOARD_SIZE[street as keyof typeof BOARD_SIZE] <= boardCount;
    }),
    board: table.board.slice(0, boardCount),
    winners: [],
    burnCards: [],
    showWindowDeadline: null,
  };
}
