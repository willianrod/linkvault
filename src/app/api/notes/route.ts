import { authed, isResp, json } from '@/lib/api.ts';
import { addNote } from '@/lib/links.ts';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const u = await authed(req); if (isResp(u)) return u;
  const b = await req.json().catch(() => ({})) as { title?: string; body?: string; tags?: string[] };
  const r = addNote(u.id, { title: b.title, body: b.body, tags: b.tags });
  if ('error' in r) return json({ error: r.error }, 400);
  return json(r, 201);
}
