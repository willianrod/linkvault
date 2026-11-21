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
}

export const now = () => Math.floor(Date.now() / 1000);
