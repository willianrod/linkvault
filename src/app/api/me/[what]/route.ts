import { authed, isResp, json } from '@/lib/api.ts';
import { createApiToken, createTelegramCode } from '@/lib/auth.ts';
export const dynamic = 'force-dynamic';

export async function POST(req: Request, { params }: { params: Promise<{ what: string }> }) {
  const u = await authed(req); if (isResp(u)) return u;
  const { what } = await params;
  if (what === 'telegram-code') return json({ code: createTelegramCode(u.id), bot: process.env.TELEGRAM_BOT_USERNAME || null });
  if (what === 'tokens') { const b = await req.json().catch(() => ({})) as { name?: string }; return json({ token: createApiToken(u.id, b.name || 'ios') }); }
  return json({ error: 'not_found' }, 404);
}
