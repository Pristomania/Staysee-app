# Run once on the owner's computer: makes the pair of keys that closes the copies of the database. The private key stays
# here, protected by a password the owner types; only the public one goes to the server.
param([string]$Folder = 'D:\StaySee-key')
$ErrorActionPreference = 'Stop'
$openssl = 'C:\Program Files\Git\usr\bin\openssl.exe'
$private = Join-Path $Folder 'staysee-backup-private.pem'
$public = Join-Path $Folder 'staysee-backup-public.pem'
if (-not (Test-Path $openssl)) { Write-Host 'Не нашла openssl (ставится вместе с Git). Напишите разработчику.'; exit 1 }
if (Test-Path $private) {
  Write-Host "Ключ уже есть: $private. Новый не создаю, чтобы старые копии не стали нечитаемыми."
} else {
  New-Item -ItemType Directory -Force $Folder | Out-Null
  Write-Host ''
  Write-Host 'Придумайте пароль для ключа и введите его два раза. На экране он не появится.'
  Write-Host 'Без этого пароля и без файла ключа копии открыть НЕЛЬЗЯ, восстановить пароль невозможно.'
  Write-Host ''
  & $openssl req -x509 -newkey rsa:4096 -sha256 -days 3650 -subj '/CN=StaySee backup' -keyout $private -out $public
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $public)) {
    Remove-Item $private -ErrorAction SilentlyContinue
    Write-Host 'Ключ не создан (пароль должен быть не короче 4 знаков и совпасть оба раза). Запустите ещё раз.'
    exit 1
  }
}
$ssh = @('-i', "$env:USERPROFILE\.ssh\staysee-ru-admin", '-o', 'IdentitiesOnly=yes', '-o', "UserKnownHostsFile=$env:USERPROFILE\.ssh\known_hosts_staysee_beget")
& ssh @ssh root@155.212.133.56 'install -d -m 700 /root/backup-offsite'
& scp @ssh $public root@155.212.133.56:/root/backup-offsite/public.pem
if ($LASTEXITCODE -ne 0) { Write-Host 'Открытый ключ не отправился на сервер. Проверьте интернет и запустите ещё раз.'; exit 1 }
Write-Host ''
Write-Host "ГОТОВО. Папку $Folder скопируйте ещё в одно место (например, на флешку), а пароль запишите там, где не потеряете."
