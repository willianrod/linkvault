import { authed, isResp, json } from '@/lib/api.ts';
import { recordOpen } from '@/lib/links.ts';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const u = await authed(req); if (isResp(u)) return u;
  const ok = recordOpen(u.id, Number((await params).id));
  return ok ? json({ ok: true }) : json({ error: 'not_found' }, 404);
}
