'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useT } from './I18n.tsx';
import { Seg } from './Seg.tsx';
import { IcClipboard, IcCheck } from './Icons.tsx';
import { extractUrls } from '@/lib/links-client.ts';

export function AddForm({ prefill = '' }: { prefill?: string }) {
  const t = useT();
  const [mode, setMode] = useState<'link' | 'note'>('link');
  const [url, setUrl] = useState(prefill); const [note, setNote] = useState('');
  const [title, setTitle] = useState(''); const [body, setBody] = useState(''); const [tags, setTags] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const firstEl = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const firstRef = (el: HTMLInputElement | HTMLTextAreaElement | null) => { firstEl.current = el; };
  useEffect(() => { firstEl.current?.focus(); }, [mode]);
  const found = extractUrls(url).length;
  async function paste() { try { const s = await navigator.clipboard.readText(); if (s) setUrl((c) => (c ? c + '\n' : '') + s.trim()); } catch { firstEl.current?.focus(); } }

  async function submitLink(e: React.FormEvent) {
    e.preventDefault(); if (!url.trim()) return; setBusy(true); setMsg(null);
    const r = await fetch('/api/links', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, notes: note }) });
    const j = await r.json().catch(() => ({})); setBusy(false);
    const res = (j.results || []) as { error?: string; duplicate?: boolean }[];
    if (!r.ok || res.every((x) => x.error)) return setMsg({ ok: false, text: t('add.invalid') });
    setMsg({ ok: true, text: res.every((x) => x.duplicate) ? t('add.duplicate') : t('add.saved') }); setUrl(''); setNote('');
  }
  async function submitNote(e: React.FormEvent) {
    e.preventDefault(); if (!title.trim() && !body.trim()) return; setBusy(true); setMsg(null);
    const r = await fetch('/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title, body, tags: tags.split(',').map((x) => x.trim()).filter(Boolean) }) });
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: t('add.invalid') });
    setMsg({ ok: true, text: t('add.noteSaved') }); setTitle(''); setBody(''); setTags('');
  }

  return (
    <form onSubmit={mode === 'link' ? submitLink : submitNote} className="page add">
      <h1 className="display">{t('add.headline')}</h1>
      <Seg label={t('filter.type')} value={mode} options={[{ v: 'link', label: t('add.tabLink') }, { v: 'note', label: t('add.tabNote') }]} onChange={(v) => setMode(v)} />
      {mode === 'link' ? (
        <>
          <p className="lede">{t('add.hint')}</p>
          <div className="field big">
            <textarea ref={firstRef} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" rows={3} autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="url" aria-label={t('add.placeholder')} />
            <button type="button" className="pill" onClick={paste}><IcClipboard />{t('add.paste')}</button>
          </div>
          <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('add.note')} maxLength={500} />
          <button className="btn solid wide" disabled={busy || !found}>{busy ? '…' : t('add.submit')}{found > 1 ? ` · ${found}` : ''}</button>
        </>
      ) : (
        <>
          <p className="lede">{t('add.noteHint')}</p>
          <input ref={firstRef} className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('add.noteTitle')} maxLength={200} />
          <textarea className="field big" value={body} onChange={(e) => setBody(e.target.value)} placeholder={t('add.noteBody')} rows={8} aria-label={t('add.noteBody')} />
          <input className="field" value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t('add.tagsField')} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          <button className="btn solid wide" disabled={busy || (!title.trim() && !body.trim())}>{busy ? '…' : t('add.noteSubmit')}</button>
        </>
      )}
      {msg && <p className={'toast mono' + (msg.ok ? ' ok' : '')} role="status">{msg.ok && <IcCheck />}{msg.text} {msg.ok && <Link href="/">→ {t('nav.library')}</Link>}</p>}
    </form>
  );
}
