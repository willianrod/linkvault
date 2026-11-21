import { authed, isResp, json } from '@/lib/api.ts';
import { setReminderStatus } from '@/lib/reminders.ts';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const u = await authed(req); if (isResp(u)) return u;
  const b = await req.json().catch(() => ({})) as { status?: string };
  const status = b.status as 'done' | 'cancelled' | 'pending';
  if (!['done', 'cancelled', 'pending'].includes(status)) return json({ error: 'bad_status' }, 400);
  const ok = setReminderStatus(u.id, Number((await params).id), status);
  return ok ? json({ ok: true }) : json({ error: 'not_found' }, 404);
}
