import { getDb, now } from './db.ts';
import { cfg } from './config.ts';
import { send } from './telegram.ts';
import { translator } from './i18n.ts';

export type ReminderRow = {
  id: number; user_id: number; item_id: number | null; text: string; remind_at: number;
  recurrence: string; status: string; created_by: string; created_at: number; fired_at: number | null;
};

export const RECURRENCES = ['none', 'daily', 'weekly', 'monthly'] as const;

export function addReminder(userId: number, o: { text?: string; item_id?: number; remind_at: number; recurrence?: string; createdBy?: string }) {
  if (!Number.isFinite(o.remind_at) || o.remind_at <= now() + 30) return { error: 'bad_time' as const };
  const rec = (RECURRENCES as readonly string[]).includes(o.recurrence || '') ? o.recurrence! : 'none';
  const text = (o.text || '').slice(0, 500);
  if (!text && !o.item_id) return { error: 'empty' as const };
  const db = getDb();
  let item: number | null = null;
  if (o.item_id) {
    item = (db.prepare('SELECT id FROM links WHERE id=? AND user_id=?').get(o.item_id, userId) as { id: number } | undefined)?.id ?? null;
    if (!item) return { error: 'item_not_found' as const };
  }
  const r = db.prepare(`INSERT INTO reminders(user_id,item_id,text,remind_at,recurrence,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)`)
    .run(userId, item, text, Math.floor(o.remind_at), rec, 'pending', o.createdBy || 'user', now());
  return { id: Number(r.lastInsertRowid) };
}

export function listReminders(userId: number, status = 'pending') {
  const st = ['pending', 'fired', 'done', 'cancelled'].includes(status) ? status : 'pending';
  return getDb().prepare(`SELECT r.*, l.title AS item_title, l.url AS item_url FROM reminders r LEFT JOIN links l ON l.id=r.item_id
    WHERE r.user_id=? AND r.status=? ORDER BY r.remind_at ${st === 'pending' ? 'ASC' : 'DESC'} LIMIT 100`).all(userId, st) as (ReminderRow & { item_title: string | null; item_url: string | null })[];
}

export function setReminderStatus(userId: number, id: number, status: 'done' | 'cancelled' | 'pending') {
  const r = getDb().prepare('UPDATE reminders SET status=? WHERE id=? AND user_id=?').run(status, id, userId);
  return Number(r.changes) > 0;
}

/** Worker tick: fire due reminders (Telegram when the account is linked), reschedule recurring ones. Returns how many fired. */
export function fireDueReminders(): number {
  const db = getDb();
  const due = db.prepare(`SELECT r.*, u.telegram_id, u.ui_locale, l.title AS item_title, l.url AS item_url
    FROM reminders r JOIN users u ON u.id=r.user_id LEFT JOIN links l ON l.id=r.item_id
    WHERE r.status='pending' AND r.remind_at<=? ORDER BY r.remind_at LIMIT 20`).all(now()) as (ReminderRow & { telegram_id: string | null; ui_locale: string; item_title: string | null; item_url: string | null })[];
  let fired = 0;
  for (const r of due) {
    const claim = db.prepare("UPDATE reminders SET status='fired', fired_at=? WHERE id=? AND status='pending'").run(now(), r.id);
    if (!Number(claim.changes)) continue;
    fired++;
    if (cfg.botToken && r.telegram_id) {
      const t = translator(r.ui_locale);
      const what = r.item_title ? `<b>${esc(r.item_title)}</b>` : esc(r.text);
      const link = r.item_id && cfg.publicUrl ? `\n<a href="${cfg.publicUrl}/link/${r.item_id}">${t('tg.open')}</a>` : (r.item_url ? `\n${esc(r.item_url)}` : '');
      void send(r.telegram_id, `⏰ ${t('tg.reminder')}\n${what}${r.text && r.item_title ? '\n' + esc(r.text) : ''}${link}`);
    }
    if (r.recurrence !== 'none') {
      const next = nextOccurrence(r.remind_at, r.recurrence);
      db.prepare('INSERT INTO reminders(user_id,item_id,text,remind_at,recurrence,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)')
        .run(r.user_id, r.item_id, r.text, next, r.recurrence, 'pending', r.created_by, now());
    }
  }
  return fired;
}

function nextOccurrence(fromTs: number, rec: string): number {
  const d = new Date(fromTs * 1000);
  if (rec === 'daily') d.setUTCDate(d.getUTCDate() + 1);
  else if (rec === 'weekly') d.setUTCDate(d.getUTCDate() + 7);
  else if (rec === 'monthly') d.setUTCMonth(d.getUTCMonth() + 1);
  return Math.floor(d.getTime() / 1000);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
