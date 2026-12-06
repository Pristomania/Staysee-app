#!/usr/bin/env bash
# Run as root with this directory uploaded to /root/staysee-smartcaptcha-release.
# No secret values or rendered compose configurations are printed.
set -euo pipefail
cd /opt/staysee-selfhost/deploy/supabase-selfhost
release=${1:?release directory required}
test -f "$release/gateway.mjs"
test -f "$release/signupConsentPolicy.json"
test -f "$release/signupPolicy.mjs"
test -f "$release/compose.override.yml"
test ! -e docker-compose.override.yml || { echo 'Existing compose override: inspect before installing'; exit 1; }
grep -q '^SMARTCAPTCHA_SERVER_KEY=.' .env || { echo 'Server key missing'; exit 1; }
grep -q 'http://auth:9999' kong.yml || { echo 'Unexpected Kong targets'; exit 1; }
stamp=$(date +%Y%m%d%H%M%S)
backup="kong.yml.before-smartcaptcha-$stamp"
cp -p kong.yml "$backup"
mkdir -p smartcaptcha
install -m 644 "$release/gateway.mjs" smartcaptcha/gateway.mjs
install -m 644 "$release/signupConsentPolicy.json" smartcaptcha/signupConsentPolicy.json
install -m 644 "$release/signupPolicy.mjs" smartcaptcha/signupPolicy.mjs
install -m 644 "$release/compose.override.yml" docker-compose.override.yml
docker compose up -d --no-deps captcha-gateway
healthy=false
for i in $(seq 1 30); do
  if [ "$(docker inspect --format '{{.State.Health.Status}}' staysee-smartcaptcha)" = healthy ]; then healthy=true; break; fi
  sleep 1
done
$healthy || { echo 'Gateway failed health check; Auth routes unchanged'; exit 1; }
policy_sha=$(sha256sum "$release/signupConsentPolicy.json" | awk '{print $1}')
# Check the actual read-only mount as the non-root runtime user BEFORE routing.
docker exec --user node staysee-smartcaptcha node /app/signupPolicy.mjs "$policy_sha"
python3 - <<'PY'
from pathlib import Path
p = Path('kong.yml')
s = p.read_text()
assert 'http://auth:9999' in s
# Write in place: Kong has a bind mount to this inode.
p.write_text(s.replace('http://auth:9999', 'http://captcha-gateway:9998'))
PY
# Re-render with the existing container environment, then graceful reload.
# Uses the existing entrypoint, replacing only its last docker-start command.
reload_kong() {
  docker exec staysee-selfhost-kong sh -c 'sed "s/exec \/entrypoint.sh kong docker-start/exec kong reload/" /home/kong/kong-entrypoint.sh > /tmp/staysee-kong-reload.sh && sh /tmp/staysee-kong-reload.sh'
}
if ! reload_kong; then
  cat "$backup" > kong.yml
  reload_kong
  echo 'Reload failed; previous Auth routes restored'
  exit 1
fi
echo "SmartCaptcha gateway installed. Rollback template: $backup"
