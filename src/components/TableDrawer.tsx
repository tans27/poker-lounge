import { useEffect, useState, type FormEvent } from "react";
import {
  MessageSquare,
  History,
  Receipt,
  Shield,
  Send,
  Download,
  Check,
  CircleStop,
  X,
  Pause,
  Play,
  Crown,
  UserX,
  ArrowUpFromLine,
} from "lucide-react";
import type {
  AnteType,
  ChatMessage,
  EditableTableSettings,
  GameSpeed,
  HandHistoryRecord,
  PublicTableState,
} from "../../shared/types.ts";
import { computeMinimalTransfers } from "../../shared/settlement.ts";
import { formatCard } from "../../shared/cards.ts";
import {
  DEFAULT_NEXT_HAND_DELAY_SECONDS,
  GAME_SPEEDS,
  normalizeGameSpeed,
} from "../../shared/pacing.ts";
import { ConfirmButton } from "./ConfirmButton.tsx";
import { formatChips, formatNetChips } from "../lib/format.ts";
import { ANTE_TYPES, anteForType } from "../lib/anteTypes.ts";
import { Button, buttonClass } from "./ui/Button.tsx";
import { CONTROL, Segmented, Switch, TextField } from "./ui/Field.tsx";
import { HandRow } from "./HandRow.tsx";
import { REACTIONS } from "./QuickReactions.tsx";
import { useLang } from "../contexts/LanguageContext.tsx";

export type DrawerTab = "chat" | "log" | "ledger" | "host";

interface TableDrawerProps {
  table: PublicTableState;
  currentUserId: string;
  showBB: boolean;
  chatMessages: ChatMessage[];
  unreadChat: number;
  handHistories: HandHistoryRecord[];
  activeTab: DrawerTab;
  onChangeTab: (tab: DrawerTab) => void;
  onSendChat: (text: string) => void;
  onSendReaction: (emoji: string) => void;
  onOpenSummary: () => void;
  onApproveRequest: (requestId: string) => void;
  onApproveAllRequests: () => void;
  onRejectRequest: (requestId: string) => void;
  onPauseToggle: (paused: boolean) => void;
  onEndTable: (ended: boolean) => void;
  onStartHand: () => void;
  onEditStack: (seatIndex: number, stack: number) => void;
  onStandUpSeat: (seatIndex: number) => void;
  onKickSeat: (seatIndex: number) => void;
  onTransferHost: (userId: string) => void;
  onUpdateSettings: (settings: EditableTableSettings) => void;
  onReplayHand: (hand: HandHistoryRecord) => void;
}

const SPEED_LABELS = { relaxed: "Relaxed", normal: "Normal", fast: "Fast" } as const;

