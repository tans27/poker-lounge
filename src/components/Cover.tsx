import { useState } from "react";
import { avatarEmoji, avatarImagePath } from "../../shared/avatar.ts";

/** Poster colours: only for covers and portraits, never for controls. */
const POSTERS = [
  { field: "#2457e6", mark: "#f6c32c" },
  { field: "#f2681c", mark: "#12231c" },
  { field: "#f6c32c", mark: "#1f7a4d" },
  { field: "#4b2a63", mark: "#f2a7b8" },
  { field: "#bfe3d0", mark: "#c9500f" },
  { field: "#f2a7b8", mark: "#4b2a63" },
  { field: "#12231c", mark: "#f2681c" },
];
const SUITS = ["♠", "♥", "♦", "♣"];

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}

/** A small printed cover, so every table has a face you can recognise. */
export function Cover({ id }: { id: string }) {
  const h = hash(id);
  const { field, mark } = POSTERS[h % POSTERS.length];
  return (
    <div
      aria-hidden
      style={{ backgroundColor: field, color: mark }}
      className="relative shrink-0 w-12 h-[68px] rounded-md overflow-hidden flex items-center justify-center text-[34px] leading-none"
    >
      <span className="absolute inset-x-0 top-0 h-1.5 bg-black/15" />
      {/* The extra character keeps phones from drawing the suit as an emoji */}
      <span className="mt-1">{SUITS[(h >>> 3) % 4] + "\uFE0E"}</span>
    </div>
  );
}

/** Round portrait: the player's photo or animal, or the first letter of the name. */
export function Portrait({
  name,
  avatar = null,
  preview = null,
  className = "w-9 h-9 text-lg",
}: {
  name: string;
  avatar?: string | null;
  /** Address of a photo that is not uploaded yet. */
  preview?: string | null;
  /** Size of the circle and its letter. */
  className?: string;
}) {
  const { field, mark } = POSTERS[hash(name) % POSTERS.length];
  const photo = preview ?? avatarImagePath(avatar);
  // A photo that is gone leaves the letter
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span
      aria-hidden
      style={{ backgroundColor: field, color: mark }}
      className={`relative overflow-hidden shrink-0 rounded-full flex items-center justify-center font-display leading-none ${className}`}
    >
      {avatarEmoji(avatar) ?? (name.trim()[0] ?? "?").toUpperCase()}
      {photo && photo !== failed && (
        <img
          src={photo}
          alt=""
          draggable={false}
          onError={() => setFailed(photo)}
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}
    </span>
  );
}
