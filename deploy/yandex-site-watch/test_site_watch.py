"""Tests of the site watcher. No cloud calls: a made-up site answers on 127.0.0.1, metrics go to a list."""
import json
import os
import socket
import ssl
import threading
import unittest
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.error import HTTPError, URLError

import index

KEY = 'public-anon-key-for-the-test-0123456789'
NOW = datetime(2026, 12, 6, 12, 0, 0, tzinfo=timezone.utc)
FRONT_OK = (200, b'<!doctype html><html><body><div id="root"></div></body></html>')
AUTH_OK = (200, json.dumps({'external': {'google': False}, 'disable_signup': True}).encode())


def make_fetch(front, auth, log=None):
    """front/auth: one answer, an Exception, or a list of them (one per attempt)."""
    plans = {'/': list(front) if isinstance(front, list) else [front],
             '/supabase/auth/v1/settings': list(auth) if isinstance(auth, list) else [auth]}

    def fetch(url, headers):
        path = url.split('stayseeai.online', 1)[1]
        if log is not None:
            log.append((path, dict(headers)))
        queue = plans[path]
        step = queue.pop(0) if len(queue) > 1 else queue[0]
        if isinstance(step, Exception):
            raise step
        return step
    return fetch


def run(front=FRONT_OK, auth=AUTH_OK, env_key=KEY, publish_error=None, log=None):
    published, naps = [], []

    def publish(results, at):
        if publish_error:
            raise publish_error
        published.append(dict(results))

    old = os.environ.get('SUPABASE_ANON_KEY')
    if env_key is None:
        os.environ.pop('SUPABASE_ANON_KEY', None)
    else:
        os.environ['SUPABASE_ANON_KEY'] = env_key
    try:
        answer = index.handler({}, None, fetch=make_fetch(front, auth, log), publish=publish, sleep=naps.append, now=NOW)
    finally:
        if old is None:
            os.environ.pop('SUPABASE_ANON_KEY', None)
        else:
            os.environ['SUPABASE_ANON_KEY'] = old
    return json.loads(answer['body']), published, naps


class JudgingTests(unittest.TestCase):
    def test_healthy_site_is_ok_and_does_not_sleep(self):
        body, published, naps = run()
        self.assertEqual(body, {'site_ok': True, 'front': None, 'auth': None})
        self.assertEqual(published, [{'front': None, 'auth': None}])
        self.assertEqual(naps, [])

    def test_a_single_dropped_request_is_retried_quietly(self):
        body, _, naps = run(front=[TimeoutError(), FRONT_OK])
        self.assertTrue(body['site_ok'])
        self.assertEqual(naps, [index.PAUSE])

    def test_site_down_after_both_attempts_is_reported_with_a_reason(self):
        body, published, naps = run(front=(503, b''))
        self.assertEqual(body, {'site_ok': False, 'front': 'http_503', 'auth': None})
        self.assertEqual(published[0]['front'], 'http_503')
        self.assertEqual(naps, [index.PAUSE])

    def test_login_service_down_alone_is_not_hidden_by_a_healthy_front_page(self):
        body, _, _ = run(auth=(502, b''))
        self.assertEqual(body, {'site_ok': False, 'front': None, 'auth': 'http_502'})

    def test_a_page_that_is_not_our_app_is_a_failure_even_with_200(self):
        body, _, _ = run(front=(200, b'<html>Welcome to nginx!</html>'))
        self.assertEqual(body['front'], 'unexpected_page')
        body, _, _ = run(auth=(200, b'<html>maintenance</html>'))
        self.assertEqual(body['auth'], 'unexpected_answer')
        body, _, _ = run(auth=(200, b'{"hello": 1}'))
        self.assertEqual(body['auth'], 'unexpected_answer')

    def test_network_failures_get_short_safe_reasons(self):
        reasons = {
            'timeout': socket.timeout('timed out secret-address'),
            'tls_error': URLError(ssl.SSLCertVerificationError('certificate has expired')),
            'unreachable': URLError(ConnectionRefusedError('refused')),
        }
        for expected, error in reasons.items():
            body, _, _ = run(front=error)
            self.assertEqual(body['front'], expected)
            self.assertNotIn('secret-address', json.dumps(body))

    def test_the_public_key_is_sent_to_the_login_service_only_and_never_returned(self):
        seen = []
        run(log=seen)
        front_headers = [h for p, h in seen if p == '/'][0]
        auth_headers = [h for p, h in seen if p != '/'][0]
        self.assertNotIn('apikey', front_headers)
        self.assertEqual(auth_headers['apikey'], KEY)
        body, _, _ = run(auth=(401, b'{"message":"' + KEY.encode() + b'"}'))
        self.assertNotIn(KEY, json.dumps(body))


