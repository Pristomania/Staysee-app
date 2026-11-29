/**
 * The reply as the person reads it and as it is kept: the server saves it (migration 127) and the app shows it, so both
 * use this one rule. Moved from src/lib/aiMessageFormat.tsx unchanged on 29.11.2026.
 *
 * No imports: shared by the functions and the app.
 */

const LEGACY_TAIL_RE =
  /\n*\(Мысль ещё не закончилась[^)]*\)\s*$/i;

function stripOrphanContinueMarkers(text: string): string {
  return text
    .replace(/([—–-])\s*\n+\s*дальше[.!…:]*\s*\n+\s*/giu, '$1 ')
    .replace(/\n{2,}\s*дальше[.!…:]*\s*\n{2,}/giu, '\n\n')
    .replace(/(^|\n)\s*дальше[.!…:]*\s*(?=\n)/giu, '$1')
    .replace(/\s+дальше[.!…:]*\s+(?=[а-яё])/giu, ' ')
    .trim();
}

export function stripMarkdownFormatting(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[-*•]\s+/gm, '');
}

/** Single pipeline for save, stream, and final render — avoids layout shifts at handoff. */
export function prepareAiDisplayText(text: string): string {
  return stripOrphanContinueMarkers(
    stripMarkdownFormatting(text)
      .replace(LEGACY_TAIL_RE, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  );
}
