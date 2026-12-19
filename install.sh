#!/usr/bin/env bash
# ChatLite installer — sets up .env and starts the container with Docker.
#
#   ./install.sh
#
# Safe to re-run: it keeps an existing .env and just restarts the container.
set -e
cd "$(dirname "$0")"

say()  { printf '\n\033[1;36m%s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m%s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m%s\033[0m\n' "$*" >&2; exit 1; }

# ── 1. Docker ────────────────────────────────────────────────────────────
command -v docker >/dev/null 2>&1 || die "Docker is not installed. Install it first: https://docs.docker.com/engine/install/"
if docker compose version >/dev/null 2>&1; then
  DC="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  DC="docker-compose"
else
  die "The 'docker compose' plugin is missing. See https://docs.docker.com/compose/install/"
fi

# ── 2. .env ──────────────────────────────────────────────────────────────
set_kv() { # set_kv KEY VALUE  (rewrites the line in .env)
  local key="$1" val="$2"
  grep -v "^${key}=" .env > .env.tmp 2>/dev/null || true
  printf '%s=%s\n' "$key" "$val" >> .env.tmp
  mv .env.tmp .env
}

if [ -f .env ]; then
  echo ".env already exists — keeping your settings."
else
  cp .env.example .env

  # generate a strong password (letters + digits, no ambiguity)
  PW="$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 24)"
  EMAIL=""
  if [ -t 0 ]; then
    read -r -p "Admin email (used to log in) [admin@example.com]: " EMAIL || true
  fi
  EMAIL="${EMAIL:-admin@example.com}"

  set_kv CHATLITE_ADMIN_EMAIL "$EMAIL"
  set_kv CHATLITE_ADMIN_PASSWORD "$PW"
  chmod 600 .env
  echo "Created .env with a generated admin password."
fi

# read back what we will use
EMAIL="$(grep '^CHATLITE_ADMIN_EMAIL=' .env | cut -d= -f2-)"
PASS="$(grep '^CHATLITE_ADMIN_PASSWORD=' .env | cut -d= -f2-)"
PORT="$(grep '^CHATLITE_PORT=' .env | cut -d= -f2-)"
PORT="${PORT:-8090}"

[ -n "$PASS" ] && [ "$PASS" != "change-me-to-a-long-password" ] || die "CHATLITE_ADMIN_PASSWORD is not set in .env — edit .env and run ./install.sh again."

# ── 3. Start ─────────────────────────────────────────────────────────────
say "Pulling the image and starting ChatLite…"
$DC up -d

say "Waiting for ChatLite to answer…"
ok=""
for _ in $(seq 1 40); do
  if curl -fsS -m 2 "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then ok=1; break; fi
  sleep 2
done
[ -n "$ok" ] || warn "ChatLite did not answer yet — check:  $DC logs -f"

HOST="$(hostname -I 2>/dev/null | awk '{print $1}')"
HOST="${HOST:-localhost}"

cat <<EOF

────────────────────────────────────────────────────────────────────────
  ChatLite is up.

  Agent inbox    http://${HOST}:${PORT}/inbox/
  Admin panel    http://${HOST}:${PORT}/_/     (PocketBase)
  Demo widget    http://${HOST}:${PORT}/demo/

  Login:  ${EMAIL}
  Pass:   ${PASS}

  Next steps:
   1. Log in to the inbox.
   2. Open the ⚙ button to edit the sample site (greeting, menu, hours)
      or create a new site from the site selector ("+ New site").
   3. Put the widget on your website — one line, before </body>:

   <script src="http://${HOST}:${PORT}/widget.js" data-site="SITE_KEY" defer></script>

  Settings live in .env · data lives in the "chatlite-data" Docker volume.
────────────────────────────────────────────────────────────────────────
EOF
