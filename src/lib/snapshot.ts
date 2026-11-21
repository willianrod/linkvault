import fs from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { getDb, now } from './db.ts';
import { cfg } from './config.ts';
import { scrape, type Scraped } from './scrape.ts';
import { assertPublicUrl } from './ssrf.ts';
import type { LinkRow } from './links.ts';

/**
 * Offline snapshots: every scrape keeps a self-contained HTML copy of the page
 * (scripts stripped, stylesheets inlined, images embedded as data URIs) plus the
 * clean reading text. Versions are diffed with shingle similarity so you can see
 * at a glance whether a re-capture actually changed anything.
 */

const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const KEEP = 10; // versions per item
const BUDGET = 4_000_000; // total bytes of inlined css+images
const CSS_MAX = 600_000, IMG_MAX = 1_500_000, IMG_MIN = 2000, MAX_CSS = 4, MAX_IMG = 14;

export type Resource = { ok: boolean; ct: string; buf: Buffer } | null;
export type Fetcher = (url: string) => Promise<Resource>;

const realFetch: Fetcher = async (url) => {
  try {
    await assertPublicUrl(url);
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'image/*,text/css;q=0.9,*/*;q=0.5' }, signal: AbortSignal.timeout(15000), redirect: 'follow' });
    if (!r.ok) return null;
    return { ok: true, ct: r.headers.get('content-type') || '', buf: Buffer.from(await r.arrayBuffer()) };
  } catch { return null; }
};

const abs = (u: string | undefined, base: string) => { if (!u) return ''; try { return new URL(u, base).toString(); } catch { return ''; } };

function rewriteCssUrls(css: string, cssUrl: string): string {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (_, q, u: string) => {
    const a = abs(u, cssUrl);
    return a ? `url("${a.replace(/"/g, '%22')}")` : `url("${u}")`;
  });
}

