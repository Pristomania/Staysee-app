/**
 * Error reports from the person's phone or computer (02.12.2026). Pure helpers, no Deno and no network, so that the tests run
 * anywhere. A report carries a technical picture of what broke (what, where in the app, which build, which kind of device, how
 * long), and never what a person wrote: every text is cleaned here once more even though the app cleans it first.
 */
import type { OwnerAlertParts } from "./ownerAlertText.ts";

export const CLIENT_ERROR_KINDS = [
  "js_error", // an error nobody caught
  "unhandled_rejection", // a promise that failed and nobody asked about it
  "render_error", // the screen could not be drawn: the person sees the «something went wrong» page
  "resource_failed", // a file of the app (script, style, image) did not load
  "preload_failed", // a part of the app that loads on demand did not load
  "request_failed", // a request to our server ended with a server error or no answer
  "startup_slow", // the app did not show its first screen in time
  "long_task", // the page stood still for seconds (the phone «hangs»)
] as const;
export type ClientErrorKind = (typeof CLIENT_ERROR_KINDS)[number];

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const LONG_HEX = /\b[0-9a-f]{24,}\b/gi;
const LONG_NUMBER = /\b\d{9,}\b/g;
const URL_WITH_TAIL = /(https?:\/\/[^\s"'<>)\]]+?)[?#][^\s"'<>)\]]*/g;

/** A text with what could identify a person or open an account taken out, collapsed to one line and cut to `max`. */
export function sanitizeText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(URL_WITH_TAIL, "$1")
    .replace(JWT, "<token>")
    .replace(EMAIL, "<email>")
    .replace(UUID, "<id>")
    .replace(LONG_HEX, "<hex>")
    .replace(LONG_NUMBER, "<number>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** The same cleaning for a stack, which keeps its lines (one frame per line), cut to `max`. */
function sanitizeStack(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .split(/\r?\n/)
    .map((line) => sanitizeText(line, 200))
    .filter(Boolean)
    .join("\n")
    .slice(0, max);
}

export interface DeviceKind {
  platform: "android" | "ios" | "windows" | "macos" | "chromeos" | "linux" | "other";
  browser: "chrome" | "safari" | "firefox" | "edge" | "opera" | "samsung" | "yandex" | "webview" | "other";
  device: "phone" | "tablet" | "desktop";
}

/** The device told from the User-Agent the server saw: the app's own claim is not trusted. */
export function parseUserAgent(ua: string | null | undefined): DeviceKind {
  const text = typeof ua === "string" ? ua.slice(0, 400) : "";
  const platform: DeviceKind["platform"] = /Android/i.test(text)
    ? "android"
    : /iPhone|iPad|iPod/i.test(text)
    ? "ios"
    : /Windows/i.test(text)
    ? "windows"
    : /CrOS/i.test(text)
    ? "chromeos"
    : /Macintosh|Mac OS X/i.test(text)
    ? "macos"
    : /Linux|X11/i.test(text)
    ? "linux"
    : "other";
  let browser: DeviceKind["browser"] = "other";
  if (/; wv\)/.test(text) || /\bVersion\/[\d.]+ Chrome\/[\d.]+ Mobile/.test(text) && /; wv/.test(text)) browser = "webview";
  else if (/SamsungBrowser/i.test(text)) browser = "samsung";
  else if (/YaBrowser/i.test(text)) browser = "yandex";
  else if (/Firefox|FxiOS/i.test(text)) browser = "firefox";
  else if (/EdgA|EdgiOS|Edg\//.test(text)) browser = "edge";
  else if (/OPR\/|OPiOS/.test(text)) browser = "opera";
  else if (/CriOS|Chrome\//.test(text)) browser = "chrome";
  else if (/Safari\//.test(text) && /Version\//.test(text)) browser = "safari";
  const device: DeviceKind["device"] = /iPad|Tablet/i.test(text) || (/Android/i.test(text) && !/Mobile/i.test(text))
    ? "tablet"
    : /iPhone|iPod|Mobile/i.test(text)
    ? "phone"
    : "desktop";
  return { platform, browser, device };
}

/** FNV-1a, 32 bits, as eight hex digits: enough to group the same error, not for secrets. */
function fnv(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * The same error from different people and different builds gets one fingerprint: numbers, hashed file names (index-AbC123.js)
 * and the tail of an address are taken out before it is counted.
 */
export function fingerprintOf(kind: string, message: string, stack: string): string {
  const flat = (text: string) =>
    text
      .replace(URL_WITH_TAIL, "$1")
      .replace(/-[A-Za-z0-9_-]{6,}\.(js|css|mjs)/g, "-*.$1")
      .replace(/\d+/g, "#")
      .replace(/\s+/g, " ")
      .trim();
  const frame = stack.split(/\r?\n/).map((line) => line.trim()).find((line) => /^at |@/.test(line)) ?? "";
  return `e${fnv(`${kind}|${flat(message).slice(0, 200)}|${flat(frame).slice(0, 200)}`)}`;
}

export interface CleanClientError {
  kind: ClientErrorKind;
  message: string;
  stack: string;
  route: string;
  build: string;
  installId: string | null;
  signedIn: boolean;
  online: boolean | null;
  effectiveType: "slow-2g" | "2g" | "3g" | "4g" | null;
  viewport: string;
  details: Record<string, string | number | boolean>;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cleanDetails(value: unknown): CleanClientError["details"] {
  const out: CleanClientError["details"] = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  let count = 0;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (count >= 12) break;
    if (!/^[A-Za-z0-9_]{1,24}$/.test(key)) continue;
    if (typeof raw === "number" && Number.isFinite(raw)) out[key] = Math.round(raw * 100) / 100;
    else if (typeof raw === "boolean") out[key] = raw;
    else if (typeof raw === "string") out[key] = sanitizeText(raw, 120);
    else continue;
    count += 1;
  }
  return JSON.stringify(out).length <= 1500 ? out : {};
}

/** The report the server will keep, or null when it is not a report. Fields that are not what they should be are dropped. */
export function validateClientErrorReport(body: unknown): CleanClientError | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const input = body as Record<string, unknown>;
  const kind = CLIENT_ERROR_KINDS.find((k) => k === input.kind);
  if (!kind) return null;
  const message = sanitizeText(input.message, 300);
  if (!message) return null;
  const route = typeof input.route === "string" && /^[a-z0-9_/-]{1,60}$/i.test(input.route) ? input.route : "";
  const build = typeof input.build === "string" && /^[A-Za-z0-9._-]{1,40}$/.test(input.build) ? input.build : "";
  const effective = ["slow-2g", "2g", "3g", "4g"].find((t) => t === input.effectiveType) as CleanClientError["effectiveType"] | undefined;
  return {
    kind,
    message,
    stack: sanitizeStack(input.stack, 1500),
    route,
    build,
    installId: typeof input.installId === "string" && ID.test(input.installId) ? input.installId.toLowerCase() : null,
    signedIn: input.signedIn === true,
    online: typeof input.online === "boolean" ? input.online : null,
    effectiveType: effective ?? null,
    viewport: typeof input.viewport === "string" && /^\d{2,5}x\d{2,5}$/.test(input.viewport) ? input.viewport : "",
    details: cleanDetails(input.details),
  };
}

export interface SpikeInfo {
  kind: ClientErrorKind;
  message: string;
  route: string;
  installs: number;
  reports: number;
  platforms: string[];
  build: string;
}

const MEANING: Record<ClientErrorKind, string> = {
  render_error: "Люди видят белый экран или страницу «что-то пошло не так»: приложение не смогло нарисовать экран.",
  startup_slow: "Приложение долго открывается: люди ждут первый экран дольше обычного и могут решить, что оно зависло.",
  long_task: "Приложение на секунды замирает у людей: экран не реагирует на нажатия.",
  request_failed: "Запросы приложения к серверу заканчиваются ошибкой: сообщения, загрузка бесед или вход могут не работать.",
  resource_failed: "Часть файлов приложения не загрузилась: экран может открыться неполным или не открыться.",
  preload_failed: "Часть приложения, которая подгружается по необходимости, не загрузилась: нужный экран может не открыться.",
  js_error: "В приложении случилась ошибка, которую никто не перехватил: что-то на экране может перестать работать.",
  unhandled_rejection: "Приложение не справилось с неожиданным ответом: что-то на экране может перестать работать.",
};

const KIND_NAME: Record<ClientErrorKind, string> = {
  render_error: "белый экран у людей",
  startup_slow: "долгое открытие приложения",
  long_task: "приложение замирает у людей",
  request_failed: "ошибки запросов приложения",
  resource_failed: "не загружаются файлы приложения",
  preload_failed: "не загружается часть приложения",
  js_error: "ошибка в приложении у людей",
  unhandled_rejection: "ошибка в приложении у людей",
};

/** The alert for one error that several people met in a short time, in the shape of every alert to the owner. */
export function alertPartsForSpike(info: SpikeInfo): OwnerAlertParts {
  const counts = new Map<string, number>();
  for (const platform of info.platforms) counts.set(platform, (counts.get(platform) ?? 0) + 1);
  const devices = [...counts.entries()].map(([name, n]) => `${name} ${n}`).join(", ") || "неизвестно";
  return {
    title: KIND_NAME[info.kind],
    happened: `${info.installs} разных устройств за последние минуты сообщили об одной и той же ошибке (${info.reports} сообщений). Устройства: ${devices}. ` +
      `Экран: ${info.route || "не указан"}.`,
    effect: MEANING[info.kind],
    action: "Один раз это не страшно. Если повторяется или приходят новые, перешлите это сообщение разработчику.",
    marks: `отчёты приложения, код ${info.kind}, сборка ${info.build || "неизвестна"}, текст ошибки: ${info.message.slice(0, 120)}`,
  };
}
