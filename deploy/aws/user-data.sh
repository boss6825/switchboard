#!/bin/bash
# First boot of the Switchboard API host (Amazon Linux 2023, arm64).
# Installs Docker and a swap file. Everything else (the deployer, Caddy, the
# relay's settings) is put on the box by deploy/aws/install.sh over SSH.
set -euxo pipefail
dnf -y install docker
systemctl enable --now docker
if [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap defaults 0 0' >> /etc/fstab
fi
mkdir -p /etc/switchboard /var/lib/switchboard
chmod 700 /etc/switchboard
