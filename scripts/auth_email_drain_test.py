"""Offline behavior tests for the queue sender; no Docker, no mail provider, no network except a local stub."""
import importlib.util
import json
import socketserver
import sys
import threading
import unittest
from pathlib import Path

sys.dont_write_bytecode = True

SOURCE = Path(__file__).resolve().parents[1] / 'deploy/ru-server/auth-email-drain.py'
spec = importlib.util.spec_from_file_location('auth_email_drain', SOURCE)
d = importlib.util.module_from_spec(spec)
spec.loader.exec_module(d)

GOOD = {'to': 'person@example.invalid', 'subject': 'Подтверждение — StaySee AI', 'text': 'Ссылка: https://app.stayseeai.online/x', 'html': '<p>Ссылка</p>'}
ID1, ID2, ID3 = ('11111111-1111-4111-8111-11111111111%d' % n for n in (1, 2, 3))
SETTINGS = {'hourly': 30, 'daily': 150, 'batch': 10, 'user': 'mail-user-x', 'password': 'Zq9-secret-pass-77'}


class MessageTests(unittest.TestCase):
    def test_builds_plain_and_html_parts_from_our_sender(self):
        message = d.build_message(GOOD)
        self.assertEqual(message['From'], 'StaySee AI <no-reply@staysee.ru>')
        self.assertEqual(message['To'], GOOD['to'])
        self.assertEqual(message.get_body(('plain',)).get_content().strip(), GOOD['text'])
        self.assertIn('<p>Ссылка</p>', message.get_body(('html',)).get_content())

    def test_refuses_anything_that_is_not_a_plain_letter(self):
        for bad in (None, 'x', {}, {**GOOD, 'to': 'not-an-address'}, {**GOOD, 'to': 'a@b.c\nBcc: x@y.z'}, {**GOOD, 'subject': 'a\nBcc: x@y.z'},
                    {**GOOD, 'text': ''}, {**GOOD, 'html': 5}, {**GOOD, 'to': 'a' * 260 + '@example.invalid'}):
            with self.assertRaises(ValueError):
                d.build_message(bad)


class RunTests(unittest.TestCase):
    def run_with(self, letters, send):
        reports = []
        summary = d.run(SETTINGS, claim_letters=lambda *_: letters, send=send, report_result=lambda i, ok, err='': reports.append((i, ok, err)))
        return summary, reports

    def test_sends_in_the_given_order_and_reports_each(self):
        order = []
        summary, reports = self.run_with([{'id': ID1, 'mail': GOOD}, {'id': ID2, 'mail': {**GOOD, 'to': 'second@example.invalid'}}],
                                         lambda m, u, p: order.append(m['To']))
        self.assertEqual(order, [GOOD['to'], 'second@example.invalid'])
        self.assertEqual(summary, {'claimed': 2, 'sent': 2, 'failed': 0})
        self.assertEqual(reports, [(ID1, True, ''), (ID2, True, '')])

    def test_a_refusal_fails_that_letter_only_and_keeps_going(self):
        def send(message, user, password):
            if message['To'] == 'second@example.invalid':
                raise RuntimeError('smtp_refused')
        summary, reports = self.run_with([{'id': ID1, 'mail': GOOD}, {'id': ID2, 'mail': {**GOOD, 'to': 'second@example.invalid'}}, {'id': ID3, 'mail': GOOD}], send)
        self.assertEqual(summary, {'claimed': 3, 'sent': 2, 'failed': 1})
        self.assertEqual(reports, [(ID1, True, ''), (ID2, False, 'smtp_refused'), (ID3, True, '')])

    def test_reports_never_carry_addresses_links_or_passwords(self):
        def send(message, user, password):
            raise RuntimeError('smtp_auth')
        _, reports = self.run_with([{'id': ID1, 'mail': GOOD}], send)
        for _, _, error in reports:
            for secret in ('person@example.invalid', 'https://', SETTINGS['password']):
                self.assertNotIn(secret, error)

    def test_a_broken_letter_and_an_unexpected_crash_are_failed_not_fatal(self):
        summary, reports = self.run_with([{'id': ID1, 'mail': {'to': 'x'}}, {'id': ID2, 'mail': GOOD}],
                                         lambda m, u, p: (_ for _ in ()).throw(KeyError('secret person@example.invalid')))
        self.assertEqual(summary['failed'], 2)
        self.assertEqual([r[2] for r in reports], ['invalid_mail', 'unexpected'])

    def test_a_lost_report_is_counted_as_failed(self):
        def lost(*_args):
            raise RuntimeError('database_error')
        summary = d.run(SETTINGS, claim_letters=lambda *_: [{'id': ID1, 'mail': GOOD}], send=lambda *a: None, report_result=lost)
        self.assertEqual(summary, {'claimed': 1, 'sent': 0, 'failed': 1})

    def test_nothing_waiting_is_a_quiet_success(self):
        summary, reports = self.run_with([], lambda *a: self.fail('nothing to send'))
        self.assertEqual(summary, {'claimed': 0, 'sent': 0, 'failed': 0})
        self.assertEqual(reports, [])

    def test_ids_must_be_uuids_before_they_reach_the_database(self):
        with self.assertRaises(ValueError):
            d.report("x'; drop table public.auth_email_queue; --", True)


