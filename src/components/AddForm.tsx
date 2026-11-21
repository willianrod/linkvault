'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useT } from './I18n.tsx';
import { IcClipboard, IcCheck } from './Icons.tsx';
import { extractUrls } from '@/lib/links-client.ts';

export function AddForm({ prefill = '' }: { prefill?: string }) {
  const t = useT(); const [url, setUrl] = useState(prefill); const [note, setNote] = useState(''); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { ta.current?.focus(); }, []);
  const found = extractUrls(url).length;
  async function paste() { try { const s = await navigator.clipboard.readText(); if (s) setUrl((c) => (c ? c + '\n' : '') + s.trim()); } catch { ta.current?.focus(); } }
  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (!url.trim()) return; setBusy(true); setMsg(null);
    const r = await fetch('/api/links', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, notes: note }) });
    const j = await r.json().catch(() => ({})); setBusy(false);
    const res = (j.results || []) as { error?: string; duplicate?: boolean }[];
    if (!r.ok || res.every((x) => x.error)) return setMsg({ ok: false, text: t('add.invalid') });
    setMsg({ ok: true, text: res.every((x) => x.duplicate) ? t('add.duplicate') : t('add.saved') }); setUrl(''); setNote('');
  }
  return (
    <form onSubmit={submit} className="page add">
      <h1 className="display">{t('add.headline')}</h1>
      <p className="lede">{t('add.hint')}</p>
      <div className="field big">
        <textarea ref={ta} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" rows={3} autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url" aria-label={t('add.placeholder')} />
        <button type="button" className="pill" onClick={paste}><IcClipboard />{t('add.paste')}</button>
      </div>
      <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('add.note')} maxLength={500} />
      <button className="btn solid wide" disabled={busy || !found}>{busy ? '…' : t('add.submit')}{found > 1 ? ` · ${found}` : ''}</button>
      {msg && <p className={'toast mono' + (msg.ok ? ' ok' : '')} role="status">{msg.ok && <IcCheck />}{msg.text} {msg.ok && <Link href="/">→ {t('nav.library')}</Link>}</p>}
    </form>
  );
}
