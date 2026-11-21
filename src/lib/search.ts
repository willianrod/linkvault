import { getDb } from './db.ts';
import { cfg } from './config.ts';
import { dot, embedQuery } from './embeddings.ts';
import { toView, type LinkRow, type LinkView } from './links.ts';

export type Parsed = {
  terms: string[]; phrases: string[]; exclude: string[];
  tags: string[]; domains: string[]; kinds: string[]; status: string[];
  fav?: boolean; archived?: boolean; after?: number; before?: number; source?: string;
};
export type SearchOpts = { q?: string; tags?: string[]; kind?: string; domain?: string; fav?: boolean; archived?: boolean;
  type?: 'link' | 'note';
  status?: string; after?: number; before?: number; sort?: 'relevance' | 'recent' | 'oldest' | 'title' | 'opened'; limit?: number; offset?: number };

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function parseDate(v: string): number | undefined {
  const m = v.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (m) return Math.floor(Date.UTC(+m[1], +m[2] - 1, +(m[3] || 1)) / 1000);
  const r = v.match(/^(\d+)([dwmy])$/i);
  if (r) { const mult = { d: 1, w: 7, m: 30, y: 365 }[r[2].toLowerCase() as 'd'] * 86400; return Math.floor(Date.now() / 1000) - +r[1] * mult; }
  return undefined;
}

/** Operators: tag:x domain:x kind:x is:fav is:archived status:error after:2025-01 before:30d source:telegram "phrase" -excluded */
export function parseQuery(q: string): Parsed {
  const p: Parsed = { terms: [], phrases: [], exclude: [], tags: [], domains: [], kinds: [], status: [] };
  const re = /(-?)(?:(\w+):)?(?:"([^"]+)"|(\S+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(q))) {
    const [, neg, key, phrase, word] = m;
    const val = phrase ?? word;
    const k = key?.toLowerCase();
    if (k && ['tag', 'domain', 'site', 'kind', 'tipo', 'is', 'status', 'after', 'before', 'source'].includes(k)) {
      const v = fold(val.replace(/^#/, ''));
      if (k === 'tag') p.tags.push(v);
      else if (k === 'domain' || k === 'site') p.domains.push(v.replace(/^www\./, ''));
      else if (k === 'kind' || k === 'tipo') p.kinds.push(v);
      else if (k === 'status') p.status.push(v);
      else if (k === 'source') p.source = v;
      else if (k === 'after') p.after = parseDate(v);
      else if (k === 'before') p.before = parseDate(v);
      else if (k === 'is') { if (/^(fav|favorite|favorito|star)/.test(v)) p.fav = true; if (/^(arch|arquiv)/.test(v)) p.archived = true; }
      continue;
    }
    const full = key && !k ? `${key}:${val}` : val;
    if (neg) p.exclude.push(fold(full));
    else if (phrase) p.phrases.push(fold(phrase));
    else p.terms.push(fold(full));
  }
  return p;
}

const ftsTok = (t: string) => '"' + t.replace(/"/g, '""') + '"';

function ftsQuery(p: Parsed, prefixLast: boolean): string | null {
  const parts: string[] = [];
  p.terms.forEach((t, i) => { const clean = t.replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); if (!clean) return;
    const toks = clean.split(' ').map(ftsTok); const last = prefixLast && i === p.terms.length - 1;
    parts.push(toks.map((x, j) => (last && j === toks.length - 1 ? x + '*' : x)).join(' ')); });
  p.phrases.forEach((t) => parts.push(ftsTok(t.replace(/[^\p{L}\p{N}]+/gu, ' ').trim())));
  if (!parts.length) return null;
  let s = parts.join(' AND ');
  const ex = p.exclude.map((t) => t.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()).filter(Boolean).map(ftsTok);
  if (ex.length) s = `(${s}) NOT (${ex.join(' OR ')})`;
  return s;
}

