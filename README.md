# LinkVault

Save links from Telegram (or the web), let an AI agent scrape and tag them, then find them by *what they do*.

- **Intake:** Telegram bot (`/vincular CODE` links a chat to an account) + PWA manual add (also an Android/iOS share target).
- **Agent:** worker scrapes with headless Chromium (screenshot + OG image + text), then `opencode run --model opencode-go/glm-5.3-flash` returns title, summary, notes, kind, tags and search keywords in the account's *content language*.
- **Search:** SQLite FTS5 (weighted BM25, accent-insensitive, prefix) merged with a trigram index (typos, partial words, domains). Operators: `tag:` `domain:` `kind:` `is:fav` `is:archived` `after:` `before:` `source:` `"phrase"` `-exclude`.
- **Accounts:** multi-user, per-account UI language and agent-output language (pt-BR, en). Add locales in `src/messages/` + `src/lib/config.ts`.
- **V2 (iOS):** all features are behind a REST API authenticated with `Authorization: Bearer lv_...` (create in Account → API tokens).

## Run
    npm i && npm run build
    DATA_DIR=./data npm start      # web on :3100
    DATA_DIR=./data npm run worker # queue + Telegram long-polling

Requires Node >= 24 (`node:sqlite`), Chromium, and the `opencode` CLI logged in to the model provider.

## API (cookie or Bearer)
`GET/POST /api/links` · `GET/PATCH/DELETE /api/links/:id` (PATCH `{retry:true}` reprocesses) · `GET /api/tags[?q=]` · `GET /api/media/:file` · `GET/PATCH /api/me` · `POST /api/me/telegram-code` · `POST /api/me/tokens` · `GET /api/health`

## Security notes
Scraper blocks private/loopback/link-local targets (DNS-resolved, applied to every sub-request). Passwords use scrypt. Sessions are httpOnly cookies. Media is served only to the owning account.

## Deploy
See `deploy/` (LXC provisioning script + systemd units).
