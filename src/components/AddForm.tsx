'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useT } from './I18n.tsx';

export function AddForm() {
  const t = useT(); const [url, setUrl] = useState(''); const [note, setNote] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (!url.trim()) return; setBusy(true); setMsg('');
    const r = await fetch('/api/links', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, notes: note }) });
    const j = await r.json().catch(() => ({})); setBusy(false);
    if (!r.ok) return setMsg(t('add.invalid'));
    const res = (j.results || []) as { error?: string; duplicate?: boolean }[];
    if (res.every((x) => x.error)) return setMsg(t('add.invalid'));
    setMsg(res.every((x) => x.duplicate) ? t('add.duplicate') : t('add.saved')); setUrl(''); setNote('');
  }
  return (
    <form onSubmit={submit} className="form">
      <h1>{t('add.title')}</h1>
      <textarea value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t('add.placeholder')} rows={3} autoFocus autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url" />
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('add.note')} maxLength={500} />
      <button className="btn solid" disabled={busy || !url.trim()}>{t('add.submit')}</button>
      {msg && <p className="msg" role="status">{msg} <Link href="/">→ {t('nav.library')}</Link></p>}
    </form>
  );
}
