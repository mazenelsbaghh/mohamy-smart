#!/bin/bash
set -euo pipefail

echo "Starting deployment..."

# Navigate to application directory
cd /opt/mohamy-smart

# Pull latest changes
release_sha="${1:-}"
if [ -n "$release_sha" ]; then
  test "$(git rev-parse HEAD)" = "$release_sha"
else
  git fetch origin main
  git checkout --detach origin/main
fi

compose=(docker compose --env-file .env.docker.prod -f docker-compose.prod.yml)
"${compose[@]}" config --quiet
"${compose[@]}" build
"${compose[@]}" up -d --wait --wait-timeout 360 sqlserver clamav
"${compose[@]}" run --rm --no-deps backup once
"${compose[@]}" run --rm --no-deps backend --migrate-only
bash scripts/preserve-uploads.sh "${compose[@]}"
"${compose[@]}" up -d --no-build --wait --wait-timeout 360
"${compose[@]}" exec -T backend curl -fsS --max-time 10 http://localhost:8080/health/ready

# Clean up stale Docker data without discarding fresh build cache on every deploy.
echo "🧹 Cleaning stale docker images and build cache..."
docker image prune -f --filter "until=168h"
docker builder prune -f --filter "until=168h"

echo "Deployment completed successfully!"
