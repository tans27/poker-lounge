/** How long a new message stays on the table: longer texts take longer to read. */
export function chatBubbleMs(text: string): number {
  return Math.min(5000, 3000 + text.length * 30);
}