function filters(userId: number, p: Parsed, o: SearchOpts, alias = 'l') {
  const w: string[] = [`${alias}.user_id=?`]; const a: (string | number)[] = [userId];
  const archived = o.archived ?? p.archived ?? false;
  w.push(`${alias}.archived=${archived ? 1 : 0}`);
  if (o.fav || p.fav) w.push(`${alias}.favorite=1`);
  const tags = [...(o.tags || []), ...p.tags];
  for (const t of tags) { w.push(`EXISTS(SELECT 1 FROM link_tags t WHERE t.link_id=${alias}.id AND t.tag=?)`); a.push(t); }
  for (const d of [...(o.domain ? [o.domain] : []), ...p.domains]) { w.push(`${alias}.domain LIKE ?`); a.push('%' + d + '%'); }
  const kinds = [...(o.kind ? [o.kind] : []), ...p.kinds]; if (kinds.length) { w.push(`${alias}.kind IN (${kinds.map(() => '?').join(',')})`); a.push(...kinds); }
  const st = [...(o.status ? [o.status] : []), ...p.status]; if (st.length) { w.push(`${alias}.status IN (${st.map(() => '?').join(',')})`); a.push(...st); }
  const after = o.after ?? p.after; if (after) { w.push(`${alias}.created_at>=?`); a.push(after); }
  const before = o.before ?? p.before; if (before) { w.push(`${alias}.created_at<=?`); a.push(before); }
  if (p.source) { w.push(`${alias}.source=?`); a.push(p.source); }
  if (o.type) { w.push(`${alias}.item_type=?`); a.push(o.type); }
  return { where: w.join(' AND '), args: a };
}

export type SearchResult = { items: LinkView[]; total: number; parsed: Parsed; mode: 'browse' | 'text' | 'fuzzy' | 'semantic' };

/** Semantic retrieval: cosine over stored embeddings, merged via RRF like the trigram path. */
async function semanticScores(f: { where: string; args: (string | number)[] }, q: string): Promise<Map<number, { score: number }>> {
  const out = new Map<number, { score: number }>();
  if (!cfg.geminiKey) return out; // nothing was ever embedded; skip the API round trip
  const v = await embedQuery(q);
  if (!v) return out;
  let rows: { id: number; vec: Uint8Array }[] = [];
  try {
    rows = getDb().prepare(`SELECT e.item_id AS id, e.vec FROM embeddings e JOIN links l ON l.id=e.item_id
      WHERE ${f.where} AND e.model=? AND e.dim=?`).all(...f.args, cfg.embedModel, v.length) as { id: number; vec: Uint8Array }[];
  } catch { return out; }
  const scored = rows.map((r) => ({ id: r.id, s: dot(r.vec, v) })).filter((r) => Number.isFinite(r.s)).sort((a, b) => b.s - a.s);
  scored.slice(0, 100).forEach((r, i) => out.set(r.id, { score: 0.8 / (60 + i) }));
  return out;
}

