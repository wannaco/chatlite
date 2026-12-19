#!/usr/bin/env bash
# ChatLite HTTPS setup — adds a tiny Caddy sidecar for a domain + SSL.
#
#   From the ChatLite folder:   ./setup-https.sh
#   Non-interactive:            CHATLITE_DOMAIN=chat.example.com ./setup-https.sh
#
# What it does:
#   - asks for your domain and your email (for Let's Encrypt expiry notices)
#   - writes a Caddyfile (automatic Let's Encrypt, or a Cloudflare Origin
#     Certificate if you prefer that instead)
#   - starts ChatLite + Caddy with `docker compose -f docker-compose.https.yml`
#   - prints your https:// URLs and the widget line
#
# Requires a real public domain pointing at this server, and ports 80/443 open.
set -e

say()  { printf '\n\033[1;36m%s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m%s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m%s\033[0m\n' "$*" >&2; exit 1; }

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

# ── 1. Docker / compose (same requirements as install.sh) ────────────────
command -v docker >/dev/null 2>&1 || die "Docker is not installed. Install it first: https://docs.docker.com/engine/install/"
if docker compose version >/dev/null 2>&1; then
  DC="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  DC="docker-compose"
else
  die "The 'docker compose' plugin is missing. See https://docs.docker.com/compose/install/"
fi

# ── 2. Where the install lives ───────────────────────────────────────────
SELF_DIR=""
if [ -n "${BASH_SOURCE:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi
if [ -n "$SELF_DIR" ] && [ -f "$SELF_DIR/docker-compose.yml" ]; then
  cd "$SELF_DIR"
else
  WORKDIR="${CHATLITE_DIR:-$HOME/chatlite}"
  cd "$WORKDIR"
fi
[ -f docker-compose.yml ] || die "No docker-compose.yml here — run ./install.sh first (from the same folder)."
[ -f .env ] || die "No .env found — run ./install.sh first."

EMAIL="$(grep '^CHATLITE_ADMIN_EMAIL=' .env | cut -d= -f2- || true)"
PASS="$(grep '^CHATLITE_ADMIN_PASSWORD=' .env | cut -d= -f2- || true)"
[ -n "$PASS" ] && [ "$PASS" != "change-me-to-a-long-password" ] || die "CHATLITE_ADMIN_PASSWORD is not set in .env — edit .env and run ./install.sh."

# ── 3. Domain + email + mode ─────────────────────────────────────────────
DOMAIN="${CHATLITE_DOMAIN:-$(ask 'Your domain (e.g. chat.example.com): ' '')}"
DOMAIN="$(printf '%s' "$DOMAIN" | sed -E 's#^https?://##; s#/.*$##' | tr -d ' ')"
case "$DOMAIN" in
  *.*) ;;
  *) die "That does not look like a domain. Set CHATLITE_DOMAIN or re-run and enter one." ;;
esac

ACME_EMAIL="${CHATLITE_ACME_EMAIL:-$(ask "Email for Let's Encrypt notices [$EMAIL]: " "$EMAIL")}"
ACME_EMAIL="${ACME_EMAIL:-$EMAIL}"

MODE="${CHATLITE_TLS_MODE:-}"
if [ -z "$MODE" ]; then
  if [ "$have_tty" = "1" ]; then
    MODE="$(ask 'TLS mode - 1) automatic HTTPS certificate (default) 2) Cloudflare Origin Certificate: ' '1')"
  else
    MODE="1"
  fi
fi
case "$MODE" in
  2|cloudflare) MODE="cloudflare" ;;
  *) MODE="letsencrypt" ;;
esac

# upsert a KEY=VALUE into .env (keeps everything else)
set_env() {
  local key="$1" val="$2"
  if grep -q "^${key}=" .env 2>/dev/null; then
    sed -i "s#^${key}=.*#${key}=${val}#" .env
  else
    printf '\n%s=%s\n' "$key" "$val" >> .env
  fi
}
set_env CHATLITE_DOMAIN "$DOMAIN"
set_env CHATLITE_ACME_EMAIL "$ACME_EMAIL"
set_env CHATLITE_TLS_MODE "$MODE"

