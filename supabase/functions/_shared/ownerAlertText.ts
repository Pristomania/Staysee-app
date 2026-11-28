/**
 * The shape of every alert to the owner: plain Russian first (what happened, what it means, what to do), then the time in
 * Moscow, and the codes for whoever repairs it in the last line. The texts are fixed: nothing of a conversation or a
 * person goes into them.
 */

export interface OwnerAlertParts {
  /** The headline: the first line of the message and the subject of the letter. */
  title: string;
  /** One sentence, or a list whose lines start with «•». */
  happened: string;
  effect: string;
  action: string;
  /** Codes and technical names. */
  marks: string;
}

/** «28.11.2026, 22:10 по Москве». Moscow is three hours ahead of UTC all year round. */
export function moscowTime(at: Date): string {
  const moscow = new Date(at.getTime() + 3 * 60 * 60_000);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(moscow.getUTCDate())}.${two(moscow.getUTCMonth() + 1)}.${moscow.getUTCFullYear()}, ` +
    `${two(moscow.getUTCHours())}:${two(moscow.getUTCMinutes())} по Москве`;
}

export function composeOwnerAlert(parts: OwnerAlertParts, at: Date): string {
  return [
    `⚠️ StaySee: ${parts.title}`,
    "",
    `Что случилось:${parts.happened.startsWith("•") ? "\n" : " "}${parts.happened}`,
    `Что это значит: ${parts.effect}`,
    `Что сделать: ${parts.action}`,
    "",
    `Время: ${moscowTime(at)}`,
    `Для разбора: ${parts.marks}`,
  ].join("\n");
}
