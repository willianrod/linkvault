'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useT } from './I18n.tsx';
import { Markdown, type WikiTarget } from './Markdown.tsx';
import { IcArrowUpRight, IcBack, IcStar } from './Icons.tsx';
import { KINDS } from '@/lib/config.ts';
import type { LinkView } from '@/lib/links.ts';

type Backlink = { id: number; title: string; item_type: string };
type Revision = { id: number; title: string; body: string; by: string; ts: number };
type Snap = { id: number; created_at: number; bytes: number; title: string; similarity: number | null };
type Receipt = { vendor: string; cnpj: string; issued_at: string; total: number | null; tax: number | null; discount: number | null; items: { name: string; qty: number | null; unit: number | null; total: number | null }[] };
type Transcript = { lang: string; blocks: { t: number; text: string }[] };
type Detail = LinkView & { body?: string; backlinks?: Backlink[]; wiki?: WikiTarget[]; revisions?: Revision[]; snapshots?: Snap[]; receipt?: Receipt | null; transcript?: Transcript | null };
const RECURRENCES = ['none', 'daily', 'weekly', 'monthly'] as const;

export function LinkDetail({ initial }: { initial: LinkView }) {
  const t = useT(); const router = useRouter();
  const [l, setL] = useState<Detail>(initial); const [edit, setEdit] = useState(false); const [more, setMore] = useState(false); const [rem, setRem] = useState(false);
  const [title, setTitle] = useState(l.title); const [summary, setSummary] = useState(l.summary); const [notes, setNotes] = useState(l.notes);
  const [body, setBody] = useState(l.body || ''); const [tags, setTags] = useState(l.tags); const [newTag, setNewTag] = useState(''); const [kind, setKind] = useState(l.kind);
  const [remAt, setRemAt] = useState(''); const [remRec, setRemRec] = useState<'none' | 'daily' | 'weekly' | 'monthly'>('none'); const [remText, setRemText] = useState(''); const [remMsg, setRemMsg] = useState('');
  const isNote = l.item_type === 'note';
  const busy = l.status === 'pending' || l.status === 'processing';
  const reload = async () => { const r = await fetch(`/api/links/${l.id}`).then((x) => x.json()) as Detail; setL(r); setTitle(r.title); setSummary(r.summary); setNotes(r.notes); setBody(r.body || ''); setTags(r.tags); setKind(r.kind); };
  useEffect(() => { if (!busy) return; const h = setInterval(reload, 3000); return () => clearInterval(h); }, [busy]);
  useEffect(() => { void fetch(`/api/links/${l.id}/open`, { method: 'POST' }); }, [l.id]); // "most opened" is the automatic save-vs-always-use signal
  const patch = async (b: object) => { await fetch(`/api/links/${l.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); await reload(); };
  const save = async () => { await patch(isNote ? { title, body, tags } : { title, summary, notes, tags, kind }); setEdit(false); };
  const hero = l.image_path ? `/api/media/${l.image_path}` : l.shot_path ? `/api/media/${l.shot_path}` : null;
  const addTag = () => { const v = newTag.trim(); if (v) setTags([...new Set([...tags, v])]); setNewTag(''); };
  const date = new Date(l.created_at * 1000).toLocaleDateString(t.locale, { day: '2-digit', month: 'short', year: 'numeric' });
  const brl = (n: number) => new Intl.NumberFormat(t.locale === 'en' ? 'en-US' : 'pt-BR', { style: 'currency', currency: 'BRL' }).format(n);
  const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : String(n).replace('.', ','));
  const tsLabel = (t: number) => {
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
  };
  const back = () => (history.length > 1 ? router.back() : router.push('/'));
  const saveReminder = async () => {
    if (!remAt) return setRemMsg(t('remind.badTime'));
    const at = Math.floor(new Date(remAt).getTime() / 1000);
    const r = await fetch('/api/reminders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ item_id: l.id, text: remText, remind_at: at, recurrence: remRec }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setRemMsg(j.error === 'bad_time' ? t('remind.badTime') : t('remind.fail'));
    setRem(false); setRemAt(''); setRemText(''); setRemMsg('');
  };

  const TopBar = (
    <div className="hero-bar"><button className="roundbtn glass" onClick={back} aria-label={t('link.back')}><IcBack /></button><span className="grow" />
      <button className={'roundbtn glass' + (l.favorite ? ' on' : '')} onClick={() => patch({ favorite: l.favorite ? 0 : 1 })} aria-label={t('link.fav')} aria-pressed={!!l.favorite}><IcStar on={!!l.favorite} /></button></div>
  );

  return (
    <div className="detail">
      {isNote ? <div className="hero bare">{TopBar}</div> : (
        <div className="hero">
          {hero ? <img src={hero} alt="" /> : <div className="ph big"><span>{(l.title || l.domain).slice(0, 1).toUpperCase()}</span></div>}
          {TopBar}
        </div>
      )}
      <div className="page">
        <div className="mono meta big">
          {isNote ? <span className="notelabel">{t('type.note')}</span> : <span>{l.domain}</span>}
          <i>/</i><span>{date}</span>
          {!isNote && l.kind !== 'other' && <><i>/</i><span>{t('kind.' + l.kind)}</span></>}
          {l.open_count > 0 && <><i>/</i><span>{t('link.opens', { n: l.open_count })}</span></>}
        </div>
        {edit ? (
          <div className="stack">
            <label className="lbl mono">{t('link.titleField')}<input className="field" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            {!isNote && <>
              <label className="lbl mono">{t('filter.kind')}<select className="field" value={kind} onChange={(e) => setKind(e.target.value)}>{[...KINDS].map((k) => <option key={k} value={k}>{t('kind.' + k)}</option>)}</select></label>
              <label className="lbl mono">{t('link.summary')}<textarea className="field" rows={5} value={summary} onChange={(e) => setSummary(e.target.value)} /></label>
              <label className="lbl mono">{t('link.notes')}<textarea className="field" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
            </>}
            {isNote && <label className="lbl mono">{t('add.noteBody')}<textarea className="field big" rows={10} value={body} onChange={(e) => setBody(e.target.value)} placeholder="[[Outra nota]] e markdown…" /></label>}
            <div className="lbl mono">{t('link.tags')}<div className="wrapchips">{tags.map((x) => <button key={x} className="chip sm on" onClick={() => setTags(tags.filter((y) => y !== x))}>{x} ×</button>)}</div>
              <div className="row"><input className="field" value={newTag} onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addTag())} placeholder={t('link.addTag')} /><button type="button" className="btn" onClick={addTag}>+</button></div></div>
            <div className="row"><button className="btn solid grow" onClick={save}>{t('link.save')}</button><button className="btn" onClick={() => setEdit(false)}>{t('link.cancel')}</button></div>
          </div>
        ) : (
          <>
            <h1 className="display detail-title">{l.title || (isNote ? t('type.note') : l.domain)}</h1>
            {busy && <p className="dim pulse mono">{t('status.' + l.status)}</p>}
            {l.status === 'error' && <p className="err mono">{t('link.error')}: {l.error}</p>}
            {isNote ? (
              l.body && <Markdown src={l.body} wiki={l.wiki || []} />
            ) : (
              <>
                {l.summary && <p className="lead">{l.summary}</p>}
                {!!l.receipt && (
                  <section className="block receipt">
                    <h4 className="mono">{t('receipt.title')}</h4>
                    <div className="receipt-head">
                      <strong className="serif">{l.receipt.vendor || '—'}</strong>
                      <span className="mono dim small">{l.receipt.cnpj && `${l.receipt.cnpj} · `}{l.receipt.issued_at}</span>
                    </div>
                    {l.receipt.items.length > 0 && (
                      <ul className="receipt-items mono">
                        {l.receipt.items.map((it, i) => (
                          <li key={i}>
                            <span className="name">{it.name}</span>
                            <span className="dim small">{it.qty != null ? `${fmtQty(it.qty)} × ${it.unit != null ? brl(it.unit) : '—'}` : ''}</span>
                            <span>{it.total != null ? brl(it.total) : ''}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="receipt-totals mono">
                      <span className="dim">{t('receipt.itemsTotal')}: {brl(l.receipt.items.reduce((s, it) => s + (it.total || 0), 0))}</span>
                      {l.receipt.tax != null && <span className="dim">{t('receipt.tax')}: {brl(l.receipt.tax)}</span>}
                      {!!l.receipt.discount && <span className="dim">{t('receipt.discount')}: −{brl(l.receipt.discount)}</span>}
                      <span className="total">{t('receipt.total')}: {l.receipt.total != null ? brl(l.receipt.total) : '—'}</span>
                    </div>
                  </section>
                )}
                {l.notes && <section className="block"><h4 className="mono">{t('link.notes')}</h4><p>{l.notes}</p></section>}
                {!!l.transcript?.blocks?.length && (
                  <section className="block"><h4 className="mono">{t('transcript.title')}</h4>
                    <details className="revs"><summary className="mono dim">{t('transcript.summary', { n: l.transcript.blocks.length })}</summary>
                      <ul className="transcript mono">
                        {l.transcript.blocks.map((b) => (
                          <li key={b.t}>
                            <a href={`${l.url}${l.url.includes('?') ? '&' : '?'}t=${b.t}s`} target="_blank" rel="noopener noreferrer">{tsLabel(b.t)}</a>
                            <span>{b.text}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </section>
                )}
                {l.shot_path && l.image_path && <section className="block"><h4 className="mono">{t('link.screenshot')}</h4><img className="shotimg" src={`/api/media/${l.shot_path}`} alt="" loading="lazy" /></section>}
                <p className="mono dim small url">{l.url}</p>
              </>
            )}
            {l.tags.length > 0 && <div className="wrapchips">{l.tags.map((x) => <Link key={x} className="chip sm" href={`/?q=${encodeURIComponent('tag:' + x)}`}>{x}</Link>)}</div>}
            {!!l.backlinks?.length && (
              <section className="block"><h4 className="mono">{t('link.backlinks')}</h4>
                <ul className="backlinks">{l.backlinks.map((b) => <li key={b.id}><Link href={`/link/${b.id}`}>{b.title || t('type.note')}</Link></li>)}</ul>
              </section>
            )}
            {isNote && (l.revisions?.length || 0) > 1 && (
              <details className="revs"><summary className="mono dim">{t('link.revisions', { n: l.revisions!.length })}</summary>
                <ul>{[...l.revisions!].reverse().map((r) => <li key={r.id}>
                  <span className="mono dim small">{new Date(r.ts * 1000).toLocaleString(t.locale)}</span>
                  <button className="linkbtn" onClick={() => patch({ title: r.title, body: r.body })}>{t('link.restore')}</button>
                </li>)}</ul>
              </details>
            )}
            {!isNote && (!!l.snapshots?.length || l.status === 'ready') && (
              <section className="block"><h4 className="mono">{t('link.snapshots')}</h4>
                <ul className="snaps mono">
                  {(l.snapshots || []).map((s) => (
                    <li key={s.id}>
                      <a href={`/api/snapshots/${s.id}`} target="_blank" rel="noopener noreferrer">{new Date(s.created_at * 1000).toLocaleString(t.locale)}</a>
                      <span className="dim small">{(s.bytes / 1024).toFixed(0)} KB{s.similarity != null ? ` · ${Math.round(s.similarity * 100)}%` : ''}</span>
                    </li>
                  ))}
                </ul>
                <button className="linkbtn" onClick={async () => { await fetch(`/api/links/${l.id}/snapshot`, { method: 'POST' }); setTimeout(reload, 20000); void reload(); }}>＋ {t('link.snapshotNew')}</button>
              </section>
            )}
          </>
        )}
      </div>
      {!edit && (
        <div className="actionbar">
          {isNote
            ? <button className="btn solid grow" onClick={() => setEdit(true)}>{t('link.edit')}</button>
            : <a className="btn solid grow" href={l.url} target="_blank" rel="noopener noreferrer">{t('link.open')} <IcArrowUpRight /></a>}
          <button className="roundbtn" onClick={() => setMore(true)} aria-label={t('link.more')}>⋯</button>
        </div>
      )}
      {more && (
        <div className="scrim" onClick={() => setMore(false)}><div className="sheet small" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true"><div className="grab" />
          <button className="menu-item" onClick={() => { setMore(false); setEdit(true); }}>{t('link.edit')}</button>
          <button className="menu-item" onClick={() => { setMore(false); setRem(true); }}>⏰ {t('link.remind')}</button>
          {!isNote && <button className="menu-item" onClick={() => { setMore(false); patch({ retry: true }); }}>{t('link.retry')}</button>}
          <button className="menu-item" onClick={() => { setMore(false); patch({ archived: l.archived ? 0 : 1 }); }}>{l.archived ? t('link.unarchive') : t('link.archive')}</button>
          <button className="menu-item danger" onClick={async () => { if (confirm(t('link.deleteConfirm'))) { await fetch(`/api/links/${l.id}`, { method: 'DELETE' }); router.replace('/'); } }}>{t('link.delete')}</button>
        </div></div>
      )}
      {rem && (
        <div className="scrim" onClick={() => setRem(false)}><div className="sheet small" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={t('link.remind')}><div className="grab" />
          <h2 className="serif">{t('link.remind')}</h2>
          <label className="lbl mono">{t('remind.time')}
            <input className="field" type="datetime-local" value={remAt} onChange={(e) => setRemAt(e.target.value)} />
          </label>
          <label className="lbl mono">{t('remind.recurrence')}
            <select className="field" value={remRec} onChange={(e) => setRemRec(e.target.value as 'none')}>
              {RECURRENCES.map((r) => <option key={r} value={r}>{t('rec.' + r)}</option>)}
            </select>
          </label>
          <input className="field" value={remText} onChange={(e) => setRemText(e.target.value)} placeholder={t('remind.text')} maxLength={500} />
          {remMsg && <p className="err mono small">{remMsg}</p>}
          <button className="btn solid wide" onClick={saveReminder}>{t('remind.create')}</button>
        </div></div>
      )}
    </div>
  );
}
