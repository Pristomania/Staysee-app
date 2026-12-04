# Billing mail recipient visibility

Approved owner scope05.12.2026: the restricted billing worker may read only already granted ID/email columns for recipients of queued mail, never passwords/chats/memory.

Live readiness found `auth.users` RLS enabled but no worker/public SELECT policy. A column grant alone therefore returned no rows. This pre-existing gap affects both reminders and older customer billing notices; SMTP transport success alone could not reveal it.

Migration174 adds a SELECT policy only, with no grants/role attributes: a customer_email notice must be undelivered, have a non-null current lease token, an unexpired lease and attempt1–20; recipient profile must not be deleted. No lease, expired/delivered notice or owner-only channel reveals an auth row. Existing SELECT(id,email) grant still rejects password columns and all writes. Worker has no direct outbox writes; only the existing controlled claim function creates a lease.

Ordinary application postgres cannot SET ROLE to this restricted login in production; do not broaden membership just to test it. Use its already configured login with password only in ephemeral process memory, or offline role fixtures. An unrelated technical user being hidden is expected, not proof that the email SELECT grant is broken.

Rollout: verify auth.users RLS/owner and absence of this policy, back up policy metadata, apply only174 transaction with an authorized owning/admin role. Do not disable RLS, grant new columns, rotate credentials, restart functions or trigger a billing cycle. Revoke by dropping only this named policy; doing so blocks customer mail again. Preserve all unrelated policies.
