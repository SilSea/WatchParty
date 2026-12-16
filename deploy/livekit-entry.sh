#!/bin/sh
# LiveKit entrypoint that keeps --node-ip in step with a DDNS / relay hostname.
#
# NODE_IP_HOST set   -> resolve it (IPv4) and advertise that IP; re-check every
#                       NODE_IP_CHECK_SECONDS. When the IP changes (seen twice in a row, so
#                       one odd DNS answer doesn't restart anything), stop LiveKit and exit:
#                       Docker's restart policy starts the container again with the new IP.
# NODE_IP_HOST unset -> advertise NODE_IP (default 127.0.0.1), no watching.
# Extra arguments are passed to livekit-server.
#
# WEBHOOK_URL set    -> LiveKit posts room events there (the token server uses participant_joined
#                       to remove banned viewers). Added to the config as `webhook:`, signed with
#                       the API key from LIVEKIT_KEYS, so no extra secret is needed.

CHECK_SECONDS="${NODE_IP_CHECK_SECONDS:-300}"

log() { echo "[node-ip] $*"; }

resolve() {
  getent ahostsv4 "$NODE_IP_HOST" 2>/dev/null | awk 'NR == 1 { print $1 }'
}

if [ -n "$NODE_IP_HOST" ]; then
  ip=""
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do # DNS may not be ready right after boot: wait up to ~1 min
    ip="$(resolve)"
    [ -n "$ip" ] && break
    sleep 5
  done
  if [ -z "$ip" ]; then
    ip="${NODE_IP:-127.0.0.1}"
    log "cannot resolve $NODE_IP_HOST, falling back to $ip"
  else
    log "$NODE_IP_HOST -> $ip"
  fi
else
  ip="${NODE_IP:-127.0.0.1}"
fi

if [ -n "$WEBHOOK_URL" ]; then
  key="${LIVEKIT_KEYS%%:*}"
  body="$(cat /etc/livekit.yaml)
webhook:
  api_key: $key
  urls:
    - $WEBHOOK_URL"
  log "webhook -> $WEBHOOK_URL"
  set -- "$@" --config-body "$body" # takes precedence over --config
fi

/livekit-server --node-ip "$ip" "$@" &
lk=$!
trap 'kill -TERM "$lk" 2>/dev/null; wait "$lk"; exit 0' TERM INT

if [ -n "$NODE_IP_HOST" ]; then
  (
    pending=""
    while sleep "$CHECK_SECONDS"; do
      now="$(resolve)"
      if [ -z "$now" ] || [ "$now" = "$ip" ]; then
        pending=""
        continue # DNS hiccup or unchanged: keep running
      fi
      if [ "$now" = "$pending" ]; then
        log "$NODE_IP_HOST changed $ip -> $now: restarting LiveKit"
        kill -TERM "$lk"
        exit 0
      fi
      pending="$now"
      log "$NODE_IP_HOST now resolves to $now (was $ip); confirming on next check"
    done
  ) &
  watcher=$!
fi

wait "$lk"
code=$?
[ -n "$watcher" ] && kill "$watcher" 2>/dev/null
# Non-zero so Docker restarts us (also after a watcher-triggered stop).
[ "$code" -eq 0 ] && code=1
exit "$code"
