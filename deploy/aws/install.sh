#!/bin/bash
# Install or update the deployer and Caddy on the API host. Run as root from
# the repository's deploy/aws folder (copied over with scp):
#   sudo bash install.sh
# Idempotent. Does not touch /etc/switchboard/relay.env (the secrets).
set -euo pipefail
cd "$(dirname "$0")"
install -d -m 700 /etc/switchboard
install -d -m 755 /var/lib/switchboard
install -m 755 switchboard-deploy.sh /usr/local/bin/switchboard-deploy
install -m 644 Caddyfile /etc/switchboard/Caddyfile
[ -f /etc/switchboard/channel ] || echo main > /etc/switchboard/channel

cat > /etc/systemd/system/switchboard-deploy.service <<'UNIT'
[Unit]
Description=Pull and start the newest Switchboard relay image
After=docker.service network-online.target
Requires=docker.service

[Service]
Type=oneshot
ExecStart=/usr/local/bin/switchboard-deploy
UNIT

cat > /etc/systemd/system/switchboard-deploy.timer <<'UNIT'
[Unit]
Description=Check for a new Switchboard relay image every minute

[Timer]
OnBootSec=30s
OnUnitActiveSec=60s
AccuracySec=5s

[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
systemctl enable --now switchboard-deploy.timer

# Caddy terminates TLS; it shares the host network with the relay.
if ! docker inspect caddy >/dev/null 2>&1; then
  docker run -d --name caddy --restart unless-stopped --network host \
    -v /etc/switchboard/Caddyfile:/etc/caddy/Caddyfile:ro \
    -v caddy_data:/data -v caddy_config:/config \
    --memory 128m --log-driver journald --log-opt tag=caddy caddy:2-alpine >/dev/null
else
  docker exec caddy caddy reload --config /etc/caddy/Caddyfile
fi
echo "installed: deployer timer $(systemctl is-active switchboard-deploy.timer), caddy $(docker inspect -f '{{.State.Status}}' caddy)"
