'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useT } from './I18n.tsx';
import { IcBack, IcExternal } from './Icons.tsx';
import { KINDS } from '@/lib/config.ts';
import type { LinkView } from '@/lib/links.ts';

export function LinkDetail({ initial }: { initial: LinkView }) {
  const t = useT(); const router = useRouter();
  const [l, setL] = useState(initial); const [edit, setEdit] = useState(false);
  const [title, setTitle] = useState(l.title); const [summary, setSummary] = useState(l.summary); const [notes, setNotes] = useState(l.notes);
  const [tags, setTags] = useState(l.tags); const [newTag, setNewTag] = useState(''); const [kind, setKind] = useState(l.kind);
  const [shotBig, setShotBig] = useState(false);
  const busy = l.status === 'pending' || l.status === 'processing';
  const reload = async () => { const r = await fetch(`/api/links/${l.id}`).then((x) => x.json()); setL(r); setTitle(r.title); setSummary(r.summary); setNotes(r.notes); setTags(r.tags); setKind(r.kind); };
  useEffect(() => { if (!busy) return; const h = setInterval(reload, 3000); return () => clearInterval(h); }, [busy]);
  const patch = async (b: object) => { await fetch(`/api/links/${l.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); await reload(); };
  const save = async () => { await patch({ title, summary, notes, tags, kind }); setEdit(false); };
  const hero = l.image_path ? `/api/media/${l.image_path}` : l.shot_path ? `/api/media/${l.shot_path}` : null;
  const addTag = () => { const v = newTag.trim(); if (v) setTags([...new Set([...tags, v])]); setNewTag(''); };
  const date = new Date(l.created_at * 1000).toLocaleDateString(t.locale, { day: '2-digit', month: 'short', year: 'numeric' });

  return (
    <div className="detail">
      <div className="topbar"><button className="icon" onClick={() => router.back()} aria-label={t('link.back')}><IcBack /></button><span className="grow" />
        <button className="linkbtn" onClick={() => patch({ favorite: l.favorite ? 0 : 1 })}>{l.favorite ? '★ ' + t('link.unfav') : '☆ ' + t('link.fav')}</button></div>
      {hero && <div className="hero"><img src={hero} alt="" /></div>}
      <div className="meta"><span>{l.domain}</span>{l.kind !== 'other' && <><i>·</i><span>{t('kind.' + l.kind)}</span></>}<i>·</i><span>{date}</span></div>
      {edit ? (
        <div className="form">
          <label>{t('link.titleField')}<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>{t('filter.kind')}<select value={kind} onChange={(e) => setKind(e.target.value)}>{[...KINDS].map((k) => <option key={k} value={k}>{t('kind.' + k)}</option>)}</select></label>
          <label>{t('link.summary')}<textarea rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} /></label>
          <label>{t('link.notes')}<textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
          <div>{t('link.tags')}<div className="tags">{tags.map((x) => <button key={x} className="tag on" onClick={() => setTags(tags.filter((y) => y !== x))}>{x} ×</button>)}</div>
            <div className="row"><input value={newTag} onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addTag())} placeholder={t('link.addTag')} /><button type="button" className="btn" onClick={addTag}>+</button></div></div>
          <div className="row"><button className="btn solid" onClick={save}>{t('link.save')}</button><button className="btn" onClick={() => setEdit(false)}>{t('link.cancel')}</button></div>
        </div>
      ) : (
        <>
          <h1>{l.title || l.domain}</h1>
          {busy && <p className="dim pulse">{t('status.' + l.status)}</p>}
          {l.status === 'error' && <p className="err">{t('link.error')}: {l.error}</p>}
          {l.summary && <p className="lead">{l.summary}</p>}
          {l.notes && <><h4>{t('link.notes')}</h4><p>{l.notes}</p></>}
          {l.tags.length > 0 && <div className="tags">{l.tags.map((x) => <Link key={x} className="tag" href={`/?q=${encodeURIComponent('tag:' + x)}`}>{x}</Link>)}</div>}
          <a className="btn solid wide" href={l.url} target="_blank" rel="noopener noreferrer">{t('link.open')} <IcExternal /></a>
          {l.shot_path && l.image_path && <><h4>{t('link.screenshot')}</h4><img className="shotimg" src={`/api/media/${l.shot_path}`} alt="" loading="lazy" onClick={() => setShotBig(!shotBig)} style={shotBig ? { maxWidth: '100%' } : {}} /></>}
          <div className="row wrap actions">
            <button className="btn" onClick={() => setEdit(true)}>{t('link.edit')}</button>
            <button className="btn" onClick={() => patch({ retry: true })}>{t('link.retry')}</button>
            <button className="btn" onClick={() => patch({ archived: l.archived ? 0 : 1 })}>{l.archived ? t('link.unarchive') : t('link.archive')}</button>
            <button className="btn" onClick={async () => { if (confirm(t('link.deleteConfirm'))) { await fetch(`/api/links/${l.id}`, { method: 'DELETE' }); router.replace('/'); } }}>{t('link.delete')}</button>
          </div>
          <p className="dim small">{l.url}<br />{t('link.source')}: {l.source}</p>
        </>
      )}
    </div>
  );
}
