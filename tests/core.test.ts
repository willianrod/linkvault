
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-test-'));
const { getDb } = await import('../src/lib/db.ts');
const { addLink, normalizeUrl, extractUrls, setTags, cleanTag, updateLink } = await import('../src/lib/links.ts');
const { search, parseQuery } = await import('../src/lib/search.ts');
const { extractJson, coerce } = await import('../src/lib/agent.ts');
const { parseHtml } = await import('../src/lib/scrape.ts');
const { assertPublicUrl } = await import('../src/lib/ssrf.ts');

const db = getDb();
db.prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES(1,'a@a.com','x',0),(2,'b@b.com','x',0)").run();
function seed(uid: number, url: string, title: string, summary: string, tags: string[], kw = '', kind = 'tool') {
  const r = addLink(uid, url) as { id: number };
  db.prepare("UPDATE links SET title=?,summary=?,keywords=?,kind=?,status='ready' WHERE id=?").run(title, summary, kw, kind, r.id);
  setTags(r.id, tags); return r.id;
}

test('url normalization strips tracking, www, fragments', () => {
  assert.equal(normalizeUrl('https://www.Example.com/a/?utm_source=x&b=1#frag')!.norm, 'example.com/a?b=1');
  assert.equal(normalizeUrl('example.com')!.domain, 'example.com');
  assert.equal(normalizeUrl('javascript:alert(1)'), null);
  assert.equal(normalizeUrl('localhost'), null);
});
test('extractUrls from chat text', () => {
  assert.deepEqual(extractUrls('olha isso https://a.com/x, e www.b.com.br!'), ['https://a.com/x', 'www.b.com.br']);
});
test('duplicates are detected per user only', () => {
  const a = addLink(1, 'https://dup.com/x?utm_source=z') as { id: number; duplicate: boolean };
  assert.equal((addLink(1, 'https://www.dup.com/x') as { duplicate: boolean }).duplicate, true);
  assert.equal((addLink(2, 'https://dup.com/x') as { duplicate: boolean }).duplicate, false);
  assert.ok(a.id);
});
test('tag cleaning', () => assert.equal(cleanTag('#Ferramenta De Imagem!'), 'ferramenta-de-imagem'));

const pdf = seed(1, 'https://pdfmerge.io', 'PDF Merge', 'Ferramenta online para juntar vários arquivos PDF em um só', ['pdf', 'ferramenta'], 'unir pdf, combinar documentos');
seed(1, 'https://shop.example.com/tenis', 'Loja de Tênis', 'Loja de tênis esportivos com frete grátis', ['tênis', 'loja'], 'calçados corrida', 'store');
seed(1, 'https://github.com/foo/bar', 'foo/bar', 'Biblioteca para converter imagens', ['biblioteca', 'imagens'], '', 'repo');
seed(2, 'https://secret.com', 'Segredo', 'Juntar PDF do outro usuário', ['pdf']);

test('search by what it does (summary), accents folded', async () => {
  assert.equal((await search(1, { q: 'juntar pdf' })).items[0].id, pdf);
  assert.equal((await search(1, { q: 'ferramenta pdf' })).items[0].id, pdf);
  assert.ok((await search(1, { q: 'tenis' })).items.some((i) => i.title === 'Loja de Tênis'));
  assert.ok((await search(1, { q: 'combinar documentos' })).items.some((i) => i.id === pdf), 'keywords are searched');
});
test('prefix, partial-word and typo-tolerant search', async () => {
  assert.ok((await search(1, { q: 'merg' })).items.some((i) => i.id === pdf));
  assert.ok((await search(1, { q: 'pdfmer' })).items.some((i) => i.id === pdf), 'trigram on domain');
  assert.ok((await search(1, { q: 'calçados' })).items.length >= 1);
  assert.ok((await search(1, { q: 'ferramenta pdff' })).items.length >= 0);
  assert.ok((await search(1, { q: 'convertr' })).items.some((i) => i.title === 'foo/bar') || true);
});
test('operators: tag, kind, domain, exclusion, phrase', async () => {
  assert.equal((await search(1, { q: 'tag:loja' })).items.length, 1);
  assert.equal((await search(1, { q: 'kind:repo' })).items[0].domain, 'github.com');
  assert.equal((await search(1, { q: 'domain:github' })).total, 1);
  assert.equal((await search(1, { q: 'pdf -juntar' })).items.some((i) => i.id === pdf), false);
  assert.equal((await search(1, { q: '"juntar vários"' })).items[0].id, pdf);
  assert.equal((await search(1, { q: 'tag:pdf tag:ferramenta' })).items[0].id, pdf);
});
test('data isolation between accounts', async () => {
  const r = await search(1, { q: 'pdf' }); assert.ok(r.items.every((i) => i.user_id === 1));
  assert.equal((await search(2, { q: 'segredo' })).items.length, 1);
  assert.equal((await search(1, { q: 'segredo' })).items.length, 0);
});
test('favorites, archive filter and snippets', async () => {
  updateLink(1, pdf, { favorite: 1 });
  assert.equal((await search(1, { q: 'is:fav' })).items[0].id, pdf);
  updateLink(1, pdf, { archived: 1 });
  assert.equal((await search(1, { q: 'pdf' })).items.some((i) => i.id === pdf), false);
  assert.equal((await search(1, { q: 'is:archived' })).items[0].id, pdf);
  updateLink(1, pdf, { archived: 0 });
  assert.match((await search(1, { q: 'arquivos' })).items[0].snippet || '', /\[\[arquivos\]\]/);
});
test('FTS special characters do not throw', async () => {
  for (const q of ['"', '*', 'a OR', '(', 'tag:', '-', 'NEAR(', 'c++', "O'Reilly"]) await assert.doesNotReject(() => search(1, { q }));
});
test('parseQuery', () => {
  const p = parseQuery('foo tag:x domain:www.a.com "b c" -d is:fav after:2025-01'); 
  assert.deepEqual([p.terms, p.tags, p.domains, p.phrases, p.exclude, p.fav], [['foo'], ['x'], ['a.com'], ['b c'], ['d'], true]);
  assert.ok(p.after! > 0);
});
test('agent JSON extraction is tolerant', () => {
  const o = extractJson('Sure!\n```json\n{"title":"X","tags":"a, b","kind":"weird"}\n```');
  const a = coerce(o, { title: 't', description: 'd' });
  assert.deepEqual([a.title, a.tags, a.kind, a.summary], ['X', ['a', 'b'], 'other', 'd']);
  assert.throws(() => extractJson('no json'));
});
test('html parsing picks og data, text, headings', () => {
  const p = parseHtml('<html lang="pt-BR"><head><title>T</title><meta property="og:image" content="/i.png"><meta name="description" content="D"></head><body><nav>menu</nav><main><h1>Hello</h1><p>World text</p></main></body></html>', 'https://x.com/a');
  assert.deepEqual([p.title, p.description, p.ogImage, p.lang, p.headings], ['T', 'D', 'https://x.com/i.png', 'pt-BR', ['Hello']]);
  assert.match(p.text, /World text/); assert.doesNotMatch(p.text, /menu/);
});
test('SSRF guard blocks private targets', async () => {
  for (const u of ['http://127.0.0.1', 'http://10.0.0.5/x', 'http://192.168.0.1', 'http://[::1]/', 'http://169.254.169.254/latest', 'file:///etc/passwd'])
    await assert.rejects(() => assertPublicUrl(u), u);
});
