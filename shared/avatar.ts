/**
 * Avatars are stored in the profile's avatar field as "emoji:🦊", "image:<id>" for
 * an uploaded photo, or "letter" for the initial.
 */
export const AVATAR_EMOJIS = [
  "🦊", "🐼", "🐯", "🦁", "🐸", "🐵", "🐧", "🦉", "🐙", "🦈", "🐲",
] as const;

export const LETTER_AVATAR = "letter";

export function avatarEmoji(avatar: string | null | undefined): string | null {
  const emoji = avatar?.startsWith("emoji:") ? avatar.slice(6) : "";
  return (AVATAR_EMOJIS as readonly string[]).includes(emoji) ? emoji : null;
}

/** Uploaded photos are small JPEGs, made by the browser. */
export const MAX_AVATAR_BYTES = 64 * 1024;

/** Address of an uploaded photo. */
export function avatarImagePath(avatar: string | null | undefined): string | null {
  const id = /^image:([0-9a-f-]{36})$/.exec(avatar ?? "")?.[1];
  return id ? `/api/avatars/${id}` : null;
}

export function isJpeg(bytes: Uint8Array): boolean {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/** What a player may save. Anything else is ignored. */
export function cleanAvatar(avatar: unknown): string | undefined {
  if (avatar === LETTER_AVATAR) return LETTER_AVATAR;
  if (typeof avatar !== "string") return undefined;
  return avatarEmoji(avatar) || avatarImagePath(avatar) ? avatar : undefined;
}
