'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useT } from './I18n.tsx';
import { IcArrowUpRight, IcBack, IcStar } from './Icons.tsx';
import { KINDS } from '@/lib/config.ts';
import type { LinkView } from '@/lib/links.ts';

export function LinkDetail({ initial }: { initial: LinkView }) {
  const t = useT(); const router = useRouter();
  const [l, setL] = useState(initial); const [edit, setEdit] = useState(false); const [more, setMore] = useState(false);
  const [title, setTitle] = useState(l.title); const [summary, setSummary] = useState(l.summary); const [notes, setNotes] = useState(l.notes);
  const [tags, setTags] = useState(l.tags); const [newTag, setNewTag] = useState(''); const [kind, setKind] = useState(l.kind);
  const busy = l.status === 'pending' || l.status === 'processing';
  const reload = async () => { const r = await fetch(`/api/links/${l.id}`).then((x) => x.json()); setL(r); setTitle(r.title); setSummary(r.summary); setNotes(r.notes); setTags(r.tags); setKind(r.kind); };
  useEffect(() => { if (!busy) return; const h = setInterval(reload, 3000); return () => clearInterval(h); }, [busy]);
  const patch = async (b: object) => { await fetch(`/api/links/${l.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); await reload(); };
  const save = async () => { await patch({ title, summary, notes, tags, kind }); setEdit(false); };
  const hero = l.image_path ? `/api/media/${l.image_path}` : l.shot_path ? `/api/media/${l.shot_path}` : null;
  const addTag = () => { const v = newTag.trim(); if (v) setTags([...new Set([...tags, v])]); setNewTag(''); };
  const date = new Date(l.created_at * 1000).toLocaleDateString(t.locale, { day: '2-digit', month: 'short', year: 'numeric' });
  const back = () => (history.length > 1 ? router.back() : router.push('/'));

  return (
    <div className="detail">
      <div className="hero">
        {hero ? <img src={hero} alt="" /> : <div className="ph big"><span>{(l.title || l.domain).slice(0, 1).toUpperCase()}</span></div>}
        <div className="hero-bar"><button className="roundbtn glass" onClick={back} aria-label={t('link.back')}><IcBack /></button><span className="grow" />
          <button className={'roundbtn glass' + (l.favorite ? ' on' : '')} onClick={() => patch({ favorite: l.favorite ? 0 : 1 })} aria-label={l.favorite ? t('link.unfav') : t('link.fav')} aria-pressed={!!l.favorite}><IcStar on={!!l.favorite} /></button></div>
      </div>
      <div className="page">
        <div className="mono meta big"><span>{l.domain}</span>{l.kind !== 'other' && <><i>/</i><span>{t('kind.' + l.kind)}</span></>}<i>/</i><span>{date}</span></div>
        {edit ? (
          <div className="stack">
            <label className="lbl mono">{t('link.titleField')}<input className="field" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="lbl mono">{t('filter.kind')}<select className="field" value={kind} onChange={(e) => setKind(e.target.value)}>{[...KINDS].map((k) => <option key={k} value={k}>{t('kind.' + k)}</option>)}</select></label>
            <label className="lbl mono">{t('link.summary')}<textarea className="field" rows={5} value={summary} onChange={(e) => setSummary(e.target.value)} /></label>
            <label className="lbl mono">{t('link.notes')}<textarea className="field" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
            <div className="lbl mono">{t('link.tags')}<div className="wrapchips">{tags.map((x) => <button key={x} className="chip sm on" onClick={() => setTags(tags.filter((y) => y !== x))}>{x} ×</button>)}</div>
              <div className="row"><input className="field" value={newTag} onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addTag())} placeholder={t('link.addTag')} /><button type="button" className="btn" onClick={addTag}>+</button></div></div>
            <div className="row"><button className="btn solid grow" onClick={save}>{t('link.save')}</button><button className="btn" onClick={() => setEdit(false)}>{t('link.cancel')}</button></div>
          </div>
        ) : (
          <>
            <h1 className="display detail-title">{l.title || l.domain}</h1>
            {busy && <p className="dim pulse mono">{t('status.' + l.status)}</p>}
            {l.status === 'error' && <p className="err mono">{t('link.error')}: {l.error}</p>}
            {l.summary && <p className="lead">{l.summary}</p>}
            {l.tags.length > 0 && <div className="wrapchips">{l.tags.map((x) => <Link key={x} className="chip sm" href={`/?q=${encodeURIComponent('tag:' + x)}`}>{x}</Link>)}</div>}
            {l.notes && <section className="block"><h4 className="mono">{t('link.notes')}</h4><p>{l.notes}</p></section>}
            {l.shot_path && l.image_path && <section className="block"><h4 className="mono">{t('link.screenshot')}</h4><img className="shotimg" src={`/api/media/${l.shot_path}`} alt="" loading="lazy" /></section>}
            <p className="mono dim small url">{l.url}</p>
          </>
        )}
      </div>
      {!edit && (
        <div className="actionbar">
          <a className="btn solid grow" href={l.url} target="_blank" rel="noopener noreferrer">{t('link.open')} <IcArrowUpRight /></a>
          <button className="roundbtn" onClick={() => setMore(true)} aria-label={t('link.more')}>⋯</button>
        </div>
      )}
      {more && (
        <div className="scrim" onClick={() => setMore(false)}><div className="sheet small" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true"><div className="grab" />
          <button className="menu-item" onClick={() => { setMore(false); setEdit(true); }}>{t('link.edit')}</button>
          <button className="menu-item" onClick={() => { setMore(false); patch({ retry: true }); }}>{t('link.retry')}</button>
          <button className="menu-item" onClick={() => { setMore(false); patch({ archived: l.archived ? 0 : 1 }); }}>{l.archived ? t('link.unarchive') : t('link.archive')}</button>
          <button className="menu-item danger" onClick={async () => { if (confirm(t('link.deleteConfirm'))) { await fetch(`/api/links/${l.id}`, { method: 'DELETE' }); router.replace('/'); } }}>{t('link.delete')}</button>
        </div></div>
      )}
    </div>
  );
}
