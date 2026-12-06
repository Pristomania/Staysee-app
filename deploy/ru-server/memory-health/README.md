# Hourly memory-health check (on the server)

Moved here from a GitHub Actions schedule on 06.12.2026 (an hourly GitHub run is billed as at least a minute: 720 minutes a month).

- `memory-health-run.py --run` is what the timer starts: it calls the production `memory-health-check` function
  (the function itself looks at the last two hours of memory runs and alerts the owner in Telegram). This script only
  watches the watcher: two failed hours in a row call the owner once per six hours, and one message tells when it answers again.
- `memory-health-run.py --dry-run` asks for a report only; no state, no messages. Safe to run by hand any time.
- Files on the server: `/opt/staysee-memory-health/memory-health-run.py` (mode 600), `/opt/staysee-memory-health/state/`,
  units `staysee-memory-health.service` and `.timer` in `/etc/systemd/system/` (minute 17 of every hour, UTC).
- The secret and the Telegram token are read from the functions container (`docker inspect`), never stored or printed.
- Check: `systemctl list-timers staysee-memory-health.timer`, `journalctl -u staysee-memory-health.service -n 20`.
- GitHub keeps one dry-run a day (`.github/workflows/memory-health.yml`) as the only look from outside the server.
- Tested by `scripts/memory-health-monitor.test.mjs` against a made-up function and a made-up Telegram.
