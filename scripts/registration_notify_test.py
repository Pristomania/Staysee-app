"""Offline behavior tests for the registration notifier; no Docker, Telegram or database calls."""
import importlib.util
import json
import os
import re
import stat
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True

SOURCE = Path(__file__).resolve().parents[1] / 'deploy/ru-server/registration-notify.py'
spec = importlib.util.spec_from_file_location('registration_notify', SOURCE)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

T0 = datetime(2026, 12, 6, 12, 0, 0, tzinfo=timezone.utc)
A = '11111111-1111-4111-8111-111111111111'
B = '22222222-2222-4222-8222-222222222222'
ENV = {'STAYSEE_REGISTRATION_BOT_TOKEN': '1234567890:' + 'a' * 35, 'STAYSEE_REGISTRATION_CHAT_ID': '42'}


def counts(fresh, total=5, day=1, now=T0):
    return {'now': now, 'total': total, 'day': day, 'fresh': fresh}


class MessageTests(unittest.TestCase):
    def test_one_person_message_has_only_numbers_and_moscow_time(self):
        text = m.message(1, 5, 1, T0)
        self.assertEqual(text, 'Новая регистрация в StaySee.\nВсего людей: 5, за сутки: 1.\nВремя по Москве: 06.12 15:00.')

    def test_several_people_are_one_message(self):
        self.assertIn('Новых регистраций в StaySee: 3.', m.message(3, 9, 3, T0))

    def test_message_never_carries_address_name_or_id(self):
        text = m.message(2, 7, 2, T0)
        self.assertNotRegex(text, r'@|[0-9a-f]{8}-[0-9a-f]{4}')

    def test_russian_plural_forms(self):
        self.assertEqual([m.people(n) for n in (1, 2, 5, 11, 12, 21, 22, 25)],
                         ['1 человек', '2 человека', '5 человек', '11 человек', '12 человек', '21 человек', '22 человека', '25 человек'])


class PassTests(unittest.TestCase):
    def test_first_run_only_learns_the_time_and_sends_nothing(self):
        sent = []
        state, announced = m.run_once(ENV, None, lambda since: counts([]), lambda env, text: sent.append(text))
        self.assertEqual(announced, 0)
        self.assertEqual(sent, [])
        self.assertEqual(state['since'], T0)

    def test_new_person_is_announced_once_and_not_again(self):
        sent = []
        state = {'since': T0 - timedelta(minutes=5), 'seen': {}}
        row = {'id': A, 'at': T0 - timedelta(minutes=1)}
        state, announced = m.run_once(ENV, state, lambda since: counts([row]), lambda env, text: sent.append(text))
        self.assertEqual((announced, len(sent)), (1, 1))
        # The same row is found again inside the look-back window and must not be announced again.
        state, announced = m.run_once(ENV, state, lambda since: counts([row], now=T0 + timedelta(minutes=1)),
                                      lambda env, text: sent.append(text))
        self.assertEqual((announced, len(sent)), (0, 1))

    def test_late_committed_row_with_an_older_time_is_still_found(self):
        sent = []
        state = {'since': T0, 'seen': {A: T0}}
        late = {'id': B, 'at': T0 - timedelta(minutes=2)}
        asked = []

        def ask(since):
            asked.append(since)
            return counts([{'id': A, 'at': T0}, late])

        state, announced = m.run_once(ENV, state, ask, lambda env, text: sent.append(text))
        self.assertEqual(announced, 1)
        self.assertLess(asked[0], T0 - timedelta(minutes=2))

    def test_failed_sending_keeps_the_position_so_the_next_minute_tries_again(self):
        state = {'since': T0 - timedelta(minutes=5), 'seen': {}}
        row = {'id': A, 'at': T0 - timedelta(minutes=1)}

        def boom(env, text):
            raise RuntimeError('telegram_unreachable')

        with self.assertRaises(RuntimeError):
            m.run_once(ENV, state, lambda since: counts([row]), boom)
        self.assertEqual(state['seen'], {})  # the caller saves nothing, the same person is found next minute

    def test_nobody_new_sends_nothing(self):
        sent = []
        state = {'since': T0, 'seen': {}}
        m.run_once(ENV, state, lambda since: counts([]), lambda env, text: sent.append(text))
        self.assertEqual(sent, [])

    def test_old_ids_are_forgotten(self):
        state = {'since': T0, 'seen': {A: T0 - timedelta(days=3), B: T0 - timedelta(hours=1)}}
        new_state, _ = m.run_once(ENV, state, lambda since: counts([]), lambda env, text: None)
        self.assertEqual(set(new_state['seen']), {B})


