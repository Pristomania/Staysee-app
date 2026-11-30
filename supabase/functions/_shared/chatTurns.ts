/**
 * The server keeps each turn itself (migration 127): a lost connection loses nothing, a repeated send is answered from
 * what was saved and not counted again.
 *
 * No imports: the cases run it in plain Node.
 */

/** The app's number of the turn, when it can name one; without it the turn is not kept by the server. */
export function turnKey(requestId: unknown): string | null {
  return typeof requestId === "string" && requestId.length >= 8 && requestId.length <= 100 ? requestId : null;
}

interface RpcClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

/** 'untracked': the database could not be asked; the message goes the old way rather than not at all. */
export type TurnStanding = "new" | "answering" | "answered" | "cancelled" | "untracked";

export async function beginTurn(client: RpcClient, userId: string, requestId: string, conversationId: string): Promise<TurnStanding> {
  try {
    const { data, error } = await client.rpc("begin_chat_turn", { p_user_id: userId, p_request_id: requestId, p_conversation_id: conversationId });
    if (!error && (data === "new" || data === "answering" || data === "answered" || data === "cancelled")) return data;
  } catch {
    // Said below.
  }
  console.error("[staysee-chat] turn not kept: the database could not be asked");
  return "untracked";
}

/** The only shape of query asked here; naming the whole client type makes the type check endless. */
interface ReadQuery {
  select(columns: string): { eq(column: string, value: string): { eq(column: string, value: string): PromiseLike<{ data: unknown; error: unknown }> } };
}

/** True when «стоп» was pressed while the message waited in the queue: it is not answered then. */
export async function turnWasCancelled(client: { from(table: string): unknown }, userId: string, requestId: string): Promise<boolean> {
  try {
    const turns = client.from("chat_turns") as ReadQuery;
    const { data, error } = await turns.select("state").eq("user_id", userId).eq("request_id", requestId);
    return !error && Array.isArray(data) && (data[0] as { state?: string } | undefined)?.state === "cancelled";
  } catch {
    return false;
  }
}

/** The saved pair of a turn that was answered; null when it is not there. */
export async function readSavedReply(client: { from(table: string): unknown }, conversationId: string, requestId: string): Promise<{ content: string; userText: string } | null> {
  const messages = client.from("messages") as ReadQuery;
  const { data, error } = await messages.select("sender, content").eq("conversation_id", conversationId).eq("client_message_id", requestId);
  if (error || !Array.isArray(data)) return null;
  const of = (sender: string) => (data as Array<{ sender?: string; content?: string }>).find((row) => row.sender === sender)?.content;
  const content = of("ai");
  const userText = of("user");
  return content && userText ? { content, userText } : null;
}
