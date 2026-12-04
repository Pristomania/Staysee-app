"""Read-only payment observation and owner alerts. Never charges or changes orders.

Secrets/signed fields enter subprocesses on stdin, never argv, state or logs.
Only the existing initial checkout form may be opened; Recurring is forbidden.
"""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import smtplib
import ssl
import stat
import subprocess
import sys
import time
import urllib.request
import urllib.error
import urllib.parse
from email.message import EmailMessage

BASE = Path('/opt/staysee-payment-monitor')
STATE = BASE / 'state'
OWNER_EMAIL = 'staysee_ai@mail.ru'
LIMIT = 262144
UUID = re.compile(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}', re.I)
CODES = {
    'signature_rejected': 'Робокасса отклонила подпись формы оплаты (ошибка 29). Покупатель не может перейти к оплате.',
    'provider_rejected': 'Робокасса вернула ошибку подготовки формы оплаты. Требуется проверка интеграции.',
    'unavailable': 'Проверка оплаты дважды не получила нормального ответа. Причина пока не подтверждена.',
    'unknown': 'Проверка дважды получила неизвестный ответ формы оплаты. Это не подтверждённая ошибка платежа.',
    'backend_failed': 'Серверная проверка платежей обнаружила неисправность обработчика, планировщика или базы.',
    'paid_unfulfilled': 'Есть подтверждённая оплата без выданного доступа. Проверьте заказы в админке; повторно списывать деньги нельзя.',
    'monitor_failed': 'Монитор оплаты не смог завершить проверку. Исправность платежей сейчас не подтверждена.',
    'healthy': 'Проверка восстановлена. Ранее обнаруженная проблема больше не воспроизводится.',
}


def allowed_url(value):
    try:
        u = urllib.parse.urlsplit(value)
        return (u.scheme == 'https' and u.hostname == 'auth.robokassa.ru' and not u.username
                and not u.password and u.port in (None, 443) and not u.fragment
                and re.fullmatch(r'/Merchant/(?:Index\.aspx|Index/[A-Za-z0-9_-]+)', u.path) is not None)
    except ValueError:
        return False


def classify(status, url, body):
    if not isinstance(body, str) or len(body.encode('utf-8')) > LIMIT:
        return 'unknown'
    errors = re.findall(r'"error"\s*:\s*\{[^}]{0,1000}?"code"\s*:\s*"?(\d+)', body, re.I)
    if '29' in errors:
        return 'signature_rejected'
    if any(code != '0' for code in errors):
        return 'provider_rejected'
    if status != 200:
        return 'unavailable'
    # Characterized against an existing IsTest=1 form, without a test payment.
    # A maintenance/error document at the same URL is not success.
    boot = (re.search(r'id=[\"\x27]app[\"\x27]', body)
            and re.search(r'"invoiceId"\s*:', body)
            and re.search(r'"error"\s*:\s*(?:null\b|\{\s*"code"\s*:\s*0\b)', body)
            and 'paymentMethods' in body)
    if boot and allowed_url(url) and urllib.parse.urlsplit(url).path.startswith('/Merchant/Index/'):
        return 'healthy'
    return 'unknown'


def message(code, now, order=None):
    if code not in CODES:
        raise ValueError('unknown_monitor_code')
    stamp = dt.datetime.fromtimestamp(now, dt.timezone(dt.timedelta(hours=3))).strftime('%d.%m.%Y %H:%M МСК')
    reference = '\nЗаказ: ' + order if isinstance(order, str) and UUID.fullmatch(order) else ''
    return ('StaySee: ' + ('проверка оплаты восстановлена' if code == 'healthy' else 'предупреждение об оплате')
            + '\n' + stamp + '\n' + CODES[code] + reference
            + '\nКод проверки: ' + code + '\nМонитор не проводит оплату и не меняет доступ пользователей.')


