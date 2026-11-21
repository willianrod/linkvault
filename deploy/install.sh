#!/usr/bin/env bash
# Run inside the LXC as root after copying the repo to /opt/linkvault (see deploy/README.md).
set -euo pipefail
cd /opt/linkvault
[ -f /etc/linkvault.env ] || { cp .env.example /etc/linkvault.env; chmod 600 /etc/linkvault.env; chown linkvault /etc/linkvault.env; }
cp deploy/linkvault-*.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now linkvault-web linkvault-worker
