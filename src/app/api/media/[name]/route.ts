import fs from 'node:fs';
import path from 'node:path';
import { authed, isResp, json } from '@/lib/api.ts';
import { getDb } from '@/lib/db.ts';
import { cfg } from '@/lib/config.ts';
export const dynamic = 'force-dynamic';
const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const u = await authed(req); if (isResp(u)) return u;
  const { name } = await params;
  const m = name.match(/^(\d+)-(og|shot)\.(jpg|png|webp|gif)$/);
  if (!m) return json({ error: 'not_found' }, 404);
  const own = getDb().prepare('SELECT id FROM links WHERE id=? AND user_id=?').get(Number(m[1]), u.id);
  const file = path.join(cfg.dataDir, 'media', name);
  if (!own || !fs.existsSync(file)) return json({ error: 'not_found' }, 404);
  return new Response(fs.readFileSync(file), { headers: { 'content-type': TYPES[m[3]], 'cache-control': 'private, max-age=31536000, immutable' } });
}
