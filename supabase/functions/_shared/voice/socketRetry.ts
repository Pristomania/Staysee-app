/**
 * One more try for the socket of the speech (04.12.2026). Cloud.ru resets a fresh connection now and then (see connectRetry.ts), and the
 * socket of the speech, made by hand, had no second try: a reading went to the reserve for nothing, again and again in a freshly started process.
 *
 * Only a connection that broke before any answer is tried again, once, after a short pause. At that moment no text has been sent and
 * nothing is spoken or paid, so a second connection can do no harm. An answer with a status (the key, the money, a refusal), a timeout and
 * a stop of the caller are handed on as they are.
 */
import { WebSocketError } from "./webSocket.ts";

export const SOCKET_RETRY_PAUSE_MS = 250;

export interface SocketRetryOptions {
  pauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A deadline, a timeout of the connection, or a stop: the time is spent, the caller decides what is next. */
function isInterruption(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError" || error.message === "connect_timeout");
}

/** An answer of the host with a status is not a broken connection: it has its own handling. */
function isAnswer(error: unknown): boolean {
  return error instanceof WebSocketError && error.status !== undefined;
}

export async function openWithOneMoreTry<T>(open: () => Promise<T>, options: SocketRetryOptions = {}): Promise<T> {
  try {
    return await open();
  } catch (first) {
    if (isInterruption(first) || isAnswer(first) || options.signal?.aborted) throw first;
    console.warn("[voice] the socket broke before an answer; one more try:", first instanceof Error ? first.name : "unknown");
    await (options.sleep ?? realSleep)(options.pauseMs ?? SOCKET_RETRY_PAUSE_MS);
    if (options.signal?.aborted) throw first;
    return await open();
  }
}
