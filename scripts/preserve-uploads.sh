#!/bin/bash
# Stops the running API and copies client files that older releases kept inside the container
# into the permanent uploads volume. Safe to repeat: existing files are never overwritten.
# Usage: scripts/preserve-uploads.sh <compose command...>
#   scripts/preserve-uploads.sh docker compose --env-file .env.docker.prod -f docker-compose.prod.yml
# Set OLD_BACKEND to the old container's id when it belongs to another release folder or project.
set -euo pipefail
compose=("$@")
old="${OLD_BACKEND:-$("${compose[@]}" ps -aq backend | head -n 1)}"
if [ -z "$old" ]; then echo "No earlier API container found, nothing to copy."; exit 0; fi

docker stop "$old" >/dev/null
if ! docker cp "$old:/app/wwwroot/uploads" - >/dev/null 2>&1; then
  if docker cp "$old:/app/wwwroot" - >/dev/null 2>&1; then echo "The earlier container holds no uploads."; exit 0; fi
  echo "Could not read files from the earlier container; it was started again." >&2
  docker start "$old" >/dev/null
  exit 1
fi
echo "Copying uploaded files into the permanent volume."
docker cp "$old:/app/wwwroot/uploads" - | "${compose[@]}" run --rm --no-deps -T --entrypoint tar backend \
  -C /app/App_Data/uploads --strip-components=1 --skip-old-files -xf - || {
  echo "Copy failed; the earlier container was started again." >&2
  docker start "$old" >/dev/null
  exit 1
}
