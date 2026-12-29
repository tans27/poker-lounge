import { useMemo, useState } from "react";
import { Check, Share2 } from "lucide-react";
import type { HandHistoryRecord, PublicTableState } from "../../shared/types.ts";
import { useLang } from "../contexts/LanguageContext.tsx";
import { formatChips, formatNetChips } from "../lib/format.ts";
import { buildNightSummary } from "../lib/nightSummary.ts";
import { Button } from "./ui/Button.tsx";
import { Dialog } from "./ui/Dialog.tsx";
import { Portrait } from "./Cover.tsx";

interface Props {
  table: PublicTableState;
  histories: HandHistoryRecord[];
  showBB: boolean;
  onClose: () => void;
}

export function NightSummaryDialog({ table, histories, showBB, onClose }: Props) {
  const { t, lang } = useLang();
  const [copied, setCopied] = useState(false);
  const summary = useMemo(() => buildNightSummary(table, histories), [table, histories]);
  const { rows, transfers, biggestPot, mostWins, boldest } = summary;
  const bb = table.config.bigBlind;
  const chips = (n: number) => formatChips(n, bb, showBB);
  const net = (n: number) => formatNetChips(n, bb, showBB);
  const date = new Date().toLocaleDateString(lang === "vi" ? "vi-VN" : "en-GB");

  const highlights = [
    biggestPot && {
      label: t("Biggest pot"),
      name: biggestPot.names,
      detail: chips(biggestPot.amount),
    },
    mostWins && {
      label: t("Most pots won"),
      name: mostWins.name,
      detail: t("{n} pots", { n: mostWins.count }),
    },
    boldest && {
      label: t("Plays the most hands"),
      name: boldest.name,
      detail: t("{n}% of hands", { n: boldest.percent }),
    },
  ].filter((h) => h !== null);

  const share = async () => {
    const text = [
      `${table.config.name} · ${date}`,
      ...rows.map((r, i) => `${i + 1}. ${r.displayName}: ${net(r.net)}`),
      ...(transfers.length > 0
        ? [
            "",
            t("Who pays whom"),
            ...transfers.map((x) => `${x.fromDisplayName} → ${x.toDisplayName}: ${chips(x.amount)}`),
          ]
        : []),
    ].join("\n");
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Closed the share sheet, or the browser does not allow copying
    }
  };

  return (
    <Dialog
      title={t("Night summary")}
      subtitle={`${table.config.name} · ${t("{n} hands", { n: summary.hands })}`}
      width="md"
      onClose={onClose}
      footer={
        rows.length > 0 && (
          <Button size="lg" onClick={share} className="w-full">
            {copied ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
            {copied ? t("Copied") : t("Share result")}
          </Button>
        )
      }
    >
          {summary.handRunning && (
            <p className="text-sm text-warn">
              {t("A hand is still being played. The result updates when it ends.")}
            </p>
          )}
          {rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-2">{t("Nobody has played yet.")}</p>
          ) : (
            <ol className="divide-y divide-line">
              {rows.map((r, i) => (
                <li key={r.userId} className="flex items-center gap-3 py-2.5">
                  <span className="w-4 text-sm text-ink-3 tabular-nums">{i + 1}</span>
                  <Portrait name={r.displayName} avatar={r.avatarUrl} />
                  <div className="flex-1 min-w-0">
                    <div className="font-display text-lg leading-tight text-ink truncate">
                      {r.displayName}
                    </div>
                    <div className="text-xs text-ink-2">
                      {`Buy-In ${chips(r.buyIn)}`}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-base font-bold tabular-nums ${
                      r.net > 0 ? "text-good" : r.net < 0 ? "text-bad" : "text-ink-2"
                    }`}
                  >
                    {net(r.net)}
                  </span>
                </li>
              ))}
            </ol>
          )}

          {transfers.length > 0 && (
            <section>
              <h3 className="text-xl leading-tight text-ink mb-1.5">{t("Who pays whom")}</h3>
              <ul className="space-y-1.5">
                {transfers.map((x) => (
                  <li
                    key={`${x.fromUserId}-${x.toUserId}`}
                    className="flex items-center justify-between gap-3 text-sm text-ink"
                  >
                    <span className="min-w-0 truncate">
                      {x.fromDisplayName} → {x.toDisplayName}
                    </span>
                    <span className="shrink-0 font-bold tabular-nums">{chips(x.amount)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {highlights.length > 0 && (
            <section>
              <h3 className="text-xl leading-tight text-ink mb-1.5">{t("Highlights")}</h3>
              <dl className="space-y-2">
                {highlights.map((h) => (
                  <div key={h.label} className="flex items-baseline justify-between gap-3">
                    <dt className="shrink-0 text-sm text-ink-2">{h.label}</dt>
                    <dd className="min-w-0 text-right">
                      <div className="text-sm font-semibold text-ink truncate">{h.name}</div>
                      <div className="text-xs text-ink-2">{h.detail}</div>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
    </Dialog>
  );
}
