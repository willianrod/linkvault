import { authed, isResp, json } from '@/lib/api.ts';
import { getSnapshotFile } from '@/lib/snapshot.ts';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const u = await authed(req); if (isResp(u)) return u;
  const text = new URL(req.url).searchParams.get('text') === '1';
  const f = getSnapshotFile(u.id, Number((await params).id), text);
  if (!f) return json({ error: 'not_found' }, 404);
  // a captured page is third-party HTML: sandbox it so it can never run scripts in our origin
  return new Response(new Uint8Array(f.buf), { headers: {
    'content-type': f.type,
    'content-security-policy': 'sandbox',
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, max-age=31536000, immutable',
  } });
}
