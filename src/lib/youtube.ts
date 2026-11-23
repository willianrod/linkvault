import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDb, now } from './db.ts';
import { cfg } from './config.ts';

/**
 * YouTube transcripts: the transcript IS the video's content. We pull the timed
 * captions (auto-generated included), merge them into ~20s blocks, index the full
 * text for search + embeddings, and keep the timestamps so every hit can jump
 * straight to the moment in the video.
 */

export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
    if (/(^|\.)youtube\.com$/.test(u.hostname)) {
      if (u.pathname === '/watch') return u.searchParams.get('v');
      const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,})/);
      if (m) return m[1];
    }
  } catch { return null; }
  return null;
}

export type Seg = { t: number; text: string };

/** Parse yt-dlp's json3 caption format: events → [{tStartMs, segs:[{utf8}]}]. */
export function parseJson3(raw: string): Seg[] {
  const j = JSON.parse(raw) as { events?: { tStartMs?: number; segs?: { utf8?: string }[] }[] };
  const out: Seg[] = [];
  for (const e of j.events || []) {
    const text = (e.segs || []).map((s) => s.utf8 || '').join('').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    out.push({ t: Math.floor((e.tStartMs || 0) / 1000), text });
  }
  return out;
}

/** Merge caption lines into ~20s blocks — one searchable, clickable line per passage. */
export function mergeBlocks(segs: Seg[], targetSpan = 20): Seg[] {
  const blocks: Seg[] = [];
  let cur: Seg | null = null;
  for (const s of segs) {
    if (cur && s.t - cur.t >= targetSpan) { blocks.push(cur); cur = null; }
    if (!cur) cur = { t: s.t, text: s.text };
    else cur.text = (cur.text + ' ' + s.text).replace(/\s+/g, ' ').trim();
  }
  if (cur) blocks.push(cur);
  return blocks;
}

export type Transcript = { lang: string; blocks: Seg[]; text: string };

/** Fetch the transcript via yt-dlp (json3 captions). Never throws; null when unavailable. */
export async function fetchTranscript(id: string): Promise<Transcript | null> {
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-yt-'));
  try {
    await new Promise<void>((resolve, reject) => {
      const p = spawn(cfg.ytdlpBin, [
        '--skip-download', '--write-subs', '--write-auto-subs', '--sub-format', 'json3',
        '--sub-langs', 'pt.*,en.*', '-o', path.join(dir, '%(id)s.%(ext)s'),
        `https://www.youtube.com/watch?v=${id}`,
      ], { stdio: ['ignore', 'pipe', 'ignore'] });
      const t = setTimeout(() => p.kill('SIGKILL'), 90_000);
      p.stdout?.on('data', () => {});
      p.on('error', (e) => { clearTimeout(t); reject(e); });
      p.on('close', () => { clearTimeout(t); resolve(); });
    });
    // prefer Portuguese captions when both exist
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json3'))
      .sort((a, b) => Number(b.includes('.pt')) - Number(a.includes('.pt')));
    for (const f of files) {
      const lang = f.match(/\.([a-zA-Z-]{2,})\.json3$/)?.[1] || '';
      const segs = parseJson3(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (segs.length < 3) continue;
      const blocks = mergeBlocks(segs);
      const text = segs.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
      return { lang, blocks, text };
    }
    return null;
  } catch { return null; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

export function saveTranscript(linkId: number, lang: string, blocks: Seg[]) {
  getDb().prepare(`INSERT INTO transcripts(link_id,lang,blocks,created_at) VALUES(?,?,?,?)
    ON CONFLICT(link_id) DO UPDATE SET lang=excluded.lang, blocks=excluded.blocks, created_at=excluded.created_at`)
    .run(linkId, lang, JSON.stringify(blocks.slice(0, 2000)), now());
}

export function transcriptOf(userId: number, linkId: number): { lang: string; blocks: Seg[] } | null {
  const r = getDb().prepare(`SELECT t.lang,t.blocks FROM transcripts t JOIN links l ON l.id=t.link_id WHERE t.link_id=? AND l.user_id=?`)
    .get(linkId, userId) as { lang: string; blocks: string } | undefined;
  if (!r) return null;
  let blocks: Seg[] = [];
  try { blocks = JSON.parse(r.blocks) as Seg[]; } catch { /* ignore */ }
  return { lang: r.lang, blocks };
}

export const tsLabel = (t: number) => {
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
};
