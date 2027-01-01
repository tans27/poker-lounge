import type { CSSProperties } from "react";
import { Ban } from "lucide-react";
import {
  COMPANIONS,
  type CompanionBoost,
  type CompanionId,
  type CompanionMood,
} from "../../shared/companion.ts";
import { useLang } from "../contexts/LanguageContext.tsx";

/**
 * One transparent PNG per character, named after its id: 960 x 752, all moods in a grid
 * of 3 x 2 in the order below. Optional extra sheets for a big stack: <id>-x2.png and
 * <id>-x3.png. How to add a character: docs/companions.md.
 */
const SHEETS = import.meta.glob<string>("../assets/companions/*.png", {
  eager: true,
  query: "?url",
  import: "default",
});
const MOODS: CompanionMood[] = ["idle", "win", "lose", "fold", "nervous", "sleep"];

/** The character's own sheet for this boost, if somebody has drawn one. */
function boostSheet(id: CompanionId, boost: CompanionBoost): string | undefined {
  const sheet = (level: number) => SHEETS[`../assets/companions/${id}-x${level}.png`];
  return boost === 3 ? (sheet(3) ?? sheet(2)) : boost === 2 ? sheet(2) : undefined;
}

export function Companion({
  id,
  mood,
  boost = 1,
  className = "",
  style,
}: {
  id: CompanionId;
  mood: CompanionMood;
  boost?: CompanionBoost;
  className?: string;
  style?: CSSProperties;
}) {
  const ownSheet = boostSheet(id, boost);
  // Without a sheet of its own, a boosted character wears her winning face while waiting
  const face = boost > 1 && !ownSheet && mood === "idle" ? "win" : mood;
  const cell = MOODS.indexOf(face);
  return (
    <span aria-hidden style={style} className={`block pointer-events-none ${className}`}>
      <span className="relative block w-full h-full">
        {boost > 1 && (
          <span key={`boost-${boost}`} className={`absolute companion-boost companion-boost-x${boost}`} />
        )}
        {/* The key starts the movement again when the mood changes. The cells have an
            empty edge, for raised arms and sparkles: that part may stick out. */}
        <span
          key={mood}
          data-companion={id}
          data-mood={mood}
          data-face={face}
          style={{
            backgroundImage: `url("${ownSheet ?? SHEETS[`../assets/companions/${id}.png`]}")`,
            backgroundSize: "300% 200%",
            backgroundPosition: `${(cell % 3) * 50}% ${Math.floor(cell / 3) * 100}%`,
          }}
          className={`absolute -inset-[5%] bg-no-repeat companion-${mood}`}
        />
        {boost > 1 && (
          <span
            data-boost={boost}
            className="absolute -top-1 -right-1 rounded-full bg-chip text-chip-ink px-[3px] font-mono text-[9px] leading-3 font-extrabold"
          >
            x{boost}
          </span>
        )}
      </span>
    </span>
  );
}

/** Choosing a companion, or none, in the profile. */
export function CompanionPicker({
  value,
  onChange,
}: {
  value: CompanionId | null;
  onChange: (id: CompanionId | null) => void;
}) {
  const { t } = useLang();
  return (
    <div role="group" aria-label={t("Companion")}>
      <span className="block text-[13px] leading-4 text-ink-2 mb-1.5">{t("Companion")}</span>
      <div className="grid grid-cols-4 gap-1.5">
        {[null, ...COMPANIONS].map((c) => {
          const chosen = value === (c?.id ?? null);
          return (
            <button
              key={c?.id ?? "none"}
              type="button"
              onClick={() => onChange(c?.id ?? null)}
              aria-pressed={chosen}
              aria-label={c?.name ?? t("No companion")}
              className={`h-[100px] rounded-xl bg-well border-2 flex flex-col items-center justify-end gap-1.5 pb-1.5 text-xs font-semibold text-ink cursor-pointer ${
                chosen ? "border-ink" : "border-transparent"
              }`}
            >
              {c ? (
                <Companion id={c.id} mood={chosen ? "win" : "idle"} className="w-[52px] h-[61px]" />
              ) : (
                <Ban aria-hidden className="w-6 h-6 my-auto text-ink-3" />
              )}
              {c?.name ?? t("None")}
            </button>
          );
        })}
      </div>
    </div>
  );
}
