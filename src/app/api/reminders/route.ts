import { authed, isResp, json } from '@/lib/api.ts';
import { addReminder, listReminders } from '@/lib/reminders.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const u = await authed(req); if (isResp(u)) return u;
  const status = new URL(req.url).searchParams.get('status') || 'pending';
  return json({ items: listReminders(u.id, status) });
}

export async function POST(req: Request) {
  const u = await authed(req); if (isResp(u)) return u;
  const b = await req.json().catch(() => ({})) as { text?: string; item_id?: number; remind_at?: number; recurrence?: string };
  const r = addReminder(u.id, { text: b.text, item_id: b.item_id, remind_at: Number(b.remind_at), recurrence: b.recurrence });
  if ('error' in r) return json({ error: r.error }, 400);
  return json(r, 201);
}
