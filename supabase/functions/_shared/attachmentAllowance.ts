/** Pictures and files of the person's period (migration 117): what is left, and taking one file for a message. */

export interface AttachmentAllowance {
  unlimited: boolean;
  picturesLimit: number;
  picturesUsed: number;
  filesLimit: number;
  filesUsed: number;
}

interface RpcClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

export function parseAttachmentAllowance(data: unknown): AttachmentAllowance | null {
  if (!data || typeof data !== "object") return null;
  const row = data as Record<string, unknown>;
  const numbers = [row.pictures_limit, row.pictures_used, row.files_limit, row.files_used];
  if (typeof row.unlimited !== "boolean" || !numbers.every((value) => typeof value === "number" && Number.isFinite(value))) return null;
  const [picturesLimit, picturesUsed, filesLimit, filesUsed] = numbers as number[];
  return { unlimited: row.unlimited, picturesLimit, picturesUsed, filesLimit, filesUsed };
}

/** null when it could not be read: the attachment is refused then, never assumed. */
export async function readAttachmentAllowance(client: RpcClient, userId: string): Promise<AttachmentAllowance | null> {
  try {
    const { data, error } = await client.rpc("attachment_allowance", { p_user_id: userId });
    return error ? null : parseAttachmentAllowance(data);
  } catch {
    return null;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Asks whether this message made from a file may go (take false), or takes the file for it (take true). The same
 * request id asked again takes nothing more. null when it could not be asked.
 */
export async function claimFileUse(
  client: RpcClient,
  userId: string,
  requestId: string | undefined,
  take: boolean,
): Promise<(AttachmentAllowance & { allowed: boolean }) | null> {
  try {
    const { data, error } = await client.rpc("claim_file_use", {
      p_user_id: userId,
      p_request_id: requestId && UUID.test(requestId) ? requestId : crypto.randomUUID(),
      p_take: take,
    });
    const allowed = (data as { allowed?: unknown } | null)?.allowed;
    const parsed = error ? null : parseAttachmentAllowance(data);
    return parsed && typeof allowed === "boolean" ? { ...parsed, allowed } : null;
  } catch {
    return null;
  }
}
