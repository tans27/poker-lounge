import { useEffect, useState, type FormEvent } from "react";
import {
  MessageSquare,
  ScrollText,
  Receipt,
  Shield,
  Send,
  Download,
  Check,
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
import { formatChips, formatNetChips } from "../lib/format.ts";
import { canReplay } from "../lib/handReplay.ts";
import { useLang } from "../contexts/LanguageContext.tsx";

export type DrawerTab = "chat" | "log" | "ledger" | "host";

interface TableDrawerProps {
  table: PublicTableState;
  currentUserId: string;
  showBB: boolean;
  chatMessages: ChatMessage[];
  handHistories: HandHistoryRecord[];
  activeTab: DrawerTab;
  onChangeTab: (tab: DrawerTab) => void;
  onSendChat: (text: string) => void;
  onSendReaction: (emoji: string) => void;
  onApproveRequest: (requestId: string) => void;
  onApproveAllRequests: () => void;
  onRejectRequest: (requestId: string) => void;
  onPauseToggle: (paused: boolean) => void;
  onStartHand: () => void;
  onEditStack: (seatIndex: number, stack: number) => void;
  onStandUpSeat: (seatIndex: number) => void;
  onKickSeat: (seatIndex: number) => void;
  onTransferHost: (userId: string) => void;
  onUpdateSettings: (settings: EditableTableSettings) => void;
  onReplayHand: (hand: HandHistoryRecord) => void;
}

const SPEED_LABELS = { relaxed: "Relaxed", normal: "Normal", fast: "Fast" } as const;

const EMOJI_CHOICES = ["🔥", "😂", "👏", "💀", "🤑", "🤔", "😭", "♠️"];

export function TableDrawer({
  table,
  currentUserId,
  showBB,
  chatMessages,
  handHistories,
  activeTab,
  onChangeTab,
  onSendChat,
  onSendReaction,
  onApproveRequest,
  onApproveAllRequests,
  onRejectRequest,
  onPauseToggle,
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
  const bb = table.config.bigBlind;
  const [chatText, setChatText] = useState("");
  const [logSubTab, setLogSubTab] = useState<"live" | "hands">("live");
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

  const transfers = computeMinimalTransfers(
    table.ledger.map((e) => ({
      userId: e.userId,
      displayName: e.displayName,
      net: e.netChips,
    }))
  );

  const tabs: Array<{ id: DrawerTab; label: string; icon: typeof MessageSquare; badge?: number }> = [
    { id: "chat", label: t("Chat"), icon: MessageSquare },
    { id: "log", label: t("Log"), icon: ScrollText },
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
    <div className="flex flex-col h-full bg-[#121821] border-l border-slate-800">
      {/* Tab Bar */}
      <div className="flex border-b border-slate-800 p-1.5 gap-1">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeTab(t.id)}
              className={`relative flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                active
                  ? "bg-slate-800 text-white"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/40"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
              {t.badge ? (
                <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold">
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
            <div className="flex gap-1.5 pb-2.5 mb-2.5 border-b border-slate-800">
              {EMOJI_CHOICES.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onSendReaction(emoji)}
                  className="flex-1 min-w-0 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-sm transition cursor-pointer"
                  title={t("Send seat reaction")}
                >
                  {emoji}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto pr-1">
              {chatMessages.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  {t("No messages yet. Say hello to the table!")}
                </p>
              ) : (
                chatMessages.map((m) => (
                  <div key={m.id} className="text-xs">
                    <span className="font-semibold text-emerald-400">{m.displayName}: </span>
                    <span className="text-slate-200 break-words">{m.text}</span>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={handleChatSubmit}
              className="mt-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-slate-800 flex gap-2"
            >
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder={t("Type a message...")}
                maxLength={300}
                className="flex-1 rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2 text-base sm:text-xs text-white focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                aria-label={t("Send message")}
                className="min-w-[42px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer flex items-center justify-center"
              >
                <Send className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
            </form>
          </div>
        )}

        {activeTab === "log" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex rounded-lg bg-[#0b0f14] p-0.5 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setLogSubTab("live")}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                    logSubTab === "live" ? "bg-slate-800 text-white" : "text-slate-400"
                  }`}
                >
                  {t("Live Log")}
                </button>
                <button
                  type="button"
                  onClick={() => setLogSubTab("hands")}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                    logSubTab === "hands" ? "bg-slate-800 text-white" : "text-slate-400"
                  }`}
                >
                  {t("Hands ({n})", { n: handHistories.length })}
                </button>
              </div>
              {handHistories.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportHands}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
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
                        ? "bg-amber-500/10 text-amber-200"
                        : entry.type === "deal"
                          ? "bg-emerald-500/10 text-emerald-300"
                          : entry.type === "show"
                            ? "bg-sky-500/10 text-sky-300"
                            : "text-slate-300"
                    }`}
                  >
                    {ts(entry.text)}
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                {handHistories.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-6">
                    {t("Completed hands will appear here.")}
                  </p>
                ) : (
                  handHistories.map((h) => (
                    <details
                      key={h.handNumber}
                      className="rounded-xl border border-slate-800 bg-[#0b0f14] p-2.5 text-xs"
                    >
                      <summary className="cursor-pointer font-semibold text-slate-200 flex items-center justify-between">
                        <span>
                          Hand #{h.handNumber} • Pot {formatChips(h.potTotal, bb, showBB)}
                        </span>
                        <span className="text-[11px] font-mono text-emerald-400">
                          {h.board.map(formatCard).join(" ")}
                        </span>
                      </summary>
                      <div className="mt-2 pt-2 border-t border-slate-800 space-y-1 text-[11px] text-slate-300">
                        {canReplay(h) && (
                          <button
                            type="button"
                            onClick={() => onReplayHand(h)}
                            className="w-full min-h-[40px] mb-1 flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" /> {t("Replay hand")}
                          </button>
                        )}
                        {h.actions.map((a, idx) => (
                          <div key={idx} className="font-mono">
                            [{a.street}] {a.displayName}: {a.action}
                            {a.amount > 0 ? ` ${formatChips(a.amount, bb, showBB)}` : ""}
                          </div>
                        ))}
                        <div className="pt-1 text-amber-300 font-medium">{ts(h.summary)}</div>
                      </div>
                    </details>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === "ledger" && (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-400 border-b border-slate-800">
                    <th className="py-1.5">{t("Player")}</th>
                    <th className="py-1.5 text-right">{t("In")}</th>
                    <th className="py-1.5 text-right">Stack</th>
                    <th className="py-1.5 text-right">{t("Net")}</th>
                  </tr>
                </thead>
                <tbody>
                  {table.ledger.map((row) => (
                    <tr key={row.userId} className="border-b border-slate-800/60">
                      <td className="py-2 font-medium text-slate-200">
                        <div>{row.displayName}</div>
                        <div className="text-[10px] text-slate-500">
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
                      <td className="py-2 text-right font-mono text-slate-300">
                        {formatChips(row.totalBuyIn, bb, showBB)}
                      </td>
                      <td className="py-2 text-right font-mono text-slate-300">
                        {formatChips(row.currentStack + row.totalBuyOut, bb, showBB)}
                      </td>
                      <td
                        className={`py-2 text-right font-mono font-bold ${
                          row.netChips > 0
                            ? "text-emerald-400"
                            : row.netChips < 0
                              ? "text-rose-400"
                              : "text-slate-400"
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
              <div className="rounded-xl border border-slate-800 bg-[#0b0f14] p-3 space-y-2">
                <h4 className="text-xs font-semibold text-slate-300">{t("Settle-Up Preview")}</h4>
                {transfers.map((t, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">
                      <span className="text-rose-300 font-medium">{t.fromDisplayName}</span> →{" "}
                      <span className="text-emerald-300 font-medium">{t.toDisplayName}</span>
                    </span>
                    <span className="font-mono font-bold text-amber-300">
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
            <div className="flex gap-2">
              {!table.gameStarted ? (
                <button
                  type="button"
                  disabled={
                    table.seats.filter((s) => s !== null && !s.sittingOut && s.stack > 0).length < 2
                  }
                  onClick={onStartHand}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer transition"
                >
                  <Play className="w-3.5 h-3.5" />
                  {t("Start Game")}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onPauseToggle(!table.paused)}
                    className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold cursor-pointer transition ${
                      table.paused
                        ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                        : "bg-amber-600/80 hover:bg-amber-500 text-white"
                    }`}
                  >
                    {table.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    {table.paused ? t("Resume Game") : t("Pause Game")}
                  </button>
                  {table.street === "idle" && (
                    <button
                      type="button"
                      onClick={onStartHand}
                      className="px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      {t("Deal Now")}
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Pending Seat / Rebuy Requests */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {t("Pending Requests ({n})", { n: table.pendingRequests.length })}
                </h4>
                {table.pendingRequests.length > 1 && (
                  <button
                    type="button"
                    onClick={onApproveAllRequests}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    {t("Approve All")}
                  </button>
                )}
              </div>
              {table.pendingRequests.length === 0 ? (
                <p className="text-xs text-slate-500">{t("No pending seat or rebuy requests.")}</p>
              ) : (
                table.pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="text-xs min-w-0">
                      <p className="font-semibold text-white truncate">{req.displayName}</p>
                      <p className="text-slate-400">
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
                        className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white cursor-pointer"
                        title={t("Approve")}
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRejectRequest(req.id)}
                        className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl bg-rose-600 hover:bg-rose-500 active:scale-95 text-white cursor-pointer"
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
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {t("Players & Stacks")}
              </h4>
              {table.seats
                .filter((s): s is NonNullable<typeof s> => s !== null)
                .map((seat) => (
                  <div
                    key={seat.seatIndex}
                    className="rounded-xl border border-slate-800 bg-[#0b0f14] p-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-white">
                        S{seat.seatIndex + 1}: {seat.displayName}
                      </span>
                      <span className="text-xs font-mono text-emerald-400">
                        {seat.stack.toLocaleString()}
                      </span>
                    </div>

                    {editingSeat === seat.seatIndex ? (
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          inputMode="numeric"
                          value={editStackVal}
                          onChange={(e) => setEditStackVal(e.target.value)}
                          className="flex-1 rounded-lg bg-slate-900 border border-slate-700 px-2 py-1 text-base sm:text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            onEditStack(seat.seatIndex, Number(editStackVal));
                            setEditingSeat(null);
                          }}
                          className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-600 text-xs text-white cursor-pointer"
                        >
                          {t("Save")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingSeat(null)}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-800 text-xs text-slate-300 cursor-pointer"
                        >
                          {t("Cancel")}
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSeat(seat.seatIndex);
                            setEditStackVal(String(seat.stack));
                          }}
                          className="min-h-[34px] px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                        >
                          {t("Edit Stack")}
                        </button>
                        {seat.userId !== currentUserId && (
                          <>
                            <button
                              type="button"
                              onClick={() => onStandUpSeat(seat.seatIndex)}
                              className="min-h-[34px] flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-pointer"
                            >
                              <ArrowUpFromLine className="w-3 h-3" /> {t("Stand")}
                            </button>
                            <button
                              type="button"
                              onClick={() => onTransferHost(seat.userId)}
                              className="min-h-[34px] flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-amber-300 cursor-pointer"
                            >
                              <Crown className="w-3 h-3" /> {t("Make host")}
                            </button>
                            <button
                              type="button"
                              onClick={() => onKickSeat(seat.seatIndex)}
                              className="min-h-[34px] flex items-center gap-1 px-2.5 py-1 rounded bg-rose-950/60 hover:bg-rose-900 text-[11px] text-rose-300 cursor-pointer"
                            >
                              <UserX className="w-3 h-3" /> {t("Kick")}
                            </button>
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
              className="rounded-xl border border-slate-800 bg-[#0b0f14] p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {t("Stakes & Rules")}
                </h4>
                {table.pendingConfig && (
                  <span className="text-[10px] text-amber-300">{t("Queued for next hand")}</span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">SB</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={sbInput}
                    onChange={(e) => setSbInput(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-base sm:text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">BB</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={bbInput}
                    onChange={(e) => setBbInput(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-base sm:text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Ante</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={anteInput}
                    onChange={(e) => setAnteInput(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-base sm:text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] text-slate-400 mb-1">{t("Ante Type")}</label>
                <select
                  value={Number(anteInput) > 0 && anteType === "none" ? "classic" : anteType}
                  onChange={(e) => setAnteType(e.target.value as AnteType)}
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-2 text-base sm:text-xs text-white"
                >
                  <option value="none">{t("No Ante")}</option>
                  <option value="classic">{t("Classic Ante (each player)")}</option>
                  <option value="bb_ante">{t("Big Blind Ante")}</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="table-game-speed"
                  className="block text-[10px] text-slate-400 mb-1"
                >
                  {t("Game Speed (whole table, from next hand)")}
                </label>
                <select
                  id="table-game-speed"
                  value={gameSpeed}
                  onChange={(e) => setGameSpeed(normalizeGameSpeed(e.target.value))}
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-2 text-base sm:text-xs text-white"
                >
                  {GAME_SPEEDS.map((s) => (
                    <option key={s} value={s}>
                      {t(SPEED_LABELS[s])}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">{t("Turn (s)")}</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={10}
                    max={120}
                    value={timerInput}
                    onChange={(e) => setTimerInput(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-base sm:text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">{t("Bank (s)")}</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={300}
                    value={bankInput}
                    onChange={(e) => setBankInput(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-base sm:text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">{t("Next Hand (s)")}</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={3}
                    max={15}
                    value={nextDelayInput}
                    onChange={(e) => setNextDelayInput(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-base sm:text-xs text-white"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer py-1">
                <input
                  type="checkbox"
                  checked={rabbitEnabled}
                  onChange={(e) => setRabbitEnabled(e.target.checked)}
                  className="accent-emerald-500 w-4 h-4"
                />
                {t("Allow Rabbit Hunting")}
              </label>

              <button
                type="submit"
                className="w-full min-h-[42px] py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
              >
                {t("Update Table Settings")}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
