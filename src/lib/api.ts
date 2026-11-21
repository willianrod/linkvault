import { NextResponse } from 'next/server';
import type { User } from './auth.ts';
import { currentUser } from './auth-next.ts';

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
export async function authed(req: Request): Promise<User | Response> {
  const u = await currentUser(req);
  return u ?? json({ error: 'unauthorized' }, 401);
}
export const isResp = (x: unknown): x is Response => x instanceof Response;
