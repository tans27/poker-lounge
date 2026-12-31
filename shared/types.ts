export type Suit = "s" | "h" | "d" | "c";
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface Card {
  rank: Rank;
  suit: Suit;
}

export type AnteType = "none" | "classic" | "bb_ante";

/** Pace of the whole table, chosen by the host. */
export type GameSpeed = "relaxed" | "normal" | "fast";

export interface TableConfig {
  name: string;
  smallBlind: number;
  bigBlind: number;
  ante: number;
  anteType: AnteType;
  minBuyIn: number;
  maxBuyIn: number;
  maxSeats: number; // 2..10
  turnTimerSeconds: number;
  timeBankSeconds: number;
  nextHandDelaySeconds?: number;
  /** Missing on tables created before this setting existed (treated as "normal"). */
  gameSpeed?: GameSpeed;
  rabbitHuntEnabled: boolean;
  hasPassword: boolean;
  clubId?: string | null;
}

export interface EditableTableSettings {
  smallBlind: number;
  bigBlind: number;
  ante: number;
  anteType: AnteType;
  turnTimerSeconds: number;
  timeBankSeconds: number;
  nextHandDelaySeconds?: number;
  gameSpeed?: GameSpeed;
  rabbitHuntEnabled: boolean;
}

export type HandStreet = "idle" | "preflop" | "flop" | "turn" | "river" | "showdown";
export type ActionType = "fold" | "check" | "call" | "bet" | "raise" | "all_in";
export type ShowOption = "muck" | "show_left" | "show_right" | "show_both";

export interface SeatState {
  seatIndex: number;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  /** The character beside this player (shared/companion.ts). */
  companion?: string | null;
  stack: number;
  pendingRebuyChips?: number;
  betThisStreet: number;
  totalCommittedThisHand: number;
  holeCards: Card[] | null;
  revealedCards: (Card | null)[] | null;
  /** Server-only copy of hole cards after folding (only used to let the owner show them after the hand). */
  foldedCards?: Card[] | null;
  status: "active" | "folded" | "all_in" | "sitting_out" | "waiting_next_hand";
  sittingOut: boolean;
  timeBankRemaining: number;
  hasActedThisStreet: boolean;
  isConnected: boolean;
  showOption: ShowOption;
  lastActionLabel?: string;
}

export interface PublicSeatState {
  seatIndex: number;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  /** The character beside this player (shared/companion.ts). */
  companion?: string | null;
  stack: number;
  pendingRebuyChips?: number;
  betThisStreet: number;
  totalCommittedThisHand: number;
  holeCardsCount: number;
  /** Visible only if viewer owns this seat or cards were revealed at showdown / via Show control */
  visibleCards: (Card | null)[] | null;
  status: SeatState["status"];
  sittingOut: boolean;
  timeBankRemaining: number;
  isConnected: boolean;
  showOption: ShowOption;
  lastActionLabel?: string;
}

export interface PendingRequest {
  id: string;
  type: "seat" | "rebuy";
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  /** The character beside this player (shared/companion.ts). */
  companion?: string | null;
  seatIndex: number;
  amount: number;
  createdAt: number;
}

export interface PotSlice {
  amount: number;
  eligibleSeats: number[];
}

export interface HandWinnerInfo {
  seatIndex: number;
  userId: string;
  displayName: string;
  amount: number;
  handName?: string;
  cards?: Card[];
}

export interface HandLogEntry {
  id: string;
  handNumber: number;
  timestamp: number;
  text: string;
  type: "system" | "deal" | "action" | "pot" | "show";
}

export interface HandHistoryAction {
  street: HandStreet;
  seatIndex: number;
  userId: string;
  displayName: string;
  action: ActionType | "post_sb" | "post_bb" | "post_ante";
  amount: number;
  /** Chips that left the stack with this action (missing on older hands). */
  added?: number;
}

export interface HandHistoryPlayer {
  seatIndex: number;
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  startStack: number;
  /** Only cards everyone saw at showdown. */
  cards?: Card[];
}

export interface HandHistoryRecord {
  handNumber: number;
  smallBlind: number;
  bigBlind: number;
  ante: number;
  anteType: AnteType;
  potTotal: number;
  board: Card[];
  winners: HandWinnerInfo[];
  summary: string;
  actions: HandHistoryAction[];
  playedAt: string;
  /** The fields below are missing on hands played before replay existed. */
  players?: HandHistoryPlayer[];
  dealerSeat?: number;
  maxSeats?: number;
}

export interface SessionLedgerEntry {
  userId: string;
  displayName: string;
  totalBuyIn: number;
  totalBuyOut: number;
  currentStack: number;
  netChips: number;
  handsPlayed: number;
  vpipHands: number;
  pfrHands: number;
}

export interface SettlementTransfer {
  fromUserId: string;
  fromDisplayName: string;
  toUserId: string;
  toDisplayName: string;
  amount: number;
}

export interface ChatMessage {
  id: string;
  userId: string;
  displayName: string;
  text: string;
  timestamp: number;
}

export interface EmojiReaction {
  id: string;
  /** Who sent it. */
  seatIndex: number;
  /** The player it is thrown at; missing when it is for the whole table. */
  targetSeatIndex?: number;
  userId: string;
  emoji: string;
  timestamp: number;
}

export interface LegalActions {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  callAmount: number;
  canBet: boolean;
  canRaise: boolean;
  minBetOrRaiseTo: number;
  maxBetOrRaiseTo: number;
  potSize: number;
}

export type TableLifecycleStatus = "active" | "idle" | "inactive";

