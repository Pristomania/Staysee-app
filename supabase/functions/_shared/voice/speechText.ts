/**
 * What «Слушать» reads: the answer without the marks of formatting and the little pictures (a voice would spell them
 * out), cut into parts that Cloud.ru takes one by one. Only the shape of the text changes, never its words; the answer on
 * the screen is not touched.
 */

export const SPEECH_PART_LIMIT = 2000;

export function speechTextOf(reply: string): string {
  return reply
    .replace(/\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/^[ \t]*(?:#{1,6}|>|[-*•])[ \t]+/gmu, "")
    .replace(/[*_`~#]+/gu, "")
    // Pictures, their skin tones, and the invisible characters that join them into one.
    .replace(/\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u{FE0F}|\u{200D}|\u{20E3}/gu, "")
    .replace(/[ \t]+/gu, " ")
    .replace(/ ?\n ?/gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

/** The place to cut: after the last whole sentence that fits, else at the last line end or space, else at the limit. */
function cutAt(text: string, limit: number): number {
  const head = text.slice(0, limit + 1);
  let sentence = 0;
  for (const match of head.matchAll(/[.!?…][»")\]]*(?=\s)/gu)) {
    const end = match.index + match[0].length;
    if (end <= limit) sentence = end;
  }
  if (sentence > 0) return sentence;
  const space = Math.max(head.lastIndexOf("\n"), head.lastIndexOf(" "));
  return space > 0 ? space : limit;
}

export function splitForSpeech(text: string, limit: number = SPEECH_PART_LIMIT): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > limit) {
    const at = cutAt(rest, limit);
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  return parts.filter(Boolean);
}
