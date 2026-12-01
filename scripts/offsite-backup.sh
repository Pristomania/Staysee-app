#!/usr/bin/env bash
# Sends one night's copy outside the server (01.12.2026): the database with what a restore needs, closed with the owner's
# public key, into Yandex Object Storage in Russia. Usage: offsite-backup.sh <database dump>   (daily-backup.sh does it)
#   /root/backup-offsite/yandex.conf  BUCKET, KEY_ID, KEY_SECRET; root only, written by set-backup-key.sh
#   /root/backup-offsite/public.pem   the owner's public key. The private one is never on the server.
# To open a copy (on the owner's computer, asks for the password of the key):
#   openssl cms -decrypt -inform DER -binary -in staysee-DATE.tar.cms -inkey staysee-backup-private.pem -out staysee.tar
# The OFFSITE_* variables are for trying it without Yandex.
set -euo pipefail
dump=${1:?usage: offsite-backup.sh <database dump>}
home=${OFFSITE_HOME:-/root/backup-offsite}
live=${OFFSITE_LIVE:-/opt/staysee-selfhost/deploy/supabase-selfhost}
address=${OFFSITE_URL:-https://storage.yandexcloud.net}
[ -s "$dump" ] || { echo "no database copy to send"; exit 1; }
[ -s "$home/public.pem" ] || { echo "no public key: $home/public.pem"; exit 1; }
# shellcheck disable=SC1091
. "$home/yandex.conf"
umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/pack" "$work/pack/settings"
cp "$dump" "$work/pack/database.dump"
docker exec staysee-selfhost-db pg_dumpall -U supabase_admin --globals-only > "$work/pack/roles.sql"
# The settings hold the keys of the app: without them a restored database does not make a working app.
cp -p "$live/.env" "$live"/functions*.env "$live/docker-compose.yml" "$work/pack/settings/"
for extra in /etc/nginx/nginx.conf /etc/nginx/sites-enabled/staysee /root/restore_acl.sh; do
  if [ -f "$extra" ]; then cp -p "$extra" "$work/pack/settings/"; fi
done
name="staysee-$(date -u +%F).tar.cms"
tar -C "$work/pack" -cf - database.dump roles.sql settings |
  openssl cms -encrypt -binary -stream -aes-256-cbc -outform DER -out "$work/$name" "$home/public.pem"
sum=$(sha256sum "$work/$name" | cut -d' ' -f1)
# The key goes to curl through its input, so that it is not seen in the list of processes.
printf 'user = "%s:%s"\n' "$KEY_ID" "$KEY_SECRET" |
  curl --silent --show-error --fail --retry 3 --max-time 900 --config - --aws-sigv4 "aws:amz:ru-central1:s3" \
    --header "x-amz-content-sha256: $sum" --upload-file "$work/$name" --output /dev/null "$address/$BUCKET/$name"
date -u +%FT%TZ > "$home/last-sent"
echo "$(date -u +%FT%TZ) copy sent outside: $name, $(stat -c %s "$work/$name") bytes"