class SafetyTests(unittest.TestCase):
    def test_the_query_leaves_out_technical_accounts_and_selects_no_address(self):
        self.assertIn("coalesce(l.cost_class, 'user') = 'user'", m.SQL)
        self.assertIn('email_confirmed_at is not null', m.SQL)
        self.assertNotRegex(m.SQL, r'u\.email\b(?!_confirmed)')
        self.assertNotIn('raw_user_meta_data', m.SQL)

    def test_token_and_chat_must_look_right_or_nothing_is_sent(self):
        for env in ({}, {'STAYSEE_REGISTRATION_BOT_TOKEN': 'bad', 'STAYSEE_REGISTRATION_CHAT_ID': '42'},
                    {'STAYSEE_REGISTRATION_BOT_TOKEN': ENV['STAYSEE_REGISTRATION_BOT_TOKEN'], 'STAYSEE_REGISTRATION_CHAT_ID': 'abc'}):
            with patch('urllib.request.OpenerDirector.open') as opened:
                with self.assertRaises(RuntimeError):
                    m.send(env, 'x')
                opened.assert_not_called()

    def test_redirect_is_never_followed_with_the_token(self):
        self.assertIsNone(m.NoRedirect().redirect_request(None, None, 302, 'Found', {}, 'https://evil.test/'))

    def test_http_error_never_repeats_the_token_in_the_error_text(self):
        import urllib.error

        def refuse(self, request, timeout=None):
            raise urllib.error.HTTPError(request.full_url, 401, 'Unauthorized', {}, None)

        with patch('urllib.request.OpenerDirector.open', refuse):
            with self.assertRaises(RuntimeError) as caught:
                m.send(ENV, 'x')
        self.assertNotIn(ENV['STAYSEE_REGISTRATION_BOT_TOKEN'], str(caught.exception))
        self.assertEqual(str(caught.exception), 'telegram_http_401')

    def test_a_refusal_in_the_answer_is_a_failure(self):
        class Fake:
            def read(self):
                return b'{"ok":false}'

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        with patch('urllib.request.OpenerDirector.open', lambda self, request, timeout=None: Fake()):
            with self.assertRaises(RuntimeError):
                m.send(ENV, 'x')

    def test_source_has_no_token_or_address_literal(self):
        text = SOURCE.read_text(encoding='utf-8')
        self.assertIsNone(re.search(r'\d{8,}:[A-Za-z0-9_-]{30,}', text))
        self.assertNotRegex(text, r'registration_stayseeai_bot|155\.212\.133\.56')


class StateTests(unittest.TestCase):
    def test_state_is_saved_privately_and_read_back(self):
        with tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, 'state.json')
            self.assertIsNone(m.load_state(path))
            m.save_state(path, {'since': T0, 'seen': {A: T0}})
            if os.name != 'nt':
                self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)
            state = m.load_state(path)
            self.assertEqual(state['since'], T0)
            self.assertEqual(state['seen'], {A: T0})
            self.assertEqual(sorted(os.listdir(directory)), ['state.json'])

    def test_database_answer_with_a_bad_id_is_rejected(self):
        raw = json.dumps({'now': '2026-12-06T12:00:00.000000+00', 'total': 1, 'day': 1,
                          'fresh': [{'id': "x'; drop table", 'at': '2026-12-06T12:00:00.000000+00'}]})

        class Done:
            returncode = 0
            stdout = raw
            stderr = ''

        with patch('subprocess.run', return_value=Done()):
            with self.assertRaises(ValueError):
                m.ask_database(T0)

    def test_database_answer_is_read(self):
        raw = json.dumps({'now': '2026-12-06T12:00:00.123456+00', 'total': 4, 'day': 2,
                          'fresh': [{'id': A, 'at': '2026-12-06T11:59:00.000001+00'}]})

        class Done:
            returncode = 0
            stdout = 'noise\n' + raw + '\n'
            stderr = ''

        with patch('subprocess.run', return_value=Done()) as run:
            data = m.ask_database(T0)
        self.assertEqual((data['total'], data['day'], data['fresh'][0]['id']), (4, 2, A))
        self.assertIn('since=2026-12-06T12:00:00.000000+00:00', run.call_args.args[0])


if __name__ == '__main__':
    unittest.main()
