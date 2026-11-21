import { cfg } from './config.ts';
import { getDb } from './db.ts';
import { addLink, extractUrls, type LinkRow } from './links.ts';
import { redeemTelegramCode, userByTelegram, type User } from './auth.ts';
import { search } from './search.ts';
import { translator } from './i18n.ts';

const api = (method: string, body?: object) =>
  fetch(`https://api.telegram.org/bot${cfg.botToken}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(65000) })
    .then((r) => r.json() as Promise<any>);

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export const send = (chat: string | number, text: string, extra: object = {}) =>
  api('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...extra }).catch(() => null);

export function notifyDone(l: LinkRow, ok: boolean, tags: string[]) {
  if (!l.tg_chat_id || !cfg.botToken) return;
  const u = getDb().prepare('SELECT ui_locale FROM users WHERE id=?').get(l.user_id) as { ui_locale: string };
  const t = translator(u.ui_locale);
  const link = cfg.publicUrl ? `\n<a href="${cfg.publicUrl}/link/${l.id}">${t('tg.open')}</a>` : '';
  if (!ok) return send(l.tg_chat_id, `⚠️ ${t('tg.failed', { domain: esc(l.domain) })}${link}`);
  return send(l.tg_chat_id, `✅ <b>${esc(l.title)}</b>\n${esc(l.summary.slice(0, 280))}\n\n${tags.slice(0, 8).map((x) => '#' + x.replace(/-/g, '_')).join(' ')}${link}`);
}

const list = (items: { url: string; title: string; domain: string; summary: string }[]) =>
  items.map((i, n) => `${n + 1}. <a href="${esc(i.url)}">${esc(i.title || i.domain)}</a>\n<i>${esc(i.domain)}</i> — ${esc(i.summary.slice(0, 100))}`).join('\n\n');

async function handle(m: any) {
  const chat = m.chat.id as number; const tid = String(m.from?.id ?? chat); const text: string = m.text || m.caption || '';
  if (!text) return;
  const cmd = text.match(/^\/(\w+)(?:@\w+)?\s*(.*)$/s);
  const user: User | null = userByTelegram(tid);
  const t = translator(user?.ui_locale || (m.from?.language_code?.startsWith('en') ? 'en' : 'pt-BR'));

  if (cmd?.[1] === 'start' || cmd?.[1] === 'help') return send(chat, t(user ? 'tg.help' : 'tg.welcome'));
  if (cmd?.[1] === 'vincular' || cmd?.[1] === 'link') {
    const u = redeemTelegramCode(cmd[2], tid);
    return send(chat, u ? t('tg.linked', { name: esc(u.name || u.email) }) : t('tg.badcode'));
  }
  if (!user) return send(chat, t('tg.welcome'));
  if (cmd?.[1] === 'buscar' || cmd?.[1] === 'search') {
    const r = await search(user.id, { q: cmd[2], limit: 6 });
    return send(chat, r.items.length ? list(r.items) : t('tg.noresults'));
  }
  if (cmd?.[1] === 'ultimos' || cmd?.[1] === 'recent') {
    const r = await search(user.id, { limit: 6, sort: 'recent' });
    return send(chat, r.items.length ? list(r.items) : t('tg.noresults'));
  }
  if (cmd) return send(chat, t('tg.help'));

  const urls = extractUrls(text);
  if (!urls.length) {
    const r = await search(user.id, { q: text, limit: 5 });
    return send(chat, r.items.length ? list(r.items) : t('tg.nourl'));
  }
  const note = text.replace(/(?:https?:\/\/|www\.)\S+/gi, '').trim().slice(0, 500);
  for (const u of urls.slice(0, 10)) {
    const r = addLink(user.id, u, { source: 'telegram', chatId: String(chat), notes: note });
    if ('error' in r) await send(chat, t('tg.invalid'));
    else if (r.duplicate) await send(chat, t('tg.duplicate'));
    else await send(chat, `📥 ${t('tg.saved')}`);
  }
}

export async function pollTelegram(signal: { stop: boolean }) {
  if (!cfg.botToken) { console.log('[telegram] no token set, bot disabled'); return; }
  await api('setMyCommands', { commands: [
    { command: 'buscar', description: 'Buscar / Search' }, { command: 'ultimos', description: 'Recentes / Recent' },
    { command: 'vincular', description: 'Vincular conta / Link account' }, { command: 'help', description: 'Ajuda / Help' }] }).catch(() => {});
  let offset = 0;
  while (!signal.stop) {
    try {
      const r = await api('getUpdates', { offset, timeout: 50, allowed_updates: ['message'] });
      if (!r.ok) { console.error('[telegram]', r.description); await new Promise((x) => setTimeout(x, 5000)); continue; }
      for (const u of r.result) { offset = u.update_id + 1; if (u.message) await handle(u.message).catch((e) => console.error('[telegram] handle', e)); }
    } catch (e) { console.error('[telegram] poll', (e as Error).message); await new Promise((x) => setTimeout(x, 3000)); }
  }
}
