'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from './I18n.tsx';
import { Seg } from './Seg.tsx';

type Me = { email: string; name: string; ui_locale: string; content_locale: string; telegram_id: string | null; links: number };
const LOCS = [{ v: 'pt-BR', label: 'Português' }, { v: 'en', label: 'English' }];

export function AccountPanel({ me, bot }: { me: Me; bot: string }) {
  const t = useT(); const router = useRouter();
  const [m, setM] = useState(me); const [code, setCode] = useState(''); const [tok, setTok] = useState(''); const [ok, setOk] = useState(false);
  const [theme, setTheme] = useState<'system' | 'light' | 'dark'>('system');
  useEffect(() => { setTheme((localStorage.getItem('lv_theme') as 'light' | 'dark') || 'system'); }, []);
  const applyTheme = (v: 'system' | 'light' | 'dark') => { setTheme(v); if (v === 'system') { localStorage.removeItem('lv_theme'); document.documentElement.removeAttribute('data-theme'); } else { localStorage.setItem('lv_theme', v); document.documentElement.dataset.theme = v; } };
  const patch = async (b: object) => { await fetch('/api/me', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); setOk(true); setTimeout(() => setOk(false), 1400); };
  const loc = (k: 'ui_locale' | 'content_locale') => async (v: string) => { setM({ ...m, [k]: v }); await patch({ [k]: v }); if (k === 'ui_locale') router.refresh(); };
  const initial = (m.name || m.email).slice(0, 1).toUpperCase();
  return (
    <div className="page">
      <div className="profile"><div className="avatar serif">{initial}</div><div><h1 className="display sm">{m.name || m.email.split('@')[0]}</h1><p className="mono dim small">{m.email} · {t('account.stats', { n: m.links })}</p></div></div>
      <section className="block"><h4 className="mono">{t('account.language')}</h4><Seg label={t('account.language')} value={m.ui_locale} options={LOCS} onChange={loc('ui_locale')} /></section>
      <section className="block"><h4 className="mono">{t('account.contentLanguage')}</h4><Seg label={t('account.contentLanguage')} value={m.content_locale} options={LOCS} onChange={loc('content_locale')} />
        <p className="dim small">{t('account.contentHint')} {ok && <b className="mono">✓ {t('account.saved')}</b>}</p></section>
      <section className="block"><h4 className="mono">{t('account.theme')}</h4>
        <Seg label={t('account.theme')} value={theme} options={[{ v: 'system', label: t('theme.system') }, { v: 'light', label: t('theme.light') }, { v: 'dark', label: t('theme.dark') }]} onChange={applyTheme} /></section>
      <section className="block"><h4 className="mono">{t('account.telegram')}</h4>
        {m.telegram_id && <div className="row between"><span className="mono">● {t('account.telegramLinked')}</span><button className="btn sm" onClick={async () => { await patch({ unlink_telegram: true }); setM({ ...m, telegram_id: null }); }}>{t('account.unlink')}</button></div>}
        <button className="btn" onClick={async () => { const r = await fetch('/api/me/telegram-code', { method: 'POST' }).then((x) => x.json()); setCode(r.code); }}>{t('account.telegramCode')}</button>
        {code && <div className="codebox"><span className="dim small">{t('account.telegramHow')}</span><code>/{t.locale === 'en' ? 'link' : 'vincular'} {code}</code>{bot && <a className="mono small" href={`https://t.me/${bot}`} target="_blank" rel="noopener noreferrer">@{bot}</a>}<span className="dim small">{t('account.telegramExpires')}</span></div>}</section>
      <section className="block"><h4 className="mono">{t('account.tokens')}</h4><p className="dim small">{t('account.tokenHint')}</p>
        <button className="btn" onClick={async () => { const r = await fetch('/api/me/tokens', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'ios' }) }).then((x) => x.json()); setTok(r.token); }}>{t('account.tokenCreate')}</button>
        {tok && <div className="codebox"><code>{tok}</code></div>}</section>
      <button className="btn wide ghost" onClick={async () => { await fetch('/api/auth/logout', { method: 'POST' }); router.replace('/login'); router.refresh(); }}>{t('auth.logout')}</button>
    </div>
  );
}
