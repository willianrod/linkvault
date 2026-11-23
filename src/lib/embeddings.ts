import { createHash } from 'node:crypto';
import { getDb, now } from './db.ts';
import { cfg } from './config.ts';
import type { LinkRow } from './links.ts';

/**
 * Semantic embeddings via the Gemini API (gemini-embedding-001 by default).
 *
 * Only the *distilled* item text (title, summary, tags, keywords, notes, domain)
 * is ever sent — never the full scraped page content. Everything degrades to a
 * no-op when GEMINI_API_KEY is unset or the API fails: lexical search (FTS5 +
 * trigram) keeps working unchanged, and repeated failures back off so an offline
 * or misconfigured key never slows the worker or the search route.
 */

export type EmbedTask = 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';
export type EmbedRequest = { text: string; task: EmbedTask };
export type EmbedProvider = (reqs: EmbedRequest[]) => Promise<number[][] | null>;

/** Pluggable transport — tests replace this with a deterministic fake. */
let provider: EmbedProvider = geminiProvider;
export function setEmbedProvider(p: EmbedProvider) { provider = p; }

let failUntil = 0; let failBackoff = 3600; // 1h, doubling up to 24h
export const embeddingsPaused = () => Date.now() < failUntil;
function noteFailure() { failUntil = Date.now() + failBackoff * 1000; failBackoff = Math.min(failBackoff * 2, 86400); }
function noteSuccess() { failUntil = 0; failBackoff = 3600; }

const BATCH = 20; // requests per batchEmbedContents call

