import { generateTitle } from './chatPresentation';
import { splitPhotoBlocks } from './photoBlocks';

/**
 * A conversation is named from the first WORDS of the person (generateTitle in chatPresentation.ts).
 *  - The very first conversation of an account opens with a saved introduction of Stacy (firstContact.ts): it is the person's
 *    words that make a conversation "begun", not hers. Counting that introduction left the first conversation of every new account
 *    named «Новая беседа» for good.
 *  - A picture without a word is not words. The blank name it produced was saved as «Новая беседа», and the conversation was then
 *    taken for named. So a picture alone gives no name; the name waits for the first words.
 */
export interface NamingRow {
  sender: string;
  content: string;
}

/** The name for a message of the person, or null when there are no words to take it from (pictures and blanks give none). */
export function titleFromWords(text: string): string | null {
  const title = generateTitle(splitPhotoBlocks(text).text).trim();
  return title === '' ? null : title;
}

/** The typed words of the first message of the person that has any; the picture lines at its end are not words. */
function firstWordsOfPerson(rows: ReadonlyArray<NamingRow>): string | null {
  for (const row of rows) {
    if (row.sender !== 'user') continue;
    const words = splitPhotoBlocks(row.content).text.trim();
    if (words !== '') return words;
  }
  return null;
}

export function conversationAwaitsFirstWords(rows: ReadonlyArray<NamingRow>): boolean {
  return firstWordsOfPerson(rows) === null;
}

/** What the app shows when a conversation has not been given a name (and what older versions saved in its place). */
const UNNAMED = new Set(['', 'Новая беседа', 'Новый диалог']);

/**
 * The name to give a conversation that is being opened: only when it has no name yet and the person has already written.
 * A name that exists (the person's own or an earlier one) is never replaced. `rows` must start at the beginning of the conversation.
 */
export function titleToGiveOnOpen(currentTitle: string | null | undefined, rows: ReadonlyArray<NamingRow>): string | null {
  if (!UNNAMED.has((currentTitle ?? '').trim())) return null;
  const words = firstWordsOfPerson(rows);
  return words === null ? null : titleFromWords(words);
}
