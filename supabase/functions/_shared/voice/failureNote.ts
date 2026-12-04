/**
 * One line about why a voice request to a host failed, for the journal of the server: the kind of the error, its status or code, and the first words
 * of its message. Never a key, never what was said or read: a long token-like piece of the message is hidden.
 */
const MESSAGE_CHARS = 160;

export function describeVoiceFailure(error: unknown): string {
  if (!(error instanceof Error)) return "not an Error";
  const { status, code } = error as { status?: unknown; code?: unknown };
  const parts = [error.name || "Error"];
  if (typeof status === "number") parts.push(`status ${status}`);
  if (typeof code === "string") parts.push(`code ${code.slice(0, 40)}`);
  const message = String(error.message)
    .replace(/Bearer\s+\S+/giu, "Bearer <hidden>")
    .replace(/[A-Za-z0-9_-]{24,}/gu, "<hidden>")
    .replace(/\s+/gu, " ")
    .slice(0, MESSAGE_CHARS);
  if (message) parts.push(message);
  return parts.join(" | ");
}
