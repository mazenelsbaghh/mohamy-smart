#!/bin/bash
# Puts the database, client files and signing keys back from one backup. The current database is replaced.
# Files added after the backup are kept. Stop the API first, and take a fresh backup if the database still opens.
# Usage: CONFIRM_RESTORE=yes scripts/restore-backup.sh <backup name> <compose command...>
#   CONFIRM_RESTORE=yes scripts/restore-backup.sh 20261225T203119Z docker compose --env-file .env.docker.prod -f docker-compose.prod.yml
set -euo pipefail
name="${1:?Give the backup name, such as 20261225T203119Z}"; shift
[[ "$name" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || { echo "Unexpected backup name"; exit 1; }
[ "${CONFIRM_RESTORE:-}" = yes ] || { echo "This replaces the current database. Set CONFIRM_RESTORE=yes to go on."; exit 1; }
if [ -n "$("$@" ps -q --status running backend)" ]; then echo "Stop the API first: $* stop backend"; exit 1; fi

# The uploads and keys volumes are read-only in the backup service, so the API service unpacks the files.
"$@" run --rm --no-deps -T -e BACKUP_NAME="$name" --entrypoint bash backup -c '
set -euo pipefail
db="$(printf "%s" "$ConnectionStrings__SqlServer" | tr ";" "\n" | sed -nE "s/^[[:space:]]*(Database|Initial Catalog)[[:space:]]*=[[:space:]]*(.*)$/\2/Ip" | head -n 1)"
[[ "$db" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "Unexpected database name"; exit 1; }
gzip -t "/backups/$BACKUP_NAME.db.bak.gz" "/backups/$BACKUP_NAME.files.tar.gz"
gunzip -c "/backups/$BACKUP_NAME.db.bak.gz" > /backups/restore.bak
trap "rm -f /backups/restore.bak" EXIT
chown 10001:0 /backups/restore.bak
SQLCMDPASSWORD="$MSSQL_SA_PASSWORD" /opt/mssql-tools18/bin/sqlcmd -S "${BACKUP_DB_HOST:-sqlserver}" -U sa -C -b -Q "
RESTORE VERIFYONLY FROM DISK = N'\''/backups/restore.bak'\'' WITH CHECKSUM;
IF DB_ID(N'\''$db'\'') IS NOT NULL ALTER DATABASE [$db] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
RESTORE DATABASE [$db] FROM DISK = N'\''/backups/restore.bak'\'' WITH REPLACE, CHECKSUM;
ALTER DATABASE [$db] SET MULTI_USER;"'
"$@" run --rm --no-deps -T --entrypoint cat backup "/backups/$name.files.tar.gz" |
  "$@" run --rm --no-deps -T --entrypoint bash backend -c '
set -euo pipefail
mkdir /tmp/restore && tar -xzf - -C /tmp/restore
cp -a /tmp/restore/uploads/. /app/App_Data/uploads/
cp -a /tmp/restore/keys/. /app/DataProtectionKeys/'
echo "Restored $name. Run the migrations, then start the API."
