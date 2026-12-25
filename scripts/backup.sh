#!/bin/bash
# Daily backup of the database, uploaded client files and signing keys, run by the "backup" service.
#   backup.sh        keep running and back up once a day
#   backup.sh once   back up now and exit
# Copies stay on this server. Send /backups somewhere else too: a lost disk loses both.
set -euo pipefail
umask 077

keep_days="${BACKUP_KEEP_DAYS:-14}"
host="${BACKUP_DB_HOST:-sqlserver}"
database="$(printf '%s' "${ConnectionStrings__SqlServer:-}" | tr ';' '\n' | sed -nE 's/^[[:space:]]*(Database|Initial Catalog)[[:space:]]*=[[:space:]]*(.*)$/\2/Ip' | head -n 1)"
database="${database:-Lawyer}"
[[ "$database" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "Unexpected database name"; exit 1; }

sql() { SQLCMDPASSWORD="$MSSQL_SA_PASSWORD" /opt/mssql-tools18/bin/sqlcmd -S "$host" -U sa -C -b -Q "$1"; }

backup() {
  local name
  name="/backups/$(date -u +%Y%m%dT%H%M%SZ)"
  # SQL Server writes the .bak itself, as its own user (10001).
  chown 10001:0 /backups && chmod 700 /backups || return 1
  # Leftovers of an interrupted run.
  find /backups -maxdepth 1 -type f \( -name '*.bak' -o -name '*.partial' \) -delete
  sql "BACKUP DATABASE [$database] TO DISK = N'$name.bak' WITH CHECKSUM, INIT" || return 1
  sql "RESTORE VERIFYONLY FROM DISK = N'$name.bak' WITH CHECKSUM" || return 1
  gzip -c "$name.bak" > "$name.db.partial" || return 1
  tar -czf "$name.files.partial" -C /data . || return 1
  mv "$name.files.partial" "$name.files.tar.gz" && mv "$name.db.partial" "$name.db.bak.gz" || return 1
  rm -f "${name:?}.bak"
  find /backups -maxdepth 1 -type f -name '*.gz' -mtime "+$keep_days" -delete
  echo "Backup finished: $name"
}

if [ "${1:-}" = once ]; then backup; exit; fi

while true; do
  if [ -z "$(find /backups -maxdepth 1 -name '*.db.bak.gz' -mmin -1430 -print -quit)" ]; then
    backup || echo "BACKUP FAILED, retrying within the hour" >&2
  fi
  sleep 1800
done
