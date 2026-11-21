import crypto from 'node:crypto';
import { getDb, now } from './db.ts';
import { cfg, type Locale } from './config.ts';

export type User = { id: number; email: string; name: string; ui_locale: Locale; content_locale: Locale; telegram_id: string | null; is_admin: number };
export const COOKIE = 'lv_session';
export const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${h.toString('hex')}`;
}
export function verifyPassword(pw: string, stored: string) {
  const [, s, h] = stored.split('$');
  if (!s || !h) return false;
  const calc = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64);
  const exp = Buffer.from(h, 'hex');
  return exp.length === calc.length && crypto.timingSafeEqual(exp, calc);
}

export function createUser(email: string, password: string, name = '', locale: Locale = 'pt-BR') {
  const db = getDb();
  const first = (db.prepare('SELECT COUNT(*) n FROM users').get() as { n: number }).n === 0;
  if (!first && !cfg.allowSignup) return { error: 'signup_closed' as const };
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: 'invalid_email' as const };
  if (password.length < 8) return { error: 'weak_password' as const };
  try {
    const r = db.prepare('INSERT INTO users(email,name,password_hash,ui_locale,content_locale,is_admin,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(email.trim(), name.trim(), hashPassword(password), locale, locale, first ? 1 : 0, now());
    return { id: Number(r.lastInsertRowid) };
  } catch { return { error: 'email_taken' as const }; }
}

export function login(email: string, password: string): number | null {
  const u = getDb().prepare('SELECT id,password_hash FROM users WHERE email=?').get(email.trim()) as { id: number; password_hash: string } | undefined;
  if (!u) { verifyPassword(password, 'scrypt$00$00'); return null; }
  return verifyPassword(password, u.password_hash) ? u.id : null;
}

export const USER_COLS = 'u.id,u.email,u.name,u.ui_locale,u.content_locale,u.telegram_id,u.is_admin';

export function userFromBearer(header: string | null): User | null {
  const m = header?.match(/^Bearer\s+(\S+)$/i); if (!m) return null;
  const db = getDb(); const h = sha(m[1]);
  const u = db.prepare(`SELECT ${USER_COLS}, t.id tid FROM api_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=?`).get(h) as (User & { tid: number }) | undefined;
  if (!u) return null;
  db.prepare('UPDATE api_tokens SET last_used=? WHERE id=?').run(now(), u.tid);
  return u;
}

export function createApiToken(userId: number, name: string) {
  const token = 'lv_' + crypto.randomBytes(24).toString('base64url');
  getDb().prepare('INSERT INTO api_tokens(user_id,token_hash,name,created_at) VALUES(?,?,?,?)').run(userId, sha(token), name.slice(0, 60) || 'token', now());
  return token;
}

export function createTelegramCode(userId: number) {
  const db = getDb();
  db.prepare('DELETE FROM tg_codes WHERE user_id=? OR expires_at<?').run(userId, now());
  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  db.prepare('INSERT INTO tg_codes(code,user_id,expires_at) VALUES(?,?,?)').run(code, userId, now() + 600);
  return code;
}
export function redeemTelegramCode(code: string, telegramId: string): User | null {
  const db = getDb();
  const r = db.prepare('SELECT user_id FROM tg_codes WHERE code=? AND expires_at>?').get(code.trim(), now()) as { user_id: number } | undefined;
  if (!r) return null;
  db.prepare('UPDATE users SET telegram_id=NULL WHERE telegram_id=?').run(telegramId);
  db.prepare('UPDATE users SET telegram_id=? WHERE id=?').run(telegramId, r.user_id);
  db.prepare('DELETE FROM tg_codes WHERE code=?').run(code.trim());
  return db.prepare(`SELECT ${USER_COLS} FROM users u WHERE u.id=?`).get(r.user_id) as User;
}
export function userByTelegram(tid: string): User | null {
  return (getDb().prepare(`SELECT ${USER_COLS} FROM users u WHERE u.telegram_id=?`).get(tid) as User | undefined) ?? null;
}
