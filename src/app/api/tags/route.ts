import { authed, isResp, json } from '@/lib/api.ts';
import { listDomains, listTags } from '@/lib/links.ts';
import { suggest } from '@/lib/search.ts';
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const u = await authed(req); if (isResp(u)) return u;
  const q = new URL(req.url).searchParams.get('q');
  if (q) return json(suggest(u.id, q));
  return json({ tags: listTags(u.id), domains: listDomains(u.id) });
}