async function geminiProvider(reqs: EmbedRequest[]): Promise<number[][] | null> {
  if (!cfg.geminiKey) return null;
  const out: number[][] = [];
  for (let i = 0; i < reqs.length; i += BATCH) {
    const slice = reqs.slice(i, i + BATCH);
    const body = {
      requests: slice.map((r) => ({
        model: `models/${cfg.embedModel}`,
        content: { parts: [{ text: r.text.slice(0, 6000) }] },
        taskType: r.task,
        outputDimensionality: cfg.embedDim,
      })),
    };
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${cfg.embedModel}:batchEmbedContents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.geminiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`gemini embed ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = (await res.json()) as { embeddings?: { values?: number[] }[] };
    const vals = j.embeddings?.map((e) => e.values || []);
    if (!vals || vals.length !== slice.length || vals.some((v) => !v?.length)) throw new Error('gemini embed: unexpected response');
    out.push(...vals);
  }
  return out;
}

/** The text that represents an item in vector space: what the agent wrote, not raw page content. */
export function embedTextOf(l: Pick<LinkRow, 'title' | 'summary' | 'notes' | 'keywords' | 'domain' | 'item_type' | 'body' | 'kind' | 'content'>, tags: string[] | string): string {
  const t = Array.isArray(tags) ? tags.join(' ') : tags;
  if (l.item_type === 'note') return [l.title, l.body, t, l.domain].filter(Boolean).join('\n');
  // for videos the transcript IS the distilled content (links.content); for
  // everything else content is raw scraped page text, which never leaves the server
  const extra = l.kind === 'video' && l.content ? [l.content.slice(0, 12000)] : [];
  return [l.title, l.summary, t, l.keywords, l.notes, l.domain, ...extra].filter(Boolean).join('\n');
}

export const hashOf = (s: string) => createHash('sha256').update(s).digest('hex');

function normalize(v: number[]): Float32Array {
  const f = new Float32Array(v);
  let norm = 0; for (const x of f) norm += x * x;
  norm = Math.sqrt(norm);
  if (norm > 0) for (let i = 0; i < f.length; i++) f[i] /= norm;
  return f;
}

async function callProvider(reqs: EmbedRequest[]): Promise<number[][] | null> {
  if (embeddingsPaused()) return null;
  try {
    const v = await provider(reqs);
    noteSuccess();
    return v;
  } catch {
    noteFailure();
    return null;
  }
}

type StoreRow = { item_id: number; text: string };

/** Embed and store vectors for the given links. Skips items whose text hash is unchanged. Never throws. */
export async function embedLinks(rows: (LinkRow & { _tags?: string[] })[]): Promise<number> {
  const db = getDb();
  const pending: StoreRow[] = [];
  for (const l of rows) {
    if (l.status !== 'ready') continue;
    const text = embedTextOf(l, l._tags ?? dbTags(l.id));
    const h = hashOf(text);
    const cur = db.prepare('SELECT text_hash, model, dim FROM embeddings WHERE item_id=?').get(l.id) as { text_hash: string; model: string; dim: number } | undefined;
    // stored dim is whatever this model returned; re-embed only when model or text changed
    if (cur && cur.text_hash === h && cur.model === cfg.embedModel) continue;
    pending.push({ item_id: l.id, text });
  }
  if (!pending.length) return 0;
  const vecs = await callProvider(pending.map((p) => ({ text: p.text, task: 'RETRIEVAL_DOCUMENT' as const })));
  if (!vecs) return 0;
  const ins = db.prepare('INSERT INTO embeddings(item_id,model,dim,vec,text_hash,updated_at) VALUES(?,?,?,?,?,?) '
    + 'ON CONFLICT(item_id) DO UPDATE SET model=excluded.model, dim=excluded.dim, vec=excluded.vec, text_hash=excluded.text_hash, updated_at=excluded.updated_at');
  let n = 0;
  pending.forEach((p, i) => {
    const v = vecs[i];
    if (!v?.length) return;
    const f = normalize(v);
    ins.run(p.item_id, cfg.embedModel, f.length, Buffer.from(f.buffer, f.byteOffset, f.byteLength), hashOf(p.text), now());
    n++;
  });
  return n;
}

function dbTags(id: number): string[] {
  return (getDb().prepare('SELECT tag FROM link_tags WHERE link_id=?').all(id) as { tag: string }[]).map((r) => r.tag);
}

/** Embed up to `max` ready items whose stored vector is missing or stale. Returns how many were embedded. */
export async function backfillEmbeddings(max = 4, userId?: number): Promise<number> {
  if (embeddingsPaused()) return 0;
  const db = getDb();
  const rows = (db.prepare(`SELECT l.* FROM links l WHERE l.status='ready' ${userId ? 'AND l.user_id=?' : ''} ORDER BY l.updated_at DESC`)
    .all(...(userId ? [userId] : [])) as LinkRow[]);
  const stale: (LinkRow & { _tags: string[] })[] = [];
  const hashes = new Map((db.prepare('SELECT item_id, text_hash FROM embeddings').all() as { item_id: number; text_hash: string }[]).map((r) => [r.item_id, r.text_hash]));
  for (const l of rows) {
    if (stale.length >= max) break;
    const tags = dbTags(l.id);
    if (hashes.get(l.id) === hashOf(embedTextOf(l, tags))) continue;
    stale.push({ ...l, _tags: tags });
  }
  if (!stale.length) return 0;
  return embedLinks(stale);
}

// --- query side ---

const qCache = new Map<string, { v: Float32Array; ts: number }>();
const Q_TTL = 5 * 60 * 1000; let qCalls = 0;

/** Embed a search query (RETRIEVAL_QUERY). Cached for 5 minutes; null when unavailable. */
export async function embedQuery(text: string): Promise<Float32Array | null> {
  if (!cfg.geminiKey) return null;
  const hit = qCache.get(text);
  if (hit && Date.now() - hit.ts < Q_TTL) return hit.v;
  if (qCache.size > 200) { const cut = Date.now() - Q_TTL; for (const [k, v] of qCache) if (v.ts < cut) qCache.delete(k); }
  if (qCalls >= 32) return null; // hard cap per process: never let search DDoS the API
  qCalls++;
  const v = await callProvider([{ text, task: 'RETRIEVAL_QUERY' }]);
  if (!v?.[0]?.length) return null;
  const f = normalize(v[0]);
  qCache.set(text, { v: f, ts: Date.now() });
  return f;
}

/** Cosine (dot of unit vectors) of a stored BLOB against the query vector; NaN on dim mismatch. */
export function dot(vec: Uint8Array, q: Float32Array): number {
  if (vec.byteLength !== q.length * 4) return NaN;
  const f = new Float32Array(vec.buffer, vec.byteOffset, q.length);
  let s = 0; for (let i = 0; i < q.length; i++) s += f[i] * q[i];
  return s;
}
