import { useEffect, useMemo, useState } from "react";
import type { PublicTableState } from "../../shared/types.ts";
import { getShowdownProgress, type ShowdownProgress } from "../../shared/showdown.ts";
import { hideUnrevealed } from "./hideUnrevealed.ts";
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

function progressAt(
  table: PublicTableState,
  session: ShowdownRevealSession,
  slotCount: number,
  elapsed: number
): ShowdownProgress {
  return getShowdownProgress(
    elapsed / speedFactor(table.config.gameSpeed),
    slotCount,
    Math.min(session.baseBoard, table.board.length),
    table.board.length
  );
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
  // Only changes when another card is due: the page is not drawn again in between,
  // which would make the cards that are turning over stutter
  const [shown, setShown] = useState<(ShowdownProgress & { startedAt: number }) | null>(null);
  const [finishedAt, setFinishedAt] = useState<number | null>(null);

  const active =
    table !== null &&
    session !== null &&
    table.street === "showdown" &&
    table.handNumber === session.handNumber &&
    finishedAt !== session.startedAt;

  useEffect(() => {
    if (!active || !table || !session) return;
    const slotCount = buildHiddenSlots(table, viewerUserId).length;
    const tick = () => {
      const next = progressAt(table, session, slotCount, Date.now() - session.startedAt);
      setShown((old) =>
        old &&
        old.startedAt === session.startedAt &&
        old.revealedSlots === next.revealedSlots &&
        old.boardCount === next.boardCount &&
        old.done === next.done
          ? old
          : { ...next, startedAt: session.startedAt }
      );
    };
    tick();
    const id = window.setInterval(tick, 50);
    return () => window.clearInterval(id);
  }, [active, table, session, viewerUserId]);

  const result = useMemo(() => {
    if (!table || !session || !active) {
      return { displayTable: table, revealing: false, done: false };
    }

    const slots = buildHiddenSlots(table, viewerUserId);
    const progress =
      shown?.startedAt === session.startedAt ? shown : progressAt(table, session, slots.length, 0);

    if (progress.done) {
      return { displayTable: table, revealing: false, done: true };
    }

    const hiddenCards = new Set(
      slots.slice(progress.revealedSlots).map((s) => `${s.seatIndex}:${s.cardIdx}`)
    );
    const displayTable = hideUnrevealed(table, hiddenCards, progress.boardCount);

    return { displayTable, revealing: true, done: false };
  }, [table, session, active, shown, viewerUserId]);

  useEffect(() => {
    if (result.done && session) {
      setFinishedAt(session.startedAt);
    }
  }, [result.done, session]);

  return { displayTable: result.displayTable, revealing: result.revealing };
}
