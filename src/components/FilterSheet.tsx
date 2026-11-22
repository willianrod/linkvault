'use client';
import { useEffect, useRef } from 'react';
import { useT } from './I18n.tsx';
import { Seg } from './Seg.tsx';

const KINDS = ['tool', 'site', 'store', 'product', 'article', 'video', 'repo', 'docs', 'receipt'];
type Props = {
  q: string; setQ: (f: (c: string) => string) => void; kind: string; setKind: (k: string) => void; fav: boolean; setFav: (b: boolean) => void;
  arch: boolean; setArch: (b: boolean) => void; sort: string; setSort: (s: string) => void; type: 'link' | 'note' | ''; setType: (t: 'link' | 'note' | '') => void;
  tags: { tag: string; n: number }[]; total: number; onClose: () => void; onReset: () => void;
};

export function FilterSheet(p: Props) {
  const t = useT(); const ref = useRef<HTMLDivElement>(null); const hasQ = p.q.trim().length > 0;
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && p.onClose();
    window.addEventListener('keydown', k); const prev = document.body.style.overflow; document.body.style.overflow = 'hidden'; ref.current?.focus();
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = prev; };
  }, []);
  const date = p.q.match(/(?:^|\s)after:(\S+)/i)?.[1] || '';
  const setDate = (v: string) => p.setQ((c) => (c.replace(/(?:^|\s)after:\S+/gi, '').trim() + (v ? ' after:' + v : '')).trim());
  const tagOn = (x: string) => new RegExp(`(^|\\s)tag:${x}(\\s|$)`, 'i').test(p.q);
  const toggleTag = (x: string) => p.setQ((c) => (tagOn(x) ? c.replace(new RegExp(`\\s*tag:${x}(?=\\s|$)`, 'i'), '').trim() : (c.trim() + ' tag:' + x).trim()));
  const sorts = [...(hasQ ? [{ v: 'relevance', label: t('sort.relevance') }] : []), { v: 'recent', label: t('sort.recent') }, { v: 'oldest', label: t('sort.oldest') }, { v: 'opened', label: t('sort.opened') }, { v: 'title', label: t('sort.title') }];
  return (
    <div className="scrim" onClick={p.onClose}>
      <div className="sheet" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('filter.title')} onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <header className="sheet-head"><h2 className="serif">{t('filter.title')}</h2><button className="linkbtn" onClick={p.onReset}>{t('filter.clear')}</button></header>
        <section><h4 className="mono">{t('search.sort')}</h4><Seg label={t('search.sort')} value={sorts.some((s) => s.v === p.sort) ? p.sort : 'recent'} options={sorts} onChange={p.setSort} /></section>
        <section><h4 className="mono">{t('filter.type')}</h4>
          <Seg label={t('filter.type')} value={p.type} options={[{ v: '', label: t('type.all') }, { v: 'link', label: t('type.links') }, { v: 'note', label: t('type.notes') }]} onChange={p.setType} /></section>
        <section><h4 className="mono">{t('filter.kind')}</h4>
          <div className="wrapchips">{KINDS.map((k) => <button key={k} className={'chip' + (p.kind === k ? ' on' : '')} onClick={() => p.setKind(p.kind === k ? '' : k)}>{t('kind.' + k)}</button>)}</div></section>
        <section><h4 className="mono">{t('filter.date')}</h4>
          <Seg label={t('filter.date')} value={date} options={[{ v: '', label: t('date.any') }, { v: '7d', label: t('date.7d') }, { v: '30d', label: t('date.30d') }, { v: '1y', label: t('date.1y') }]} onChange={setDate} /></section>
        {p.tags.length > 0 && <section><h4 className="mono">{t('filter.tags')}</h4>
          <div className="wrapchips">{p.tags.slice(0, 40).map((x) => <button key={x.tag} className={'chip sm' + (tagOn(x.tag) ? ' on' : '')} onClick={() => toggleTag(x.tag)}>{x.tag}<small>{x.n}</small></button>)}</div></section>}
        <section className="switches">
          <label className="switch"><span>{t('filter.onlyFav')}</span><input type="checkbox" checked={p.fav} onChange={(e) => p.setFav(e.target.checked)} /><i /></label>
          <label className="switch"><span>{t('filter.showArchived')}</span><input type="checkbox" checked={p.arch} onChange={(e) => p.setArch(e.target.checked)} /><i /></label>
        </section>
        <button className="btn solid wide" onClick={p.onClose}>{p.total === 1 ? t('filter.one') : t('filter.show', { n: p.total })}</button>
      </div>
    </div>
  );
}
