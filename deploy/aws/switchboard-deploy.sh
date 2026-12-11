#!/bin/bash
# Pull-based deploy for the Switchboard relay. A systemd timer runs this every
# minute. It pulls ghcr.io/boss6825/switchboard-relay:<channel> (channel is the
# tag in /etc/switchboard/channel, normally "main"), and when the image differs
# from the running one it replaces the container, waits for /healthz, and
# rolls back to the previous container if the new one does not come up.
#
# Nothing pushes to this machine and no cloud credentials live in CI: GitHub
# Actions only publishes images. To roll back, point "main" at an older image
# (the Rollback workflow) or write an older tag (sha-<commit>) into
# /etc/switchboard/channel.
set -uo pipefail
REPO=ghcr.io/boss6825/switchboard-relay
CHANNEL=$(tr -d '[:space:]' < /etc/switchboard/channel 2>/dev/null || true)
CHANNEL=${CHANNEL:-main}
STATE=/var/lib/switchboard
ENV_FILE=/etc/switchboard/relay.env
mkdir -p "$STATE"

exec 9>/run/switchboard-deploy.lock
flock -n 9 || exit 0
[ -f "$ENV_FILE" ] || { echo "no $ENV_FILE yet; not deploying"; exit 0; }

if ! docker pull -q "$REPO:$CHANNEL" >/dev/null 2>"$STATE/pull.err"; then
  echo "pull of $REPO:$CHANNEL failed: $(tail -1 "$STATE/pull.err")"
  exit 1
fi
NEW=$(docker image inspect -f '{{.Id}}' "$REPO:$CHANNEL")
CUR=$(docker inspect -f '{{.Image}}' relay 2>/dev/null || true)
RUNNING=$(docker inspect -f '{{.State.Running}}' relay 2>/dev/null || echo false)
FORCE=0
[ "${1:-}" = "--force" ] && FORCE=1   # recreate even if the image is the same (after a settings change)
[ "$FORCE" = 0 ] && [ "$NEW" = "$CUR" ] && [ "$RUNNING" = true ] && exit 0
if [ "$FORCE" = 0 ] && [ "$NEW" != "$CUR" ] && grep -qx "$NEW" "$STATE/bad" 2>/dev/null; then exit 0; fi

COMMIT=$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$NEW" 2>/dev/null || true)
echo "deploying $CHANNEL ${COMMIT:0:7} ($NEW)"

run() {
  docker run -d --name relay --restart unless-stopped --network host \
    --env-file "$ENV_FILE" --memory 640m --log-driver journald --log-opt tag=relay "$1" >/dev/null
}

docker rm -f relay-prev >/dev/null 2>&1 || true
if [ -n "$CUR" ]; then
  docker stop -t 20 relay >/dev/null 2>&1 || true
  docker rename relay relay-prev
fi
run "$NEW"

ok=0
for _ in $(seq 1 45); do
  sleep 2
  if [ "$(docker inspect -f '{{.State.Running}}' relay 2>/dev/null)" != true ]; then break; fi
  if curl -fsS -m 3 http://127.0.0.1:8787/healthz >/dev/null 2>&1; then ok=1; break; fi
done

if [ "$ok" = 1 ]; then
  docker rm -f relay-prev >/dev/null 2>&1 || true
  echo "$NEW" > "$STATE/current"
  echo "$(date -u +%FT%TZ) $CHANNEL ${COMMIT:-?} $NEW" >> "$STATE/history"
  echo "deployed ${COMMIT:0:7}"
  docker image prune -af --filter "until=168h" >/dev/null 2>&1 || true
  exit 0
fi

echo "new image did not pass /healthz; rolling back. Its last log lines:"
docker logs --tail 40 relay 2>&1 | sed 's/^/  /'
docker rm -f relay >/dev/null 2>&1 || true
echo "$NEW" >> "$STATE/bad"
if [ -n "$CUR" ]; then
  docker rename relay-prev relay && docker start relay >/dev/null && echo "previous image restored"
fi
exit 1
