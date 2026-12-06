#!/usr/bin/env python3
"""Tells the owner in Telegram when a new person has finished signing up.

Runs from a systemd timer once a minute. "Finished signing up" means the person confirmed the e-mail address
(auth.users.email_confirmed_at is set). Accounts that carry a technical label (the owner, the site checker, test
accounts) are skipped; an account with no label counts as a person.

The message holds only numbers and the time. It never holds an e-mail address, a name or an id: Telegram is a foreign
service and the people's data stays in Russia.

  --run      look for new people and send one message if there are any (the timer calls this)
  --status   print the numbers and the saved position, send nothing
  --hello    send a one-line test message to the chat, to check the bot and the chat number

The bot token and the chat number live in /opt/staysee-registration-notify/notify.env (root only, not in git):
  STAYSEE_REGISTRATION_BOT_TOKEN=...
  STAYSEE_REGISTRATION_CHAT_ID=...
The saved position lives next to it in state.json. The first run only remembers the position and sends nothing, so the
people who registered before are not announced.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

sys.dont_write_bytecode = True

DATABASE = ['docker', 'exec', '-i', 'staysee-selfhost-db', 'psql', '-X', '-U', 'postgres', '-d', 'postgres', '-At',
            '-v', 'ON_ERROR_STOP=1']
HOME = '/opt/staysee-registration-notify'
ENV_FILE = HOME + '/notify.env'
STATE_FILE = HOME + '/state.json'
MOSCOW = timezone(timedelta(hours=3))
LOOKBACK = timedelta(minutes=10)  # a row that committed a little late is still found; the saved ids stop a second message
KEEP_IDS = timedelta(days=2)
TOKEN = re.compile(r'^\d{5,20}:[A-Za-z0-9_-]{20,100}$')
CHAT = re.compile(r'^-?[1-9]\d{0,19}$')
UUID = re.compile(r'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', re.I)
STAMP = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$')

# People who finished signing up (technical accounts are left out). One line of JSON comes back.
SQL = """
with person as (
  select u.id, u.email_confirmed_at as at
  from auth.users u
  left join public.account_label_assignments a on a.user_id = u.id
  left join public.account_labels l on l.key = a.label_key
  where u.email_confirmed_at is not null and coalesce(l.cost_class, 'user') = 'user'
)
select json_build_object(
  'now', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"+00"'),
  'total', (select count(*) from person),
  'day', (select count(*) from person where at > now() - interval '24 hours'),
  'fresh', coalesce((select json_agg(json_build_object(
      'id', id, 'at', to_char(at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"+00"')) order by at)
    from person where at > :'since'::timestamptz), '[]'::json)
);
"""


def read_env(path):
    values = {}
    with open(path, encoding='utf-8') as handle:
        for line in handle:
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            key, value = line.split('=', 1)
            values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def parse_stamp(value):
    if not isinstance(value, str) or not STAMP.match(value):
        raise ValueError('bad_timestamp')
    if re.search(r'[+-]\d{2}$', value):
        value += ':00'
    return datetime.fromisoformat(value)


def iso(moment):
    return moment.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%f+00:00')


def ask_database(since):
    """Counts and the people who confirmed after `since` (a moment, UTC)."""
    result = subprocess.run(DATABASE + ['-v', 'since=' + iso(since)], input=SQL, capture_output=True, text=True, timeout=30)
    if result.returncode != 0:
        raise RuntimeError('database_error')
    data = json.loads(result.stdout.strip().splitlines()[-1])
    fresh = []
    for row in data['fresh']:
        if not UUID.match(str(row['id'])):
            raise ValueError('bad_id')
        fresh.append({'id': str(row['id']).lower(), 'at': parse_stamp(row['at'])})
    return {'now': parse_stamp(data['now']), 'total': int(data['total']), 'day': int(data['day']), 'fresh': fresh}


def people(n):
    """'1 человек', '2 человека', '5 человек'."""
    n = abs(int(n))
    if n % 10 == 1 and n % 100 != 11:
        return '%d человек' % n
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return '%d человека' % n
    return '%d человек' % n


def message(new_count, total, day, moment):
    when = moment.astimezone(MOSCOW).strftime('%d.%m %H:%M')
    head = ('Новая регистрация в StaySee.' if new_count == 1
            else 'Новых регистраций в StaySee: %d.' % new_count)
    return '%s\nВсего людей: %d, за сутки: %d.\nВремя по Москве: %s.' % (head, total, day, when)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None  # never follow a redirect with the bot token


def send(env, text):
    token = env.get('STAYSEE_REGISTRATION_BOT_TOKEN', '')
    chat = env.get('STAYSEE_REGISTRATION_CHAT_ID', '')
    if not TOKEN.match(token) or not CHAT.match(chat):
        raise RuntimeError('telegram_not_configured')
    request = urllib.request.Request(
        'https://api.telegram.org/bot' + token + '/sendMessage',
        data=json.dumps({'chat_id': chat, 'text': text, 'disable_web_page_preview': True}).encode(),
        headers={'Content-Type': 'application/json'}, method='POST')
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=12) as response:
            body = json.loads(response.read().decode('utf-8'))
    except urllib.error.HTTPError as error:
        raise RuntimeError('telegram_http_%d' % error.code)  # the token is never in the message
    except (urllib.error.URLError, TimeoutError, ValueError):
        raise RuntimeError('telegram_unreachable')
    if body.get('ok') is not True:
        raise RuntimeError('telegram_refused')


def load_state(path):
    try:
        with open(path, encoding='utf-8') as handle:
            raw = json.load(handle)
        since = parse_stamp(raw['since'])
        seen = {k: parse_stamp(v) for k, v in raw.get('seen', {}).items() if UUID.match(k)}
        return {'since': since, 'seen': seen}
    except FileNotFoundError:
        return None


def save_state(path, state):
    payload = json.dumps({'since': iso(state['since']), 'seen': {k: iso(v) for k, v in state['seen'].items()}})
    directory = os.path.dirname(path)
    handle, temporary = tempfile.mkstemp(dir=directory, prefix='.state-')
    try:
        with os.fdopen(handle, 'w', encoding='utf-8') as out:
            out.write(payload)
        os.chmod(temporary, 0o600)
        os.replace(temporary, path)
    except BaseException:
        if os.path.exists(temporary):
            os.unlink(temporary)
        raise


def run_once(env, state, ask, deliver):
    """One pass. Returns (new_state, number_announced). Raises when the message could not go: the state is not saved then."""
    if state is None:
        first = ask(datetime.now(timezone.utc) + timedelta(days=1))  # nothing is "new" yet: only learn the time
        return {'since': first['now'], 'seen': {}}, 0
    seen = dict(state['seen'])
    found = ask(state['since'] - LOOKBACK)
    new = [row for row in found['fresh'] if row['id'] not in seen]
    since = state['since']
    if new:
        deliver(env, message(len(new), found['total'], found['day'], found['now']))
        for row in new:
            seen[row['id']] = row['at']
            since = max(since, row['at'])
    # Forget old ids; they cannot come back inside the look-back window.
    seen = {k: v for k, v in seen.items() if v > found['now'] - KEEP_IDS}
    return {'since': since, 'seen': seen}, len(new)


def main(argv):
    mode = argv[1] if len(argv) > 1 else ''
    if mode not in ('--run', '--status', '--hello'):
        print(__doc__)
        return 2
    env = read_env(ENV_FILE)
    if mode == '--hello':
        send(env, 'StaySee: проверка связи. Сообщения о регистрациях будут приходить сюда.')
        print('sent')
        return 0
    if mode == '--status':
        state = load_state(STATE_FILE)
        counts = ask_database(datetime.now(timezone.utc) + timedelta(days=1))
        print(json.dumps({'total_people': counts['total'], 'last_day': counts['day'],
                          'position_saved': state is not None,
                          'chat_set': bool(CHAT.match(env.get('STAYSEE_REGISTRATION_CHAT_ID', ''))),
                          'token_set': bool(TOKEN.match(env.get('STAYSEE_REGISTRATION_BOT_TOKEN', '')))}))
        return 0
    state = load_state(STATE_FILE)
    if not CHAT.match(env.get('STAYSEE_REGISTRATION_CHAT_ID', '')):
        if state is None:  # still remember the position, so the people who come before the chat is set are announced later
            save_state(STATE_FILE, run_once(env, None, ask_database, send)[0])
        print('chat not set yet; nothing was sent')
        return 0
    try:
        new_state, announced = run_once(env, state, ask_database, send)
    except RuntimeError as error:
        print('failed: %s' % error)  # the next minute tries again; the position was not moved
        return 1
    save_state(STATE_FILE, new_state)
    print('announced=%d' % announced if state else 'position saved')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