export function TableDrawer({
  table,
  currentUserId,
  showBB,
  chatMessages,
  unreadChat,
  handHistories,
  activeTab,
  onChangeTab,
  onSendChat,
  onSendReaction,
  onOpenSummary,
  onApproveRequest,
  onApproveAllRequests,
  onRejectRequest,
  onPauseToggle,
  onEndTable,
  onStartHand,
  onEditStack,
  onStandUpSeat,
  onKickSeat,
  onTransferHost,
  onUpdateSettings,
  onReplayHand,
}: TableDrawerProps) {
  const { t, ts } = useLang();
  const isHost = table.hostId === currentUserId;
  const isClosed = table.tableStatus === "inactive" || Boolean(table.endedByHost);
  const pauseOn = table.paused || Boolean(table.pauseAfterHand);
  const bb = table.config.bigBlind;
  const [chatText, setChatText] = useState("");
  const [logSubTab, setLogSubTab] = useState<"live" | "hands">("hands");
  const [editingSeat, setEditingSeat] = useState<number | null>(null);
  const [editStackVal, setEditStackVal] = useState("");

  // Host settings form state
  const currentSettings = table.pendingConfig ?? table.config;
  const [sbInput, setSbInput] = useState(String(currentSettings.smallBlind));
  const [bbInput, setBbInput] = useState(String(currentSettings.bigBlind));
  const [anteInput, setAnteInput] = useState(String(currentSettings.ante));
  const [anteType, setAnteType] = useState<AnteType>(currentSettings.anteType);
  const [timerInput, setTimerInput] = useState(String(currentSettings.turnTimerSeconds));
  const [bankInput, setBankInput] = useState(String(currentSettings.timeBankSeconds));
  const [nextDelayInput, setNextDelayInput] = useState(
    String(currentSettings.nextHandDelaySeconds ?? DEFAULT_NEXT_HAND_DELAY_SECONDS)
  );
  const [gameSpeed, setGameSpeed] = useState<GameSpeed>(
    normalizeGameSpeed(currentSettings.gameSpeed)
  );
  const [rabbitEnabled, setRabbitEnabled] = useState(currentSettings.rabbitHuntEnabled);

  // Every server update carries new config objects: only reset the form when the
  // values really changed, or the host would lose what they are typing.
  const settingsKey = JSON.stringify(currentSettings);
  useEffect(() => {
    const src = JSON.parse(settingsKey) as EditableTableSettings;
    setSbInput(String(src.smallBlind));
    setBbInput(String(src.bigBlind));
    setAnteInput(String(src.ante));
    setAnteType(src.anteType);
    setTimerInput(String(src.turnTimerSeconds));
    setBankInput(String(src.timeBankSeconds));
    setNextDelayInput(String(src.nextHandDelaySeconds ?? DEFAULT_NEXT_HAND_DELAY_SECONDS));
    setGameSpeed(normalizeGameSpeed(src.gameSpeed));
    setRabbitEnabled(src.rabbitHuntEnabled);
  }, [settingsKey]);

  const handleChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    onSendChat(chatText);
    setChatText("");
  };

  const handleExportHands = () => {
    const lines = handHistories.map((h) => {
      const boardStr = h.board.length ? h.board.map(formatCard).join(" ") : "No board";
      const actionsStr = h.actions
        .map((a) => `  [${a.street}] ${a.displayName}: ${a.action}${a.amount ? ` ${a.amount}` : ""}`)
        .join("\n");
      return `Hand #${h.handNumber} (${h.smallBlind}/${h.bigBlind}${
        h.ante > 0 ? ` Ante ${h.ante}` : ""
      }) | Pot: ${h.potTotal} | Board: ${boardStr}\n${actionsStr}\n  Result: ${h.summary}`;
    });
    const blob = new Blob([lines.join("\n\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${table.config.name.replace(/\s+/g, "_")}_hands.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSettingsSubmit = (e: FormEvent) => {
    e.preventDefault();
    const smallBlind = Math.max(1, Number(sbInput) || 10);
    const bigBlind = Math.max(smallBlind, Number(bbInput) || 20);
    const ante = Math.max(0, Number(anteInput) || 0);
    onUpdateSettings({
      smallBlind,
      bigBlind,
      ante,
      anteType: ante === 0 ? "none" : anteType === "none" ? "classic" : anteType,
      turnTimerSeconds: Math.max(10, Math.min(120, Number(timerInput) || 30)),
      timeBankSeconds: Math.max(0, Math.min(300, Number(bankInput) || 60)),
      nextHandDelaySeconds: Math.max(
        3,
        Math.min(15, Number(nextDelayInput) || DEFAULT_NEXT_HAND_DELAY_SECONDS)
      ),
      gameSpeed,
      rabbitHuntEnabled: rabbitEnabled,
    });
  };

  // Biggest winner first
  const ledgerRows = [...table.ledger].sort((a, b) => b.netChips - a.netChips);
  const transfers = computeMinimalTransfers(
    ledgerRows.map((e) => ({
      userId: e.userId,
      displayName: e.displayName,
      net: e.netChips,
    }))
  );

  const tabs: Array<{ id: DrawerTab; label: string; icon: typeof MessageSquare; badge?: number }> = [
    { id: "chat", label: t("Chat"), icon: MessageSquare, badge: unreadChat || undefined },
    { id: "log", label: t("Replay"), icon: History },
    { id: "ledger", label: t("Ledger"), icon: Receipt },
    ...(isHost
      ? [
          {
            id: "host" as const,
            label: t("Host"),
            icon: Shield,
            badge: table.pendingRequests.length || undefined,
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col h-full paper border-l border-line">
      {/* Tab Bar */}
      <div className="flex border-b border-line p-1.5 gap-1">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeTab(t.id)}
              className={`relative flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
                active
                  ? "bg-well text-ink"
                  : "text-ink-2 hover:text-ink hover:bg-well-2"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
              {t.badge ? (
                <span className="px-1.5 py-0.2 rounded-full bg-chip text-chip-ink text-[10px] font-bold">
                  {t.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-3">
        {activeTab === "chat" && (
          <div className="flex flex-col h-full">
            {/* Quick Emoji Reactions */}
            <div className="flex gap-1.5 pb-2.5 mb-2.5 border-b border-line">
              {REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onSendReaction(emoji)}
                  className="flex-1 min-w-0 py-1 rounded-full bg-well hover:bg-well-2 text-sm transition cursor-pointer"
                  title={t("Send seat reaction")}
                >
                  {emoji}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto pr-1">
              {chatMessages.length === 0 ? (
                <p className="text-xs text-ink-3 text-center py-6">
                  {t("No messages yet. Say hello to the table!")}
                </p>
              ) : (
                chatMessages.map((m) => (
                  <div key={m.id} className="text-xs">
                    <span className="font-semibold text-good">{m.displayName}: </span>
                    <span className="text-ink break-words">{m.text}</span>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={handleChatSubmit}
              className="mt-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-line flex gap-2"
            >
              <input
                type="text"
                aria-label={t("Type a message...")}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder={t("Type a message...")}
                maxLength={300}
                className={`${CONTROL} h-11! rounded-full! flex-1`}
              />
              <button
                type="submit"
                aria-label={t("Send message")}
                className="shrink-0 w-11 h-11 rounded-full bg-key hover:bg-key-2 text-on-key cursor-pointer flex items-center justify-center"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {activeTab === "log" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1">
                {(["hands", "live"] as const).map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setLogSubTab(id)}
                    aria-pressed={logSubTab === id}
                    className={`px-3 min-h-9 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      logSubTab === id ? "bg-key text-on-key" : "bg-well text-ink-2"
                    }`}
                  >
                    {id === "hands" ? t("Hands ({n})", { n: handHistories.length }) : t("Text log")}
                  </button>
                ))}
              </div>
              {handHistories.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportHands}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-well hover:bg-well-2 text-xs text-ink cursor-pointer"
                >
                  <Download className="w-3 h-3" /> {t("Export")}
                </button>
              )}
            </div>

            {logSubTab === "live" ? (
              <div className="space-y-1.5 font-mono text-[11px]">
                {[...table.recentLog].reverse().map((entry) => (
                  <div
                    key={entry.id}
                    className={`px-2 py-1 rounded ${
                      entry.type === "pot"
                        ? "bg-warn/12 text-warn"
                        : entry.type === "deal"
                          ? "bg-good/15 text-good"
                          : entry.type === "show"
                            ? "bg-link/12 text-link"
                            : "text-ink-2"
                    }`}
                  >
                    {ts(entry.text)}
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                {handHistories.length === 0 ? (
                  <p className="text-xs text-ink-3 text-center py-6">
                    {t("Completed hands will appear here.")}
                  </p>
                ) : (
                  handHistories.map((h) => (
                    <HandRow key={h.handNumber} hand={h} bb={bb} showBB={showBB} onReplay={onReplayHand} />
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === "ledger" && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={onOpenSummary}
              className="w-full min-h-11 rounded-full bg-key hover:bg-key-2 text-on-key text-sm font-semibold cursor-pointer"
            >
              {t("Night summary")}
            </button>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-ink-2 border-b border-line">
                    <th className="py-1.5">{t("Player")}</th>
                    <th className="py-1.5 text-right">{t("In")}</th>
                    <th className="py-1.5 text-right">Stack</th>
                    <th className="py-1.5 text-right">{t("Net")}</th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerRows.map((row) => (
                    <tr key={row.userId} className="border-b border-line">
                      <td className="py-2 font-medium text-ink">
                        <div>{row.displayName}</div>
                        <div className="text-[10px] text-ink-3">
                          {row.handsPlayed}h • VPIP{" "}
                          {row.handsPlayed
                            ? Math.round((row.vpipHands / row.handsPlayed) * 100)
                            : 0}
                          % • PFR{" "}
                          {row.handsPlayed
                            ? Math.round((row.pfrHands / row.handsPlayed) * 100)
                            : 0}
                          %
                        </div>
                      </td>
                      <td className="py-2 text-right font-mono text-ink-2">
                        {formatChips(row.totalBuyIn, bb, showBB)}
                      </td>
                      <td className="py-2 text-right font-mono text-ink-2">
                        {formatChips(row.currentStack + row.totalBuyOut, bb, showBB)}
                      </td>
                      <td
                        className={`py-2 text-right font-mono font-bold ${
                          row.netChips > 0
                            ? "text-good"
                            : row.netChips < 0
                              ? "text-bad"
                              : "text-ink-2"
                        }`}
                      >
                        {formatNetChips(row.netChips, bb, showBB)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {transfers.length > 0 && (
              <div className="rounded-xl border border-line bg-well p-3 space-y-2">
                <h4 className="text-xs font-semibold text-ink-2">{t("Settle-Up Preview")}</h4>
                {transfers.map((t, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs">
                    <span className="text-ink-2">
                      <span className="text-bad font-medium">{t.fromDisplayName}</span> →{" "}
                      <span className="text-good font-medium">{t.toDisplayName}</span>
                    </span>
                    <span className="font-mono font-bold text-warn">
                      {formatChips(t.amount, bb, showBB)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "host" && isHost && (
          <div className="space-y-4">
            {/* Start / Pause / Deal Controls */}
            {!isClosed && (
              <div className="space-y-2">
                <div className="flex gap-2">
                  {table.endAfterHand ? null : !table.gameStarted ? (
                    <button
                      type="button"
                      disabled={
                        table.seats.filter((s) => s !== null && !s.sittingOut && s.stack > 0).length < 2
                      }
                      onClick={onStartHand}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full bg-key hover:bg-key-2 disabled:opacity-40 disabled:cursor-not-allowed text-on-key text-xs font-bold cursor-pointer transition"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {t("Start Game")}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onPauseToggle(!pauseOn)}
                        className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full text-xs font-semibold cursor-pointer transition ${
                          pauseOn
                            ? "bg-key hover:bg-key-2 text-on-key"
                            : "bg-chip hover:bg-chip-2 text-chip-ink"
                        }`}
                      >
                        {pauseOn ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                        {table.paused
                          ? t("Resume Game")
                          : pauseOn
                            ? t("Cancel pause")
                            : t("Pause Game")}
                      </button>
                      {table.street === "idle" && (
                        <button
                          type="button"
                          onClick={onStartHand}
                          className="px-3 py-2 rounded-full bg-key hover:bg-key-2 text-on-key text-xs font-semibold cursor-pointer"
                        >
                          {t("Deal Now")}
                        </button>
                      )}
                    </>
                  )}
                  {table.endAfterHand ? (
                    <button
                      type="button"
                      onClick={() => onEndTable(false)}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full bg-key hover:bg-key-2 text-on-key text-xs font-bold cursor-pointer transition"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {t("Keep playing")}
                    </button>
                  ) : (
                    <ConfirmButton
                      onConfirm={() => onEndTable(true)}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full border border-bad/35 bg-well hover:bg-bad/15 text-bad text-xs font-semibold cursor-pointer transition"
                    >
                      <CircleStop className="w-3.5 h-3.5" />
                      {t("End table")}
                    </ConfirmButton>
                  )}
                </div>
                <p className="text-[11px] text-ink-3">
                  {table.endAfterHand
                    ? t("Table ends after this hand")
                    : table.pauseAfterHand
                      ? t("Pausing after this hand")
                      : t("Ends after the current hand and moves the table to History.")}
                </p>
              </div>
            )}

            {/* Pending Seat / Rebuy Requests */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-2">
                  {t("Pending Requests ({n})", { n: table.pendingRequests.length })}
                </h4>
                {table.pendingRequests.length > 1 && (
                  <button
                    type="button"
                    onClick={onApproveAllRequests}
                    className="px-2.5 py-1 rounded-full bg-key hover:bg-key-2 text-on-key text-[11px] font-semibold cursor-pointer"
                  >
                    {t("Approve All")}
                  </button>
                )}
              </div>
              {table.pendingRequests.length === 0 ? (
                <p className="text-xs text-ink-3">{t("No pending seat or rebuy requests.")}</p>
              ) : (
                table.pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl border border-warn/35 bg-warn/12 p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="text-xs min-w-0">
                      <p className="font-semibold text-ink truncate">{req.displayName}</p>
                      <p className="text-ink-2">
                        {req.type === "seat"
                          ? t("Seat {seat} • {amount} chips", {
                              seat: req.seatIndex + 1,
                              amount: req.amount,
                            })
                          : t("Rebuy +{amount} chips", { amount: req.amount })}
                      </p>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onApproveRequest(req.id)}
                        className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full bg-key hover:bg-key-2 active:scale-95 text-on-key cursor-pointer"
                        title={t("Approve")}
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRejectRequest(req.id)}
                        className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-full bg-danger hover:bg-danger-2 active:scale-95 text-white cursor-pointer"
                        title={t("Reject")}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Seated Players Management */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-2">
                {t("Players & Stacks")}
              </h4>
              {table.seats
                .filter((s): s is NonNullable<typeof s> => s !== null)
                .map((seat) => (
                  <div
                    key={`${seat.seatIndex}-${seat.userId}`}
                    className="rounded-xl border border-line p-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-ink">
                        S{seat.seatIndex + 1}: {seat.displayName}
                      </span>
                      <span className="text-xs font-mono text-good">
                        {seat.stack.toLocaleString()}
                      </span>
                    </div>

                    {editingSeat === seat.seatIndex ? (
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          inputMode="numeric"
                          aria-label={t("Edit Stack")}
                          value={editStackVal}
                          onChange={(e) => setEditStackVal(e.target.value)}
                          className={`${CONTROL} h-10! sm:h-9! flex-1`}
                        />
                        <Button
                          size="sm"
                          onClick={() => {
                            onEditStack(seat.seatIndex, Number(editStackVal));
                            setEditingSeat(null);
                          }}
                        >
                          {t("Save")}
                        </Button>
                        <Button size="sm" variant="quiet" onClick={() => setEditingSeat(null)}>
                          {t("Cancel")}
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSeat(seat.seatIndex);
                            setEditStackVal(String(seat.stack));
                          }}
                          className={`${buttonClass("quiet", "sm")} px-2.5!`}
                        >
                          {t("Edit Stack")}
                        </button>
                        {seat.userId !== currentUserId && (
                          <>
                            <ConfirmButton
                              onConfirm={() => onStandUpSeat(seat.seatIndex)}
                              className={`${buttonClass("quiet", "sm")} px-2.5!`}
                            >
                              <ArrowUpFromLine className="w-3 h-3" /> {t("Stand")}
                            </ConfirmButton>
                            <ConfirmButton
                              onConfirm={() => onTransferHost(seat.userId)}
                              className={`${buttonClass("quiet", "sm")} px-2.5!`}
                            >
                              <Crown className="w-3 h-3" /> {t("Make host")}
                            </ConfirmButton>
                            <ConfirmButton
                              onConfirm={() => onKickSeat(seat.seatIndex)}
                              className={`${buttonClass("danger", "sm")} px-2.5!`}
                            >
                              <UserX className="w-3 h-3" /> {t("Kick")}
                            </ConfirmButton>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ))}
            </div>

            {/* Edit Stakes & Rules (SB / BB / Ante) */}
            <form
              onSubmit={handleSettingsSubmit}
              className="pt-4 border-t border-line space-y-4"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-2">
                  {t("Stakes & Rules")}
                </h4>
                {table.pendingConfig && (
                  <span className="text-[10px] text-warn">{t("Queued for next hand")}</span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <TextField label="SB" type="number" min={1} value={sbInput} onChange={setSbInput} />
                <TextField label="BB" type="number" min={1} value={bbInput} onChange={setBbInput} />
                <TextField label="Ante" type="number" min={0} value={anteInput} onChange={setAnteInput} />
              </div>

              <Segmented
                label={t("Who posts the ante")}
                value={Number(anteInput) > 0 ? (anteType === "none" ? "classic" : anteType) : "none"}
                options={ANTE_TYPES.map((o) => ({ value: o.value, label: t(o.label) }))}
                onChange={(type) => {
              setAnteType(type);
              setAnteInput(anteForType(type, anteInput, bbInput));
            }}
              />
              <Segmented
                label={t("Game Speed (from next hand)")}
                value={gameSpeed}
                options={GAME_SPEEDS.map((s) => ({ value: s, label: t(SPEED_LABELS[s]) }))}
                onChange={setGameSpeed}
              />

              <div className="grid grid-cols-3 gap-2">
                <TextField label={t("Turn (s)")} type="number" min={10} max={120} value={timerInput} onChange={setTimerInput} />
                <TextField label={t("Bank (s)")} type="number" min={0} max={300} value={bankInput} onChange={setBankInput} />
                <TextField label={t("Next Hand (s)")} type="number" min={3} max={15} value={nextDelayInput} onChange={setNextDelayInput} />
              </div>

              <Switch label={t("Allow Rabbit Hunting")} checked={rabbitEnabled} onChange={setRabbitEnabled} />

              <Button type="submit" size="lg" className="w-full">
                {t("Update Table Settings")}
              </Button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