def update(state, key, observation, now, send, order=None, save=lambda: None):
    if observation not in CODES and observation != 'skipped':
        raise ValueError('unknown_monitor_code')
    current = state.setdefault(key, {'code':None, 'failures':0, 'active':False, 'pending':[]})

    def enqueue(code):
        # Coalesce consecutive reminders, but preserve distinct incidents across
        # a recovery. Otherwise an offline channel could hide a later relapse.
        if not current['pending'] or current['pending'][-1]['code'] != code:
            current['pending'].append({'code':code, 'at':now,
                                       'order':order if isinstance(order,str) and UUID.fullmatch(order) else None,
                                       'delivered':{}, 'attempted':{}})

    if observation == 'healthy':
        if current['active']:
            enqueue('healthy')
        current.update(code='healthy', failures=0, active=False)
    elif observation != 'skipped':
        count = current['failures'] if current['code'] not in (None,'healthy') else 0
        current.update(code=observation, failures=min(count + 1, 100000))
        threshold = 1 if observation in ('signature_rejected','provider_rejected','paid_unfulfilled') else 2
        kind = 'uncertain_form' if observation in ('unknown','unavailable') else observation
        if current['failures'] >= threshold and (not current['active'] or kind != current.get('last_kind')
                                                   or now - current.get('last_queued',0) >= 3600):
            enqueue(observation)
            current.update(active=True, last_kind=kind, last_queued=now)
    save()
    # The outbox survives skipped checks, changed observations and recovery.
    # Per-channel ordering prevents a recovery overtaking its failed alert.
    for channel in ('email','telegram'):
        for event in current['pending']:
            if channel in event['delivered']:
                continue
            if now - event['attempted'].get(channel,-100000) < 280:
                break
            event['attempted'][channel] = now
            save()
            try:
                accepted = send(channel, message(event['code'],event['at'],event['order'])) is True
            except Exception:
                accepted = False
            if not accepted:
                break
            event['delivered'][channel] = now
            save()
    current['pending'] = [event for event in current['pending'] if len(event['delivered']) < 2]
    save()


def atomic_state(path, value):
    data = json.dumps(value, ensure_ascii=True, sort_keys=True).encode()
    flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, 'O_NOFOLLOW', 0)
    fd = os.open(str(path) + '.tmp', flags, 0o600)
    with os.fdopen(fd, 'wb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(str(path) + '.tmp', path)
    if os.name == 'posix':
        directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)


def command(args, *, input=None, timeout=12):
    result = subprocess.run(args, input=input, text=True, capture_output=True, timeout=timeout, check=False)
    if result.returncode:
        raise RuntimeError('monitor_command_failed')
    return result.stdout


def query(sql):
    # PostgreSQL itself enforces read-only, even for SECURITY DEFINER snapshot.
    text = command(['docker', 'exec', 'staysee-selfhost-db', 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1',
                    '-U', 'postgres', '-d', 'postgres', '-c',
                    "BEGIN READ ONLY; SET LOCAL statement_timeout='3s'; " + sql + '; COMMIT;'])
    return json.loads(text.strip() or 'null')


def query_order():
    return query("SELECT (SELECT json_build_object('snapshot',public.billing_checkout_snapshot(o.id),'email',u.email) "
                 "FROM public.billing_live_orders o JOIN public.billing_checkout_details d ON d.order_id=o.id "
                 "JOIN auth.users u ON u.id=o.user_id WHERE o.status='pending' AND o.mode='live' "
                 "AND o.merchant_login='StaySee_AI' AND d.phase='initial' "
                 "AND o.created_at>clock_timestamp()-interval '1 hour' "
                 "AND o.expires_at>clock_timestamp()+interval '90 seconds' ORDER BY o.created_at DESC LIMIT 1)")


def eligible(row, now):
    try:
        s = row['snapshot']
        created = dt.datetime.fromisoformat(s['created_at'].replace('Z', '+00:00')).timestamp()
        expires = dt.datetime.fromisoformat(s['expires_at'].replace('Z', '+00:00')).timestamp()
        return s['status'] == 'pending' and s['phase'] == 'initial' and s['mode'] == 'live' and now - 3600 < created <= now and expires > now + 90
    except (ValueError, KeyError, TypeError):
        return False


def validate_checkout(checkout):
    fields = checkout.get('fields', {})
    allowed = {'MerchantLogin','InvoiceID','OutSum','Description','Receipt','Email','Culture','Encoding',
               'Shp_mode','Shp_shop','SignatureValue','ExpirationDate','Recurring',
               'SuccessUrl2','SuccessUrl2Method','FailUrl2','FailUrl2Method'}
    if (checkout.get('action') != 'https://auth.robokassa.ru/Merchant/Index.aspx'
            or checkout.get('method') != 'POST' or not isinstance(fields, dict)
            or not fields or set(fields) - allowed or any(not isinstance(v, str) for v in fields.values())
            or fields.get('MerchantLogin') != 'StaySee_AI' or fields.get('Shp_mode') != 'live'):
        raise ValueError('unsafe_checkout')


