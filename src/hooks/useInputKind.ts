import { useCallback, useEffect, useState } from 'react';
import type { MessageInputKind } from '../lib/plans';

/** Kept while the page lives, next to the drafts of the conversations. */
const kinds = new Map<string, MessageInputKind>();

/**
 * How the text in the box came to be (typed, dictated or from a file): it decides how long it may be. An emptied box
 * is typed again. A file stays a file whatever is added to it.
 */
export function useInputKind(conversationId: string, text: string) {
  const [, setChanges] = useState(0);
  const empty = text.trim() === '';
  useEffect(() => {
    if (empty) kinds.delete(conversationId);
  }, [conversationId, empty]);
  const mark = useCallback((kind: MessageInputKind) => {
    if (kind === 'typed' || kinds.get(conversationId) === 'file') return;
    kinds.set(conversationId, kind);
    setChanges((count) => count + 1);
  }, [conversationId]);
  return { kind: empty ? 'typed' as const : kinds.get(conversationId) ?? 'typed', mark };
}