# One-liner installs only have docker-compose.yml — write the HTTPS file too.
if [ ! -f docker-compose.https.yml ]; then
  cat > docker-compose.https.yml <<'YAML'
services:
  chatlite:
    image: ghcr.io/wannaco/chatlite:latest
    restart: unless-stopped
    expose:
      - "8090"
    volumes:
      - chatlite-data:/data
    environment:
      PB_ADMIN_EMAIL: "${CHATLITE_ADMIN_EMAIL}"
      PB_ADMIN_PASSWORD: "${CHATLITE_ADMIN_PASSWORD}"
      PB_PORT: "8090"

  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
      - "443:443/udp"
    environment:
      CHATLITE_DOMAIN: "${CHATLITE_DOMAIN:?set CHATLITE_DOMAIN in .env (run ./setup-https.sh)}"
      CHATLITE_ACME_EMAIL: "${CHATLITE_ACME_EMAIL:-}"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config
      - ./caddy-certs:/certs:ro
    depends_on:
      - chatlite

volumes:
  chatlite-data:
  caddy-data:
  caddy-config:
YAML
fi

# ── 4. Caddyfile ─────────────────────────────────────────────────────────
mkdir -p caddy-certs
if [ "$MODE" = "cloudflare" ]; then
  CERT="${CHATLITE_TLS_CERT:-$(ask 'Path to your Cloudflare Origin Certificate (.pem): ' '')}"
  KEY="${CHATLITE_TLS_KEY:-$(ask 'Path to its private key (.key): ' '')}"
  [ -n "$CERT" ] && [ -f "$CERT" ] || die "Certificate file not found: $CERT"
  [ -n "$KEY" ] && [ -f "$KEY" ] || die "Key file not found: $KEY"
  cp "$CERT" caddy-certs/origin-cert.pem
  cp "$KEY"  caddy-certs/origin-key.pem
  chmod 600 caddy-certs/origin-key.pem
  warn "Cloudflare cert/key copied into ./caddy-certs/ (gitignored — never commit them)."
  cat > Caddyfile <<'CADDY'
{$CHATLITE_DOMAIN} {
    tls /certs/origin-cert.pem /certs/origin-key.pem
    reverse_proxy chatlite:8090
}
CADDY
else
  cat > Caddyfile <<'CADDY'
{$CHATLITE_DOMAIN} {
    reverse_proxy chatlite:8090
}
CADDY
fi

# ── 5. Start ChatLite + Caddy ────────────────────────────────────────────
say "Starting ChatLite + Caddy (domain: $DOMAIN)…"
$DC -f docker-compose.https.yml up -d

say "Caddy is obtaining/loading the certificate…"
ok=""
for _ in $(seq 1 30); do
  if curl -fsSk -m 3 "https://127.0.0.1/api/health" >/dev/null 2>&1 || curl -fsS -m 3 "http://127.0.0.1/api/health" >/dev/null 2>&1; then ok=1; break; fi
  sleep 2
done
[ -n "$ok" ] || warn "Not answering on 80/443 yet — check DNS + ports, then:  $DC -f docker-compose.https.yml logs caddy"

cat <<EOF

────────────────────────────────────────────────────────────────────────
  ChatLite is now behind HTTPS.

  Agent inbox    https://${DOMAIN}/inbox/
  Admin panel    https://${DOMAIN}/_/
  Demo widget    https://${DOMAIN}/demo/

  Login:  ${EMAIL}
  Pass:   (in .env — CHATLITE_ADMIN_PASSWORD)

  Widget line for your website (before </body>):

   <script src="https://${DOMAIN}/widget.js" data-site="SITE_KEY" defer></script>

  From now on use this file for updates/logs:
     docker compose -f docker-compose.https.yml pull && docker compose -f docker-compose.https.yml up -d
     docker compose -f docker-compose.https.yml logs -f

  Settings: $(pwd)/.env · TLS certs live in the Caddy container (caddy-data volume)
────────────────────────────────────────────────────────────────────────
EOF
