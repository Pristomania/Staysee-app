import { useEffect, useState } from 'react';
import { isShortWarningMuted, muteShortWarning, warnsAboutShortMessage } from '../lib/shortMessage';

/**
 * Holds a very short message once, at the press of the send button, until the person chooses to send it or to write
 * more. A change of the text or of the conversation takes the question away.
 */
export function useShortMessageGate({ userId, conversationId, ...input }: Parameters<typeof warnsAboutShortMessage>[0] & {
  userId: string;
  conversationId: string;
}) {
  const [asked, setAsked] = useState<string | null>(null);
  const warns = warnsAboutShortMessage(input) && !isShortWarningMuted(userId);
  const subject = `${conversationId}:${input.text.trim()}`;

  useEffect(() => {
    setAsked((before) => (before === subject ? before : null));
  }, [subject]);

  return {
    open: warns && asked === subject,
    /** True: do not send yet, the question is on the screen. `confirmed` is the person's «Отправить». */
    holds(confirmed: boolean): boolean {
      if (confirmed || !warns) {
        setAsked(null);
        return false;
      }
      setAsked(subject);
      return true;
    },
    /** The question goes; `forGood` is the person's «Больше не напоминать». */
    close(forGood = false) {
      if (forGood) muteShortWarning(userId);
      setAsked(null);
    },
  };
}