/** Build a self-contained HTML document from the rendered page. Inject `fetcher` in tests. */
export async function buildSnapshotHtml(html: string, baseUrl: string, capturedAt: number, title: string, fetcher: Fetcher = realFetch): Promise<string> {
  const $ = cheerio.load(html);
  // strip everything active; keep the visuals
  $('script,noscript,iframe,object,embed,frame,template').remove();
  $('*').each((_, el) => {
    const at = (el as { attribs?: Record<string, string> }).attribs;
    if (!at) return;
    for (const a of Object.keys(at)) {
      if (/^on/i.test(a)) $(el).removeAttr(a);
    }
    const href = $(el).attr('href');
    if (href?.trim().startsWith('javascript:')) $(el).attr('href', '#');
  });
  let used = 0, css = 0, imgs = 0;
  // inline stylesheets (skip if the budget is already blown)
  const links = $('link[rel="stylesheet"]').toArray().slice(0, MAX_CSS);
  for (const el of links) {
    if (used > BUDGET * 0.5) break;
    const href = abs($(el).attr('href'), baseUrl);
    if (!href) continue;
    $(el).attr('href', href); // works online even when inlining fails
    const r = await fetcher(href);
    if (!r?.ok || !/^text\/css/.test(r.ct) || r.buf.length > CSS_MAX) continue;
    used += r.buf.length; css++;
    $(el).replaceWith(`<style data-lv-css>${rewriteCssUrls(r.buf.toString('utf8'), href)}</style>`);
  }
  // embed images; unfetchable ones fall back to absolute urls (work online, vanish offline)
  const imEls = $('img[src]').toArray().slice(0, MAX_IMG);
  for (const el of imEls) {
    const src = abs($(el).attr('src'), baseUrl);
    $(el).removeAttr('srcset sizes loading decoding').attr('src', src || $(el).attr('src'));
    if (!src || used > BUDGET) continue;
    const r = await fetcher(src);
    if (!r?.ok || !/^image\//.test(r.ct) || r.buf.length < IMG_MIN || r.buf.length > IMG_MAX) continue;
    used += r.buf.length; imgs++;
    $(el).attr('src', `data:${r.ct.split(';')[0]};base64,${r.buf.toString('base64')}`);
  }
  // remaining relative urls → absolute so the copy still links out when online
  $('link[rel~="icon"]').each((_, el) => { const h = abs($(el).attr('href'), baseUrl); if (h) $(el).attr('href', h); });
  $('a[href]').each((_, el) => { const h = abs($(el).attr('href'), baseUrl); if (h) $(el).attr('href', h); });
  // provenance banner
  const date = new Date(capturedAt * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const banner = `<div data-lv-snap style="position:sticky;top:0;z-index:2147483647;font:500 12px/1.6 ui-monospace,monospace;background:#111;color:#eee;padding:6px 12px;opacity:.92">LinkVault · cópia salva em ${date} · <a href="${baseUrl}" style="color:#8bf">ver original</a></div>`;
  $('head').prepend(`<meta charset="utf-8"><title>${(title || baseUrl).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)}</title>`);
  $('body').prepend(banner);
  void css; void imgs;
  const out = $.html();
  return out.length > BUDGET + 500_000 ? out.slice(0, BUDGET + 500_000) : out; // hard ceiling
}

/** Jaccard similarity over 4-word shingles — 1 identical, ~0 unrelated. */
export function shingleSimilarity(a: string, b: string): number {
  const shingles = (s: string) => {
    const w = s.toLowerCase().replace(/\s+/g, ' ').split(' ').slice(0, 4000);
    const out = new Set<string>();
    for (let i = 0; i + 4 <= w.length; i++) out.add(w.slice(i, i + 4).join(' '));
    return out;
  };
  const A = shingles(a), B = shingles(b);
  if (!A.size || !B.size) return A.size === B.size ? 1 : 0;
  let inter = 0; for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

const snapDir = () => path.join(cfg.dataDir, 'snapshots');

/** Persist a snapshot version for a freshly scraped link. Best-effort: never throws. */
export async function saveSnapshot(l: LinkRow, s: Scraped): Promise<boolean> {
  try {
    const db = getDb();
    const dir = snapDir(); fs.mkdirSync(dir, { recursive: true });
    const ts = now();
    const stem = `${l.id}-${ts}`;
    const html = await buildSnapshotHtml(s.html || '', s.finalUrl || l.url, ts, s.title || l.title);
    if (!html || html.length < 500) return false;
    fs.writeFileSync(path.join(dir, stem + '.html'), html);
    fs.writeFileSync(path.join(dir, stem + '.txt'), (s.text || '').slice(0, 200_000));
    const prev = db.prepare('SELECT id,text_sample FROM snapshots WHERE link_id=? ORDER BY created_at DESC, id DESC LIMIT 1').get(l.id) as { id: number; text_sample: string } | undefined;
    const sim = prev ? shingleSimilarity(prev.text_sample, s.text || '') : null;
    const r = db.prepare('INSERT INTO snapshots(link_id,created_at,path,bytes,title,text_sample,similarity) VALUES(?,?,?,?,?,?,?)')
      .run(l.id, ts, stem + '.html', html.length, (s.title || l.title).slice(0, 200), (s.text || '').slice(0, 2000), sim);
    // prune to the last KEEP versions
    const old = db.prepare(`SELECT id,path FROM snapshots WHERE link_id=? ORDER BY created_at DESC, id DESC LIMIT -1 OFFSET ?`).all(l.id, KEEP) as { id: number; path: string }[];
    for (const o of old) {
      db.prepare('DELETE FROM snapshots WHERE id=?').run(o.id);
      for (const ext of ['.html', '.txt']) fs.rmSync(path.join(dir, o.path.replace(/\.html$/, ext)), { force: true });
    }
    void r;
    return true;
  } catch { return false; }
}

export function listSnapshots(userId: number, linkId: number) {
  return getDb().prepare(`SELECT s.id,s.created_at,s.bytes,s.title,s.similarity FROM snapshots s JOIN links l ON l.id=s.link_id
    WHERE s.id IS NOT NULL AND s.link_id=? AND l.user_id=? ORDER BY s.created_at DESC, s.id DESC`).all(linkId, userId) as { id: number; created_at: number; bytes: number; title: string; similarity: number | null }[];
}

export function getSnapshotFile(userId: number, snapId: number, text: boolean): { buf: Buffer; type: string } | null {
  const row = getDb().prepare('SELECT s.path,l.user_id AS uid FROM snapshots s JOIN links l ON l.id=s.link_id WHERE s.id=?').get(snapId) as { path: string; uid: number } | undefined;
  if (!row || row.uid !== userId) return null;
  const file = path.join(snapDir(), text ? row.path.replace(/\.html$/, '.txt') : row.path);
  if (!fs.existsSync(file)) return null;
  return { buf: fs.readFileSync(file), type: text ? 'text/plain; charset=utf-8' : 'text/html; charset=utf-8' };
}

/** Queue a re-capture for an existing link (kv flag, drained by the worker). */
export function queueSnapshot(userId: number, linkId: number): boolean {
  const db = getDb();
  const l = db.prepare("SELECT id FROM links WHERE id=? AND user_id=? AND item_type='link'").get(linkId, userId);
  if (!l) return false;
  db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(`snapq:${linkId}`, String(now()));
  return true;
}

/** Worker idle tick: capture queued links, one at a time (a scrape takes seconds). */
export async function drainSnapshotQueue(): Promise<number> {
  const db = getDb();
  const rows = db.prepare("SELECT k FROM kv WHERE k LIKE 'snapq:%' LIMIT 1").all() as { k: string }[];
  if (!rows.length) return 0;
  const id = Number(rows[0].k.slice(6));
  db.prepare('DELETE FROM kv WHERE k=?').run(rows[0].k);
  const l = db.prepare("SELECT * FROM links WHERE id=? AND status='ready'").get(id) as LinkRow | undefined;
  if (!l) return 0;
  const s = await scrape(l.url).catch(() => null);
  if (!s) return 0;
  return (await saveSnapshot(l, s)) ? 1 : 0;
}
