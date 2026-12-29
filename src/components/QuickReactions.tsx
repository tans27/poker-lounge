import { useRef } from "react";
import { SmilePlus } from "lucide-react";
import { useLang } from "../contexts/LanguageContext.tsx";
import { usePopover } from "../lib/usePopover.ts";

export const REACTIONS = ["🔥", "😂", "👏", "💀", "🤑", "🤔", "😭", "♠️"];
const MIN_GAP_MS = 800;

/** Phone / tablet: send a reaction without opening the chat. */
export function QuickReactions({ onSend }: { onSend: (emoji: string) => void }) {
  const { t } = useLang();
  const { open, setOpen, rootRef } = usePopover<HTMLDivElement>();
  const lastSent = useRef(0);

  const send = (emoji: string) => {
    setOpen(false);
    if (Date.now() - lastSent.current < MIN_GAP_MS) return;
    lastSent.current = Date.now();
    onSend(emoji);
  };

  return (
    <div ref={rootRef} className="relative">
      {open && (
        <div className="absolute right-0 bottom-full mb-2 z-50 w-[216px] rounded-2xl paper p-2 grid grid-cols-4 gap-1.5">
          {REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={t("Send {emoji}", { emoji })}
              onClick={() => send(emoji)}
              className="h-11 rounded-full bg-well text-2xl leading-none cursor-pointer active:scale-90 transition"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t("Reactions")}
        className="w-[52px] h-[52px] rounded-full bg-well border border-line text-ink flex items-center justify-center cursor-pointer active:scale-95 transition"
      >
        <SmilePlus className="w-5 h-5" />
      </button>
    </div>
  );
}
