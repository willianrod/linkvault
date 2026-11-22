import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-rec-'));

const { getDb } = await import('../src/lib/db.ts');
const { addLink, setTags } = await import('../src/lib/links.ts');
const { coerce, buildPrompt } = await import('../src/lib/agent.ts');
const { parseMoney, saveReceipt, receiptOf } = await import('../src/lib/receipts.ts');
const { search } = await import('../src/lib/search.ts');

const db = getDb();
db.prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES(1,'a@a.com','x',0)").run();

test('parseMoney handles Brazilian and plain formats', () => {
  assert.equal(parseMoney('R$ 1.234,56'), 1234.56);
  assert.equal(parseMoney('1.234,56'), 1234.56);
  assert.equal(parseMoney('1234.56'), 1234.56);
  assert.equal(parseMoney('21,00'), 21);
  assert.equal(parseMoney(9.999), 10);
  assert.equal(parseMoney(''), null);
  assert.equal(parseMoney('abc'), null);
  assert.equal(parseMoney(undefined), null);
});

test('coerce extracts a receipt from agent JSON, forcing kind and tag data', () => {
  const a = coerce({
    title: 'NFC-e Loja X', summary: 'Compra em 12/11/2026 na Loja X, total R$ 89,90.', kind: 'store',
    tags: ['loja-x', 'compra'], keywords: ['nota', 'compra'],
    receipt: {
      vendor: 'LOJA X COMÉRCIO LTDA', cnpj: '12.345.678/0001-95', date: '12/11/2026',
      total: '89,90', tax: '13,45', discount: '10,00',
      items: [
        { name: 'Filamento PLA 1kg Preto', qty: 1, unit: '59,90', total: '59,90' },
        { name: 'Bico injetor 0,4mm', qty: 2, unit: '15,00', total: '30,00' },
      ],
    },
  }, { title: '', description: '' });
  assert.equal(a.kind, 'store', 'agent kind kept; the worker forces receipt');
  assert.ok(a.receipt);
  assert.equal(a.receipt.vendor, 'LOJA X COMÉRCIO LTDA');
  assert.equal(a.receipt.cnpj, '12345678000195');
  assert.equal(a.receipt.issued_at, '12/11/2026');
  assert.equal(a.receipt.total, 89.9);
  assert.equal(a.receipt.tax, 13.45);
  assert.equal(a.receipt.discount, 10);
  assert.equal(a.receipt.items.length, 2);
  assert.deepEqual(a.receipt.items[1], { name: 'Bico injetor 0,4mm', qty: 2, unit: 15, total: 30 });
});

test('coerce ignores receipts on ordinary pages', () => {
  const a = coerce({ title: 'TigerSystem', summary: 'Ferramenta 3D', kind: 'tool', tags: ['x'], keywords: [] }, { title: '', description: '' });
  assert.equal(a.receipt, null);
  assert.equal(coerce({ receipt: { items: [] } }, { title: '', description: '' }).receipt, null);
  assert.ok(buildPrompt('https://a.com', { title: '', description: '', text: 'x', headings: [], jsonld: '', siteName: '', lang: '', ogImage: null, price: null }, 'pt-BR', '').includes('"receipt"'));
});

test('receipts persist, stay owner-scoped, and cascade on delete', async () => {
  const r = addLink(1, 'https://nfce.fazenda.example.gov.br/qrcode?p=1|2|3') as { id: number };
  db.prepare("UPDATE links SET title='NFC-e Loja X',summary='Compra em 12/11/2026 na Loja X, total R$ 89,90.',kind='receipt',status='ready' WHERE id=?").run(r.id);
  setTags(r.id, ['nota-fiscal', 'loja-x']);
  saveReceipt(r.id, {
    vendor: 'LOJA X COMÉRCIO LTDA', cnpj: '12345678000195', issued_at: '12/11/2026', total: 89.9, tax: 13.45, discount: 10,
    items: [{ name: 'Filamento PLA 1kg Preto', qty: 1, unit: 59.9, total: 59.9 }],
  });
  const got = receiptOf(1, r.id)!;
  assert.equal(got.vendor, 'LOJA X COMÉRCIO LTDA');
  assert.equal(got.total, 89.9);
  assert.equal(got.discount, 10);
  assert.equal(got.items.length, 1);
  assert.equal(receiptOf(2, r.id), null, 'no cross-account reads');

  // kind filter + search see it
  assert.equal((await search(1, { q: 'loja x', kind: 'receipt' })).items.length, 1);
  assert.equal((await search(1, { q: 'tag:nota-fiscal' })).items.length, 1);

  // update path
  saveReceipt(r.id, { vendor: 'LOJA X', cnpj: '', issued_at: '', total: 100, tax: null, discount: null, items: [] });
  assert.equal(receiptOf(1, r.id)!.total, 100);

  // delete cascades
  db.prepare('DELETE FROM links WHERE id=?').run(r.id);
  assert.equal(receiptOf(1, r.id), null);
});
