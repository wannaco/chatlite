#!/bin/sh
# ChatLite container entrypoint: create the PocketBase superuser from env
# (idempotent, every boot), then serve.
set -e

if [ -z "$PB_ADMIN_PASSWORD" ]; then
  echo "ChatLite: PB_ADMIN_PASSWORD is not set — refusing to start." >&2
  echo "  Put CHATLITE_ADMIN_EMAIL / CHATLITE_ADMIN_PASSWORD in your .env" >&2
  echo "  (see .env.example) and run 'docker compose up -d' again." >&2
  exit 1
fi

if [ -n "$PB_ADMIN_EMAIL" ]; then
  /app/pocketbase superuser upsert "$PB_ADMIN_EMAIL" "$PB_ADMIN_PASSWORD" --dir=/data >/dev/null 2>&1 || true
fi

exec /app/pocketbase serve \
  --http=0.0.0.0:${PB_PORT:-8090} \
  --dir=/data \
  --hooksDir=/app/pb_hooks \
  --publicDir=/app/pb_public \
  --migrationsDir=/app/pb_migrations
