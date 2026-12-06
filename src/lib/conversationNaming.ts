/**
 * A conversation is named from the first words of the person (generateTitle in chatPresentation.ts). The very first conversation of an
 * account opens with a saved introduction of Stacy (firstContact.ts); it is the person's message that makes a conversation "begun", not hers.
 * Counting that introduction as a begun conversation left the first conversation of every new account named «Новая беседа» for good.
 */
export function conversationAwaitsFirstWords(rows: ReadonlyArray<{ sender: string }>): boolean {
  return !rows.some((row) => row.sender === 'user');
}
