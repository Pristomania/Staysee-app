import { conversationClient } from './conversationAccessBrowser';
import { downloadConversations, saveTextFile } from './conversationDownload';

/** Every conversation of the person in one file: before deleting them all, the data of the account or the room. */
export async function downloadAllConversations(userId: string, stillWanted: () => boolean = () => true): Promise<boolean> {
  const rows = await conversationClient.list(userId);
  return downloadConversations(rows.map((row) => row.id), (id) => conversationClient.exportOne(id), saveTextFile, stillWanted);
}
