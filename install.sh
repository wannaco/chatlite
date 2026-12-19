#!/usr/bin/env bash
# ChatLite installer — sets up .env and starts the container with Docker.
#
#   From a clone:   ./install.sh
#   One-liner:      curl -fsSL https://raw.githubusercontent.com/wannaco/chatlite/main/install.sh | bash
#
# Safe to re-run: it keeps an existing .env and just restarts the container.
set -e

say()  { printf '\n\033[1;36m%s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m%s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m%s\033[0m\n' "$*" >&2; exit 1; }

# Open the real terminal as fd 3 (the script itself may be piped: curl ... | bash)
# so the email prompt still works. Silently skipped if there is no terminal.
have_tty=0
{ exec 3<>/dev/tty; } 2>/dev/null && have_tty=1

ask() {
  local prompt="$1" default="${2:-}" ans=""
  if [ "$have_tty" = "1" ]; then
    printf '%s' "$prompt" >&3 2>/dev/null || true
    IFS= read -r ans <&3 2>/dev/null || true
  fi
  printf '%s' "${ans:-$default}"
}

# ── 1. Docker ────────────────────────────────────────────────────────────
command -v docker >/dev/null 2>&1 || die "Docker is not installed. Install it first: https://docs.docker.com/engine/install/"
if docker compose version >/dev/null 2>&1; then
  DC="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  DC="docker-compose"
else
  die "The 'docker compose' plugin is missing. See https://docs.docker.com/compose/install/"
fi

# ── 2. Where to install ──────────────────────────────────────────────────
# From a clone: the directory holding this script.
# One-liner:    ~/chatlite (override with CHATLITE_DIR=/some/path).
SELF_DIR=""
if [ -n "${BASH_SOURCE:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

if [ -n "$SELF_DIR" ] && [ -f "$SELF_DIR/docker-compose.yml" ]; then
  cd "$SELF_DIR"
else
  WORKDIR="${CHATLITE_DIR:-$HOME/chatlite}"
  mkdir -p "$WORKDIR"
  cd "$WORKDIR"
  echo "Installing into $WORKDIR"
fi

# One-liner installs have no repo files — write docker-compose.yml for them.
if [ ! -f docker-compose.yml ]; then
  cat > docker-compose.yml <<'YAML'
services:
  chatlite:
    image: ghcr.io/wannaco/chatlite:latest
    restart: unless-stopped
    ports:
      - "${CHATLITE_PORT:-8090}:8090"
    volumes:
      - chatlite-data:/data
    environment:
      PB_ADMIN_EMAIL: "${CHATLITE_ADMIN_EMAIL}"
      PB_ADMIN_PASSWORD: "${CHATLITE_ADMIN_PASSWORD}"
      PB_PORT: "8090"

volumes:
  chatlite-data:
YAML
fi

# ── 3. .env ──────────────────────────────────────────────────────────────
if [ -f .env ]; then
  echo ".env already exists — keeping your settings."
else
  PW="$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 24)"
  EMAIL="$(ask 'Admin email (used to log in) [admin@example.com]: ' 'admin@example.com')"
  cat > .env <<EOF
# ChatLite settings — created by install.sh
CHATLITE_ADMIN_EMAIL=$EMAIL
CHATLITE_ADMIN_PASSWORD=$PW
CHATLITE_PORT=8090
EOF
  chmod 600 .env
  echo "Created .env with a generated admin password."
fi

EMAIL="$(grep '^CHATLITE_ADMIN_EMAIL=' .env | cut -d= -f2-)"
PASS="$(grep '^CHATLITE_ADMIN_PASSWORD=' .env | cut -d= -f2-)"
PORT="$(grep '^CHATLITE_PORT=' .env | cut -d= -f2-)"
PORT="${PORT:-8090}"

[ -n "$PASS" ] && [ "$PASS" != "change-me-to-a-long-password" ] || die "CHATLITE_ADMIN_PASSWORD is not set in .env — edit .env and run the installer again."

# ── 4. Start ─────────────────────────────────────────────────────────────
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
  ChatLite is up.   (installed in $(pwd))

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

  Settings: $(pwd)/.env · data: the "chatlite-data" Docker volume
────────────────────────────────────────────────────────────────────────
EOF

warn "This serves plain HTTP. For a domain + automatic HTTPS, run:  ./setup-https.sh"
warn "Need it set up for you (Docker + domain + SSL + backups)?  https://booking.thinkcloud.dev/book/free-consultation"