class RestrictedRedirect(urllib.request.HTTPRedirectHandler):
    max_redirections = 3

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not allowed_url(newurl):
            raise ValueError('unexpected_redirect')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def open_form(checkout):
    validate_checkout(checkout)
    req = urllib.request.Request(checkout['action'], data=urllib.parse.urlencode(checkout['fields']).encode(),
                                 headers={'Content-Type':'application/x-www-form-urlencoded'}, method='POST')
    opener = urllib.request.build_opener(RestrictedRedirect(), urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    try:
        with opener.open(req, timeout=12) as response:
            raw = response.read(LIMIT + 1)
            return classify(response.status, response.url, raw.decode('utf-8', errors='replace'))
    except Exception:
        return 'unavailable'


def signing_bundle(env, row):
    manifest = json.loads((BASE / 'builder-manifest.json').read_text())
    bundle = BASE / 'checkout-builder.mjs'
    if hashlib.sha256(bundle.read_bytes()).hexdigest() != manifest['bundleSha256']:
        raise RuntimeError('builder_mismatch')
    for path, digest in manifest['sources'].items():
        if not re.fullmatch(r'_shared/[A-Za-z0-9_/-]+\.ts', path) or not re.fullmatch('[a-f0-9]{64}', digest):
            raise RuntimeError('invalid_manifest')
        mounted = command(['docker','exec','staysee-selfhost-functions','sha256sum','/home/deno/functions/' + path]).split()[0]
        if mounted != digest:
            raise RuntimeError('builder_mismatch')
    config = {'enabled':True, 'merchantLogin':env.get('ROBOKASSA_LIVE_MERCHANT_LOGIN'),
              'password1':env.get('ROBOKASSA_LIVE_PASSWORD_1'),
              'testPasswords':[env.get('ROBOKASSA_TEST_PASSWORD_1',''),env.get('ROBOKASSA_TEST_PASSWORD_2','')],
              'returnOrigin':'https://app.stayseeai.online'}
    payload = {'snapshot':row['snapshot'], 'email':row['email'], 'config':config}
    return json.loads(command(['node','--experimental-global-webcrypto',str(bundle)], input=json.dumps(payload)))


def send_owner(env, channel, text):
    if channel == 'email':
        user, password = env.get('POSTBOX_SMTP_USER'), env.get('POSTBOX_SMTP_PASSWORD')
        if not user or not password:
            return False
        mail = EmailMessage()
        mail['From'] = 'StaySee AI <no-reply@staysee.ru>'
        mail['To'] = OWNER_EMAIL
        mail['Subject'] = 'StaySee: ' + ('ТЕСТ оповещения оплаты' if text.startswith('ТЕСТ') else 'проверка оплаты')
        mail.set_content(text)
        with smtplib.SMTP('postbox.cloud.yandex.net', 587, timeout=8) as smtp:
            smtp.ehlo()
            smtp.starttls(context=ssl.create_default_context())
            smtp.ehlo()
            smtp.login(user, password)
            return not smtp.send_message(mail)
    token = env.get('STAYSEE_MEMORY_V3_ALERT_TELEGRAM_BOT_TOKEN','')
    chat = env.get('STAYSEE_MEMORY_V3_ALERT_TELEGRAM_CHAT_ID','')
    if channel != 'telegram' or not re.fullmatch(r'\d{5,20}:[A-Za-z0-9_-]{20,100}',token) or not re.fullmatch(r'-?[1-9]\d{0,19}',chat):
        return False
    req = urllib.request.Request('https://api.telegram.org/bot' + token + '/sendMessage',
                                 data=json.dumps({'chat_id':chat,'text':text}).encode(),
                                 headers={'Content-Type':'application/json'}, method='POST')
    # Never follow a redirect with bot token or message.
    opener = urllib.request.build_opener(RestrictedRedirect(), urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    with opener.open(req, timeout=6) as response:
        return response.status == 200 and json.loads(response.read(16384)).get('ok') is True


def inspect_env():
    x = json.loads(command(['docker','inspect','staysee-selfhost-functions','--format','{{json .Config.Env}}']))
    return dict(v.split('=',1) for v in x if '=' in v)


def observe(env):
    health = json.loads(command(['docker','inspect','staysee-selfhost-functions','--format','{{json .State.Health.Status}}']))
    worker = command(['systemctl','show','staysee-billing-worker.service','-p','ExecMainStatus','--value']).strip()
    timer = command(['systemctl','is-active','staysee-billing-worker.timer']).strip()
    unfulfilled = query("SELECT count(*) FROM public.billing_live_orders WHERE status='paid_unfulfilled'")
    backend = 'healthy' if health == 'healthy' and worker == '0' and timer == 'active' else 'backend_failed'
    results = {'backend': backend, 'fulfilment': 'paid_unfulfilled' if unfulfilled else 'healthy'}
    if env.get('ROBOKASSA_MODE') != 'live' or env.get('ROBOKASSA_LIVE_CREATE_ENABLED') != '1':
        results['form'] = 'skipped'
        return results, None
    row = query_order()
    if not eligible(row, time.time()):
        results['form'] = 'skipped'
        return results, None
    checkout = signing_bundle(env, row)
    # Recheck after signing: completed/changed orders are not classified as failures.
    latest = query_order()
    if not eligible(latest, time.time()) or latest['snapshot']['id'] != row['snapshot']['id']:
        results['form'] = 'skipped'
        return results, None
    results['form'] = open_form(checkout)
    return results, row['snapshot']['id']


def main():
    if sys.argv[1:] not in (['--run'], ['--check'], ['--test-alert']):
        raise RuntimeError('explicit_mode_required')
    env = inspect_env()
    if sys.argv[1:] == ['--check']:
        print(json.dumps({'email_configured':bool(env.get('POSTBOX_SMTP_USER') and env.get('POSTBOX_SMTP_PASSWORD')),
                          'telegram_configured':bool(env.get('STAYSEE_MEMORY_V3_ALERT_TELEGRAM_BOT_TOKEN') and env.get('STAYSEE_MEMORY_V3_ALERT_TELEGRAM_CHAT_ID')),
                          'live_mode':env.get('ROBOKASSA_MODE') == 'live', 'financial_changes':False}))
        return
    for directory in (BASE, STATE):
        s = directory.lstat()
        if not stat.S_ISDIR(s.st_mode) or s.st_uid != 0 or stat.S_IMODE(s.st_mode) != 0o700:
            raise RuntimeError('unsafe_monitor_directory')
    import fcntl
    fd = os.open(STATE / 'monitor.lock', os.O_WRONLY | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd,'w') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print('monitor_already_running')
            return
        if sys.argv[1:] == ['--test-alert']:
            text = ('ТЕСТ StaySee: предупреждения об оплате\nПроверяем доставку на почту и в Telegram.'
                    '\nЭто учебная проверка ошибки 29, а не настоящий сбой. Оплаты и доступ не менялись.')
            sent = {}
            for channel in ('email','telegram'):
                try:
                    sent[channel] = send_owner(env, channel, text)
                except Exception:
                    sent[channel] = False
            print(json.dumps({'test_delivery_accepted':sent, 'financial_changes':False}))
            if not all(sent.values()):
                raise RuntimeError('test_delivery_incomplete')
            return
        path = STATE / 'incidents.json'
        state = json.loads(path.read_text()) if path.exists() else {}
        now = int(time.time())
        save = lambda: atomic_state(path, state)
        send = lambda channel, text: send_owner(env,channel,text)
        try:
            observations, order = observe(env)
        except Exception:
            observations, order = {'monitor':'monitor_failed'}, None
        else:
            observations['monitor'] = 'healthy'
        for key in sorted(set(observations) | set(state)):
            result = observations.get(key,'skipped')
            update(state,key,result,now,send,order if key == 'form' else None,save)
        atomic_state(STATE / 'last-check.json', {'at':now,'observations':observations,'financial_changes':False})
        print(json.dumps({'observations':observations,'financial_changes':False}))


if __name__ == '__main__':
    try:
        main()
    except Exception:
        # Exception messages may contain HTTP URLs with secrets. Never print them.
        print('PAYMENT_MONITOR_UNCONFIRMED; no financial operation performed', file=sys.stderr)
        sys.exit(1)
