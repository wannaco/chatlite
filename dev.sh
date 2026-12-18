#!/usr/bin/env bash
# ChatLite local dev helper: start / stop / status / logs / restart / superuser.
# Keeps one PocketBase instance on 127.0.0.1:8093 and logs to /tmp/chatlite_pb.log.
set -u

cd "$(dirname "$0")" || exit 1

PORT=8093
LOG=/tmp/chatlite_pb.log
PIDFILE=/tmp/chatlite_pb.pid

# Matches the exact chatlite instance (not other pocketbase processes on this box).
running_pid() {
  # ^ anchored so it never matches a bash -c wrapper whose command line contains the pattern
  pgrep -f "^\./pocketbase serve .*--http=127.0.0.1:${PORT}" | head -n1
}

is_up() {
  curl -sS -m 3 -o /dev/null "http://127.0.0.1:${PORT}/api/health"
}

cmd=${1:-status}

case "$cmd" in
  start)
    if [ -n "$(running_pid)" ]; then
      echo "already running (pid $(running_pid))"
      is_up && echo "health: ok" || echo "health: NOT responding"
      exit 0
    fi
    echo "starting on 127.0.0.1:${PORT} (log: ${LOG})"
    nohup ./pocketbase serve \
      --http="127.0.0.1:${PORT}" \
      --dir=./pb_data \
      --hooksDir=./pb_hooks \
      --publicDir=./pb_public >>"${LOG}" 2>&1 &
    echo $! > "${PIDFILE}"
    sleep 2
    is_up && echo "started + healthy: http://127.0.0.1:${PORT}/demo.html" || {
      echo "started but health check failed — see ${LOG}"
      tail -n 20 "${LOG}"
      exit 1
    }
    ;;

  stop)
    pid="$(running_pid)"
    if [ -z "$pid" ]; then
      echo "not running"
      exit 0
    fi
    echo "stopping pid ${pid}"
    kill "$pid" 2>/dev/null
    for _ in $(seq 1 10); do
      [ -z "$(running_pid)" ] && break
      sleep 0.5
    done
    [ -n "$(running_pid)" ] && { echo "still alive — sending SIGKILL"; kill -9 "$pid" 2>/dev/null; }
    rm -f "${PIDFILE}"
    echo "stopped"
    ;;

  restart)
    "$0" stop
    sleep 1
    "$0" start
    ;;

  logs)
    exec tail -n "${2:-40}" -f "${LOG}"
    ;;

  superuser)
    set -a; [ -f .env ] && . ./.env; set +a
    [ -n "${PB_PASS:-}" ] || { echo "PB_PASS is not set (copy .env.example to .env and fill it)"; exit 1; }
    ./pocketbase superuser upsert "${PB_ADMIN:-admin@example.com}" "$PB_PASS" --dir=./pb_data
    ;;

  status|*)
    pid="$(running_pid)"
    if [ -z "$pid" ]; then
      echo "chatlite: DOWN (no process on ${PORT})"
      exit 1
    fi
    echo "chatlite: RUNNING (pid ${pid})"
    echo "  demo:   http://127.0.0.1:${PORT}/demo.html"
    echo "  inbox:  http://127.0.0.1:${PORT}/inbox.html"
    echo "  admin:  http://127.0.0.1:${PORT}/_/"
    for path in api/health demo.html inbox.html widget.js; do
      code=$(curl -sS -m 3 -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}/${path}" 2>/dev/null)
      echo "  ${path}: ${code:-timeout}"
    done
    ;;
esac