export async function search(userId: number, o: SearchOpts): Promise<SearchResult> {
  const db = getDb();
  const p = parseQuery(o.q || '');
  const limit = Math.min(o.limit ?? 30, 100); const offset = o.offset ?? 0;
  const f = filters(userId, p, o);
  const order = o.sort === 'oldest' ? 'l.created_at ASC' : o.sort === 'title' ? 'l.title COLLATE NOCASE ASC'
    : o.sort === 'opened' ? 'l.open_count DESC, COALESCE(l.last_opened_at,0) DESC' : 'l.created_at DESC';
  const hasText = p.terms.length + p.phrases.length > 0;

  if (!hasText) {
    const total = (db.prepare(`SELECT COUNT(*) n FROM links l WHERE ${f.where}`).get(...f.args) as { n: number }).n;
    const rows = db.prepare(`SELECT l.* FROM links l WHERE ${f.where} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...f.args, limit, offset) as LinkRow[];
    return { items: rows.map((r) => toView(r)), total, parsed: p, mode: 'browse' };
  }

  // Weighted BM25: title, summary, notes, tags, keywords, domain, content
  const W = '8.0, 4.0, 3.0, 6.0, 5.0, 3.0, 1.0';
  const scores = new Map<number, { score: number; snippet?: string }>();
  const q1 = ftsQuery(p, true);
  if (q1) {
    try {
      const rows = db.prepare(`SELECT l.id, bm25(links_fts, ${W}) AS s,
          snippet(links_fts, -1, '[[', ']]', '…', 18) AS snip
        FROM links_fts JOIN links l ON l.id=links_fts.rowid WHERE links_fts MATCH ? AND ${f.where} ORDER BY s LIMIT 500`).all(q1, ...f.args) as { id: number; s: number; snip: string }[];
      rows.forEach((r, i) => scores.set(r.id, { score: 1 / (60 + i), snippet: r.snip }));
    } catch { /* malformed query: fall through to fuzzy */ }
  }
  let mode: SearchResult['mode'] = 'text';
  // Fuzzy: trigram substring matches (typos, partial words, domains). Always merged, ranked lower via RRF.
  const tri = [...p.terms, ...p.phrases].map((t) => t.replace(/[^\p{L}\p{N}.\- ]+/gu, ' ').trim()).filter((t) => t.length >= 3);
  if (tri.length) {
    const q2 = tri.map(ftsTok).join(' AND ');
    try {
      const rows = db.prepare(`SELECT l.id, bm25(links_tri, 8.0, 4.0, 6.0, 5.0, 3.0) AS s FROM links_tri JOIN links l ON l.id=links_tri.rowid
        WHERE links_tri MATCH ? AND ${f.where} ORDER BY s LIMIT 300`).all(q2, ...f.args) as { id: number; s: number }[];
      rows.forEach((r, i) => { const cur = scores.get(r.id); const add = 0.6 / (60 + i); if (cur) cur.score += add; else scores.set(r.id, { score: add }); });
    } catch { /* ignore */ }
    // typo tolerance: if nothing matched, try each term with edit-distance-ish prefix (first 4 chars)
    if (!scores.size) {
      mode = 'fuzzy';
      const pref = p.terms.filter((t) => t.length >= 4).map((t) => ftsTok(t.slice(0, Math.max(3, t.length - 2))));
      if (pref.length) {
        try {
          const rows = db.prepare(`SELECT l.id FROM links_tri JOIN links l ON l.id=links_tri.rowid WHERE links_tri MATCH ? AND ${f.where} LIMIT 100`).all(pref.join(' OR '), ...f.args) as { id: number }[];
          rows.forEach((r, i) => scores.set(r.id, { score: 0.3 / (60 + i) }));
        } catch { /* ignore */ }
      }
    }
  }
  // Semantic: embeddings catch "what it does" queries whose words never appear in the text.
  const semQ = [...p.terms, ...p.phrases].join(' ');
  const sem = await semanticScores(f, semQ);
  if (sem.size) {
    if (!scores.size) mode = 'semantic';
    sem.forEach((r, id) => { const cur = scores.get(id); if (cur) cur.score += r.score; else scores.set(id, { score: r.score }); });
  }
  // Exclusions (-term) apply to every retrieval path, including fuzzy and semantic matches
  const ex = p.exclude.map((t) => t.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()).filter(Boolean).map(ftsTok);
  if (ex.length && scores.size) {
    try {
      const bad = db.prepare('SELECT rowid FROM links_fts WHERE links_fts MATCH ?').all(ex.join(' OR ')) as { rowid: number }[];
      for (const b of bad) scores.delete(Number(b.rowid));
    } catch { /* ignore */ }
  }
  let ids = [...scores.entries()];
  if (o.sort && o.sort !== 'relevance') {
    // re-sort by column
    const rows = ids.length ? db.prepare(`SELECT id FROM links l WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY ${order}`).all(...ids.map(([id]) => id)) as { id: number }[] : [];
    ids = rows.map((r) => [r.id, scores.get(r.id)!] as [number, { score: number; snippet?: string }]);
  } else ids.sort((a, b) => b[1].score - a[1].score);
  const total = ids.length;
  const page = ids.slice(offset, offset + limit);
  const items: LinkView[] = [];
  const get = db.prepare('SELECT * FROM links WHERE id=?');
  for (const [id, s] of page) items.push(toView(get.get(id) as LinkRow, s.snippet));
  return { items, total, parsed: p, mode };
}

export function suggest(userId: number, prefix: string, limit = 8) {
  const p = fold(prefix).replace(/[^\p{L}\p{N}\- ]/gu, '').trim();
  if (!p) return { tags: [], domains: [] };
  const tags = getDb().prepare(`SELECT tag, COUNT(*) n FROM link_tags t JOIN links l ON l.id=t.link_id WHERE l.user_id=? AND t.tag LIKE ? GROUP BY tag ORDER BY n DESC LIMIT ?`).all(userId, p + '%', limit);
  const domains = getDb().prepare(`SELECT domain, COUNT(*) n FROM links WHERE user_id=? AND domain LIKE ? GROUP BY domain ORDER BY n DESC LIMIT ?`).all(userId, '%' + p + '%', limit);
  return { tags, domains };
}
