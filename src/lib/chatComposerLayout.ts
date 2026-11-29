/** The height of the old box, about four lines. */
const SMALLEST_CAP = 120;
/** A long text may take this part of what is visible, so the conversation stays in sight above it. */
const VISIBLE_PART = 0.4;

export function composerMaxHeight(visibleHeight: number): number {
  return Math.max(SMALLEST_CAP, Math.round(visibleHeight * VISIBLE_PART));
}

/** What the person sees now: the keyboard of a phone takes its share. */
function visibleHeight(): number {
  const view = globalThis as { visualViewport?: { height: number } | null; innerHeight?: number };
  return view.visualViewport?.height ?? view.innerHeight ?? 0;
}

export function resizeChatComposer(
  textarea: { scrollHeight: number; scrollTop?: number; style: { height: string } } | null,
  maxHeight = composerMaxHeight(visibleHeight()),
  autoScrollToEnd = false,
): void {
  if (!textarea) return;
  const scrolledTo = textarea.scrollTop;
  textarea.style.height = 'auto';
  textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
  // Programmatic text (live dictation) doesn't move a caret, so nothing
  // else keeps the newest line in view once content overflows the cap.
  // Otherwise the place the person reads or corrects is kept: measuring the
  // height above makes the browser forget it.
  if (autoScrollToEnd) textarea.scrollTop = textarea.scrollHeight;
  else if (scrolledTo !== undefined) textarea.scrollTop = scrolledTo;
}
