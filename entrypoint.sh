#!/bin/sh
# ChatLite container entrypoint: create the PocketBase superuser from env (first
# boot, idempotent), then serve.
set -e

if [ -n "$PB_ADMIN_EMAIL" ] && [ -n "$PB_ADMIN_PASSWORD" ]; then
  /app/pocketbase superuser upsert "$PB_ADMIN_EMAIL" "$PB_ADMIN_PASSWORD" --dir=/data >/dev/null 2>&1 || true
fi

exec /app/pocketbase serve \
  --http=0.0.0.0:${PB_PORT:-8090} \
  --dir=/data \
  --hooksDir=/app/pb_hooks \
  --publicDir=/app/pb_public \
  --migrationsDir=/app/pb_migrations
