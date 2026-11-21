import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-notes-'));

const { getDb, now } = await import('../src/lib/db.ts');
const { addLink, addNote, updateLink, setTags, recordOpen, mostOpened, backlinksOf, resolveWiki, wikiRefs, revisionsOf } = await import('../src/lib/links.ts');
const { search } = await import('../src/lib/search.ts');
const { addReminder, listReminders, setReminderStatus, fireDueReminders } = await import('../src/lib/reminders.ts');
const { embedTextOf } = await import('../src/lib/embeddings.ts');

const db = getDb();
db.prepare("INSERT INTO users(id,email,password_hash,created_at) VALUES(1,'a@a.com','x',0),(2,'b@b.com','x',0)").run();

const link = addLink(1, 'https://filamenthub.io');
db.prepare("UPDATE links SET title='FilamentHub',summary='Painel para gerenciar bobinas de filamento 3D',status='ready' WHERE id=?").run(link.id);
setTags(link.id, ['impressão-3d']);

test('notes are items: created ready, searchable by body', async () => {
  const n = addNote(1, { title: 'Ideias de presentes', body: 'Para o meu aniversário quero [[FilamentHub]] e um turno de parking sensor. Ver ideias de presentes tech.', tags: ['ideias', 'presentes'] }) as { id: number };
  assert.ok(n.id > 0);
  const row = db.prepare('SELECT * FROM links WHERE id=?').get(n.id) as any;
  assert.equal(row.item_type, 'note');
  assert.equal(row.status, 'ready');
  assert.equal(row.domain, 'note');
  // full-text search over the note body (summary slot)
  const r = await search(1, { q: 'parking sensor', type: 'note' });
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].id, n.id);
  // type filter excludes notes from link browsing
  assert.equal((await search(1, { q: '', type: 'link' })).items.some((i) => i.id === n.id), false);
});

test('wiki-links resolve by exact title, prefix and domain; backlinks reverse them', () => {
  const note = db.prepare("SELECT id, url FROM links WHERE item_type='note' LIMIT 1").get() as any;
  assert.deepEqual(wikiRefs('a [[FilamentHub]] b [[Não Existe]] c'), ['FilamentHub', 'Não Existe']);
  const hub = resolveWiki(1, 'FilamentHub');
  assert.ok(hub && hub.id === link.id, 'exact title');
  assert.equal(resolveWiki(1, 'Não Existe'), null);
  assert.equal(resolveWiki(1, 'filamenthub.io')!.id, link.id, 'domain/url substring');
  // the note references the link both via [[title]]
  const bl = backlinksOf(1, { id: link.id, url: 'https://filamenthub.io', title: 'FilamentHub' });
  assert.equal(bl.length, 1);
  assert.equal(bl[0].id, note.id);
  // and a note mentioning the raw url is a backlink too
  const n2 = addNote(1, { title: 'Depois', body: 're-ver https://filamenthub.io/pricing' }) as { id: number };
  assert.equal(backlinksOf(1, { id: link.id, url: 'https://filamenthub.io', title: 'FilamentHub' }).length, 2);
  assert.equal(resolveWiki(1, 'Ideias de presentes')!.id, note.id, 'notes are linkable targets too');
  void n2;
});

test('note edits record revisions; link edits do not', () => {
  const note = db.prepare("SELECT * FROM links WHERE item_type='note' AND title='Ideias de presentes'").get() as any;
  const before = revisionsOf(1, note.id).length;
  updateLink(1, note.id, { body: note.body + '\nnova linha' });
  assert.equal(revisionsOf(1, note.id).length, before + 1);
  updateLink(1, note.id, { favorite: 1 }); // meta change, no revision spam
  assert.equal(revisionsOf(1, note.id).length, before + 1);
  updateLink(1, link.id, { notes: 'só um comentário' });
  assert.equal(revisionsOf(1, link.id).length, 0);
  assert.equal(updateLink(2, note.id, { body: 'roubado?' }), false, 'isolation');
});

