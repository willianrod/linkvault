import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-yt-'));

const { getDb } = await import('../src/lib/db.ts');
const { addLink } = await import('../src/lib/links.ts');
const { youtubeId, parseJson3, mergeBlocks, fetchTranscript, saveTranscript, transcriptOf, tsLabel, pickSubLang } = await import('../src/lib/youtube.ts');
const { embedTextOf } = await import('../src/lib/embeddings.ts');

const db = getDb();
db.prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES(1,'a@a.com','x',0)").run();

test('youtubeId parses watch, short, youtu.be, embeds; rejects non-youtube', () => {
  assert.equal(youtubeId('https://www.youtube.com/watch?v=S5Y3Hp2P740&t=10'), 'S5Y3Hp2P740');
  assert.equal(youtubeId('https://youtu.be/S5Y3Hp2P740'), 'S5Y3Hp2P740');
  assert.equal(youtubeId('https://www.youtube.com/shorts/S5Y3Hp2P740'), 'S5Y3Hp2P740');
  assert.equal(youtubeId('https://www.youtube.com/embed/S5Y3Hp2P740'), 'S5Y3Hp2P740');
  assert.equal(youtubeId('https://m.youtube.com/watch?v=abcDEF123_-'), 'abcDEF123_-');
  assert.equal(youtubeId('https://tigersystem.io/watch?v=x'), null);
  assert.equal(youtubeId('https://youtube.com/other'), null);
  assert.equal(youtubeId('not a url'), null);
});

const JSON3 = JSON.stringify({ events: [
  { tStartMs: 0, segs: [{ utf8: 'olá ' }, { utf8: 'mundo ' }] },
  { tStartMs: 2400, segs: [{ utf8: 'segunda linha' }] },
  { tStartMs: 21000, segs: [{ utf8: 'novo bloco depois de 20s' }] },
  { tStartMs: 26000, segs: [{ utf8: 'ainda no mesmo bloco' }] },
  { tStartMs: 0, segs: [{ utf8: '' }] }, // empty seg ignored
] });

test('parseJson3 + mergeBlocks produce ~20s timestamped blocks', () => {
  const segs = parseJson3(JSON3);
  assert.deepEqual(segs, [
    { t: 0, text: 'olá mundo' },
    { t: 2, text: 'segunda linha' },
    { t: 21, text: 'novo bloco depois de 20s' },
    { t: 26, text: 'ainda no mesmo bloco' },
  ]);
  const blocks = mergeBlocks(segs);
  assert.deepEqual(blocks, [
    { t: 0, text: 'olá mundo segunda linha' },
    { t: 21, text: 'novo bloco depois de 20s ainda no mesmo bloco' },
  ]);
  assert.equal(tsLabel(0), '0:00');
  assert.equal(tsLabel(65), '1:05');
  assert.equal(tsLabel(3700), '1:01:40');
});

test('fetchTranscript: bad id rejected, missing binary degrades to null', async () => {
  assert.equal(await fetchTranscript('not a valid id!!'), null);
  const { cfg } = await import('../src/lib/config.ts');
  const saved = cfg.ytdlpBin;
  (cfg as any).ytdlpBin = '/nonexistent/yt-dlp';
  try {
    assert.equal(await fetchTranscript('S5Y3Hp2P740'), null, 'ENOENT never throws');
  } finally { (cfg as any).ytdlpBin = saved; }
});

test('pickSubLang prefers manual, then the native -orig track, never translations first', () => {
  // the real-world case: video speaks english, auto list offers hundreds of translations incl. 'pt'
  const auto = ['pt', 'pt-PT', 'en-orig', 'en', 'es', 'de'];
  assert.deepEqual(pickSubLang([], auto), { lang: 'en-orig', kind: 'auto' }, 'native beats the translated pt');
  assert.deepEqual(pickSubLang(['pt-BR'], auto), { lang: 'pt-BR', kind: 'manual' }, 'real uploaded subs win');
  assert.deepEqual(pickSubLang(['es'], ['pt', 'en']), { lang: 'es', kind: 'manual' }, 'any manual sub beats auto');
  assert.deepEqual(pickSubLang([], ['pt-BR', 'en']), { lang: 'pt-BR', kind: 'auto' }, 'pt video native auto');
  assert.deepEqual(pickSubLang([], ['en']), { lang: 'en', kind: 'auto' }, 'plain auto fallback');
  assert.equal(pickSubLang([], []), null);
});

test('transcripts persist, stay owner-scoped, cascade on delete', () => {
  const r = addLink(1, 'https://www.youtube.com/watch?v=S5Y3Hp2P740') as { id: number };
  db.prepare("UPDATE links SET kind='video',status='ready' WHERE id=?").run(r.id);
  saveTranscript(r.id, 'pt', mergeBlocks(parseJson3(JSON3)));
  const got = transcriptOf(1, r.id)!;
  assert.equal(got.lang, 'pt');
  assert.equal(got.blocks.length, 2);
  assert.equal(got.blocks[1].t, 21);
  db.prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES(2,'b@b.com','x',0)").run();
  assert.equal(transcriptOf(2, r.id), null, 'owner-scoped');
  db.prepare('DELETE FROM links WHERE id=?').run(r.id);
  assert.equal(transcriptOf(1, r.id), null, 'cascades with the link');
});

test('embedTextOf: video transcript is embedded; other page content never is', () => {
  const v = { item_type: 'link', kind: 'video', title: 'Vídeo X', summary: 'sobre o vídeo', notes: '', keywords: '', domain: 'youtube.com', body: '', content: 'TRANSCRIPT WORDS THAT SHOULD BE EMBEDDED ' + 'x'.repeat(13000) };
  const t = embedTextOf(v, ['tag']);
  assert.ok(t.includes('TRANSCRIPT WORDS THAT SHOULD BE EMBEDDED'));
  assert.ok(t.length < 13000 + 500, 'transcript capped at 12000 chars');
  const page = { item_type: 'link', kind: 'tool', title: 'T', summary: 's', notes: '', keywords: '', domain: 'a.com', body: '', content: 'RAW PAGE TEXT THAT MUST NOT LEAVE THE SERVER' };
  assert.ok(!embedTextOf(page, []).includes('RAW PAGE TEXT'), 'privacy promise kept');
});
