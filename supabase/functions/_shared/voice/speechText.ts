/**
 * What «Слушать» reads: the answer without the marks of formatting and the little pictures (a voice would spell them
 * out), cut into sentences that Cloud.ru takes one by one (28.11.2026 it refused some groups of sentences that it read
 * singly). Only the shape of the text changes, never its words; the answer on the screen is not touched.
 */

export const SPEECH_PART_LIMIT = 250;
/** Below this a part is not cut in half for another try. */
const HALVE_FROM = 30;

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

/** The places after which a cut is natural: ends of clauses. */
const CLAUSE_END = /[,;:.!?…][»")\]]*(?=\s)/gu;

/** The place to cut a text longer than the limit: after a clause, else at a space, else at the limit. */
function cutAt(text: string, limit: number): number {
  let clause = 0;
  for (const match of text.slice(0, limit + 1).matchAll(CLAUSE_END)) {
    const end = match.index + match[0].length;
    if (end <= limit) clause = end;
  }
  if (clause > 0) return clause;
  const space = text.slice(0, limit + 1).lastIndexOf(" ");
  return space > 0 ? space : limit;
}

export function splitForSpeech(text: string, limit: number = SPEECH_PART_LIMIT): string[] {
  const sentences = text.split(/\n+|(?<=[.!?…][»")\]]*)\s+/u);
  const parts: string[] = [];
  for (const sentence of sentences) {
    let rest = sentence.trim();
    while (rest.length > limit) {
      const at = cutAt(rest, limit);
      parts.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    parts.push(rest);
  }
  // A part of marks alone has nothing to pronounce.
  return parts.filter((part) => /[\p{L}\p{N}]/u.test(part));
}

/** Two halves of a part that could not be read whole, cut near the middle; null when it is too short to cut. */
export function halveForSpeech(part: string): [string, string] | null {
  if (part.length < HALVE_FROM) return null;
  const middle = part.length / 2;
  const nearest = (ends: number[]) => ends.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
  const clauses = [...part.matchAll(CLAUSE_END)].map((match) => match.index + match[0].length);
  const spaces = [...part.matchAll(/\s/gu)].map((match) => match.index);
  const at = nearest(clauses) ?? nearest(spaces);
  if (at === undefined) return null;
  return [part.slice(0, at).trim(), part.slice(at).trim()];
}
