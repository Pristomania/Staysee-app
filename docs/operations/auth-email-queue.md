# Queue for sign-in letters over the sending limit

## What it does

Sign-in letters (confirm email, reset password, magic link) leave through the `auth-email` function and Yandex Postbox. Our own rule is 30 letters per hour and 150 per day (`AUTH_EMAIL_HOURLY_LIMIT`, `AUTH_EMAIL_DAILY_LIMIT`; Postbox itself takes about 200 a day, one per second).

- A slot is free: the letter goes out at once, as before.
- No slot (rule reached, or a young queue already waits): the letter is stored in `public.auth_email_queue` and the person still gets the normal answer. The sender job (`auth-email-drain.py`, every minute) sends it when a slot opens, about an hour after the first letter of that hour.
- The provider refuses a letter (error, not timeout): the letter is queued as well and retried.
- Queue storage fails or the counter fails: the letter goes out directly (the limit is a safety rule, not a reason to lose a letter). A full queue (500) or a timeout answers with the failure as before.

GoTrue has its own hourly letter limit (`GOTRUE_RATE_LIMIT_EMAIL_SENT`, default 30) that answers 429 before our function is reached. It is raised above our rule so that our queue, not GoTrue, decides.

## Rules kept in the database (migration 175)

- Order: while a queued letter younger than 3 hours waits, new letters queue behind it. A waiting letter older than 3 hours means the job is stuck: new letters go out directly again.
- A queued letter holds an address and a sign-in link. It is deleted right after sending, after 24 hours (the links expire anyway) and after 8 failed tries. Failed tries wait 5, 10, 15 ... minutes (at most 30).
- A letter taken by the job is held for 5 minutes, so a crashed run cannot send it twice at once.
- Only `service_role` can read or call anything here. Status shows counts and age only.

## Server installation

Files from `deploy/ru-server` go to `/opt/staysee-auth-email/` (root, `0700`; the script `0700`): `auth-email-drain.py`. Units: `staysee-auth-email-drain.service` and `.timer` into `/etc/systemd/system/`.

The script reads `POSTBOX_SMTP_USER`, `POSTBOX_SMTP_PASSWORD` (and the two limits, if set) from `/opt/staysee-selfhost/deploy/supabase-selfhost/functions.env`. It talks to the database through `docker exec staysee-selfhost-db psql`. It prints only counts and short error classes, never addresses, links or passwords.

Order of a rollout:

1. Apply migration 175 with psql (the functions below call it; without it they fall back to direct sending).
2. Install the script and units, `systemd-analyze verify`, `python3 auth-email-drain.py --status`, then enable only the timer.
3. Build and deploy functions only with `build-functions-checked.sh`.
4. Raise `GOTRUE_RATE_LIMIT_EMAIL_SENT` (backup the compose override first) and recreate only the auth container.

## Checks

- `python3 /opt/staysee-auth-email/auth-email-drain.py --status`: JSON with waiting count, age of the oldest in minutes, letters sent in the last hour and day.
- `journalctl -u staysee-auth-email-drain.service --since "1 hour ago"`: lines like `{"claimed": 2, "sent": 2, "failed": 0}`.
- A queue that keeps growing with `failed` above zero means the mail provider refuses (`smtp_auth`: key; `smtp_refused`: address or provider rule; `smtp_network`: connection).

Rollback: disable the timer; letters over the limit then fail as they did before. Migration 175 only adds tables and functions and can stay.

## Tests

`scripts/auth-email-queue.test.mjs` (real PostgreSQL via PGlite), `supabase/functions/_shared/authEmailHandler.cases.test.ts` (flow), `scripts/auth_email_drain_test.py` (sender, with a local stub mail server), run through `npm run test:offline`.
