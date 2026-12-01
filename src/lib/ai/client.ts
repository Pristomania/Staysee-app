import type { TimeGapMeta } from '../timeGap';
import { classifyHttp200Content } from './calmFallback';
import {
  sendAuthorizedChatRequest,
  type ChatTransportDeps,
} from './clientTransport';
import type { AiSendResult } from './sendResult';
import { imagesCapabilityCached, type ImagesCapability } from './imageCapability';
import type { MessageInputKind } from '../plans';
export type { AiSendResult, AiSendStatus } from './sendResult';
export { isAiSendSuccess } from './sendResult';
export { isServerCalmFallback, classifyHttp200Content } from './calmFallback';
import { NO_CONNECTION_REPLY, replyForHttpFailure } from './calmFallback';

// ── Calm fallback replies (UI only — never persisted as AI messages) ───────────

export const AI_FALLBACK_REPLIES = [
  'Сейчас не могу ответить. Попробуй чуть позже.',
  'Что-то пошло не так. Я здесь, но попробуй ещё раз через момент.',
] as const;

const SERVER_DUPLICATE_SNIPPET = 'уже отправляется';

function fallbackReply(): string {
  return AI_FALLBACK_REPLIES[Math.floor(Math.random() * AI_FALLBACK_REPLIES.length)];
}

// ── Duplicate prevention ──────────────────────────────────────────────────────

const inFlight = new Set<string>();

function makeClientKey(userId: string, message: string): string {
  return `${userId}::${message.slice(0, 120)}`;
}

let resolveSupabasePublicConfig: ChatTransportDeps['getPublicConfig'] | null = null;

const defaultChatTransportDeps: ChatTransportDeps = {
  getAccessToken: async () => {
    const { supabase } = await import('../supabase');
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const token = session?.access_token ?? null;
    if (typeof token === 'string' && token.trim()) {
      const env = await import('../supabaseEnv');
      resolveSupabasePublicConfig = env.resolveSupabasePublicConfig;
    }
    return token;
  },
  getPublicConfig: () => {
    if (!resolveSupabasePublicConfig) {
      throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY');
    }
    return resolveSupabasePublicConfig();
  },
  fetch: (input, init) => globalThis.fetch(input, init),
};

// ── Public API ────────────────────────────────────────────────────────────────

export class AiRequestAborted extends Error {
  constructor() {
    super('AI request aborted');
    this.name = 'AiRequestAborted';
  }
}

export function isAiRequestAborted(err: unknown): boolean {
  if (err instanceof AiRequestAborted) return true;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  return false;
}

export interface SendMessageOptions {
  message: string;
  conversationId?: string;
  userId?: string;
  /** Stable turn id — reused on retry for the same user message. */
  requestId?: string;
  provider?: string;
  model?: string;
  timeGap?: TimeGapMeta;
  /** Up to three small JPEGs (base64) shown to the model with this message. */
  images?: ReadonlyArray<{ mime: string; data: string }>;
  /** Typed (default), dictated or made from a file: it decides how long the message may be. */
  inputKind?: MessageInputKind;
  signal?: AbortSignal;
}

/** Whether the server lets this person attach pictures and whether they gave the consent (asked once per visit). */
export function getImagesCapability(userId: string, deps: ChatTransportDeps = defaultChatTransportDeps): Promise<ImagesCapability> {
  return imagesCapabilityCached(userId, deps);
}

const IMAGE_ERROR_MESSAGES: Record<string, string> = {
  images_disabled: 'Картинки пока недоступны.',
  images_not_in_plan: 'Прикрепление файлов доступно после оплаты тарифа.',
  image_unreadable: 'Не получилось прочитать картинку. Попробуй другую или опиши словами.',
  images_daily_limit: 'На сегодня лимит картинок исчерпан. Опиши словами или попробуй завтра.',
  images_invalid: 'Картинка не подошла. Попробуй другую.',
  images_unavailable: 'Сейчас не получается принять картинку. Попробуй чуть позже.',
  images_consent_required: 'Нужно согласие на обработку картинок. Прикрепи картинку ещё раз и подтверди его.',
};
const IMAGE_ERROR_FALLBACK = 'Не получилось отправить картинку. Попробуй другую или опиши словами.';

export function imageErrorMessage(code: unknown): string {
  return (typeof code === 'string' && IMAGE_ERROR_MESSAGES[code]) || IMAGE_ERROR_FALLBACK;
}

const spaced = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

/** What a refusal by a limit of the plan says; null when it is about something else. */
export function limitErrorMessage(data: unknown): string | null {
  const body = (data ?? {}) as { error?: unknown; maxChars?: unknown; limit?: unknown; left?: unknown };
  if (body.error === 'message_too_long' && typeof body.maxChars === 'number') {
    return `Сообщение длиннее ${spaced(body.maxChars)} знаков. Раздели на части.`;
  }
  if (body.error === 'files_month_limit') {
    return typeof body.limit === 'number' ? `Файлы на этот месяц закончились: ${body.limit} из ${body.limit}.` : 'Файлы на этот месяц закончились.';
  }
  if (body.error === 'files_unavailable') return 'Сейчас не получается принять файл. Попробуй чуть позже.';
  if (body.error === 'images_month_limit') {
    return typeof body.left === 'number' && body.left > 0
      ? `Картинок на этот месяц осталось ${body.left}. Прикрепи меньше.`
      : 'Картинки на этот месяц закончились. Опиши словами.';
  }
  return null;
}

