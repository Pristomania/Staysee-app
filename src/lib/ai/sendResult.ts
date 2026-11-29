export type AiSendStatus =
  | 'success'
  | 'aborted'
  | 'in_flight_duplicate'
  | 'server_duplicate'
  | 'server_fallback'
  | 'rate_limit'
  | 'network_error'
  | 'http_error'
  | 'empty_response'
  /** «стоп» reached the server before the reply was saved: nothing is saved, the message is not counted. */
  | 'cancelled'
  | 'images_error'
  /** Refused by a limit of the plan before anything was spent: too long, or no files or pictures left. */
  | 'limit_error';

export interface AiSendResult {
  status: AiSendStatus;
  content?: string;
  /** The person's message as the server used it, with the picture description lines (only with pictures). */
  userText?: string;
  userMessage?: string;
  /** The sending is paused by the spending ceiling: the app offers «Сообщить в поддержку». */
  supportReport?: boolean;
}

export function isAiSendSuccess(
  result: AiSendResult,
): result is AiSendResult & { content: string } {
  return (
    result.status === 'success' &&
    typeof result.content === 'string' &&
    result.content.trim().length > 0
  );
}
