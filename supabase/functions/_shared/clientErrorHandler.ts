/**
 * The function that receives error reports from the app (02.12.2026), without the platform around it so that the tests run anywhere.
 * What it does: answers only the app's own addresses, takes only a small POST, cleans the report once more (the app cleaned it first),
 * tells the device from the User-Agent the server saw, hands the report to the database (which limits and counts), and, when the database
 * says an error deserves it, tells the owner. It never answers with the contents of anything.
 */
import {
  alertPartsForSpike,
  fingerprintOf,
  parseUserAgent,
  validateClientErrorReport,
  type ClientErrorKind,
  type DeviceKind,
} from "./clientErrors.ts";
import { composeOwnerAlert } from "./ownerAlertText.ts";

const ALLOWED_ORIGINS = ["https://app.stayseeai.online", "https://staysee.ru", "https://www.staysee.ru"];
const MAX_BODY_BYTES = 8 * 1024;

export type KeepResult =
  | { stored: false; reason?: string }
  | { stored: true; alert: boolean; installs: number; reports: number; platforms: string[] };

export interface ClientErrorDeps {
  /** Hands the report to the database; throws when the database cannot be reached. */
  keep(report: Record<string, unknown>, device: DeviceKind): Promise<KeepResult>;
  /** Tells the owner (Telegram and mail); a failure here must not fail the report. */
  tellOwner(text: string): Promise<void>;
  now(): Date;
}

function respond(status: number, origin: string | null): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store", "Vary": "Origin" };
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "authorization, apikey, content-type, x-client-info";
  }
  return new Response(null, { status, headers });
}

export async function handleClientErrorReport(req: Request, deps: ClientErrorDeps): Promise<Response> {
  const origin = req.headers.get("origin");
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return respond(403, null);
  if (req.method === "OPTIONS") return respond(204, origin);
  if (req.method !== "POST") return respond(405, origin);

  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return respond(400, origin);
  }
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return respond(413, origin);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return respond(400, origin);
  }
  const clean = validateClientErrorReport(body);
  if (!clean) return respond(400, origin);

  const device = parseUserAgent(req.headers.get("user-agent"));
  const fingerprint = fingerprintOf(clean.kind, clean.message, clean.stack);

  let kept: KeepResult;
  try {
    kept = await deps.keep({ ...clean, fingerprint }, device);
  } catch {
    return respond(503, origin);
  }

  if (kept.stored && kept.alert) {
    try {
      const text = composeOwnerAlert(
        alertPartsForSpike({
          kind: clean.kind as ClientErrorKind,
          message: clean.message,
          route: clean.route,
          installs: kept.installs,
          reports: kept.reports,
          platforms: kept.platforms,
          build: clean.build,
        }),
        deps.now(),
      );
      await deps.tellOwner(text);
    } catch {
      // The report is kept; the alert is lost this time, and the next report of the same kind may bring it back after the hour.
    }
  }
  return respond(204, origin);
}
