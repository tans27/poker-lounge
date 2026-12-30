import { useEffect, useRef, useState } from "react";
import { UserPlus } from "lucide-react";
import type { PendingRequest, TableConfig } from "../../shared/types.ts";
import { useLang } from "../contexts/LanguageContext.tsx";
import { usePopover } from "../lib/usePopover.ts";
import { Portrait } from "./Cover.tsx";
import { Button } from "./ui/Button.tsx";
import { TextField } from "./ui/Field.tsx";

type Config = Pick<TableConfig, "minBuyIn" | "maxBuyIn">;

interface RequestsButtonProps {
  requests: PendingRequest[];
  config: Config;
  /** The host is choosing an action: do not open by itself now. */
  quiet: boolean;
  onApprove: (requestId: string, amount: number) => void;
  onApproveAll: () => void;
  onReject: (requestId: string) => void;
}

function RequestCard({
  request,
  config,
  onApprove,
  onReject,
}: {
  request: PendingRequest;
  config: Config;
  onApprove: (amount: number) => void;
  onReject: () => void;
}) {
  const { t } = useLang();
  const [amount, setAmount] = useState(String(request.amount));
  const chips = Math.floor(Number(amount));
  const valid = chips >= config.minBuyIn && chips <= config.maxBuyIn;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onApprove(chips);
      }}
      className="p-2 space-y-2"
    >
      <div className="flex items-center gap-2.5">
        <Portrait name={request.displayName} avatar={request.avatarUrl} className="w-9 h-9 text-lg" />
        <div className="min-w-0">
          <p className="text-base leading-5 font-semibold text-ink truncate">{request.displayName}</p>
          <p className="text-xs text-ink-2 truncate">
            {request.type === "seat"
              ? t("wants seat {n}", { n: request.seatIndex + 1 })
              : t("wants to rebuy")}
          </p>
        </div>
      </div>
      <TextField
        label={t("Chips ({min} to {max})", { min: config.minBuyIn, max: config.maxBuyIn })}
        type="number"
        inputMode="numeric"
        value={amount}
        onChange={setAmount}
      />
      <div className="flex gap-2">
        <Button variant="danger" className="flex-1" onClick={onReject}>
          {t("Reject")}
        </Button>
        <Button type="submit" className="flex-1" disabled={!valid}>
          {t("Accept")}
        </Button>
      </div>
    </form>
  );
}

/**
 * Seat and rebuy requests for the host. A new one opens by itself, except on the host's
 * own turn. It floats over the table, so a request never moves the game.
 */
export function RequestsButton({
  requests,
  config,
  quiet,
  onApprove,
  onApproveAll,
  onReject,
}: RequestsButtonProps) {
  const { t } = useLang();
  const { open, setOpen, rootRef } = usePopover<HTMLDivElement>();
  const seen = useRef(new Set<string>());

  useEffect(() => {
    if (requests.length === 0) setOpen(false);
    if (quiet) return;
    if (requests.some((r) => !seen.current.has(r.id))) setOpen(true);
    seen.current = new Set(requests.map((r) => r.id));
  }, [requests, quiet, setOpen]);

  if (requests.length === 0) return null;

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="table-requests"
        aria-label={t("Pending Requests ({n})", { n: requests.length })}
        className="h-10 px-3 flex items-center gap-1.5 rounded-lg lg:rounded-full bg-chip hover:bg-chip-2 text-chip-ink text-sm font-bold whitespace-nowrap cursor-pointer"
      >
        <UserPlus className="w-4 h-4" />
        {requests.length}
      </button>

      {open && (
        <div
          id="table-requests"
          className="fixed lg:absolute left-2 right-2 sm:left-auto sm:w-[340px] lg:right-0 top-[calc(56px+env(safe-area-inset-top))] lg:top-full lg:mt-2 z-50 max-h-[65dvh] overflow-y-auto rounded-2xl paper p-2 divide-y divide-line"
        >
          {requests.map((req) => (
            <RequestCard
              key={req.id}
              request={req}
              config={config}
              onApprove={(amount) => onApprove(req.id, amount)}
              onReject={() => onReject(req.id)}
            />
          ))}
          {requests.length > 1 && (
            <div className="p-2">
              <Button variant="quiet" className="w-full" onClick={onApproveAll}>
                {t("Approve All")}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