export interface PublicTableState {
  tableId: string;
  config: TableConfig;
  pendingConfig: EditableTableSettings | null;
  hostId: string;
  gameStarted: boolean;
  paused: boolean;
  /** The host asked for a pause: it starts once the current hand is over. */
  pauseAfterHand?: boolean;
  /** The host is ending the table: it closes once the current hand is over. */
  endAfterHand?: boolean;
  /** The host ended the table for good (it did not just expire). */
  endedByHost?: boolean;
  handNumber: number;
  street: HandStreet;
  dealerSeat: number | null;
  sbSeat: number | null;
  bbSeat: number | null;
  actingSeat: number | null;
  turnDeadline: number | null;
  usingTimeBank: boolean;
  showWindowDeadline: number | null;
  board: Card[];
  rabbitHuntCards: Card[];
  /** Burned cards, exposed only once the hand has ended (showdown). */
  burnCards: Card[];
  /** Extra ms the server waits before next hand so clients can play the showdown reveal. */
  showdownRevealMs: number;
  canRabbitHunt: boolean;
  pots: PotSlice[];
  currentBet: number;
  seats: (PublicSeatState | null)[];
  pendingRequests: PendingRequest[];
  ledger: SessionLedgerEntry[];
  recentLog: HandLogEntry[];
  winners: HandWinnerInfo[];
  legalActions: LegalActions | null;
  spectatorCount: number;
  /** Server clock when this snapshot was sent; lets clients correct for clock skew. */
  serverNow?: number;
  tableStatus?: TableLifecycleStatus;
}

export interface ClubProfile {
  id: string;
  name: string;
  inviteCode: string;
  ownerId: string;
  role: "owner" | "admin" | "member";
  defaultSb: number;
  defaultBb: number;
  defaultAnte: number;
  defaultAnteType: AnteType;
  defaultMinBuyIn: number;
  defaultMaxBuyIn: number;
  defaultMaxSeats: number;
  defaultTurnTimer: number;
  defaultTimeBank: number;
  memberCount?: number;
}

export interface MonthlyClubLedgerRow {
  clubId: string;
  sessionMonth: string;
  userId: string;
  displayName: string;
  tablesJoined: number;
  totalBuyIn: number;
  totalBuyOut: number;
  netChips: number;
  handsPlayed: number;
  vpipHands: number;
  pfrHands: number;
}

export interface ClubSettlementRecord {
  id: string;
  clubId: string;
  fromUserId: string;
  fromDisplayName?: string;
  toUserId: string;
  toDisplayName?: string;
  amountChips: number;
  note: string | null;
  settledAt: string;
  recordedBy: string;
}

export interface ActiveTableSummary {
  id: string;
  name: string;
  clubId: string | null;
  hostId: string;
  hostName: string;
  smallBlind: number;
  bigBlind: number;
  ante: number;
  anteType: AnteType;
  maxSeats: number;
  seatedCount: number;
  connectedCount?: number;
  hasPassword: boolean;
  status: TableLifecycleStatus;
  createdAt: string;
  lastActivityAt?: string;
  emptySince?: string | null;
}

export interface UserTableHistoryItem {
  tableId: string;
  tableName: string;
  clubId: string | null;
  hostName: string;
  smallBlind: number;
  bigBlind: number;
  ante: number;
  anteType: AnteType;
  status: TableLifecycleStatus;
  createdAt: string;
  lastActivityAt: string;
  totalBuyIn: number;
  totalBuyOut: number;
  finalStack: number;
  netChips: number;
  handsPlayed: number;
  vpipHands: number;
  pfrHands: number;
}

export const PROVISIONED_REPORT_USERNAMES: readonly string[] = [
  "ltanh2",
  "ndnghia",
  "nndai",
  "dtduc",
  "cvanh",
  "nvlinh1",
  "nmthang",
  "ltquan",
  "ntanh1",
  "dvhieu2",
  "thdang1",
  "hhtoan",
  "btanh2",
  "ldhiep",
] as const;

export interface MonthlyUserReportRow {
  userId: string;
  username: string;
  displayName: string;
  tablesJoined: number;
  handsPlayed: number;
  totalBuyIn: number;
  pnl: number;
}

export type ClientMessage =
  | { type: "request_seat"; seatIndex: number; amount: number; password?: string }
  | { type: "request_rebuy"; amount: number }
  /** The host may give a different number of chips than asked for. */
  | { type: "approve_request"; requestId: string; amount?: number }
  | { type: "approve_all_requests" }
  | { type: "reject_request"; requestId: string }
  | { type: "player_action"; action: ActionType; amount?: number }
  /** The wanted state, so sending it twice is harmless. Left out by old clients: flips. */
  | { type: "toggle_sit_out"; sittingOut?: boolean }
  | { type: "stand_up" }
  | { type: "set_show_option"; option: ShowOption }
  | { type: "show_cards"; cardIndexes: number[] }
  | { type: "rabbit_hunt" }
  /** During a hand the pause waits until that hand is over. */
  | { type: "host_pause"; paused: boolean }
  /** During a hand the table ends once that hand is over; `false` calls that off. */
  | { type: "host_end_table"; ended: boolean }
  | { type: "host_edit_stack"; seatIndex: number; stack: number }
  | { type: "host_kick_seat"; seatIndex: number }
  | { type: "host_stand_up_seat"; seatIndex: number }
  | { type: "host_transfer_host"; targetUserId: string }
  | { type: "host_update_settings"; settings: EditableTableSettings }
  | { type: "host_start_hand" }
  | { type: "chat"; text: string }
  | { type: "emoji_reaction"; emoji: string; targetSeatIndex?: number };

export type ServerMessage =
  | { type: "state"; state: PublicTableState }
  | { type: "chat_history"; messages: ChatMessage[] }
  | { type: "chat"; message: ChatMessage }
  | { type: "emoji_reaction"; reaction: EmojiReaction }
  | { type: "hand_history"; hand: HandHistoryRecord }
  | { type: "error"; message: string };
