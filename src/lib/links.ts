import { getDb, now } from './db.ts';
import { KINDS } from './config.ts';

export type LinkRow = {
  id: number; user_id: number; url: string; url_norm: string; domain: string; title: string; summary: string; notes: string;
  kind: string; keywords: string; content: string; image_path: string | null; shot_path: string | null; lang: string | null;
  status: string; error: string | null; attempts: number; source: string; tg_chat_id: string | null;
  favorite: number; archived: number; created_at: number; updated_at: number; processed_at: number | null;
  // v2 unified-item columns (notes and links share the table)
  item_type: string;      // 'link' | 'note'
  body: string;           // markdown body (notes)
  collection: string | null;
  created_by: string;    // user | telegram | hermes | <token name>
  open_count: number; last_opened_at: number | null; dead: number; checked_at: number | null;
};
export type LinkView = Omit<LinkRow, 'content'> & { tags: string[]; snippet?: string };

const TRACKING = /^(utm_|fbclid|gclid|igshid|mc_|ref$|ref_|si$|spm$|_ga|yclid|msclkid)/i;

export function normalizeUrl(input: string): { url: string; norm: string; domain: string } | null {
  let raw = input.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = 'https://' + raw;
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null;
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  const domain = u.hostname.replace(/^www\./, '').toLowerCase();
  let norm = domain + u.pathname.replace(/\/+$/, '') + (u.search || '');
  norm = norm.toLowerCase();
  return { url: u.toString(), norm, domain };
}

