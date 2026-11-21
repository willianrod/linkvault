'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from './I18n.tsx';

export function AuthForm() {
  const t = useT(); const router = useRouter();
  const [mode, setMode] = useState<'login' | 'signup'>('login'); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [name, setName] = useState(''); const [err, setErr] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    const r = await fetch('/api/auth/' + mode, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name, locale: t.locale }) });
    if (r.ok) { router.replace('/'); router.refresh(); return; }
    const j = await r.json().catch(() => ({})); setErr(t('auth.error.' + (j.error || 'invalid')));
  }
  return (
    <form onSubmit={submit} className="form auth">
      <div className="logo">LinkVault</div>
      <h1>{mode === 'login' ? t('auth.login') : t('auth.signup')}</h1>
      {mode === 'signup' && <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('auth.name')} autoComplete="name" />}
      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('auth.email')} autoComplete="email" required autoCapitalize="none" />
      <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t('auth.password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn solid">{mode === 'login' ? t('auth.login') : t('auth.signup')}</button>
      <button type="button" className="linkbtn" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>{mode === 'login' ? t('auth.noAccount') + ' ' + t('auth.signup') : t('auth.hasAccount') + ' ' + t('auth.login')}</button>
    </form>
  );
}
