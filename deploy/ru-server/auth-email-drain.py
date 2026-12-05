#!/usr/bin/env python3
"""Sends the sign-in letters that waited in public.auth_email_queue (migration 175), and the service notices.

Runs from a systemd timer once a minute.
  1. It asks the database for the oldest waiting letters that fit the sending limit (the limits live in the database
     table auth_email_settings), sends each one through Yandex Postbox and reports the result back.
  2. It asks for service notices: a sign-in letter that never went out (24 hours or 8 failed tries) leaves only the
     address and the kind of letter behind, and the person gets "that letter did not go, please try again".
It never prints addresses, links or passwords: the log holds only counts and short error classes.

  --run      take letters and notices and send them (the timer calls this)
  --status   print how many wait, how old the oldest is and how many went out in the last hour and day
"""
import html
import json
import os
import re
import smtplib
import ssl
import subprocess
import sys
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

sys.dont_write_bytecode = True

DATABASE = ['docker', 'exec', '-i', 'staysee-selfhost-db', 'psql', '-X', '-U', 'postgres', '-d', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1']
ENV_FILE = '/opt/staysee-selfhost/deploy/supabase-selfhost/functions.env'
SMTP_HOST, SMTP_PORT = 'postbox.cloud.yandex.net', 587
SENDER = 'StaySee AI <no-reply@staysee.ru>'
APP_URL = 'https://app.stayseeai.online'
SUPPORT = 'Staysee_ai@mail.ru'
# What the person asked for, as it reads in "we could not send you the letter ...". Only sign-in letters get a notice.
NOTICE_WHAT = {
    'signup': 'для подтверждения почты',
    'recovery': 'для восстановления пароля',
    'magiclink': 'со ссылкой для входа',
    'email_change': 'для подтверждения смены почты',
    'reauthentication': 'с кодом подтверждения',
}
UUID = re.compile(r'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', re.I)
ADDRESS = re.compile(r'^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$')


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


def build_message(mail):
    """A letter from the queue to a ready message. Raises ValueError for anything that is not a plain letter."""
    if not isinstance(mail, dict) or any(not isinstance(mail.get(k), str) or not mail[k] for k in ('to', 'subject', 'text', 'html')):
        raise ValueError('invalid_mail')
    if len(mail['to']) > 254 or not ADDRESS.match(mail['to']) or '\n' in mail['subject'] or '\r' in mail['subject']:
        raise ValueError('invalid_mail')
    message = EmailMessage()
    message['From'] = SENDER
    message['To'] = mail['to']
    message['Subject'] = mail['subject']
    message['Date'] = formatdate(localtime=False)
    message['Message-ID'] = make_msgid(domain='staysee.ru')
    message.set_content(mail['text'])
    message.add_alternative(mail['html'], subtype='html')
    return message


def smtp_send(message, user, password, host=SMTP_HOST, port=SMTP_PORT, timeout=20, secure=True):
    """One letter through the mail provider. Raises with a short class name only."""
    try:
        with smtplib.SMTP(host, port, timeout=timeout) as connection:
            if secure:
                context = ssl.create_default_context()
                context.minimum_version = ssl.TLSVersion.TLSv1_2
                connection.starttls(context=context)
                connection.login(user, password)
            connection.send_message(message)  # one recipient: a refusal raises SMTPRecipientsRefused
    except smtplib.SMTPAuthenticationError:
        raise RuntimeError('smtp_auth') from None
    except (smtplib.SMTPRecipientsRefused, smtplib.SMTPSenderRefused, smtplib.SMTPDataError):
        raise RuntimeError('smtp_refused') from None
    except (OSError, smtplib.SMTPException):
        raise RuntimeError('smtp_network') from None


def database(sql, variables=None):
    arguments = list(DATABASE)
    for key, value in (variables or {}).items():
        arguments += ['-v', f'{key}={value}']
    result = subprocess.run(arguments + ['-f', '-'], input=sql, capture_output=True, text=True, timeout=60)
    if result.returncode != 0:
        raise RuntimeError('database_error')
    return result.stdout.strip()


def claim(batch):
    assert isinstance(batch, int)
    output = database("select coalesce(json_agg(json_build_object('id', queue_id, 'mail', mail_json)), '[]'::json) "
                      f"from public.auth_email_claim({batch});")
    rows = json.loads(output)
    return [row for row in rows if isinstance(row, dict) and UUID.match(str(row.get('id', '')))]


def report(queue_id, ok, error=''):
    if not UUID.match(queue_id):
        raise ValueError('invalid_id')
    database("select public.auth_email_done(:'qid'::uuid, :ok::boolean, :'err');",
             {'qid': queue_id, 'ok': 'true' if ok else 'false', 'err': error[:60]})


def claim_notices(batch):
    assert isinstance(batch, int)
    output = database("select coalesce(json_agg(json_build_object('id', notice_id, 'address', address, 'kind', kind)), '[]'::json) "
                      f"from public.auth_email_claim_notices({batch});")
    rows = json.loads(output)
    return [row for row in rows if isinstance(row, dict) and UUID.match(str(row.get('id', '')))]


def report_notice(notice_id, ok):
    if not UUID.match(notice_id):
        raise ValueError('invalid_id')
    database("select public.auth_email_notice_done(:'nid'::uuid, :ok::boolean);",
             {'nid': notice_id, 'ok': 'true' if ok else 'false'})


def build_notice(notice):
    """The service letter "that letter did not go, please try again". Raises ValueError for anything unexpected."""
    if not isinstance(notice, dict):
        raise ValueError('invalid_notice')
    address, what = notice.get('address'), NOTICE_WHAT.get(notice.get('kind'))
    if not isinstance(address, str) or what is None:
        raise ValueError('invalid_notice')
    paragraphs = [
        f'Мы не смогли отправить вам письмо {what}.',
        'Пожалуйста, повторите попытку: откройте StaySee AI по ссылке ниже и запросите письмо ещё раз — '
        'на экране входа или в кабинете, если вы уже вошли.',
    ]
    footer = f'Если письмо снова не придёт, напишите в поддержку: {SUPPORT}. Извините за неудобство.'
    text = '\n\n'.join(paragraphs + [f'Открыть StaySee AI: {APP_URL}', footer])
    page = ''.join(f'<p>{html.escape(p)}</p>' for p in paragraphs)
    page += f'<p><a href="{APP_URL}">Открыть StaySee AI</a></p><p>{html.escape(footer)}</p>'
    return build_message({'to': address, 'subject': 'Письмо не удалось отправить — StaySee AI', 'text': text,
                          'html': f'<!doctype html><html lang="ru"><body style="font:16px/1.5 Arial,sans-serif">{page}</body></html>'})


def run(settings, claim_letters=claim, send=smtp_send, report_result=report, claim_notice_rows=claim_notices, report_notice_result=report_notice):
    sent = failed = 0
    letters = claim_letters(settings['batch'])
    for letter in letters:
        try:
            message = build_message(letter['mail'])
            send(message, settings['user'], settings['password'])
            ok, error = True, ''
        except ValueError:
            ok, error = False, 'invalid_mail'
        except RuntimeError as problem:
            ok, error = False, str(problem)[:40] or 'failed'
        except Exception:
            ok, error = False, 'unexpected'
        try:
            report_result(letter['id'], ok, error)
        except Exception:
            # The letter was handled but the report did not arrive. The hold ends in 5 minutes; do not hide it.
            print(json.dumps({'report_failed': True}))
            failed += 1
            continue
        sent += 1 if ok else 0
        failed += 0 if ok else 1
    notices_sent = notices_failed = 0
    notices = claim_notice_rows(settings['notice_batch'])
    for notice in notices:
        try:
            send(build_notice(notice), settings['user'], settings['password'])
            ok = True
        except Exception:
            ok = False
        try:
            report_notice_result(notice['id'], ok)
        except Exception:
            print(json.dumps({'report_failed': True}))
            notices_failed += 1
            continue
        notices_sent += 1 if ok else 0
        notices_failed += 0 if ok else 1
    return {'claimed': len(letters), 'sent': sent, 'failed': failed, 'notices_sent': notices_sent, 'notices_failed': notices_failed}


def main(argv):
    if len(argv) != 2 or argv[1] not in ('--run', '--status'):
        print(__doc__)
        return 64
    if argv[1] == '--status':
        print(database("select row_to_json(s) from public.auth_email_queue_status() s;"))
        return 0
    env = read_env(ENV_FILE)
    if not env.get('POSTBOX_SMTP_USER') or not env.get('POSTBOX_SMTP_PASSWORD'):
        print(json.dumps({'error': 'mail_credentials_missing'}))
        return 2
    summary = run({'batch': 10, 'notice_batch': 5, 'user': env['POSTBOX_SMTP_USER'], 'password': env['POSTBOX_SMTP_PASSWORD']})
    print(json.dumps(summary))
    return 0 if summary['failed'] == 0 and summary['notices_failed'] == 0 else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv))
