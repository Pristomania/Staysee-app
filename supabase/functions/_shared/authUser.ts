/**
 * Resolve the authenticated chat user from a Bearer token.
 * Identity comes only from the injected getUser verifier — never from body alone.
 */

export type AuthDenialReason =
  | "missing_bearer_token"
  | "invalid_token"
  | "user_id_mismatch"
  /** The sign-in service did not answer (overloaded or down): not a fault of the person's token. */
  | "auth_unavailable";

export type ResolveVerifiedChatUserInput = {
  authorizationHeader: string | null;
  requestedUserId: string | undefined;
  getUser: (token: string) => Promise<{
    user: { id: string } | null;
    error: unknown | null;
  }>;
  /** For the pause before the one more try; the tests hand in their own. */
  sleep?: (ms: number) => Promise<void>;
};

export type ResolveVerifiedChatUserResult =
  | {
      ok: true;
      userId: string;
      authToken: string;
    }
  | {
      ok: false;
      status: 401 | 503;
      reason: AuthDenialReason;
    };

function extractBearerToken(authorizationHeader: string | null): string | null {
  if (authorizationHeader == null) return null;
  const header = authorizationHeader.trim();
  if (!header) return null;

  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;

  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

function deny(reason: AuthDenialReason): ResolveVerifiedChatUserResult {
  return reason === "auth_unavailable" ? { ok: false, status: 503, reason } : { ok: false, status: 401, reason };
}

/** An answer of the sign-in service that says it could not do the work (5xx, no connection), not that the token is wrong. */
function isTemporary(error: unknown): boolean {
  const { status, name } = (error ?? {}) as { status?: unknown; name?: unknown };
  return name === "AuthRetryableFetchError" || (typeof status === "number" && (status === 0 || status >= 500));
}

const TRY_AGAIN_AFTER_MS = 300;
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export async function resolveVerifiedChatUser(
  input: ResolveVerifiedChatUserInput,
): Promise<ResolveVerifiedChatUserResult> {
  const authToken = extractBearerToken(input.authorizationHeader);
  if (!authToken) {
    return deny("missing_bearer_token");
  }

  // Until 02.12.2026 any failure here was «invalid token» (401): under load the person saw an error about their own token
  // while the sign-in service was only slow. A service that did not answer is asked once more, then it is «unavailable» (503).
  const sleep = input.sleep ?? pause;
  let verifiedId: string | null = null;
  for (let attempt = 1; attempt <= 2 && verifiedId === null; attempt += 1) {
    let temporary = false;
    try {
      const result = await input.getUser(authToken);
      if (result.error != null) {
        if (!isTemporary(result.error)) return deny("invalid_token");
        temporary = true;
      } else {
        const userId = result.user?.id?.trim();
        if (!userId) return deny("invalid_token");
        verifiedId = userId;
      }
    } catch {
      temporary = true;
    }
    if (verifiedId === null && temporary) {
      if (attempt === 2) return deny("auth_unavailable");
      await sleep(TRY_AGAIN_AFTER_MS);
    }
  }
  if (verifiedId === null) return deny("auth_unavailable");

  if (
    input.requestedUserId !== undefined &&
    input.requestedUserId !== verifiedId
  ) {
    return deny("user_id_mismatch");
  }

  return {
    ok: true,
    userId: verifiedId,
    authToken,
  };
}