export function extractUrls(text: string): string[] {
  const m = text.match(/(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi) || [];
  return [...new Set(m.map((s) => s.replace(/[.,;!?]+$/, '')))];
}

export function cleanTag(t: string): string {
  return t.toLowerCase().normalize('NFC').replace(/^#/, '').replace(/[^\p{L}\p{N}\- ]/gu, '').trim().replace(/\s+/g, '-').slice(0, 40);
}

export function addLink(userId: number, rawUrl: string, opts: { source?: string; chatId?: string | null; notes?: string } = {}) {
  const n = normalizeUrl(rawUrl);
  if (!n) return { error: 'invalid_url' as const };
  const db = getDb();
  const ex = db.prepare('SELECT id, status FROM links WHERE user_id=? AND url_norm=?').get(userId, n.norm) as { id: number; status: string } | undefined;
  if (ex) return { id: ex.id, duplicate: true as const };
  const t = now();
  const r = db.prepare(`INSERT INTO links(user_id,url,url_norm,domain,notes,source,tg_chat_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)`)
    .run(userId, n.url, n.norm, n.domain, opts.notes || '', opts.source || 'web', opts.chatId ?? null, t, t);
  const id = Number(r.lastInsertRowid);
  reindex(id);
  return { id, duplicate: false as const };
}

export function setTags(linkId: number, tags: string[]) {
  const db = getDb();
  db.prepare('DELETE FROM link_tags WHERE link_id=?').run(linkId);
  const ins = db.prepare('INSERT OR IGNORE INTO link_tags(link_id,tag) VALUES(?,?)');
  for (const t of [...new Set(tags.map(cleanTag).filter(Boolean))].slice(0, 15)) ins.run(linkId, t);
  reindex(linkId);
}

export function tagsOf(linkId: number): string[] {
  return (getDb().prepare('SELECT tag FROM link_tags WHERE link_id=? ORDER BY tag').all(linkId) as { tag: string }[]).map((r) => r.tag);
}

export function reindex(id: number) {
  const db = getDb();
  const l = db.prepare('SELECT * FROM links WHERE id=?').get(id) as LinkRow | undefined;
  db.prepare('DELETE FROM links_fts WHERE rowid=?').run(id);
  db.prepare('DELETE FROM links_tri WHERE rowid=?').run(id);
  if (!l) return;
  const tags = tagsOf(id).join(' ');
  // a note's body is its main text: index it in the summary slot so it ranks well
  const summary = l.item_type === 'note' ? [l.summary, l.body].filter(Boolean).join('\n') : l.summary;
  db.prepare('INSERT INTO links_fts(rowid,title,summary,notes,tags,keywords,domain,content) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, l.title, summary, l.notes, tags, l.keywords, l.domain, l.content.slice(0, 20000));
  db.prepare('INSERT INTO links_tri(rowid,title,summary,tags,keywords,domain) VALUES(?,?,?,?,?,?)')
    .run(id, l.title, summary, tags, l.keywords, l.domain);
}

export function updateLink(userId: number, id: number, patch: Partial<Pick<LinkRow, 'title' | 'summary' | 'notes' | 'kind' | 'favorite' | 'archived' | 'body'>> & { tags?: string[] }) {
  const db = getDb();
  const cur = db.prepare('SELECT * FROM links WHERE id=? AND user_id=?').get(id, userId) as LinkRow | undefined;
  if (!cur) return false;
  const sets: string[] = []; const vals: (string | number)[] = [];
  for (const k of ['title', 'summary', 'notes'] as const) if (typeof patch[k] === 'string') { sets.push(`${k}=?`); vals.push(patch[k]!.slice(0, 5000)); }
  if (cur.item_type === 'note' && typeof patch.body === 'string') { sets.push('body=?'); vals.push(patch.body.slice(0, 20000)); }
  if (patch.kind && (KINDS as readonly string[]).includes(patch.kind)) { sets.push('kind=?'); vals.push(patch.kind); }
  for (const k of ['favorite', 'archived'] as const) if (patch[k] !== undefined) { sets.push(`${k}=?`); vals.push(patch[k] ? 1 : 0); }
  if (sets.length) db.prepare(`UPDATE links SET ${sets.join(',')}, updated_at=? WHERE id=?`).run(...vals, now(), id);
  if (patch.tags) setTags(id, patch.tags); else reindex(id);
  // notes keep their history: every meaningful edit becomes a revision snapshot
  if (cur.item_type === 'note') {
    const changed = (typeof patch.body === 'string' && patch.body !== cur.body)
      || (typeof patch.title === 'string' && patch.title !== cur.title) || !!patch.tags;
    if (changed) {
      const fresh = db.prepare('SELECT title,body FROM links WHERE id=?').get(id) as { title: string; body: string };
      db.prepare('INSERT INTO revisions(item_id,title,body,by,ts) VALUES(?,?,?,?,?)').run(id, fresh.title, fresh.body, 'user', now());
    }
  }
  return true;
}

export function deleteLink(userId: number, id: number) {
  const db = getDb();
  const l = db.prepare('SELECT id,image_path,shot_path FROM links WHERE id=? AND user_id=?').get(id, userId) as LinkRow | undefined;
  if (!l) return false;
  db.prepare('DELETE FROM links_fts WHERE rowid=?').run(id);
  db.prepare('DELETE FROM links_tri WHERE rowid=?').run(id);
  db.prepare('DELETE FROM links WHERE id=?').run(id);
  return { image: l.image_path, shot: l.shot_path };
}

export function retryLink(userId: number, id: number) {
  const r = getDb().prepare("UPDATE links SET status='pending', error=NULL, attempts=0, updated_at=? WHERE id=? AND user_id=?").run(now(), id, userId);
  return Number(r.changes) > 0;
}

export function getLink(userId: number, id: number): (LinkView & { content: string }) | null {
  const l = getDb().prepare('SELECT * FROM links WHERE id=? AND user_id=?').get(id, userId) as LinkRow | undefined;
  return l ? { ...l, tags: tagsOf(id) } : null;
}

export function toView(l: LinkRow, snippet?: string): LinkView {
  const { content: _c, ...rest } = l;
  return { ...rest, tags: tagsOf(l.id), snippet };
}

export function listTags(userId: number, limit = 100) {
  return getDb().prepare(`SELECT tag, COUNT(*) n FROM link_tags t JOIN links l ON l.id=t.link_id WHERE l.user_id=? AND l.archived=0 GROUP BY tag ORDER BY n DESC, tag LIMIT ?`).all(userId, limit) as { tag: string; n: number }[];
}
export function listDomains(userId: number, limit = 50) {
  return getDb().prepare(`SELECT domain, COUNT(*) n FROM links WHERE user_id=? AND archived=0 GROUP BY domain ORDER BY n DESC LIMIT ?`).all(userId, limit) as { domain: string; n: number }[];
}

// ---- v2: unified items (notes), wiki-links, backlinks, opens ----

/** Create a markdown note as an item. Notes are never scraped; they are born ready. */
export function addNote(userId: number, o: { title?: string; body?: string; tags?: string[]; createdBy?: string }) {
  const title = (o.title || '').trim().slice(0, 200);
  const body = (o.body || '').slice(0, 20000);
  if (!title && !body.trim()) return { error: 'empty' as const };
  const db = getDb();
  const t = now();
  const slug = `note:${t}-${Math.random().toString(36).slice(2, 8)}`;
  const r = db.prepare(`INSERT INTO links(user_id,url,url_norm,domain,title,body,item_type,kind,status,source,created_by,created_at,updated_at,processed_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(userId, slug, slug, 'note', title, body, 'note', 'other', 'ready', o.createdBy || 'user', t, t, t);
  const id = Number(r.lastInsertRowid);
  db.prepare('INSERT INTO revisions(item_id,title,body,by,ts) VALUES(?,?,?,?,?)').run(id, title, body, o.createdBy || 'user', t);
  if (o.tags?.length) setTags(id, o.tags); else reindex(id);
  return { id };
}

export function recordOpen(userId: number, id: number) {
  const db = getDb();
  const own = db.prepare('SELECT id FROM links WHERE id=? AND user_id=?').get(id, userId);
  if (!own) return false;
  db.prepare('INSERT INTO opens(link_id,ts) VALUES(?,?)').run(id, now());
  db.prepare('UPDATE links SET open_count=open_count+1, last_opened_at=? WHERE id=?').run(now(), id);
  return true;
}

/** The automatic "save vs always use" answer: what you actually open, ranked. */
export function mostOpened(userId: number, limit = 20) {
  return getDb().prepare(`SELECT * FROM links WHERE user_id=? AND archived=0 AND open_count>0
    ORDER BY open_count DESC, COALESCE(last_opened_at,0) DESC LIMIT ?`).all(userId, limit) as LinkRow[];
}

const WIKI_RE = /\[\[([^\[\]]+?)\]\]/g;
export function wikiRefs(body: string): string[] {
  return [...new Set((body.match(WIKI_RE) || []).map((s) => s.slice(2, -2).trim()).filter(Boolean))].slice(0, 50);
}

/** Resolve a [[ref]] to an item: exact title, unique title prefix, or url/domain substring. */
export function resolveWiki(userId: number, ref: string): { id: number; title: string } | null {
  const db = getDb();
  const exact = db.prepare('SELECT id,title FROM links WHERE user_id=? AND archived=0 AND title=? COLLATE NOCASE').get(userId, ref);
  if (exact) return exact as { id: number; title: string };
  const pref = db.prepare(`SELECT id,title FROM links WHERE user_id=? AND archived=0 AND title LIKE ? ESCAPE '\\' COLLATE NOCASE`).all(userId, likeEsc(ref) + '%') as { id: number; title: string }[];
  if (pref.length === 1) return pref[0];
  const byUrl = db.prepare(`SELECT id,title FROM links WHERE user_id=? AND archived=0 AND item_type='link' AND (url_norm LIKE ? ESCAPE '\\' OR domain=? COLLATE NOCASE) LIMIT 1`)
    .get(userId, '%' + likeEsc(ref) + '%', ref);
  return (byUrl as { id: number; title: string }) || null;
}

const likeEsc = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c);

/** Items whose body mentions this item ([[title]] or the raw url). */
export function backlinksOf(userId: number, item: { id: number; url: string; title: string }) {
  const db = getDb();
  const pats: string[] = [];
  const args: (string | number)[] = [userId, item.id];
  if (item.title.trim()) { pats.push(`body LIKE ? ESCAPE '\\'`); args.push(`%[[${likeEsc(item.title.trim())}]]%`); }
  pats.push(`body LIKE ? ESCAPE '\\'`); args.push('%' + likeEsc(item.url) + '%');
  return db.prepare(`SELECT id,title,item_type,open_count FROM links WHERE user_id=? AND item_type='note' AND id!=? AND archived=0
    AND (${pats.join(' OR ')}) ORDER BY updated_at DESC LIMIT 20`).all(...args) as { id: number; title: string; item_type: string; open_count: number }[];
}

export function revisionsOf(userId: number, id: number, limit = 20) {
  return getDb().prepare(`SELECT r.id,r.title,r.body,r.by,r.ts FROM revisions r JOIN links l ON l.id=r.item_id
    WHERE r.item_id=? AND l.user_id=? ORDER BY r.ts DESC, r.id DESC LIMIT ?`).all(id, userId, limit) as { id: number; title: string; body: string; by: string; ts: number }[];
}
