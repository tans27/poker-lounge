import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  applyAction,
  createInitialTableState,
  runPendingStep,
  sanitizeStateForViewer,
  seatPlayer,
  startHand,
  type TableEngineState,
} from "../../../shared/engine.ts";
import type { ActionType, ChatMessage } from "../../../shared/types.ts";
import { ActionBar } from "../ActionBar.tsx";
import { PokerTable } from "../PokerTable.tsx";

const noop = () => {};
const cb = { now: () => Date.now() };

function newTable(players: number): TableEngineState {
  const state = createInitialTableState(
    "t",
    {
      name: "T", smallBlind: 10, bigBlind: 20, ante: 0, anteType: "none",
      minBuyIn: 400, maxBuyIn: 2000, maxSeats: 6, turnTimerSeconds: 30,
      timeBankSeconds: 0, rabbitHuntEnabled: true, hasPassword: false,
    },
    "u0"
  );
  for (let i = 0; i < players; i++) seatPlayer(state, i, `u${i}`, `Player${i}`, null, 1000, 0);
  return state;
}
const start = (s: TableEngineState) => (startHand(s, cb), runPendingStep(s, cb));
const act = (s: TableEngineState, a: ActionType, n?: number) => {
  applyAction(s, s.actingSeat!, a, n, cb);
  runPendingStep(s, cb);
};

function bar(state: TableEngineState, userId: string): string {
  return renderToStaticMarkup(
    <ActionBar
      table={sanitizeStateForViewer(state, userId)}
      currentUserId={userId}
      showBB={false}
      preAction={null}
      onChangePreAction={noop}
      onAction={noop}
      onSetShowOption={noop}
      myHoleCards={[{ rank: 14, suit: "s" }, { rank: 10, suit: "h" }]}
      onShowCards={noop}
      onSitBackIn={noop}
      onRebuy={noop}
    />
  );
}
function felt(state: TableEngineState, userId: string, chatBubbles: ChatMessage[] = []): string {
  return renderToStaticMarkup(
    <PokerTable
      table={sanitizeStateForViewer(state, userId)}
      currentUserId={userId}
      showBB={false}
      fourColorDeck={false}
      reactions={[]}
      chatBubbles={chatBubbles}
      onClickEmptySeat={noop}
      onRabbitHunt={noop}
      onStartGame={noop}
      onTogglePause={noop}
    />
  );
}
const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) =>
    m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
  );

describe("ActionBar", () => {
  it("offers exactly the legal choices on your turn", () => {
    const s = newTable(3);
    start(s);
    expect(buttons(bar(s, "u0"))).toEqual(["Fold", "Call 20", "Raise"]);
    act(s, "call");
    act(s, "call");
    expect(buttons(bar(s, "u2"))).toEqual(["Check", "Raise"]);
    act(s, "check");
    expect(buttons(bar(s, "u1"))).toEqual(["Check", "Bet"]);
  });

  it("says when calling takes the whole stack", () => {
    const s = newTable(2);
    start(s);
    act(s, "all_in");
    expect(buttons(bar(s, "u1"))).toEqual(["Fold", "Call All-In 980"]);
  });

  it("offers pre-actions with the exact price while waiting", () => {
    const s = newTable(3);
    start(s);
    expect(buttons(bar(s, "u1"))).toEqual(["Fold", "Call 10"]);
    expect(buttons(bar(s, "u2"))).toEqual(["Check / Fold", "Check"]);
  });

  it("lets the winner and the folded player show cards after a fold", () => {
    const s = newTable(2);
    start(s);
    act(s, "fold");
    expect(buttons(bar(s, "u1"))).toEqual(["Hide", "Left", "Right", "Both"]);
    expect(buttons(bar(s, "u0"))).toEqual(["Show A♠", "Show 10♥", "Both"]);
    expect(bar(s, "stranger")).toContain("Tap an empty seat");
  });
});

describe("ActionBar: staying in the game", () => {
  it("counts down your own turn only", () => {
    const s = newTable(2);
    start(s);
    const [me, other] = s.actingSeat === 0 ? ["u0", "u1"] : ["u1", "u0"];
    expect(bar(s, me)).toMatch(/>(29|30)s</);
    expect(bar(s, other)).not.toMatch(/>\d+s</);
  });

  it("offers the way back after sitting out or losing everything", () => {
    const s = newTable(3);
    s.seats[0]!.sittingOut = true;
    expect(buttons(bar(s, "u0"))).toEqual(["I&#x27;m Back"]);
    expect(buttons(bar(s, "u1"))).toEqual([]);
    s.seats[0]!.stack = 0;
    expect(buttons(bar(s, "u0"))).toEqual(["Rebuy"]);
  });
});

describe("PokerTable", () => {
  it("lets the host start again after a game has stopped", () => {
    const s = newTable(2);
    start(s);
    act(s, "fold");
    expect(felt(s, "u0")).not.toContain("Start Game");
    s.gameStarted = false;
    expect(felt(s, "u0")).toContain("Start Game");
  });

  it("shows seats, bets, one action label each and the result", () => {
    const s = newTable(3);
    expect(felt(s, "u0")).toContain("Start Game");
    start(s);
    act(s, "raise", 60);
    let html = felt(s, "u1");
    expect(html).toContain("Pot 90");
    expect(html.match(/>Raise</g)).toHaveLength(1);
    expect(html).not.toContain("+ Sit");
    expect(felt(s, "stranger").match(/\+ Sit/g)).toHaveLength(3);
    act(s, "fold");
    act(s, "fold");
    html = felt(s, "u0");
    expect(html).toContain("Player0 wins 90");
    expect(html).toContain("Next hand in");
    expect(html).toContain("Rabbit Hunt");
  });

  it("shows a new message at the seat of its sender only", () => {
    const s = newTable(3);
    const say = (userId: string): ChatMessage => ({
      id: userId, userId, displayName: "X", text: `hi from ${userId}`, timestamp: 0,
    });
    const html = felt(s, "u0", [say("u0"), say("u1"), say("stranger")]);
    expect(html.match(/data-chat-bubble/g)).toHaveLength(1);
    expect(html).toContain("hi from u1");
  });
});
