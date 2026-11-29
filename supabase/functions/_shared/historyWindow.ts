/**
 * The past conversation sent with a message is limited by the plan (approved 28.11.2026): whole pairs «message +
 * reply» from the end, about the plan's number of characters; the last pair goes always; no message is cut.
 * Decided by lengths and by who spoke, never by the words.
 */
export function trimHistoryByChars<T extends { role: string; content: string }>(
  messages: T[],
  currentMessage: string,
  maxChars: number | null,
): T[] {
  if (maxChars === null) return messages;
  const last = messages[messages.length - 1];
  const current = last?.role === "user" && last.content === currentMessage ? 1 : 0;
  const past = messages.slice(0, messages.length - current);

  // A group starts at a message of the person and holds the replies after it; an opening line of the app is its own.
  const starts = past.map((message, index) => (message.role === "user" || index === 0 ? index : -1)).filter((index) => index >= 0);
  let from = past.length;
  let size = 0;
  for (let group = starts.length - 1; group >= 0; group -= 1) {
    const length = past.slice(starts[group], from).reduce((sum, message) => sum + message.content.length, 0);
    if (from < past.length && size + length > maxChars) break;
    from = starts[group];
    size += length;
  }
  return messages.slice(from);
}
