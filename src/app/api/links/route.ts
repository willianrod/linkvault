import { authed, isResp, json } from '@/lib/api.ts';
import { addLink, extractUrls } from '@/lib/links.ts';
import { search } from '@/lib/search.ts';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const u = await authed(req); if (isResp(u)) return u;
  const p = new URL(req.url).searchParams;
  const num = (k: string) => (p.get(k) ? Number(p.get(k)) : undefined);
  const r = await search(u.id, {
    q: p.get('q') || '', tags: p.getAll('tag'), kind: p.get('kind') || undefined, domain: p.get('domain') || undefined,
    fav: p.get('fav') === '1' || undefined, archived: p.get('archived') === '1' || undefined, status: p.get('status') || undefined,
    type: (p.get('type') as 'link' | 'note') || undefined,
    sort: (p.get('sort') as 'recent' | 'opened' | undefined) || undefined, limit: num('limit'), offset: num('offset'), after: num('after'), before: num('before'),
  });
  return json({ items: r.items, total: r.total, mode: r.mode });
}

export async function POST(req: Request) {
  const u = await authed(req); if (isResp(u)) return u;
  const b = await req.json().catch(() => ({})) as { url?: string; urls?: string[]; notes?: string };
  const urls = b.urls?.length ? b.urls : extractUrls(b.url || '').length ? extractUrls(b.url || '') : b.url ? [b.url] : [];
  if (!urls.length) return json({ error: 'invalid_url' }, 400);
  const out = urls.slice(0, 20).map((x) => ({ url: x, ...addLink(u.id, x, { source: 'web', notes: b.notes }) }));
  return json({ results: out }, 201);
}
