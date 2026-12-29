import { useEffect, useMemo, useState } from "react";
import type { Card, PublicTableState } from "../../shared/types.ts";
import { getShowdownProgress } from "../../shared/showdown.ts";
import { speedFactor } from "../../shared/pacing.ts";

export interface ShowdownRevealSession {
  handNumber: number;
  startedAt: number;
  /** Board length the viewer saw right before the showdown state arrived. */
  baseBoard: number;
}

interface RevealSlot {
  seatIndex: number;
  cardIdx: number;
}

function buildHiddenSlots(table: PublicTableState, viewerUserId: string): RevealSlot[] {
  const maxSeats = table.config.maxSeats;
  const start = (table.dealerSeat ?? -1) + 1;
  const slots: RevealSlot[] = [];
  for (let offset = 0; offset < maxSeats; offset++) {
    const seatIndex = (start + offset) % maxSeats;
    const seat = table.seats[seatIndex];
    if (!seat || seat.userId === viewerUserId) continue;
    if (seat.status !== "active" && seat.status !== "all_in") continue;
    const cards = seat.visibleCards;
    if (!cards) continue;
    for (let cardIdx = 0; cardIdx < cards.length; cardIdx++) {
      if (cards[cardIdx]) slots.push({ seatIndex, cardIdx });
    }
  }
  return slots;
}

/**
 * Turns the instantly-revealed server showdown into a staged presentation:
 * opponent hole cards flip one by one, then the remaining board streets,
 * and only then winners and burn cards are shown.
 */
export function useShowdownReveal(
  table: PublicTableState | null,
  session: ShowdownRevealSession | null,
  viewerUserId: string
): { displayTable: PublicTableState | null; revealing: boolean } {
  const factor = speedFactor(table?.config.gameSpeed);
  const [now, setNow] = useState(() => Date.now());
  const [finishedAt, setFinishedAt] = useState<number | null>(null);

  const active =
    table !== null &&
    session !== null &&
    table.street === "showdown" &&
    table.handNumber === session.handNumber &&
    finishedAt !== session.startedAt;

  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 80);
    return () => window.clearInterval(id);
  }, [active, session?.startedAt]);

  const result = useMemo(() => {
    if (!table || !session || !active) {
      return { displayTable: table, revealing: false, done: false };
    }

    const slots = buildHiddenSlots(table, viewerUserId);
    const elapsed = now - session.startedAt;
    const progress = getShowdownProgress(
      elapsed / factor,
      slots.length,
      Math.min(session.baseBoard, table.board.length),
      table.board.length
    );

    if (progress.done) {
      return { displayTable: table, revealing: false, done: true };
    }

    const revealed = new Set(
      slots.slice(0, progress.revealedSlots).map((s) => `${s.seatIndex}:${s.cardIdx}`)
    );
    const hiddenKeys = new Set(slots.map((s) => `${s.seatIndex}:${s.cardIdx}`));

    const seats = table.seats.map((seat) => {
      if (!seat) return seat;
      // The server has already paid the winners: hide that until the reveal ends
      const won = table.winners
        .filter((w) => w.seatIndex === seat.seatIndex)
        .reduce((sum, w) => sum + w.amount, 0);
      const stack = seat.stack - won;
      if (!seat.visibleCards) return { ...seat, stack };
      const visibleCards = seat.visibleCards.map((card: Card | null, cardIdx: number) => {
        const key = `${seat.seatIndex}:${cardIdx}`;
        if (hiddenKeys.has(key) && !revealed.has(key)) return null;
        return card;
      });
      return { ...seat, stack, visibleCards };
    });

    const displayTable: PublicTableState = {
      ...table,
      seats,
      board: table.board.slice(0, progress.boardCount),
      winners: [],
      burnCards: [],
      showWindowDeadline: null,
    };

    return { displayTable, revealing: true, done: false };
  }, [table, session, active, now, viewerUserId, factor]);

  useEffect(() => {
    if (result.done && session) {
      setFinishedAt(session.startedAt);
    }
  }, [result.done, session]);

  return { displayTable: result.displayTable, revealing: result.revealing };
}
