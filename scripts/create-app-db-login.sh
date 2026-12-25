#!/bin/bash
# Creates a database login limited to the application's own database, to replace "sa" in the connection string.
# Usage: APP_DB_PASSWORD='...' scripts/create-app-db-login.sh <compose command...>
# Then set User Id=mohamy_app and that password in ConnectionStrings__SqlServer and restart the API.
set -euo pipefail
: "${APP_DB_PASSWORD:?Set APP_DB_PASSWORD to a new strong password}"
case "$APP_DB_PASSWORD" in *[\'\;\$\"]*) echo "Use a password without quotes, ; or \$"; exit 1;; esac
export APP_DB_PASSWORD APP_DB_NAME="${APP_DB_NAME:-Lawyer}"
"$@" exec -T -e APP_DB_PASSWORD -e APP_DB_NAME sqlserver bash -c '
SQLCMDPASSWORD="$MSSQL_SA_PASSWORD" /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b' <<'SQL'
IF SUSER_ID(N'mohamy_app') IS NULL
  CREATE LOGIN mohamy_app WITH PASSWORD = N'$(APP_DB_PASSWORD)', CHECK_POLICY = ON;
ELSE
  ALTER LOGIN mohamy_app WITH PASSWORD = N'$(APP_DB_PASSWORD)';
GO
USE [$(APP_DB_NAME)];
IF USER_ID(N'mohamy_app') IS NULL CREATE USER mohamy_app FOR LOGIN mohamy_app;
ALTER ROLE db_owner ADD MEMBER mohamy_app;
GO
SQL
echo "Login mohamy_app is ready."
