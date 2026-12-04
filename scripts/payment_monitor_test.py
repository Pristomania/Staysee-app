"""Offline behavior tests; no Docker, SMTP, Telegram or provider calls."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
import sys
from unittest.mock import patch

sys.dont_write_bytecode = True

SOURCE = Path(__file__).resolve().parents[1] / 'deploy/ru-server/payment-monitor-run.py'
spec = importlib.util.spec_from_file_location('payment_monitor', SOURCE)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
FORM = '<html><div id="app"></div><script>{"invoiceId":"fixture","error":null}; const paymentMethods=[];</script></html>'


class PolicyTests(unittest.TestCase):
    def test_http200_provider_error_is_rejected(self):
        self.assertEqual(m.classify(200, 'https://auth.robokassa.ru/Merchant/Index.aspx',
                                    '{"error":{"code":29,"message":"SECRET"}}'), 'signature_rejected')

    def test_actual_form_location_is_healthy_but_arbitrary_html_is_unknown(self):
        self.assertEqual(m.classify(200, 'https://auth.robokassa.ru/Merchant/Index/abc-123', FORM), 'healthy')
        self.assertEqual(m.classify(200, 'https://auth.robokassa.ru/Merchant/Index.aspx', '<html>other</html>'), 'unknown')
        self.assertEqual(m.classify(200, 'https://evil.test/Merchant/Index/abc', 'form'), 'unknown')
        self.assertEqual(m.classify(503, 'https://auth.robokassa.ru/Merchant/Index/abc', 'form'), 'unavailable')

    def test_oversize_or_conflicting_error_never_healthy(self):
        self.assertEqual(m.classify(200, 'https://auth.robokassa.ru/Merchant/Index/abc', 'x' * 262145), 'unknown')
        self.assertEqual(m.classify(200, 'https://auth.robokassa.ru/Merchant/Index/abc', '{"error":{"code":29}}'), 'signature_rejected')

    def test_unknown_or_empty_content_at_valid_form_url_is_not_healthy(self):
        for body in ('', '<html>Temporarily unavailable</html>', '<div id="app"></div>', '{"error":null}'):
            self.assertEqual(m.classify(200, 'https://auth.robokassa.ru/Merchant/Index/abc', body), 'unknown')

    def test_confirmed_error_alerts_immediately_and_each_channel_retries_independently(self):
        state = {}
        calls = []
        def send(channel, text):
            calls.append((channel, text))
            return channel == 'telegram'
        m.update(state, 'form', 'signature_rejected', 1000, send)
        self.assertEqual([x[0] for x in calls], ['email', 'telegram'])
        calls.clear()
        m.update(state, 'form', 'signature_rejected', 1300, send)
        self.assertEqual([x[0] for x in calls], ['email'])
        self.assertNotIn('SECRET', json.dumps(state))

    def test_uncertain_failure_requires_two_samples_and_restart_preserves_suppression(self):
        state = {}
        calls = []
        send = lambda channel, text: calls.append(channel) or True
        m.update(state, 'form', 'unavailable', 1000, send)
        self.assertEqual(calls, [])
        m.update(state, 'form', 'unavailable', 1300, send)
        self.assertEqual(calls, ['email', 'telegram'])
        state = json.loads(json.dumps(state))
        calls.clear()
        m.update(state, 'form', 'unavailable', 1600, send)
        self.assertEqual(calls, [])
        m.update(state, 'form', 'unavailable', 5000, send)
        self.assertEqual(calls, ['email', 'telegram'])

    def test_skipped_does_not_clear_incident_or_emit_false_recovery(self):
        state = {}
        calls = []
        send = lambda channel, text: calls.append(text) or True
        m.update(state, 'form', 'signature_rejected', 1000, send)
        calls.clear()
        m.update(state, 'form', 'skipped', 1300, send)
        self.assertEqual(calls, [])
        m.update(state, 'form', 'healthy', 1600, send)
        self.assertEqual(len(calls), 2)
        self.assertTrue(all('восстановлена' in text for text in calls))
        calls.clear()
        m.update(state, 'form', 'healthy', 1900, send)
        self.assertEqual(calls, [])

    def test_failed_recovery_channel_is_retried(self):
        state = {}
        m.update(state, 'form', 'signature_rejected', 1000, lambda c, t: True)
        m.update(state, 'form', 'healthy', 1300, lambda c, t: c == 'telegram')
        calls = []
        m.update(state, 'form', 'healthy', 1600, lambda c, t: calls.append(c) or True)
        self.assertEqual(calls, ['email'])

    def test_two_different_uncertain_failures_still_raise_an_alert(self):
        state = {}
        calls = []
        send = lambda channel, text: calls.append(channel) or True
        m.update(state, 'form', 'unavailable', 1000, send)
        m.update(state, 'form', 'unknown', 1300, send)
        self.assertEqual(calls, ['email', 'telegram'])
        calls.clear()
        m.update(state, 'form', 'unavailable', 1600, send)
        self.assertEqual(calls, [])

    def test_bad_code_or_identifier_never_enters_message(self):
        self.assertRaises(ValueError, m.message, 'TOKEN_SECRET', 1000, None)
        text = m.message('signature_rejected', 1000, 'TOKEN_SECRET')
        self.assertNotIn('TOKEN_SECRET', text)
        self.assertIn('29', text)

    def test_state_saved_after_each_channel_not_only_end(self):
        snapshots = []
        state = {}
        m.update(state, 'form', 'signature_rejected', 1000, lambda c, t: True,
                 save=lambda: snapshots.append(json.loads(json.dumps(state))))
        self.assertTrue(any(x['form']['pending'] and x['form']['pending'][0]['delivered'].get('email') and not x['form']['pending'][0]['delivered'].get('telegram') for x in snapshots))

    def test_expired_order_still_retries_previously_failed_email(self):
        state = {}
        m.update(state, 'form', 'signature_rejected', 1000, lambda c, t: c == 'telegram')
        calls = []
        m.update(state, 'form', 'skipped', 1300, lambda c, t: calls.append(c) or True)
        self.assertEqual(calls, ['email'])

    def test_recovery_does_not_discard_undelivered_failure(self):
        state = {}
        m.update(state, 'form', 'signature_rejected', 1000, lambda c, t: c == 'telegram')
        calls = []
        m.update(state, 'form', 'healthy', 1300, lambda c, t: calls.append((c, '29' in t)) or True)
        self.assertEqual(calls, [('email', True), ('email', False), ('telegram', False)])

    def test_no_recovery_alert_for_below_threshold_failure(self):
        state = {}
        calls = []
        send = lambda c, t: calls.append(c) or True
        m.update(state, 'form', 'unknown', 1000, send)
        m.update(state, 'form', 'healthy', 1300, send)
        self.assertEqual(calls, [])

    def test_new_incident_after_recovery_not_lost_while_email_is_offline(self):
        state = {}
        calls = []
        def send(c, text):
            if c == 'telegram':
                calls.append('29' in text)
            return c == 'telegram'
        m.update(state, 'form', 'signature_rejected', 1000, send)
        m.update(state, 'form', 'healthy', 1300, send)
        m.update(state, 'form', 'signature_rejected', 1600, send)
        self.assertEqual(calls, [True, False, True])

    def test_delivery_exception_does_not_skip_other_channel(self):
        calls = []
        def send(channel, text):
            calls.append(channel)
            if channel == 'email':
                raise RuntimeError('SMTP_SECRET')
            return True
        state = {}
        m.update(state, 'form', 'signature_rejected', 1000, send)
        self.assertEqual(calls, ['email', 'telegram'])
        self.assertNotIn('SMTP_SECRET', json.dumps(state))


class RunnerTests(unittest.TestCase):
    def test_probe_will_not_submit_payment_or_recurring_fields(self):
        self.assertRaises(ValueError, m.validate_checkout, {'action':'https://auth.robokassa.ru/Merchant/Recurring', 'method':'POST', 'fields':{}})
        self.assertRaises(ValueError, m.validate_checkout, {'action':'https://evil.test/', 'method':'POST', 'fields':{}})

    def test_redirect_refuses_external_host_and_recurring(self):
        self.assertFalse(m.allowed_url('https://evil.test/Merchant/Index/123'))
        self.assertFalse(m.allowed_url('http://auth.robokassa.ru/Merchant/Index/123'))
        self.assertFalse(m.allowed_url('https://auth.robokassa.ru/Merchant/Recurring'))
        self.assertTrue(m.allowed_url('https://auth.robokassa.ru/Merchant/Index/123'))

    def test_eligible_selection_rejects_expired_paid_renewal(self):
        row = {'snapshot': {'status':'pending', 'phase':'initial', 'mode':'live',
                           'created_at':'2026-12-05T00:00:00Z', 'expires_at':'2026-12-05T01:00:00Z'}}
        now = 1796429700  # 2026-12-05T00:15:00Z
        self.assertTrue(m.eligible(row, now))
        for field, value in [('status','applied'), ('phase','renewal'), ('mode','test'), ('expires_at','2026-12-04T00:00:00Z')]:
            changed = json.loads(json.dumps(row))
            changed['snapshot'][field] = value
            self.assertFalse(m.eligible(changed, now))

    def test_atomic_state_survives_reload_and_is_private(self):
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory) / 'state.json'
            m.atomic_state(p, {'form':{'failures':1}})
            self.assertEqual(json.loads(p.read_text()), {'form':{'failures':1}})
            self.assertFalse((Path(directory) / 'state.json.tmp').exists())

    def test_query_is_executed_in_read_only_transaction_with_no_write_privilege(self):
        captured = []
        def run(args, **kwargs):
            captured.extend(args)
            return 'null\n'
        with patch.object(m, 'command', run):
            self.assertIsNone(m.query_order())
        sql = captured[-1]
        self.assertIn('BEGIN READ ONLY', sql)
        self.assertIn("d.phase='initial'", sql)
        self.assertIn("o.status='pending'", sql)
        for keyword in ['INSERT ', 'UPDATE ', 'DELETE ', 'create_billing_checkout', 'record_billing_provider_state']:
            self.assertNotIn(keyword, sql)

    def test_postgres_null_empty_result_is_no_order_not_monitor_failure(self):
        with patch.object(m, 'command', lambda *args, **kwargs: '\n'):
            self.assertIsNone(m.query_order())

    def test_smtp_requires_tls_and_sends_only_to_authorized_owner(self):
        events = []
        class SMTP:
            def __init__(self, host, port, timeout):
                events.append((host, port, timeout))
            def __enter__(self):
                return self
            def __exit__(self, *args):
                pass
            def ehlo(self):
                events.append('ehlo')
            def starttls(self, context):
                events.append(('tls', context.verify_mode))
            def login(self, user, password):
                events.append('login')
            def send_message(self, mail):
                events.append(('to', mail['To']))
                return {}
        with patch.object(m.smtplib, 'SMTP', SMTP):
            self.assertTrue(m.send_owner({'POSTBOX_SMTP_USER':'fixture-user','POSTBOX_SMTP_PASSWORD':'fixture-pass'},'email','ТЕСТ доставки'))
        self.assertEqual(events[0][:2], ('postbox.cloud.yandex.net', 587))
        self.assertLess(events.index(('tls', m.ssl.CERT_REQUIRED)), events.index('login'))
        self.assertIn(('to', 'staysee_ai@mail.ru'), events)

    def test_telegram_http200_with_ok_false_is_not_success(self):
        class Response:
            status = 200
            def __enter__(self):
                return self
            def __exit__(self, *args):
                pass
            def read(self, n):
                return b'{"ok":false}'
        class Opener:
            def open(self, request, timeout):
                self_request = json.loads(request.data)
                self_outer.assertEqual(self_request, {'chat_id':'123456','text':'fixture'})
                return Response()
        self_outer = self
        with patch.object(m.urllib.request, 'build_opener', lambda *args: Opener()):
            self.assertFalse(m.send_owner({'STAYSEE_MEMORY_V3_ALERT_TELEGRAM_BOT_TOKEN':'123456:abcdefghijklmnopqrst',
                                           'STAYSEE_MEMORY_V3_ALERT_TELEGRAM_CHAT_ID':'123456'},'telegram','fixture'))


if __name__ == '__main__':
    unittest.main()
