#!/usr/bin/env bash
# The owner types the Yandex storage settings here; the secret is not shown. Then the latest copy is sent at once, so
# that it is seen to work. Run on the server: bash /opt/staysee-selfhost/scripts/set-backup-key.sh
set -euo pipefail
home=${OFFSITE_HOME:-/root/backup-offsite}
[ -s "$home/public.pem" ] || { echo "Сначала создайте ключ на своём компьютере (make-backup-key.ps1). Ничего не записано."; exit 1; }
printf 'Имя бакета (хранилища) в Яндексе: '
IFS= read -r BUCKET || true
printf 'Идентификатор ключа (не секретный): '
IFS= read -r KEY_ID || true
printf 'Секретный ключ (вставьте и нажмите Enter, на экране он не появится): '
IFS= read -rs KEY_SECRET || true
echo
clean() { printf '%s' "$1" | tr -d '[:space:]'; }
BUCKET=$(clean "${BUCKET:-}"); KEY_ID=$(clean "${KEY_ID:-}"); KEY_SECRET=$(clean "${KEY_SECRET:-}")
[[ "$BUCKET" =~ ^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$ ]] || { echo "Это не похоже на имя бакета. Ничего не записано."; exit 1; }
[[ "$KEY_ID" =~ ^[A-Za-z0-9_-]{16,128}$ ]] || { echo "Это не похоже на идентификатор ключа. Ничего не записано."; exit 1; }
[[ "$KEY_SECRET" =~ ^[A-Za-z0-9_+/=-]{24,128}$ ]] || { echo "Это не похоже на секретный ключ. Ничего не записано."; exit 1; }
umask 077
printf 'BUCKET=%q\nKEY_ID=%q\nKEY_SECRET=%q\n' "$BUCKET" "$KEY_ID" "$KEY_SECRET" > "$home/yandex.conf"
echo "Записано. Пробую отправить последнюю копию..."
latest=$(ls -1t /root/backups/daily/staysee-*.dump 2>/dev/null | head -1)
[ -n "$latest" ] || { echo "На сервере ещё нет ни одной копии."; exit 1; }
if bash "$(dirname "$0")/offsite-backup.sh" "$latest"; then
  echo "ГОТОВО: копия ушла в Яндекс. Дальше это происходит само каждую ночь."
else
  echo "Не отправилось. Перешлите разработчику строки выше (секретов в них нет)."
  exit 1
fi
