import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-emb-'));
process.env.GEMINI_API_KEY = 'test-key';

const { getDb } = await import('../src/lib/db.ts');
const { addLink, setTags } = await import('../src/lib/links.ts');
const { search } = await import('../src/lib/search.ts');
const { embedLinks, embedQuery, embedTextOf, backfillEmbeddings, setEmbedProvider, dot } = await import('../src/lib/embeddings.ts');

const db = getDb();
db.prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES(1,'a@a.com','x',0),(2,'b@b.com','x',0)").run();

// deterministic 2-D "meaning" space: image words vs shoe-store words
const IMG = /(image|imagem|foto|photo|picture|editar)/i, SHOE = /(shoe|tênis|loja|store|calçado)/i;
let docCalls = 0, queryCalls = 0;
setEmbedProvider(async (reqs) => reqs.map((r) => {
  if (r.task === 'RETRIEVAL_QUERY') { queryCalls++; return [IMG.test(r.text) ? 1 : SHOE.test(r.text) ? 0 : 0.5, IMG.test(r.text) ? 0 : SHOE.test(r.text) ? 1 : 0.5]; }
  docCalls++;
  if (IMG.test(r.text)) return [1, 0];
  if (SHOE.test(r.text)) return [0, 1];
  return [0.5, 0.5];
}));

function seed(uid: number, url: string, title: string, summary: string, tags: string[]) {
  const r = addLink(uid, url) as { id: number };
  db.prepare("UPDATE links SET title=?,summary=?,status='ready' WHERE id=?").run(title, summary, r.id);
  setTags(r.id, tags);
  return db.prepare('SELECT * FROM links WHERE id=?').get(r.id) as any;
}

const img = seed(1, 'https://retocafoto.app', 'RetocaFoto', 'Ferramenta web para editar imagens e fotos', ['fotos']);
const shoe = seed(1, 'https://footwear.shop', 'FootWear', 'Loja online de tênis importados', ['loja']);
const other = seed(2, 'https://private.example', 'Privado', 'coisas privadas do outro usuário', ['x']);

test('embedTextOf uses distilled text, never raw page content', () => {
  const t = embedTextOf({ ...img, content: 'RAW PAGE TEXT THAT MUST NOT LEAVE THE SERVER' }, ['fotos']);
  assert.ok(t.includes('RetocaFoto') && t.includes('fotos'));
  assert.ok(!t.includes('RAW PAGE TEXT'));
});

test('embedLinks stores unit vectors once; unchanged text is skipped', async () => {
  assert.equal(await embedLinks([img, shoe, other]), 3); // embeddings are per-item; search isolates per-user
  assert.equal(docCalls, 3);
  assert.equal(await embedLinks([img, shoe, other]), 0, 'hash unchanged -> no API call');
  const rows = db.prepare('SELECT item_id, dim, vec FROM embeddings ORDER BY item_id').all() as any[];
  assert.equal(rows.length, 3);
  for (const r of rows) { // stored vectors are normalized
    const v = new Float32Array(r.vec.buffer, r.vec.byteOffset, r.dim);
    const n = Math.sqrt(v[0] * v[0] + v[1] * v[1]);
    assert.ok(Math.abs(n - 1) < 1e-6);
  }
  assert.equal(docCalls, 3);
});

test('dot() detects dim mismatch', () => {
  assert.ok(Number.isNaN(dot(new Uint8Array(8), new Float32Array([1]))));
  assert.equal(dot(new Uint8Array(new Float32Array([1, 0]).buffer), new Float32Array([1, 0])), 1);
});

test('semantic search finds items with zero lexical overlap', async () => {
  const r = await search(1, { q: 'picture tool' }); // no word appears in any indexed text
  assert.equal(r.mode, 'semantic');
  assert.ok(r.items.length >= 1);
  assert.equal(r.items[0].id, img.id);
  assert.ok(!r.items.some((i) => i.id === other.id), "never leaks other users' items");
});

test('semantic merges with lexical hits instead of replacing them', async () => {
  const r = await search(1, { q: 'editar imagens' }); // strong lexical + semantic
  assert.equal(r.mode, 'text');
  assert.equal(r.items[0].id, img.id);
});

test('query embedding is cached per query text', async () => {
  await search(1, { q: 'picture tool' });
  const before = queryCalls;
  await search(1, { q: 'picture tool' });
  assert.equal(queryCalls, before, 'second identical query served from cache');
});

test('provider failure degrades to lexical-only search', async () => {
  setEmbedProvider(async () => null);
  const r = await search(1, { q: 'editar imagens' });
  assert.equal(r.mode, 'text');
  assert.equal(r.items[0].id, img.id);
});

test('backfill embeds stale items and respects the max', async () => {
  setEmbedProvider(async (reqs) => reqs.map(() => [1, 0]));
  db.prepare("UPDATE links SET title='RetocaFoto 2' WHERE id=?").run(img.id); // text changed -> hash stale
  assert.equal(await backfillEmbeddings(4, 1), 1);
  assert.equal(await backfillEmbeddings(4, 1), 0, 'up to date now');
});

test('no key -> embedQuery returns null without calling the provider', async () => {
  const { cfg } = await import('../src/lib/config.ts');
  const before = queryCalls;
  const saved = cfg.geminiKey;
  (cfg as any).geminiKey = '';
  try {
    assert.equal(await embedQuery('anything'), null);
    assert.equal(queryCalls, before);
  } finally { (cfg as any).geminiKey = saved; }
});
