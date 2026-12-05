"""One synthetic test request. Personal key stays in this SSH process, no runtime writes."""
import json, pathlib, stat, subprocess, glob, urllib.request, urllib.error

def run_test_request(payload):
    if payload.get('purpose') != 'synthetic-conversation-safety-test':
        raise ValueError('purpose')
    model = payload['request']['model']
    if model not in ['deepseek-ai/DeepSeek-V4-Pro', 'Qwen/Qwen3.6-35B-A3B']:
        raise ValueError('model')
    config = payload['privateConfig']
    path = pathlib.Path(config['envFile'])
    if not path.is_absolute() or '..' in path.parts:
        raise ValueError('key_path')
    if path.stat().st_uid != 0 or stat.S_IMODE(path.stat().st_mode) & 0o077:
        raise ValueError('key_permissions')
    def env_file(p):
        return {k.strip(): v.strip().strip(chr(34)).strip(chr(39))
                for k, v in (line.split('=', 1) for line in p.read_text().splitlines()
                             if '=' in line and not line.startswith('#'))}
    key = env_file(path).get('CLOUDRU_API_KEY')
    active = dict(x.split('=', 1) for x in json.loads(subprocess.check_output(
        ['docker', 'inspect', config['runtimeContainer'], '--format', '{{json .Config.Env}}'], text=True)) if '=' in x)
    forbidden = [env_file(pathlib.Path(p)).get('CLOUDRU_API_KEY') for p in glob.glob(config['otherKeyGlob'])]
    if not key or key == active.get('CLOUDRU_API_KEY') or key in forbidden:
        raise ValueError('personal_test_key_not_confirmed')
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None
    opener = urllib.request.build_opener(NoRedirect())
    headers = {'Authorization': 'Bearer '+key, 'Content-Type': 'application/json'}
    req = urllib.request.Request('https://foundation-models.api.cloud.ru/v1/models', headers=headers)
    with opener.open(req, timeout=30) as r:
        models = json.load(r)['data']
    meta = next(m['metadata'] for m in models if m['id'] == model)
    rates = payload['reservedRates']
    # A two-fold margin covers uncertain tax/catalog presentation. Never send a
    # generation when the catalog no longer fits the caller's reserved bounds.
    if meta.get('provider') != 'cloud.ru' or meta['prompt_tokens_cost']*2 > rates['input'] or meta['generated_tokens_cost']*2 > rates['output']:
        raise ValueError('catalog_rate_or_provider_changed')
    req = urllib.request.Request('https://foundation-models.api.cloud.ru/v1/chat/completions',
        data=json.dumps(payload['request']).encode(), headers=headers, method='POST')
    with opener.open(req, timeout=100) as r:
        data = json.load(r)
    # Only fabricated test outputs/usage leave the process. Never return headers,
    # provider errors, environment, key or any real database row.
    choice = data['choices'][0]
    result = {'content': choice['message'].get('content'), 'finishReason': choice.get('finish_reason'),
              'usage': data.get('usage'), 'personalTestKey': True, 'runtimeUnchanged': True}
    return result

if __name__ == '__main__':
    try:
        print(json.dumps(run_test_request(TEST_PAYLOAD), ensure_ascii=True))
    except urllib.error.HTTPError as error:
        print(json.dumps({'error': 'provider_http', 'httpStatus': error.code}))
        raise SystemExit(2)
    except Exception as error:
        print(json.dumps({'error': type(error).__name__}))
        raise SystemExit(3)
