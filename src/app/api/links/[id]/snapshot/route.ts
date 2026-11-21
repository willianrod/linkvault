import { authed, isResp, json } from '@/lib/api.ts';
import { queueSnapshot } from '@/lib/snapshot.ts';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const u = await authed(req); if (isResp(u)) return u;
  const ok = queueSnapshot(u.id, Number((await params).id));
  return ok ? json({ ok: true, queued: true }) : json({ error: 'not_found' }, 404);
}
