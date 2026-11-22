# LinkVault

Save links *and notes* from Telegram (or the web), let an AI agent scrape and tag them, then find anything by *what it does* — your second brain for things you don't want to lose.

- **Intake:** Telegram bot (`/vincular CODE` links a chat to an account) + PWA manual add (also an Android/iOS share target). **Notes** are markdown items that live alongside links — mention anything with `[[title]]` and it becomes a two-way link (backlinks on both sides).
- **Agent:** worker scrapes with headless Chromium (screenshot + OG image + text), then `opencode run --model opencode-go/glm-5.3-flash` returns title, summary, notes, kind, tags and search keywords in the account's *content language*.
- **Search:** SQLite FTS5 (weighted BM25, accent-insensitive, prefix) merged with a trigram index (typos, partial words, domains) and — when `GEMINI_API_KEY` is set — semantic vectors (`gemini-embedding-001`) so you find things by *what they do* even with zero shared words. Operators: `tag:` `domain:` `kind:` `is:fav` `is:archived` `after:` `before:` `source:` `"phrase"` `-exclude`.
- **Reminders:** attach a reminder (once / daily / weekly / monthly) to any item from its detail page; the worker fires it to your Telegram at the scheduled time.
- **Most opened:** opening an item counts. Sort by *mais abertos* — the automatic answer to "save or always use" — no manual ranking to maintain.
- **Offline snapshots:** every scrape saves a self-contained HTML copy (scripts stripped, CSS inlined, images embedded) plus the clean reading text — up to 10 versions per link, each diffed with shingle similarity so you can see whether anything changed. Served sandboxed at `/api/snapshots/:id`.
- **Notas fiscais:** share an NFC-e/NF-e URL and the agent extracts the receipt — vendor, CNPJ, date, total, tax and line items — stored structurally (`receipts` table, kind `nota fiscal`) and rendered as a receipt card. The offline snapshot is your digital paper copy.
- **Accounts:** multi-user, per-account UI language and agent-output language (pt-BR, en). Add locales in `src/messages/` + `src/lib/config.ts`.
- **V2 (iOS):** all features are behind a REST API authenticated with `Authorization: Bearer lv_...` (create in Account → API tokens).

## Run
    npm i && npm run build
    DATA_DIR=./data npm start      # web on :3100
    DATA_DIR=./data npm run worker # queue + Telegram long-polling

Requires Node >= 24 (`node:sqlite`), Chromium, and the `opencode` CLI logged in to the model provider.

## Semantic search (optional)
Set `GEMINI_API_KEY` (Google AI Studio) to enable vector search. The worker embeds each item's *distilled* text — title, summary, tags, keywords, notes, domain — right after the agent writes them, and backfills old items in the background. Search merges cosine scores with lexical results via RRF. Only the agent's distilled text is sent to Google — never raw page content. Without the key (or when the API fails), lexical search works unchanged. Related env: `GEMINI_EMBED_MODEL` (default `gemini-embedding-001`), `EMBED_DIM` (default 768).

## API (cookie or Bearer)
`GET/POST /api/links` (`?type=link|note`, `?sort=opened`) · `POST /api/notes` · `GET/PATCH/DELETE /api/links/:id` (PATCH `{retry:true}` reprocesses; notes accept `body`) · `POST /api/links/:id/open` (counts an open) · `POST /api/links/:id/snapshot` (queues an offline capture) · `GET /api/snapshots/:id[?text=1]` · `GET/POST /api/reminders` · `PATCH /api/reminders/:id` · `GET /api/tags[?q=]` · `GET /api/media/:file` · `GET/PATCH /api/me` · `POST /api/me/telegram-code` · `POST /api/me/tokens` · `GET /api/health`

## Security notes
Scraper blocks private/loopback/link-local targets (DNS-resolved, applied to every sub-request). Passwords use scrypt. Sessions are httpOnly cookies. Media is served only to the owning account.

## Deploy
See `deploy/` (LXC provisioning script + systemd units).

## MCP server (second brain for agents)
`mcp/server.mjs` is a zero-dependency stdio MCP server over the REST API. Wire it into Hermes (or any MCP client):

```yaml
mcp_servers:
  linkvault:
    command: /usr/local/bin/node
    args: [/root/dev/linkvault/mcp/server.mjs]
    env:
      LV_TOKEN: lv_...   # Account → API tokens
      LV_API: http://192.168.0.46:3100
```

Tools: `search_items` (semantic + operators), `get_item`, `save_link` (agent scrapes async), `create_note` (with `[[wiki-links]]`), `set_reminder`. Verify with `hermes mcp test linkvault`.
