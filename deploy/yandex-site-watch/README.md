# Site watcher in Yandex Cloud (outside our own server)

Added 06.12.2026. The server watches itself (hourly memory check, payment monitor, security watch), but a server that is down
completely cannot tell anyone. This small function lives in Yandex Cloud, on different ground, and looks at the site every 5 minutes.

## What it does

Every run (2 checks, one quiet retry each):

1. `GET https://app.stayseeai.online/` must answer 200 and contain the app (`<div id="root"`).
2. `GET https://app.stayseeai.online/supabase/auth/v1/settings` with the public site key must answer 200 with the sign-in settings.

It then writes metrics (`service=custom`, label `component=staysee-site-watch`):

| metric | meaning |
|---|---|
| `staysee_site_ok` | 1 when both checks passed |
| `staysee_site_front_ok` / `staysee_site_auth_ok` | each check alone |
| `staysee_site_watch_heartbeat` | always 1; if it disappears, the watcher itself is broken |

The code keeps no state and sends no messages: Yandex alerts (Monium) decide and notify through the Telegram channel
of the owner. The only key in its settings is the **public** site key (`SUPABASE_ANON_KEY`), which every visitor's browser already carries;
no server key, no database access, no bot token.

If the key is missing, or the metrics are not accepted, the run **fails loudly** (no metric is written), so the "watcher is silent" alert fires
instead of a false "site is down".

## Setup in Yandex Cloud (done once by the person with access)

- Function `staysee-site-watch`: Python 3.12, entry point `index.handler`, 128 MB, timeout 90 s, **only `index.py`** in the archive (not the tests),
  not public. Variables: `SUPABASE_ANON_KEY` (the public key, as in the site build). Optional: `SITE_BASE_URL`, `FOLDER_ID`.
- Service account `staysee-site-watch` with the folder role `monium.metrics.writer` (writing metrics) and nothing else; the timer's invoker
  right `functions.functionInvoker` only on this function.
- Timer: cron `*/5 * * * ? *` (every 5 minutes), target: this function.
- Alerts (names are read by the owner in Telegram, so plain Russian):
  1. «StaySee: сайт не отвечает (проверка снаружи)»: `staysee_site_ok`, aggregation **max** over ~12 minutes, Alarm when below 0.5
     (that is: no run in 12 minutes saw the site alive, about 2 to 3 failed runs in a row). No data: do not alarm (the second alert covers it).
  2. «StaySee: сторож сайта в Яндексе молчит»: `staysee_site_watch_heartbeat`, max over ~15 minutes, Alarm when below 0.5 or no data.
- Notifications: Telegram channel of Monium (bot `@YandexCloudNotify_bot`, linked by the owner with the one-time code); statuses Alarm and OK;
  repeat while Alarm lasts about once an hour. The same channel is also added to the daily backup alerts.

## Cost

About 8 700 calls a month; Cloud Functions has 1 000 000 free calls a month. Metrics and alerts: small (see the backup monitor, about 1 ruble per alert a month).
Not a hard cap.

## Tests

`python -B -I -c "import sys; sys.path.insert(0,'.'); import unittest; unittest.main(module='test_site_watch', argv=['x'])"` in this folder
(also run by `scripts/yandex-site-watch.test.mjs` with the offline tests). No cloud calls.
