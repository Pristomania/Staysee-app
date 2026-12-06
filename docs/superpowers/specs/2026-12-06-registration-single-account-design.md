# Single-account registration window

Owner explicitly requests registration only for one specified test mailbox, repeatedly reset/tested by the owner and Claude. The mailbox is private operational configuration, never a repository constant. Existing sign-in/recovery/confirmation stays available. Do not delete/reset any account in this change or interrupt Claude's account test without separate coordination.

## Approach

Use the existing private Auth gateway, not a browser-only restriction, a broad time window, or pre-created fake signup. Add `closed` (safe default), `restricted` (exact normalized email), `open` modes. Production is restricted; retain the existing overall Auth window/timer and all secrets. Future public launch requires explicitly open gateway AND enabled GoTrue signup.

Restrict all creation-capable email routes: signup, otp, magiclink. Only OTP's explicit own `create_user:false` is login-only and remains available to other existing accounts; legacy magiclink has no exemption. Missing/null/string-false means creation-capable. Signup always requires allowed mailbox even if `create_user:false`. Reject case aliases for protected fields and non-ASCII top-level keys rather than letting Go's case-insensitive decoder override checked values. Nested user metadata remains unrestricted. Existing ambiguous-path rejection prevents normalization bypass. CAPTCHA and its replay/host checks remain mandatory for allowed signup; denied signup returns generic signup_disabled without exposing the mailbox. Disabled/invalid configuration fails closed only for creation, not ordinary password login/recovery/verify. Confirm other external/anonymous providers are disabled in production before claiming sole mailbox restriction.

Persist STAYSEE_SIGNUP_MODE and STAYSEE_SIGNUP_EMAIL only in private Compose .env; the standard gateway override passes both with safe closed/empty defaults. Back up that file and compare every unrelated env field before gateway-only recreation. The public repository contains no real mailbox.

Do not change payment configuration, signup-consent semantics or model behavior. Financial audit findings need separate owner approval before repair. Gate is independently tested and reviewed; complete CI before integration, narrow deployment with backup/CAS/effective env comparison, preserve unchanged auth/functions containers and timer. Live probes must use intrinsically invalid synthetic payloads and no valid CAPTCHA: no accounts or emails created.
