import { authed, isResp, json } from '@/lib/api.ts';
import { getDb } from '@/lib/db.ts';
import { LOCALES } from '@/lib/config.ts';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const u = await authed(req); if (isResp(u)) return u;
  const n = (getDb().prepare('SELECT COUNT(*) n FROM links WHERE user_id=?').get(u.id) as { n: number }).n;
  return json({ ...u, links: n });
}
export async function PATCH(req: Request) {
  const u = await authed(req); if (isResp(u)) return u;
  const b = await req.json().catch(() => ({})) as { ui_locale?: string; content_locale?: string; name?: string; unlink_telegram?: boolean };
  const db = getDb();
  const ok = (l?: string) => !!l && (LOCALES as readonly string[]).includes(l);
  if (ok(b.ui_locale)) db.prepare('UPDATE users SET ui_locale=? WHERE id=?').run(b.ui_locale!, u.id);
  if (ok(b.content_locale)) db.prepare('UPDATE users SET content_locale=? WHERE id=?').run(b.content_locale!, u.id);
  if (typeof b.name === 'string') db.prepare('UPDATE users SET name=? WHERE id=?').run(b.name.slice(0, 80), u.id);
  if (b.unlink_telegram) db.prepare('UPDATE users SET telegram_id=NULL WHERE id=?').run(u.id);
  return json({ ok: true });
}
