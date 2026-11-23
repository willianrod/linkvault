import fs from 'node:fs';
import path from 'node:path';
import { getDb, now } from './db.ts';
import { embedLinks } from './embeddings.ts';
import { saveSnapshot } from './snapshot.ts';
import { saveReceipt } from './receipts.ts';
import { fetchTranscript, saveTranscript, youtubeId } from './youtube.ts';
import { cfg } from './config.ts';
import { scrape, downloadImage, extFromMagic } from './scrape.ts';
import { analyze } from './agent.ts';
import { reindex, setTags, type LinkRow } from './links.ts';

const MAX_ATTEMPTS = 3;
export type Done = { link: LinkRow; ok: boolean; tags: string[] };

/** Claim the next pending link (atomic). */
export function claimNext(): LinkRow | null {
  const db = getDb();
  db.prepare("UPDATE links SET status='pending' WHERE status='processing' AND updated_at<?").run(now() - 600);
  const l = db.prepare("SELECT * FROM links WHERE status='pending' AND attempts<? ORDER BY created_at LIMIT 1").get(MAX_ATTEMPTS) as LinkRow | undefined;
  if (!l) return null;
  const r = db.prepare("UPDATE links SET status='processing', attempts=attempts+1, updated_at=? WHERE id=? AND status='pending'").run(now(), l.id);
  return Number(r.changes) ? { ...l, attempts: l.attempts + 1 } : null;
}

export async function processLink(l: LinkRow): Promise<Done> {
  const db = getDb();
  const user = db.prepare('SELECT content_locale FROM users WHERE id=?').get(l.user_id) as { content_locale: string };
  const mediaDir = path.join(cfg.dataDir, 'media');
  try {
    const ytId = youtubeId(l.url);
    const s = await scrape(l.url);
    // a video's transcript is its real content: fetch it and feed it to the agent
    const transcript = ytId ? await fetchTranscript(ytId).catch(() => null) : null;
    const enriched = transcript ? { ...s, text: [s.text, transcript.text].filter(Boolean).join('\n').slice(0, 12000) } : s;
    let image: string | null = null; let shot: string | null = null;
    if (s.shot) { shot = `${l.id}-shot.jpg`; fs.writeFileSync(path.join(mediaDir, shot), s.shot); }
    if (s.ogImage) {
      const tmp = path.join(mediaDir, `${l.id}-og.tmp`);
      if (await downloadImage(s.ogImage, tmp)) {
        const ext = extFromMagic(fs.readFileSync(tmp).subarray(0, 12)); image = `${l.id}-og.${ext}`;
        fs.renameSync(tmp, path.join(mediaDir, image));
      }
    }
    const a = await analyze(l.url, enriched, user.content_locale, l.notes);
    // keep an offline copy of the page as it was right now — except youtube,
    // where the transcript is the durable copy (the watch page is JS junk)
    if (!ytId) await saveSnapshot(l, s);
    if (transcript) saveTranscript(l.id, transcript.lang, transcript.blocks);
    // a nota fiscal becomes a first-class receipt: structured data + kind + tag
    let kind = a.kind; let tags = a.tags;
    if (a.receipt) {
      kind = 'receipt';
      saveReceipt(l.id, a.receipt);
      if (!tags.some((x) => x === 'nota-fiscal')) tags = [...tags, 'nota-fiscal'];
    }
    const notes = [l.notes, a.notes].filter(Boolean).join(' — ');
    db.prepare(`UPDATE links SET title=?, summary=?, notes=?, kind=?, keywords=?, content=?, image_path=?, shot_path=?, lang=?, status='ready', error=NULL, processed_at=?, updated_at=? WHERE id=?`)
      .run(a.title, a.summary, notes, kind, a.keywords.join(', '),
        ytId && transcript ? transcript.text.slice(0, 20000) : [s.title, s.description, s.headings.join('. '), s.text].filter(Boolean).join('\n'),
        image, shot, s.lang || null, now(), now(), l.id);
    setTags(l.id, tags);
    const fresh = db.prepare('SELECT * FROM links WHERE id=?').get(l.id) as LinkRow;
    // embedding is best-effort: lexical search works without it, worker backfills on failure
    await embedLinks([fresh]).catch(() => 0);
    return { link: fresh, ok: true, tags };
  } catch (e) {
    const msg = String((e as Error)?.message || e).slice(0, 400);
    const final = l.attempts >= MAX_ATTEMPTS;
    db.prepare('UPDATE links SET status=?, error=?, updated_at=? WHERE id=?').run(final ? 'error' : 'pending', msg, now(), l.id);
    if (final) { db.prepare("UPDATE links SET title=CASE WHEN title='' THEN domain ELSE title END WHERE id=?").run(l.id); reindex(l.id); }
    return { link: db.prepare('SELECT * FROM links WHERE id=?').get(l.id) as LinkRow, ok: false, tags: [] };
  }
}
