# Queue for sign-in letters over the sending limit

## What it does

Sign-in letters (confirm email, reset password, magic link, email change, code) leave through the `auth-email` function and Yandex Postbox. Our own rule is 30 letters per hour and 150 per day. Postbox itself takes about 200 a day, one per second.

- A slot is free: the letter goes out at once, as before.
- No slot (rule reached, or a young queue already waits): the letter is stored in `public.auth_email_queue`; the person still gets the normal answer. The sender job sends it when a slot opens, about an hour after the first letter of that hour.
- The provider refuses a letter (error, not timeout): the letter is queued as well and retried.
- Queue storage fails or the counter fails: the letter goes out directly (the limit is a safety rule, not a reason to lose a letter). A full queue (500) or a timeout answers with the failure as before.

GoTrue has its own hourly letter limit (`GOTRUE_RATE_LIMIT_EMAIL_SENT`, default 30) that answers 429 before our function is reached. It is raised above our rule so that our queue, not GoTrue, decides.

## What the person sees and gets

1. **A notice on the screen.** After «register» and «forgot password» the screen asks the database `auth_email_delay_hint()`: 0 means nothing waits; otherwise the minutes the last waiting letter may wait. The screen then says «Сейчас писем много. Письмо придёт с задержкой — примерно через 45 минут. Повторять запрос не нужно — оно придёт само.» After «register» the notice stands on the «Проверьте почту» card of the sign-in screen (the address is filled in); after «forgot password» it stays on that screen. Without a delay the card says that the letter went out, and the old text is shown on the recovery screen. The answer is the same for everyone, is a bare number, and holds no address, no count and no sign of any account. A failed or slow question (2.5 s) means no notice, never an error for registration.
2. **A service letter if the letter never goes out.** A sign-in letter older than 24 hours or after 8 failed tries is removed from the queue. For `signup`, `recovery`, `magiclink`, `email_change` and `reauthentication` it leaves a notice with only the address and the kind (the link is gone). The job sends: «Мы не смогли отправить вам письмо для … Пожалуйста, повторите попытку: откройте StaySee AI по ссылке ниже и запросите письмо ещё раз — на экране входа или в кабинете, если вы уже вошли.» plus the link to the app and the support address. A notice that fails is tried 3 times (10 and 20 minutes apart), then dropped, so a person is told once at most. Security letters and «room deleted» letters get no notice.

3. **The minute of the request in the subject.** Every sign-in letter's subject ends with the Moscow time of the request, for example «Восстановление пароля StaySee (05.12, 04:14 МСК)». Before, two requests had one subject, Gmail folded them into one conversation and hid the second letter behind «показать цитируемый текст» (acceptance 05.12.2026). A queued letter keeps the minute of the request, not of the sending. The heading inside the letter and its text do not carry it. Whether Gmail now keeps the letters apart is to be seen on a real mailbox.

## Rules kept in the database (migration 175)

- **One place for the limits:** `public.auth_email_settings` (one row: `hourly_limit` 30, `daily_limit` 150, `notice_hourly_limit` 20). The function, the sender job and the delay hint all read it. Change it with `update public.auth_email_settings set hourly_limit = 40;` — no new release.
- Order: while a queued letter younger than 3 hours waits, new letters queue behind it. A waiting letter older than 3 hours means the job is stuck: new letters go out directly again.
- A queued letter holds an address and a sign-in link: it is deleted right after sending, after 24 hours (the links expire anyway) and after 8 failed tries. Failed tries wait 5, 10, 15 ... minutes (at most 30). A letter that is being sent (held for 5 minutes by the job) is never dropped under it.
- A letter taken by the job is held for 5 minutes, so a crashed run cannot send it twice at once.
- Service notices have their own cap (20 an hour) and are counted in the same ledger.
- Only `service_role` can read the tables or call the job functions. The only function open to the browser (`anon`, `authenticated`) is `auth_email_delay_hint()`. Status (`--status`) shows counts and age only.

## Server installation

Files from `deploy/ru-server` go to `/opt/staysee-auth-email/` (root, `0700`): `auth-email-drain.py`. Units: `staysee-auth-email-drain.service` and `.timer` into `/etc/systemd/system/`.

The script reads `POSTBOX_SMTP_USER` and `POSTBOX_SMTP_PASSWORD` from `/opt/staysee-selfhost/deploy/supabase-selfhost/functions.env`, and talks to the database through `docker exec staysee-selfhost-db psql`. It prints only counts and short error classes, never addresses, links or passwords.

Order of a rollout:

1. Apply migration 175 with psql (the function calls it; without it the letters go out directly, as before).
2. Install the script and units, `systemd-analyze verify`, `python3 auth-email-drain.py --status`, then enable only the timer.
3. Build and deploy functions only with `build-functions-checked.sh` (check its exit code directly).
4. Raise `GOTRUE_RATE_LIMIT_EMAIL_SENT` (backup the compose override first) and recreate only the auth container.
5. Publish the site (the two screens). Check as a visitor who is not signed in: `POST /rest/v1/rpc/auth_email_delay_hint` with the public key answers `0`.
6. One real letter to a mailbox the owner gives; then a forced queue test (set `hourly_limit` to 1, request two letters, see the second wait, the notice on the screen, the letter arrive; set the limit back to 30).

## Checks

- `python3 /opt/staysee-auth-email/auth-email-drain.py --status`: JSON with waiting count, age of the oldest in minutes, letters sent in the last hour and day, notices waiting.
- `journalctl -u staysee-auth-email-drain.service --since "1 hour ago"`: lines like `{"claimed": 2, "sent": 2, "failed": 0, "notices_sent": 0, "notices_failed": 0}`.
- A queue that keeps growing with `failed` above zero means the mail provider refuses (`smtp_auth`: key; `smtp_refused`: address or provider rule; `smtp_network`: connection).

Rollback: disable the timer; letters over the limit then wait without being sent (they are deleted after 24 hours and notices are not sent) — also switch `hourly_limit` high, or revert the function to the previous build, so letters go out directly again. Migration 175 only adds tables and functions and can stay.

## Tests

`scripts/auth-email-queue.test.mjs` (real PostgreSQL via PGlite: slots, order, retries, notices, the hint, rights), `supabase/functions/_shared/authEmailHandler.cases.test.ts` (flow and letter kinds), `scripts/auth_email_drain_test.py` (sender and notices, with a local stub mail server), `src/lib/authMailDelay.cases.test.ts` and `scripts/auth-mail-delay-wiring.test.mjs` (the screens), all run through `npm run test:offline`.
