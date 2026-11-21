'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from './I18n.tsx';

type Me = { email: string; name: string; ui_locale: string; content_locale: string; telegram_id: string | null; links: number };
const LOCS = [['pt-BR', 'Português (BR)'], ['en', 'English']];

export function AccountPanel({ me, bot }: { me: Me; bot: string }) {
  const t = useT(); const router = useRouter();
  const [m, setM] = useState(me); const [code, setCode] = useState(''); const [tok, setTok] = useState(''); const [ok, setOk] = useState('');
  const patch = async (b: object) => { await fetch('/api/me', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); setOk(t('account.saved')); setTimeout(() => setOk(''), 1500); };
  const sel = (k: 'ui_locale' | 'content_locale') => async (e: React.ChangeEvent<HTMLSelectElement>) => { setM({ ...m, [k]: e.target.value }); await patch({ [k]: e.target.value }); if (k === 'ui_locale') router.refresh(); };
  return (
    <div className="form">
      <h1>{t('account.title')}</h1>
      <p className="dim">{m.name ? m.name + ' · ' : ''}{m.email} · {t('account.stats', { n: m.links })}</p>
      <label>{t('account.language')}<select value={m.ui_locale} onChange={sel('ui_locale')}>{LOCS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
      <label>{t('account.contentLanguage')}<select value={m.content_locale} onChange={sel('content_locale')}>{LOCS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
      <p className="dim small">{t('account.contentHint')} {ok && <b>✓ {ok}</b>}</p>
      <h2>{t('account.telegram')}</h2>
      {m.telegram_id ? <div className="row"><span>● {t('account.telegramLinked')}</span><button className="btn" onClick={async () => { await patch({ unlink_telegram: true }); setM({ ...m, telegram_id: null }); }}>{t('account.unlink')}</button></div> : null}
      <button className="btn" onClick={async () => { const r = await fetch('/api/me/telegram-code', { method: 'POST' }).then((x) => x.json()); setCode(r.code); }}>{t('account.telegramCode')}</button>
      {code && <p>{t('account.telegramHow')}<br /><code className="code">/{t.locale === 'en' ? 'link' : 'vincular'} {code}</code>{bot && <><br /><a href={`https://t.me/${bot}`} target="_blank" rel="noopener noreferrer">@{bot}</a></>}<br /><span className="dim small">{t('account.telegramExpires')}</span></p>}
      <h2>{t('account.tokens')}</h2>
      <p className="dim small">{t('account.tokenHint')}</p>
      <button className="btn" onClick={async () => { const r = await fetch('/api/me/tokens', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'ios' }) }).then((x) => x.json()); setTok(r.token); }}>{t('account.tokenCreate')}</button>
      {tok && <code className="code">{tok}</code>}
      <button className="btn wide" onClick={async () => { await fetch('/api/auth/logout', { method: 'POST' }); router.replace('/login'); router.refresh(); }}>{t('auth.logout')}</button>
    </div>
  );
}
