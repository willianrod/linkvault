import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { cfg } from './config.ts';

let db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (db) return db;
  fs.mkdirSync(path.join(cfg.dataDir, 'media'), { recursive: true });
  const d = new DatabaseSync(path.join(cfg.dataDir, 'linkvault.db'));
  d.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=8000; PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;');
  migrate(d);
  db = d;
  return d;
}

function migrate(d: DatabaseSync) {
  d.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL, ui_locale TEXT NOT NULL DEFAULT 'pt-BR', content_locale TEXT NOT NULL DEFAULT 'pt-BR',
    telegram_id TEXT UNIQUE, is_admin INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS api_tokens (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created_at INTEGER NOT NULL, last_used INTEGER);
  CREATE TABLE IF NOT EXISTS tg_codes (
    code TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    url TEXT NOT NULL, url_norm TEXT NOT NULL, domain TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'other', keywords TEXT NOT NULL DEFAULT '', content TEXT NOT NULL DEFAULT '',
    image_path TEXT, shot_path TEXT, lang TEXT,
    status TEXT NOT NULL DEFAULT 'pending', error TEXT, attempts INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'web', tg_chat_id TEXT, favorite INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, processed_at INTEGER,
    UNIQUE(user_id, url_norm));
  CREATE INDEX IF NOT EXISTS idx_links_user_created ON links(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_links_status ON links(status);
  CREATE TABLE IF NOT EXISTS link_tags (
    link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE, tag TEXT NOT NULL, PRIMARY KEY(link_id, tag));
  CREATE INDEX IF NOT EXISTS idx_tags_tag ON link_tags(tag);
  CREATE VIRTUAL TABLE IF NOT EXISTS links_fts USING fts5(
    title, summary, notes, tags, keywords, domain, content, tokenize="unicode61 remove_diacritics 2", prefix='2 3 4');
  CREATE VIRTUAL TABLE IF NOT EXISTS links_tri USING fts5(
    title, summary, tags, keywords, domain, tokenize="trigram remove_diacritics 1");
  `);
  const cols = (t: string) => new Set((d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((r) => r.name));
  const add = (t: string, c: string, def: string) => { if (!cols(t).has(c)) d.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
  add('users', 'tz', "TEXT NOT NULL DEFAULT 'America/Sao_Paulo'");
  add('api_tokens', 'scope', "TEXT NOT NULL DEFAULT 'write'");
  add('links', 'item_type', "TEXT NOT NULL DEFAULT 'link'");   // link | note
  add('links', 'body', "TEXT NOT NULL DEFAULT ''");            // markdown body for notes
  add('links', 'collection', 'TEXT');                          // profile | project | NULL
  add('links', 'created_by', "TEXT NOT NULL DEFAULT 'user'");  // user | telegram | hermes | <token name>
  add('links', 'open_count', 'INTEGER NOT NULL DEFAULT 0');
  add('links', 'last_opened_at', 'INTEGER');
  add('links', 'dead', 'INTEGER NOT NULL DEFAULT 0');
  add('links', 'checked_at', 'INTEGER');
  d.exec(`
  CREATE INDEX IF NOT EXISTS idx_links_type ON links(user_id, item_type, collection);
  CREATE TABLE IF NOT EXISTS opens (link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE, ts INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_opens_link ON opens(link_id, ts);
  CREATE TABLE IF NOT EXISTS revisions (id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    title TEXT NOT NULL, body TEXT NOT NULL, by TEXT NOT NULL, ts INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_rev_item ON revisions(item_id, ts DESC);
  CREATE TABLE IF NOT EXISTS snapshots (id INTEGER PRIMARY KEY, link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL, path TEXT NOT NULL, pdf_path TEXT, bytes INTEGER NOT NULL, title TEXT NOT NULL DEFAULT '',
    text_sample TEXT NOT NULL DEFAULT '', similarity REAL);
  CREATE INDEX IF NOT EXISTS idx_snap_link ON snapshots(link_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS embeddings (item_id INTEGER PRIMARY KEY REFERENCES links(id) ON DELETE CASCADE,
    model TEXT NOT NULL, dim INTEGER NOT NULL, vec BLOB NOT NULL, text_hash TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS reminders (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id INTEGER REFERENCES links(id) ON DELETE CASCADE, text TEXT NOT NULL DEFAULT '', remind_at INTEGER NOT NULL,
    recurrence TEXT NOT NULL DEFAULT 'none', status TEXT NOT NULL DEFAULT 'pending', created_by TEXT NOT NULL DEFAULT 'user',
    created_at INTEGER NOT NULL, fired_at INTEGER);
  CREATE INDEX IF NOT EXISTS idx_rem_due ON reminders(status, remind_at);
  CREATE TABLE IF NOT EXISTS receipts (link_id INTEGER PRIMARY KEY REFERENCES links(id) ON DELETE CASCADE,
    vendor TEXT NOT NULL DEFAULT '', cnpj TEXT NOT NULL DEFAULT '', issued_at TEXT NOT NULL DEFAULT '',
    total REAL, tax REAL, discount REAL, items TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS transcripts (link_id INTEGER PRIMARY KEY REFERENCES links(id) ON DELETE CASCADE,
    lang TEXT NOT NULL DEFAULT '', blocks TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  `);
  add('receipts', 'discount', 'REAL'); // added after the first receipts deploy; no-op on fresh DBs
}

export const now = () => Math.floor(Date.now() / 1000);
