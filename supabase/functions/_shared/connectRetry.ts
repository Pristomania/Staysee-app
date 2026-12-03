/**
 * One more try when the connection breaks before any answer came (03.12.2026).
 * Cloud.ru now and then resets a fresh connection (about two a day in the journal, more often in a freshly started process).
 * Without a second try the reply, the memory or the voice went to the reserve for nothing.
 *
 * Only a break before an answer is tried again, once, after a short pause. An answer of any status (a refusal, «busy», a server
 * error) is handed on as it is: those are not broken connections and have their own handling. A timeout, an abort and the
 * caller's own stop are never tried again: the time is already spent and the caller decides what is next.
 * Nothing of the request is written to the journal: only the kind of the error.
 */

export const CONNECT_RETRY_PAUSE_MS = 250;

export interface ConnectRetryOptions {
  pauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function signalOf(args: unknown[]): AbortSignal | null {
  const init = args[1];
  if (init && typeof init === "object" && "signal" in init) {
    const signal = (init as { signal?: unknown }).signal;
    if (signal instanceof AbortSignal) return signal;
  }
  return null;
}

/** A deadline or a stop, not a broken connection. */
function isInterruption(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

/**
 * The same function as `fetchImpl`, with one more try after a connection that broke before any answer.
 * The same arguments go again, so a form or a text as the body is fine; a stream as the body is not (none is sent to a model host).
 */
export function withConnectRetry<A extends unknown[]>(
  fetchImpl: (...args: A) => Promise<Response>,
  options: ConnectRetryOptions = {},
): (...args: A) => Promise<Response> {
  const pauseMs = options.pauseMs ?? CONNECT_RETRY_PAUSE_MS;
  const sleep = options.sleep ?? realSleep;
  return async (...args: A): Promise<Response> => {
    try {
      return await fetchImpl(...args);
    } catch (first) {
      if (isInterruption(first) || signalOf(args)?.aborted) throw first;
      console.warn("[connectRetry] the connection broke before an answer; one more try:", first instanceof Error ? first.name : "unknown");
      await sleep(pauseMs);
      if (signalOf(args)?.aborted) throw first;
      return await fetchImpl(...args);
    }
  };
}