test('notes get embedded text from body, links from summary', () => {
  const note = db.prepare("SELECT * FROM links WHERE title='Ideias de presentes'").get() as any;
  const t = embedTextOf(note, ['ideias']);
  assert.ok(t.includes('parking sensor') && t.includes('Ideias de presentes'));
  const l = db.prepare('SELECT * FROM links WHERE id=?').get(link.id) as any;
  assert.ok(embedTextOf(l, ['x']).includes('Painel para gerenciar'));
});

test('opens are counted and ranked (most opened)', async () => {
  const n1 = addNote(1, { title: 'Aberto 3x', body: 'x' }) as { id: number };
  const n2 = addNote(1, { title: 'Aberto 1x', body: 'y' }) as { id: number };
  for (let i = 0; i < 3; i++) recordOpen(1, n1.id);
  recordOpen(1, n2.id);
  assert.equal(recordOpen(2, n1.id), false, 'no counting across accounts');
  const top = mostOpened(1);
  assert.equal(top[0].id, n1.id);
  assert.equal((top.find((r) => r.id === n2.id) as any).open_count, 1);
  const r = await search(1, { sort: 'opened' });
  assert.equal(r.items[0].id, n1.id, 'opened sort works in search too');
});

test('reminders: create, list, fire once, recur, cancel', () => {
  const item = addNote(1, { title: 'Comprar filamento', body: 'ver preços' }) as { id: number };
  const future = now() + 86400;
  const rOk = addReminder(1, { item_id: item.id, text: 'comprar antes de sexta', remind_at: future }) as { id: number };
  assert.ok(rOk.id > 0, 'future reminder is created');
  assert.equal('error' in (addReminder(1, { text: 'sem item', remind_at: now() + 10 }) as any), true, 'too soon rejected');
  assert.equal('error' in (addReminder(2, { item_id: item.id, remind_at: future }) as any), true, 'item isolation');
  assert.equal('error' in (addReminder(1, { remind_at: future }) as any), true, 'empty without text');
  assert.equal('error' in (addReminder(1, { text: 'x', remind_at: future, recurrence: 'hourly' }) as any), false, 'bad recurrence falls back to none');

  // simulate a due recurring reminder (the API refuses past times by design)
  const past = now() - 10;
  db.prepare(`INSERT INTO reminders(user_id,item_id,text,remind_at,recurrence,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)`)
    .run(1, item.id, 'comprar antes de sexta', past, 'weekly', 'pending', 'user', now());
  db.prepare(`INSERT INTO reminders(user_id,item_id,text,remind_at,recurrence,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)`)
    .run(1, null, 'lembrete solto vencido', past, 'none', 'pending', 'user', now());

  assert.equal(listReminders(1, 'pending').length, 4, 'two future + two due');
  const fired = fireDueReminders(); // botToken unset in tests: fires + reschedules, no network
  assert.equal(fired, 2);
  assert.equal(listReminders(1, 'pending').length, 3, 'two future + the weekly recurrence');
  const next = listReminders(1, 'pending').find((r) => r.item_id === item.id && r.remind_at === past + 7 * 86400)!;
  assert.ok(next, 'next occurrence scheduled from original time');
  assert.ok(setReminderStatus(1, next.id, 'cancelled'));
  assert.equal(listReminders(1, 'pending').length, 2);
  assert.equal(listReminders(1, 'fired').length, 2);
  assert.equal(fireDueReminders(), 0, 'already claimed — never double-fires');
});

test('deleting a note cascades opens/revisions', () => {
  const n = addNote(1, { title: 'Efêmera', body: 'sumirei' }) as { id: number };
  recordOpen(1, n.id);
  updateLink(1, n.id, { body: 'sumirei logo' });
  db.prepare('DELETE FROM links WHERE id=?').run(n.id);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM opens WHERE link_id=?').get(n.id)!.c, 0);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM revisions WHERE item_id=?').get(n.id)!.c, 0);
});
