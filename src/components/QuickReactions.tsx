import { SmilePlus } from "lucide-react";
import { useLang } from "../contexts/LanguageContext.tsx";
import { usePopover } from "../lib/usePopover.ts";

export const REACTIONS = ["🔥", "😂", "👏", "💀", "🤑", "🤔", "😭", "♠️"];

/** The reactions to pick from. */
export function ReactionGrid({ onPick }: { onPick: (emoji: string) => void }) {
  const { t } = useLang();
  return (
    <div className="grid grid-cols-4 gap-1.5">
      {REACTIONS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          aria-label={t("Send {emoji}", { emoji })}
          onClick={() => onPick(emoji)}
          className="h-11 rounded-full bg-well text-2xl leading-none cursor-pointer active:scale-90 transition"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

/** Phone / tablet: send a reaction without opening the chat. */
export function QuickReactions({ onSend }: { onSend: (emoji: string) => void }) {
  const { t } = useLang();
  const { open, setOpen, rootRef } = usePopover<HTMLDivElement>();

  return (
    <div ref={rootRef} className="relative">
      {open && (
        <div className="absolute -left-[100px] bottom-full mb-2 z-50 w-[216px] rounded-2xl paper p-2">
          <ReactionGrid
            onPick={(emoji) => {
              setOpen(false);
              onSend(emoji);
            }}
          />
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t("Reactions")}
        className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-well hover:bg-well-2 text-ink flex items-center justify-center cursor-pointer active:scale-95 transition"
      >
        <SmilePlus className="w-5 h-5" />
      </button>
    </div>
  );
}