/** «Сообщить в поддержку»: true when the owner has the request. */
export async function reportSpendLimit(deps: ChatTransportDeps = defaultChatTransportDeps): Promise<boolean> {
  try {
    const sent = await sendAuthorizedChatRequest({ body: { capabilities: 'report_limit' }, deps });
    if (!sent.ok || !sent.response.ok) return false;
    return ((await sent.response.json()) as { reported?: unknown }).reported === true;
  } catch {
    return false;
  }
}

/** «стоп»: asks the server to take the turn back. 'too_late': its reply is saved already. */
export async function cancelAiTurn(requestId: string, userId: string, conversationId: string, deps: ChatTransportDeps = defaultChatTransportDeps): Promise<'cancelled' | 'too_late' | 'other'> {
  try {
    const sent = await sendAuthorizedChatRequest({ body: { capabilities: 'cancel_turn', requestId, userId, conversationId }, deps });
    if (!sent.ok || !sent.response.ok) return 'other';
    const state = ((await sent.response.json()) as { state?: unknown }).state;
    return state === 'cancelled' || state === 'too_late' ? state : 'other';
  } catch {
    return 'other';
  }
}

/**
 * Sends one message to the staysee-chat edge function.
 * Returns a discriminated result — callers must not persist non-success content as AI.
 */
export async function sendAiMessage(
  options: SendMessageOptions,
  deps: ChatTransportDeps = defaultChatTransportDeps,
): Promise<AiSendResult> {
  const { message, conversationId, userId, requestId, signal } = options;

  if (signal?.aborted) throw new AiRequestAborted();

  const clientKey = userId ? makeClientKey(userId, message) : null;
  if (clientKey) {
    if (inFlight.has(clientKey)) {
      return {
        status: 'in_flight_duplicate',
        userMessage: 'Сообщение уже отправляется. Подожди секунду.',
      };
    }
    inFlight.add(clientKey);
  }

  try {
    const body: Record<string, unknown> = { message };
    if (requestId) body.requestId = requestId;
    if (conversationId) body.conversationId = conversationId;
    if (userId) body.userId = userId;
    if (options.provider) body.provider = options.provider;
    if (options.model) body.model = options.model;
    if (options.timeGap) body.timeGap = options.timeGap;
    if (options.images && options.images.length > 0) body.images = options.images;
    if (options.inputKind && options.inputKind !== 'typed') body.inputKind = options.inputKind;

    let response: Response;
    try {
      const transportResult = await sendAuthorizedChatRequest({
        body,
        signal,
        deps,
      });
      if (!transportResult.ok) {
        return transportResult.result;
      }
      response = transportResult.response;
    } catch {
      return {
        status: 'network_error',
        userMessage: NO_CONNECTION_REPLY,
      };
    }

    if (signal?.aborted) throw new AiRequestAborted();

    if (response.status === 429) {
      const data = await response.json().catch(() => ({}));
      const calm = typeof data.content === 'string' ? data.content : '';
      if (calm.includes(SERVER_DUPLICATE_SNIPPET)) {
        return { status: 'server_duplicate', userMessage: calm };
      }
      return {
        status: 'rate_limit',
        userMessage: calm || AI_FALLBACK_REPLIES[0],
        ...(data.supportReport === true ? { supportReport: true } : {}),
      };
    }

    if (response.status === 422 || (response.status === 413 && options.images && options.images.length > 0)) {
      const data = response.status === 422 ? await response.json().catch(() => ({})) : {};
      const limit = limitErrorMessage(data);
      if (limit) return { status: 'limit_error', userMessage: limit };
      return { status: 'images_error', userMessage: imageErrorMessage((data as { error?: unknown }).error) };
    }

    if (response.status === 400) {
      const limit = limitErrorMessage(await response.json().catch(() => ({})));
      if (limit) return { status: 'limit_error', userMessage: limit };
      return { status: 'http_error', userMessage: fallbackReply() };
    }

    if (!response.ok) {
      return {
        status: 'http_error',
        userMessage: replyForHttpFailure(response.status),
      };
    }

    const data = await response.json().catch(() => ({}));
    if (data.cancelled === true) {
      return { status: 'cancelled', userMessage: 'Отправка остановлена. Сообщение не списано.' };
    }
    const content = typeof data.content === 'string' ? data.content : '';
    if (!content.trim()) {
      return {
        status: 'empty_response',
        userMessage: fallbackReply(),
      };
    }

    const classified = classifyHttp200Content(content);
    if (classified.status === 'server_fallback') {
      return {
        status: 'server_fallback',
        userMessage: classified.userMessage,
      };
    }

    return {
      status: 'success',
      content: classified.content!,
      ...(typeof data.userText === 'string' && data.userText.trim() ? { userText: data.userText } : {}),
    };
  } catch (err) {
    if (isAiRequestAborted(err) || signal?.aborted) throw new AiRequestAborted();
    return {
      status: 'network_error',
      userMessage: NO_CONNECTION_REPLY,
    };
  } finally {
    if (clientKey) inFlight.delete(clientKey);
  }
}
