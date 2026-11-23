# Deploy (Proxmox LXC 101 "linkvault", 192.168.0.46)

- Debian 13 unprivileged LXC, 2 cores, 1.5 GB RAM, 8 GB disk. Packages: chromium, Node 26 (/opt), `opencode-ai` (global).
- App in `/opt/linkvault` (user `linkvault`), data in `/var/lib/linkvault` (SQLite + media), config in `/etc/linkvault.env` (0600).
- OpenCode auth for the `opencode-go` provider lives in `/home/linkvault/.local/share/opencode/auth.json`.

## Update
    # on the Proxmox host
    cd ~/dev/linkvault && git archive HEAD | pct exec 101 -- tar -x -C /opt/linkvault
    pct exec 101 -- bash -c 'chown -R linkvault /opt/linkvault; cd /opt/linkvault; su linkvault -s /bin/bash -c "export PATH=/usr/local/bin:\$PATH; npm ci && npm run build"; systemctl restart linkvault-web linkvault-worker'

## Telegram
Create a bot with @BotFather, then set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_BOT_USERNAME` in `/etc/linkvault.env` and `systemctl restart linkvault-worker`.

## Semantic search
Add `GEMINI_API_KEY=<google ai studio key>` to `/etc/linkvault.env` and restart the worker. The worker backfills existing links automatically (4 items every ~30s while idle).

## YouTube transcripts
`apt-get install -y python3-pip && pip3 install --break-system-packages "yt-dlp[default,curl-cffi]" bgutil-ytdlp-pot-provider` plus the bgutil POT server (clone https://github.com/Brainicism/bgutil-ytdlp-pot-provider, `npm ci && npx tsc` in `server/`, run `node build/main.js` — unit: `bgutil-pot.service`). The worker user needs `/home/linkvault/.config/yt-dlp/config` with `--js-runtimes node:/opt/node-v26.8.1-linux-x64/bin/node`. Native caption tracks are preferred; machine translations are only a last resort (YouTube rate-limits them).
