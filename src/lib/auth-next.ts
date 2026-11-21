import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { getDb, now } from './db.ts';
import { COOKIE, sha, USER_COLS, userFromBearer, type User } from './auth.ts';

export async function startSession(userId: number) {
  const token = crypto.randomBytes(32).toString('base64url');
  const exp = now() + 60 * 60 * 24 * 90;
  getDb().prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(sha(token), userId, exp);
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === 'true', path: '/', maxAge: exp - now() });
}
export async function endSession() {
  const c = await cookies(); const t = c.get(COOKIE)?.value;
  if (t) getDb().prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(t));
  c.delete(COOKIE);
}

/** Cookie session (PWA) or Bearer token (future iOS app). */
export async function currentUser(req?: Request): Promise<User | null> {
  const b = req ? userFromBearer(req.headers.get('authorization')) : null;
  if (b) return b;
  const t = (await cookies()).get(COOKIE)?.value; if (!t) return null;
  return (getDb().prepare(`SELECT ${USER_COLS} FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?`).get(sha(t), now()) as User | undefined) ?? null;
}

