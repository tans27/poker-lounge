import type { CSSProperties } from "react";
import { chatBubbleMs } from "../lib/chatBubble.ts";
import type { ChatPlace } from "../lib/tableLayout.ts";

interface ChatBubbleProps {
  text: string;
  place: ChatPlace;
  compact: boolean;
}

/**
 * What a player just said, in the free space `chatPlace` found next to their seat. The whole
 * message is in the chat.
 */
export function ChatBubble({ text, place, compact }: ChatBubbleProps) {
  const { left, top, width, height, tail } = place;
  const sideways = tail === "left" || tail === "right";
  // The tail points at the seat: its cards on a wide table, its middle on phones
  const along = sideways
    ? Math.min(height - 14, Math.max(6, (compact ? 34 : 26) - top - 4))
    : Math.min(width - 15, Math.max(7, -left - 4));
  // The text can turn out smaller than planned: hold the bubble at the end with the tail
  const fromRight = tail === "right" || (!sideways && along > width / 2);
  const fromBottom = tail === "bottom" || (sideways && along > height / 2);
  const style: CSSProperties = {
    ...(fromRight ? { right: -left - width } : { left }),
    ...(fromBottom ? { bottom: -top - height } : { top }),
  };
  const tailStyle: CSSProperties = {
    [tail]: -4,
    ...(sideways
      ? fromBottom
        ? { bottom: height - along - 8 }
        : { top: along }
      : fromRight
        ? { right: width - along - 8 }
        : { left: along }),
  };
  return (
    // A point in the middle of the seat's top edge
    <div className="absolute top-0 left-1/2 w-0 h-0 z-50 pointer-events-none">
      <div data-chat-bubble style={style} className="absolute w-max">
        <div
          className="relative rounded-xl bg-white text-[#17181c] px-2 py-1 animate-chat-bubble"
          style={{ "--chat-ms": `${chatBubbleMs(text)}ms` } as CSSProperties}
        >
          <span className="absolute w-2 h-2 rotate-45 bg-white" style={tailStyle} />
          <p
            style={{ maxWidth: width - 16 }}
            className={`relative text-left font-medium [overflow-wrap:anywhere] ${
              compact ? "text-xs leading-4" : "text-[13px] leading-[17px]"
            } ${place.lines === 1 ? "line-clamp-1" : "line-clamp-2"}`}
          >
            {text}
          </p>
        </div>
      </div>
    </div>
  );
}
