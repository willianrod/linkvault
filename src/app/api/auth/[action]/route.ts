import { json } from '@/lib/api.ts';
import { createUser, login } from '@/lib/auth.ts';
import { endSession, startSession } from '@/lib/auth-next.ts';
import { normLocale } from '@/lib/i18n.ts';

export const dynamic = 'force-dynamic';
const fails = new Map<string, { n: number; t: number }>();

export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (action === 'logout') { await endSession(); return json({ ok: true }); }
  const b = await req.json().catch(() => ({})) as { email?: string; password?: string; name?: string; locale?: string };
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0] || 'local';
  const f = fails.get(ip); if (f && f.n >= 10 && Date.now() - f.t < 600000) return json({ error: 'rate_limited' }, 429);
  if (action === 'signup') {
    const r = createUser(b.email || '', b.password || '', b.name || '', normLocale(b.locale));
    if ('error' in r) return json({ error: r.error }, 400);
    await startSession(r.id); return json({ ok: true });
  }
  if (action === 'login') {
    const id = login(b.email || '', b.password || '');
    if (!id) { fails.set(ip, { n: (f?.n || 0) + 1, t: Date.now() }); return json({ error: 'invalid' }, 401); }
    fails.delete(ip); await startSession(id); return json({ ok: true });
  }
  return json({ error: 'not_found' }, 404);
}
