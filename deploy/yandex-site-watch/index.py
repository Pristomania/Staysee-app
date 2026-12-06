"""Independent "is StaySee alive?" check for Yandex Cloud Functions (written 06.12.2026).

It runs every 5 minutes OUTSIDE our own server, looks at the site and at the sign-in service the way a visitor's browser does, and writes
the result as metrics. Yandex alerts decide when to tell the owner, so this code keeps no state and sends no messages itself.

It holds no secret: the only key it uses is the public Supabase "anon" key, which every visitor's browser already carries inside the site.
Its Yandex rights (runtime token of a dedicated service account) allow writing metrics and nothing else.

Metrics (service=custom): staysee_site_ok (1 = both checks passed), staysee_site_front_ok, staysee_site_auth_ok,
staysee_site_watch_heartbeat (always 1: if it disappears, the checker itself is broken).
"""
import json
import os
import socket
import ssl
import time
from datetime import datetime, timezone
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

DEFAULT_BASE_URL = 'https://app.stayseeai.online'
DEFAULT_FOLDER_ID = 'b1gciufm69fg1h3auk7p'
METRICS_URL = 'https://monitoring.api.cloud.yandex.net/monitoring/v2/data/write'
REQUEST_TIMEOUT = 10  # seconds per request
ATTEMPTS = 2  # one quiet retry: a single dropped packet must not look like an outage
PAUSE = 5  # seconds between the two attempts
MAX_BODY = 262_144  # bytes read from a page, no more
USER_AGENT = 'staysee-site-watch/1'


class _NoRedirect(HTTPRedirectHandler):
    """A redirect is an answer too: the site must answer 200 itself."""

    def redirect_request(self, *args, **kwargs):
        return None


_opener = build_opener(_NoRedirect)


def http_get(url, headers):
    """Returns (status, first bytes of the body). Network errors are raised; HTTP errors are answers."""
    request = Request(url, headers={'User-Agent': USER_AGENT, **headers})
    try:
        with _opener.open(request, timeout=REQUEST_TIMEOUT) as response:
            return response.status, response.read(MAX_BODY)
    except HTTPError as error:
        return error.code, b''


def judge_front(status, body):
    if status != 200:
        return 'http_' + str(status)
    if b'<div id="root"' not in body:
        return 'unexpected_page'
    return None


def judge_auth(status, body):
    if status != 200:
        return 'http_' + str(status)
    try:
        data = json.loads(body)
    except ValueError:
        return 'unexpected_answer'
    if not isinstance(data, dict) or 'external' not in data:
        return 'unexpected_answer'
    return None


def classify(error):
    """A short, safe reason: never the raw exception text (it could carry an address or a key)."""
    inner = getattr(error, 'reason', error)
    if isinstance(error, (socket.timeout, TimeoutError)) or isinstance(inner, (socket.timeout, TimeoutError)):
        return 'timeout'
    if isinstance(error, ssl.SSLError) or isinstance(inner, ssl.SSLError):
        return 'tls_error'
    return 'unreachable'


def run_check(fetch, url, headers, judge, sleep):
    """None when the check passed, otherwise the reason of the last attempt."""
    reason = 'unreachable'
    for attempt in range(ATTEMPTS):
        if attempt:
            sleep(PAUSE)
        try:
            status, body = fetch(url, headers)
            reason = judge(status, body)
        except Exception as error:  # noqa: BLE001 - any failure is a failed check, classified without raw text
            reason = classify(error)
        if reason is None:
            return None
    return reason


def check_site(fetch, anon_key, sleep, base_url=DEFAULT_BASE_URL):
    base = base_url.rstrip('/')
    return {
        'front': run_check(fetch, base + '/', {}, judge_front, sleep),
        'auth': run_check(fetch, base + '/supabase/auth/v1/settings', {'apikey': anon_key}, judge_auth, sleep),
    }


def post_json(url, token, payload):
    request = Request(url, data=json.dumps(payload).encode(), method='POST',
                      headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    with _opener.open(request, timeout=REQUEST_TIMEOUT) as response:
        return json.loads(response.read(1_048_576))


def publish_metrics(token, results, now, folder_id=DEFAULT_FOLDER_ID, post=post_json):
    front_ok = results['front'] is None
    auth_ok = results['auth'] is None
    metrics = [('staysee_site_ok', front_ok and auth_ok), ('staysee_site_front_ok', front_ok),
               ('staysee_site_auth_ok', auth_ok), ('staysee_site_watch_heartbeat', True)]
    body = {'ts': now.astimezone(timezone.utc).isoformat(), 'labels': {'component': 'staysee-site-watch'},
            'metrics': [{'name': name, 'value': int(value)} for name, value in metrics]}
    result = post(METRICS_URL + '?' + urlencode({'folderId': folder_id, 'service': 'custom'}), token, body)
    written = result.get('writtenMetricsCount', result.get('metrics_written', 0))
    if result.get('errorMessage') or int(written) != len(metrics):
        raise RuntimeError('metrics_not_accepted')


def handler(event, context, *, fetch=http_get, publish=None, sleep=time.sleep, now=None):
    now = now or datetime.now(timezone.utc)
    anon_key = os.environ.get('SUPABASE_ANON_KEY', '')
    if not anon_key:
        # A broken checker must be loud (no metric -> the "checker is missing" alert fires), not a quiet "site is down".
        raise RuntimeError('missing_anon_key')
    results = check_site(fetch, anon_key, sleep, os.environ.get('SITE_BASE_URL') or DEFAULT_BASE_URL)
    ok = results['front'] is None and results['auth'] is None
    if publish is None:
        token = context.token['access_token']
        folder_id = os.environ.get('FOLDER_ID') or DEFAULT_FOLDER_ID
        publish = lambda value, at: publish_metrics(token, value, at, folder_id)  # noqa: E731
    try:
        publish(results, now)
    except HTTPError as error:
        raise RuntimeError('metric_http_' + str(error.code)) from None
    except RuntimeError:
        raise
    except Exception:  # noqa: BLE001
        raise RuntimeError('metric_write_failed') from None
    print('site_ok=' + str(int(ok)) + ' front=' + str(results['front']) + ' auth=' + str(results['auth']))
    return {'statusCode': 200, 'body': json.dumps({'site_ok': ok, 'front': results['front'], 'auth': results['auth']})}
