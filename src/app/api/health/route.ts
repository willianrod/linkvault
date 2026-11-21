import { getDb } from '@/lib/db.ts';
export const dynamic = 'force-dynamic';
export async function GET() {
  const r = getDb().prepare("SELECT status, COUNT(*) n FROM links GROUP BY status").all();
  return Response.json({ ok: true, queue: r });
}
