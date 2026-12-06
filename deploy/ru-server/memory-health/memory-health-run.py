"""Hourly check that the memory-health-check function answers. Runs on the app's own server.

It moved here from a GitHub Actions schedule on 06.12.2026: every hourly run there was billed as at least a
minute, which is a third of the free monthly allowance of a closed repository.

What it does: calls the production memory-health-check function (the function itself looks at the last two
hours of memory runs and alerts the owner in Telegram). This script only watches the watcher: if the function
does not answer HTTP 200 twice in a row, it tells the owner in Telegram, once per six hours, and tells once
when it answers again. A single failed hour is quiet (a restart or a deployment can cause one).

  --run       the hourly check, with state and owner messages (what the timer starts)
  --dry-run   asks the function for a report only ({"dryRun":true}); no state, no messages

The secret and the Telegram token are read from the functions container, kept in memory, and never printed,
stored or put into a message. The secret travels only to the production address (a redirect is not followed).

Test hooks (never set on the server): STAYSEE_MEMORY_HEALTH_URL, _STATE, _ENV_JSON, _TELEGRAM_BASE,
_RETRY_SECONDS.
"""
import datetime as dt
import json
import os
from pathlib import Path
import re
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.request

URL = os.environ.get('STAYSEE_MEMORY_HEALTH_URL', 'https://app.stayseeai.online/supabase/functions/v1/memory-health-check')
STATE = Path(os.environ.get('STAYSEE_MEMORY_HEALTH_STATE', '/opt/staysee-memory-health/state/state.json'))
TELEGRAM_BASE = os.environ.get('STAYSEE_MEMORY_HEALTH_TELEGRAM_BASE', 'https://api.telegram.org')
RETRY_SECONDS = float(os.environ.get('STAYSEE_MEMORY_HEALTH_RETRY_SECONDS', '10'))
ATTEMPTS = 3
REQUEST_TIMEOUT = 60
FAILURES_BEFORE_CALL = 2
REPEAT_CALL_SECONDS = 6 * 3600


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """A redirect would carry the secret (or the bot token) to another address: never follow one."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def opener():
    return urllib.request.build_opener(NoRedirect(), urllib.request.HTTPSHandler(context=ssl.create_default_context()))


def read_env():
    override = os.environ.get('STAYSEE_MEMORY_HEALTH_ENV_JSON')
    if override is not None:
        return json.loads(override)
    result = subprocess.run(['docker', 'inspect', 'staysee-selfhost-functions', '--format', '{{json .Config.Env}}'],
                            capture_output=True, text=True, timeout=20, check=False)
    if result.returncode:
        raise RuntimeError('cannot read the functions container settings')
    return dict(item.split('=', 1) for item in json.loads(result.stdout) if '=' in item)


def ask_function(secret, body):
    """One call. Returns (http_status or None, short plain reason)."""
    request = urllib.request.Request(URL, data=body.encode(), method='POST',
                                     headers={'X-Health-Secret': secret, 'Content-Type': 'application/json'})
    try:
        with opener().open(request, timeout=REQUEST_TIMEOUT) as response:
            return response.status, response.read(600).decode('utf-8', 'replace')
    except urllib.error.HTTPError as error:
        return error.code, ''
    except Exception as error:  # timeout, refused, DNS, TLS
        return None, type(error).__name__


def check(env, body):
    """Up to three tries; returns (ok, reason in plain words)."""
    secret = env.get('MEMORY_HEALTH_SECRET', '')
    if not secret:
        reason = 'ключ проверки не настроен на сервере (MEMORY_HEALTH_SECRET not configured)'
        print('memory-health: failed:', reason)
        return False, reason
    reason = ''
    for attempt in range(ATTEMPTS):
        status, text = ask_function(secret, body)
        if status == 200:
            print('memory-health: HTTP 200', text[:300].replace('\n', ' '))
            return True, ''
        reason = ('проверка ответила кодом ' + str(status)) if status else 'нет ответа от проверки (' + text + ')'
        print('memory-health: attempt', attempt + 1, 'of', ATTEMPTS, 'failed:', reason)
        if attempt + 1 < ATTEMPTS:
            time.sleep(RETRY_SECONDS)
    return False, reason


def load_state():
    try:
        value = json.loads(STATE.read_text())
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def save_state(state):
    STATE.parent.mkdir(parents=True, exist_ok=True)
    temporary = STATE.with_name(STATE.name + '.tmp')
    flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, 'O_NOFOLLOW', 0)
    descriptor = os.open(str(temporary), flags, 0o600)
    with os.fdopen(descriptor, 'wb') as handle:
        handle.write(json.dumps(state, sort_keys=True).encode())
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(str(temporary), str(STATE))


def moscow(now):
    return dt.datetime.fromtimestamp(now, dt.timezone(dt.timedelta(hours=3))).strftime('%d.%m.%Y %H:%M МСК')


def alert_text(now, reason):
    return ('⚠️ StaySee: проверка памяти беседы не отвечает\n' + moscow(now) + '\n'
            'Что случилось: две проверки подряд (больше часа) не получили ответа — ' + reason + '.\n'
            'Что значит: сама проверка памяти не работает, поэтому о сбоях памяти бот может не сообщить. '
            'Приложение при этом может открываться как обычно.\n'
            'Что сделать: ничего срочного; при ближайшей возможности скажите Claude или Codex: '
            '«проверь проверку памяти на сервере».')


def recovery_text(now):
    return ('StaySee: проверка памяти беседы снова отвечает\n' + moscow(now) + '\n'
            'Что случилось: ранее проверка памяти не отвечала, теперь ответ приходит.\n'
            'Что сделать: ничего.')


def tell_owner(env, text):
    token = env.get('STAYSEE_MEMORY_V3_ALERT_TELEGRAM_BOT_TOKEN', '')
    chat = env.get('STAYSEE_MEMORY_V3_ALERT_TELEGRAM_CHAT_ID', '')
    if not re.fullmatch(r'\d{5,20}:[A-Za-z0-9_-]{20,100}', token) or not re.fullmatch(r'-?[1-9]\d{0,19}', chat):
        print('memory-health: owner chat is not configured, nothing sent')
        return False
    request = urllib.request.Request(TELEGRAM_BASE + '/bot' + token + '/sendMessage', method='POST',
                                     data=json.dumps({'chat_id': chat, 'text': text}).encode(),
                                     headers={'Content-Type': 'application/json'})
    try:
        with opener().open(request, timeout=8) as response:
            return response.status == 200 and json.loads(response.read(16384)).get('ok') is True
    except Exception as error:
        print('memory-health: owner message not delivered:', type(error).__name__)
        return False


def run_hourly(env):
    now = time.time()
    ok, reason = check(env, '{}')
    state = load_state()
    if ok:
        if state.get('alerted') and tell_owner(env, recovery_text(now)):
            state['alerted'] = False
        state['failures'] = 0
        save_state(state)
        return 0
    state['failures'] = int(state.get('failures', 0)) + 1
    due = not state.get('alerted') or now - float(state.get('last_alert', 0)) >= REPEAT_CALL_SECONDS
    if state['failures'] >= FAILURES_BEFORE_CALL and due and tell_owner(env, alert_text(now, reason)):
        state.update(alerted=True, last_alert=now)
    save_state(state)
    return 1


def main(argv):
    if argv[1:] not in (['--run'], ['--dry-run']):
        print('usage: memory-health-run.py --run | --dry-run')
        return 2
    try:
        env = read_env()
    except Exception as error:
        print('memory-health: cannot read settings:', type(error).__name__)
        return 1
    if argv[1] == '--dry-run':
        ok, reason = check(env, '{"dryRun":true}')
        if not ok:
            print('memory-health: not healthy:', reason)
        return 0 if ok else 1
    return run_hourly(env)


if __name__ == '__main__':
    sys.exit(main(sys.argv))