class SettingsTests(unittest.TestCase):
    def test_limits_fall_back_on_anything_unreasonable(self):
        for value, expected in (('45', 45), ('', 30), (None, 30), ('0', 30), ('-3', 30), ('abc', 30), ('1000000', 30), ('2.5', 30)):
            self.assertEqual(d.positive_int(value, 30), expected)

    def test_env_file_is_read_without_exposing_comments(self):
        import tempfile
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'env'
            path.write_text('# comment\nA=1\nB="two"\nC=\n\nbad line\nD=x=y\n', encoding='utf-8')
            self.assertEqual(d.read_env(str(path)), {'A': '1', 'B': 'two', 'C': '', 'D': 'x=y'})


class StubSmtp(socketserver.StreamRequestHandler):
    received = []

    def handle(self):
        write = lambda text: (self.wfile.write(text.encode() + b'\r\n'), self.wfile.flush())
        write('220 stub')
        data_mode, lines, recipients = False, [], []
        for raw in self.rfile:
            line = raw.decode('utf-8', 'replace').rstrip('\r\n')
            if data_mode:
                if line == '.':
                    StubSmtp.received.append((recipients, '\n'.join(lines)))
                    data_mode, lines = False, []
                    write('250 queued')
                else:
                    lines.append(line[1:] if line.startswith('..') else line)
                continue
            command = line.upper()
            if command.startswith('EHLO') or command.startswith('HELO'):
                write('250 stub')
            elif command.startswith('MAIL'):
                write('250 ok')
            elif command.startswith('RCPT'):
                recipients.append(line.split(':', 1)[1].strip(' <>'))
                write('250 ok' if 'refuse' not in line else '550 refused')
            elif command.startswith('DATA'):
                data_mode = True
                write('354 go')
            elif command.startswith('QUIT'):
                write('221 bye')
                return
            else:
                write('250 ok')


class SmtpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = socketserver.ThreadingTCPServer(('127.0.0.1', 0), StubSmtp)
        cls.server.daemon_threads = True
        cls.port = cls.server.server_address[1]
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_the_letter_reaches_the_server_whole(self):
        StubSmtp.received.clear()
        d.smtp_send(d.build_message(GOOD), 'u', 'p', host='127.0.0.1', port=self.port, secure=False)
        self.assertEqual(len(StubSmtp.received), 1)
        recipients, body = StubSmtp.received[0]
        self.assertEqual(recipients, [GOOD['to']])
        self.assertIn('Subject:', body)
        self.assertIn('no-reply@staysee.ru', body)

    def test_a_refused_recipient_becomes_a_short_error_class(self):
        with self.assertRaises(RuntimeError) as caught:
            d.smtp_send(d.build_message({**GOOD, 'to': 'refuse@example.invalid'}), 'u', 'p', host='127.0.0.1', port=self.port, secure=False)
        self.assertEqual(str(caught.exception), 'smtp_refused')

    def test_no_server_is_a_network_class_without_details(self):
        with self.assertRaises(RuntimeError) as caught:
            d.smtp_send(d.build_message(GOOD), 'u', 'p', host='127.0.0.1', port=1, secure=False, timeout=2)
        self.assertEqual(str(caught.exception), 'smtp_network')


if __name__ == '__main__':
    unittest.main()
