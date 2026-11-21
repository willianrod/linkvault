import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-snap-'));

const { getDb } = await import('../src/lib/db.ts');
const { addLink, setTags } = await import('../src/lib/links.ts');
const { buildSnapshotHtml, shingleSimilarity, saveSnapshot, listSnapshots, getSnapshotFile, queueSnapshot } = await import('../src/lib/snapshot.ts');

const db = getDb();
db.prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES(1,'a@a.com','x',0)").run();

const PAGE = `<!doctype html><html><head><title>Loja X</title><link rel="stylesheet" href="/s.css"><script>steal()</script></head>
<body><header><nav>menu</nav></header>
<img src="/a.png"><img src="/b.png" srcset="x 2x" loading="lazy">
<a href="/rel" onclick="pwn()">rel</a><a href="javascript:evil()">bad</a>
<p>primeiro parágrafo com bastante texto para os shingles</p></body></html>`;

// offline fetcher: refuses everything — snapshots must still build
const offlineFetch = async () => null;
const fetchPng = async (url: string) =>
  url.endsWith('.png') ? { ok: true, ct: 'image/png', buf: Buffer.from([137, 80, 78, 71, ...Array(3000).fill(1)]) } : null;

test('buildSnapshotHtml strips scripts/handlers, rewrites urls, adds provenance banner', async () => {
  const out = await buildSnapshotHtml(PAGE, 'https://shop.example.com/lp?x=1', 1774000000, 'Loja X', offlineFetch);
  assert.ok(!out.includes('<script'), 'scripts removed');
  assert.ok(!/on[a-z]+="/.test(out), 'event handlers removed');
  assert.ok(!out.includes('javascript:'), 'javascript: hrefs neutralized');
  assert.ok(out.includes('cópia salva'), 'provenance banner');
  assert.ok(out.includes('https://shop.example.com/s.css'), 'css link absolute');
  assert.ok(out.includes('https://shop.example.com/a.png'), 'img src absolute');
  assert.ok(out.includes('https://shop.example.com/rel'), 'anchor absolute');
  assert.ok(!out.includes('srcset'), 'srcset stripped');
  assert.ok(out.includes('Loja X'), 'title kept');
});

test('buildSnapshotHtml embeds images as data URIs when fetchable', async () => {
  const out = await buildSnapshotHtml(PAGE, 'https://shop.example.com/lp', 1774000000, 'Loja X', fetchPng);
  assert.ok(out.includes('src="data:image/png;base64,'), 'first image inlined');
  assert.ok((out.match(/src="data:image/g) || []).length >= 1);
});

test('shingleSimilarity: identical=1, disjoint≈0, partial in between', () => {
  const a = 'comprar filamento pla preto um quilograma para impressora tres dee';
  assert.equal(shingleSimilarity(a, a), 1);
  assert.equal(shingleSimilarity(a, 'receita de bolo de chocolate com cobertura brigadeiro'), 0);
  const mid = shingleSimilarity(a, a + ' e novidades extras');
  assert.ok(mid > 0 && mid < 1);
});

test('saveSnapshot versions, similarity, prune and serve with ownership', async () => {
  const r = addLink(1, 'https://shop.example.com/lp') as { id: number };
  db.prepare("UPDATE links SET title='Loja X',status='ready' WHERE id=?").run(r.id);
  setTags(r.id, ['loja']);
  const l = db.prepare('SELECT * FROM links WHERE id=?').get(r.id) as any;
  const snap = (text: string) => ({ html: PAGE, finalUrl: l.url, title: l.title, text, headings: [], description: '', siteName: '', lang: '', ogImage: null, price: null, jsonld: '', shot: null, blocked: false });

  assert.equal(await saveSnapshot(l, snap('comprar filamento pla preto um quilograma para impressora tres dee')), true);
  assert.equal(await saveSnapshot(l, snap('comprar filamento pla preto um quilograma para impressora tres dee')), true);
  assert.equal(await saveSnapshot(l, snap('a loja fechou e o site mudou completamente de propósito')), true);

  const list = listSnapshots(1, r.id);
  assert.equal(list.length, 3);
  assert.equal(list[2].similarity, null, 'first capture has no previous');
  assert.ok(list[1].similarity! > 0.9, 'identical text ~1');
  assert.ok(list[0].similarity! < 0.3, 'changed text low');
  const rowId = list[0].id;
  const f = getSnapshotFile(1, rowId, false)!;
  assert.ok(f.type.startsWith('text/html'));
  const txt = getSnapshotFile(1, rowId, true)!;
  assert.ok(txt.buf.toString('utf8').includes('a loja fechou'));
  assert.equal(getSnapshotFile(1, rowId, false)!.buf.length > 500, true);
  assert.throws(() => fs.accessSync(path.join(process.env.DATA_DIR!, 'nope')));

  // prune: KEEP=10
  for (let i = 0; i < 11; i++) await saveSnapshot(l, snap(`versão ${i} ` + 'palavras comuns repetidas para shingles estáveis'));
  assert.equal(listSnapshots(1, r.id).length, 10);

  // queue requires an owned link
  assert.equal(queueSnapshot(1, r.id), true);
  assert.equal(queueSnapshot(1, 9999), false);
  db.prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES(2,'b@b.com','x',0)").run();
  const other = addLink(2, 'https://shop.example.com/lp') as { id: number };
  assert.equal(queueSnapshot(2, other.id), true);
});

test('snapshot files are owner-scoped', () => {
  const l = db.prepare("SELECT id FROM links WHERE user_id=1 AND domain='shop.example.com' LIMIT 1").get() as { id: number };
  const anySnap = listSnapshots(1, l.id)[0];
  assert.equal(getSnapshotFile(2, anySnap.id, false), null, 'other users get nothing');
  assert.equal(getSnapshotFile(1, anySnap.id, false)!.buf.length > 0, true);
});
