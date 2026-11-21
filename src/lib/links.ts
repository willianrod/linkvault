import { getDb, now } from './db.ts';
import { KINDS } from './config.ts';

export type LinkRow = {
  id: number; user_id: number; url: string; url_norm: string; domain: string; title: string; summary: string; notes: string;
  kind: string; keywords: string; content: string; image_path: string | null; shot_path: string | null; lang: string | null;
  status: string; error: string | null; attempts: number; source: string; tg_chat_id: string | null;
  favorite: number; archived: number; created_at: number; updated_at: number; processed_at: number | null;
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
  db.prepare('INSERT INTO links_fts(rowid,title,summary,notes,tags,keywords,domain,content) VALUES(?,?,?,?,?,?,?,?)')
    .run(id, l.title, l.summary, l.notes, tags, l.keywords, l.domain, l.content.slice(0, 20000));
  db.prepare('INSERT INTO links_tri(rowid,title,summary,tags,keywords,domain) VALUES(?,?,?,?,?,?)')
    .run(id, l.title, l.summary, tags, l.keywords, l.domain);
}

export function updateLink(userId: number, id: number, patch: Partial<Pick<LinkRow, 'title' | 'summary' | 'notes' | 'kind' | 'favorite' | 'archived'>> & { tags?: string[] }) {
  const db = getDb();
  const own = db.prepare('SELECT id FROM links WHERE id=? AND user_id=?').get(id, userId);
  if (!own) return false;
  const sets: string[] = []; const vals: (string | number)[] = [];
  for (const k of ['title', 'summary', 'notes'] as const) if (typeof patch[k] === 'string') { sets.push(`${k}=?`); vals.push(patch[k]!.slice(0, 5000)); }
  if (patch.kind && (KINDS as readonly string[]).includes(patch.kind)) { sets.push('kind=?'); vals.push(patch.kind); }
  for (const k of ['favorite', 'archived'] as const) if (patch[k] !== undefined) { sets.push(`${k}=?`); vals.push(patch[k] ? 1 : 0); }
  if (sets.length) db.prepare(`UPDATE links SET ${sets.join(',')}, updated_at=? WHERE id=?`).run(...vals, now(), id);
  if (patch.tags) setTags(id, patch.tags); else reindex(id);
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
