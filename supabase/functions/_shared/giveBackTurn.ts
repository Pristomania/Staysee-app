/**
 * A turn that got no reply because of a failure is given back: the message (of the plan or of a bought pack), the file
 * and the pictures of the month (migration 126, owner's decision of 29.11.2026).
 *
 * No imports: the cases run it in plain Node.
 */

interface RpcClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

export interface TakenTurn {
  userId: string;
  /** true or false for a message taken from a pack or from the plan; null when no message was taken. */
  fromPack: boolean | null;
  pictures: number;
  fileRequest: string | null;
}

/** false when it could not be written, after one more try: it is said in the journal, the person gets the answer anyway. */
export async function giveBackTurn(client: RpcClient, turn: TakenTurn): Promise<boolean> {
  if (turn.fromPack === null && turn.pictures <= 0 && !turn.fileRequest) return true;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { error } = await client.rpc("give_back_ai_turn", {
        p_user_id: turn.userId, p_from_pack: turn.fromPack, p_pictures: turn.pictures, p_file_request: turn.fileRequest,
      });
      if (!error) return true;
    } catch {
      // Tried once more below.
    }
  }
  console.error("[staysee-chat] a failed turn was not given back");
  return false;
}