class BrokenCheckerTests(unittest.TestCase):
    def test_missing_key_is_loud_and_publishes_nothing(self):
        with self.assertRaisesRegex(RuntimeError, 'missing_anon_key'):
            run(env_key=None)

    def test_failed_publishing_is_an_error_not_a_healthy_answer(self):
        with self.assertRaisesRegex(RuntimeError, 'metric_write_failed'):
            run(publish_error=OSError('boom'))
        with self.assertRaisesRegex(RuntimeError, 'metric_http_403'):
            run(publish_error=HTTPError('u', 403, 'no', {}, None))

    def test_metrics_are_written_with_the_expected_names_and_values(self):
        sent = []

        def post(url, token, payload):
            sent.append((url, token, payload))
            return {'writtenMetricsCount': 4}

        index.publish_metrics('iam-token', {'front': None, 'auth': 'http_502'}, NOW, 'folder1', post)
        url, token, payload = sent[0]
        self.assertIn('folderId=folder1', url)
        self.assertIn('service=custom', url)
        self.assertEqual(token, 'iam-token')
        self.assertEqual({m['name']: m['value'] for m in payload['metrics']},
                         {'staysee_site_ok': 0, 'staysee_site_front_ok': 1, 'staysee_site_auth_ok': 0,
                          'staysee_site_watch_heartbeat': 1})
        self.assertEqual(payload['ts'], '2026-12-06T12:00:00+00:00')

    def test_metrics_the_cloud_did_not_accept_are_not_a_success(self):
        for answer in ({'writtenMetricsCount': 2}, {'errorMessage': 'bad'}, {}):
            with self.assertRaisesRegex(RuntimeError, 'metrics_not_accepted'):
                index.publish_metrics('t', {'front': None, 'auth': None}, NOW, 'f', lambda u, t, p: answer)


class RealHttpTests(unittest.TestCase):
    """The real urllib path against a local server: redirects, bodies, headers."""

    @classmethod
    def setUpClass(cls):
        cls.seen = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                type(self).outer.seen.append((self.path, self.headers.get('apikey')))
                if self.path == '/':
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(b'<div id="root"></div>')
                elif self.path == '/supabase/auth/v1/settings':
                    ok = self.headers.get('apikey') == KEY
                    self.send_response(200 if ok else 401)
                    self.end_headers()
                    self.wfile.write(json.dumps({'external': {}}).encode() if ok else b'{}')
                else:
                    self.send_response(302)
                    self.send_header('Location', '/')
                    self.end_headers()

        Handler.outer = cls
        cls.server = HTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.base = 'http://127.0.0.1:%d' % cls.server.server_port

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def test_real_requests_pass_when_the_site_answers_properly(self):
        results = index.check_site(index.http_get, KEY, lambda s: None, self.base)
        self.assertEqual(results, {'front': None, 'auth': None})
        self.assertIn(('/supabase/auth/v1/settings', KEY), self.seen)

    def test_wrong_key_makes_the_login_check_fail(self):
        results = index.check_site(index.http_get, 'wrong', lambda s: None, self.base)
        self.assertEqual(results['auth'], 'http_401')

    def test_a_redirect_is_not_followed_it_is_a_failure(self):
        status, _ = index.http_get(self.base + '/elsewhere', {})
        self.assertEqual(status, 302)

    def test_a_closed_port_is_unreachable_not_a_crash(self):
        results = index.check_site(index.http_get, KEY, lambda s: None, 'http://127.0.0.1:9')
        self.assertEqual(results, {'front': 'unreachable', 'auth': 'unreachable'})


if __name__ == '__main__':
    unittest.main()
