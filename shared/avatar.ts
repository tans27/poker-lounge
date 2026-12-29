/** Avatars are stored in the profile's avatar field as "emoji:🦊", or "letter" for the initial. */
export const AVATAR_EMOJIS = [
  "🦊", "🐼", "🐯", "🦁", "🐸", "🐵", "🐧", "🦉", "🐙", "🦈", "🐲",
] as const;

export const LETTER_AVATAR = "letter";

export function avatarEmoji(avatar: string | null | undefined): string | null {
  const emoji = avatar?.startsWith("emoji:") ? avatar.slice(6) : "";
  return (AVATAR_EMOJIS as readonly string[]).includes(emoji) ? emoji : null;
}

/** What a player may save. Anything else is ignored. */
export function cleanAvatar(avatar: unknown): string | undefined {
  if (avatar === LETTER_AVATAR) return LETTER_AVATAR;
  return typeof avatar === "string" && avatarEmoji(avatar) ? avatar : undefined;
}
