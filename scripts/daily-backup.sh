#!/usr/bin/env bash
# Run on the server once a day (cron, /etc/cron.d/staysee-backup): a copy of the whole database, checked and kept 14 days.
# It lies on the same server: it saves from a mistake or a bad change, not from the loss of the server.
set -euo pipefail
dir=/root/backups/daily
install -d -m 700 "$dir"
file="$dir/staysee-$(date -u +%F).dump"
umask 077
trap 'rm -f "$file.part"' EXIT
docker exec staysee-selfhost-db pg_dump -U supabase_admin -d postgres -Fc > "$file.part"
# A copy whose contents cannot be listed cannot be restored.
docker exec -i staysee-selfhost-db pg_restore -l < "$file.part" > /dev/null
size=$(stat -c %s "$file.part")
[ "$size" -ge 1000000 ] || { echo "$(date -u +%FT%TZ) the copy is too small: $size bytes"; exit 1; }
mv "$file.part" "$file"
find "$dir" -name 'staysee-*.dump' -mtime +13 -delete
# The policy promises that deleted data leaves the copies within 90 days: the ones made by hand before a change go too.
find /root/backups -maxdepth 1 -name '*.dump' -mtime +80 -delete
echo "$(date -u +%FT%TZ) copy made: $file, $size bytes; kept: $(find "$dir" -name 'staysee-*.dump' | wc -l)"
# A second copy outside this server, when it is set up (offsite-backup.sh). A failure there leaves this copy made; the
# morning watch tells the owner (security-watch.mjs).
if [ -f /root/backup-offsite/yandex.conf ]; then
  bash "$(dirname "$0")/offsite-backup.sh" "$file" || echo "$(date -u +%FT%TZ) the copy outside was not sent"
fi
