'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useT } from './I18n.tsx';
import { Row, Skeletons, Tile } from './LinkCard.tsx';
import { FilterSheet } from './FilterSheet.tsx';
import { IcGrid, IcList, IcSearch, IcSliders, IcX } from './Icons.tsx';
import type { LinkView } from '@/lib/links.ts';

type Res = { items: LinkView[]; total: number; mode: string };
type Facets = { tags: { tag: string; n: number }[]; domains: { domain: string; n: number }[] };

export function Library() {
  const t = useT();
  const [q, setQ] = useState(''); const [kind, setKind] = useState(''); const [fav, setFav] = useState(false); const [arch, setArch] = useState(false);
  const [type, setType] = useState<'link' | 'note' | ''>('');
  const [sort, setSort] = useState('relevance'); const [res, setRes] = useState<Res | null>(null); const [facets, setFacets] = useState<Facets>({ tags: [], domains: [] });
  const [sug, setSug] = useState<{ tags: { tag: string }[]; domains: { domain: string }[] } | null>(null);
  const [sheet, setSheet] = useState(false); const [view, setView] = useState<'grid' | 'list'>('grid'); const [ready, setReady] = useState(false);
  const seq = useRef(0); const first = useRef(true);

  useEffect(() => {
    const p = new URLSearchParams(location.search);
    setQ(p.get('q') || ''); setKind(p.get('kind') || ''); setFav(p.get('fav') === '1'); setArch(p.get('archived') === '1');
    setType(p.get('type') === 'note' ? 'note' : p.get('type') === 'link' ? 'link' : '');
    setView(localStorage.getItem('lv_view') === 'list' ? 'list' : 'grid'); first.current = false; setReady(true);
  }, []);
  const pickView = (v: 'grid' | 'list') => { setView(v); localStorage.setItem('lv_view', v); };

  const load = useCallback(async () => {
    const my = ++seq.current;
    const p = new URLSearchParams();
    if (q) p.set('q', q); if (kind) p.set('kind', kind); if (fav) p.set('fav', '1'); if (arch) p.set('archived', '1'); if (type) p.set('type', type);
    p.set('sort', q.trim() ? sort : sort === 'relevance' ? 'recent' : sort); p.set('limit', '80');
    const r = await fetch('/api/links?' + p).then((x) => x.json()).catch(() => null);
    if (my !== seq.current || !r) return;
    setRes(r);
    const url = new URLSearchParams(); if (q) url.set('q', q); if (kind) url.set('kind', kind); if (fav) url.set('fav', '1'); if (arch) url.set('archived', '1'); if (type) url.set('type', type);
    history.replaceState(null, '', url.size ? '?' + url : location.pathname);
  }, [q, kind, fav, arch, type, sort]);

  useEffect(() => { if (first.current) return; const h = setTimeout(load, q ? 160 : 0); return () => clearTimeout(h); }, [load, q]);
  useEffect(() => { fetch('/api/tags').then((r) => r.json()).then(setFacets).catch(() => {}); }, [res?.total]);
  const busy = res?.items.some((i) => i.status === 'pending' || i.status === 'processing');
  useEffect(() => { if (!busy) return; const h = setInterval(load, 3500); return () => clearInterval(h); }, [busy, load]);

  useEffect(() => {
    const last = q.split(/\s+/).pop() || '';
    if (last.length < 2 || /:/.test(last)) { setSug(null); return; }
    const h = setTimeout(() => fetch('/api/tags?q=' + encodeURIComponent(last)).then((r) => r.json()).then((s) => setSug(s.tags.length || s.domains.length ? s : null)), 120);
    return () => clearTimeout(h);
  }, [q]);
  const addToken = (tok: string) => { setQ((cur) => { const parts = cur.trim().split(/\s+/).filter(Boolean); parts.pop(); return [...parts, tok].join(' ') + ' '; }); setSug(null); };
  const reset = () => { setQ(''); setKind(''); setFav(false); setArch(false); setType(''); setSort('relevance'); };
  const nFilters = (kind ? 1 : 0) + (fav ? 1 : 0) + (arch ? 1 : 0) + (type ? 1 : 0) + (q.match(/\b(tag|after|before|domain|source|status):/gi)?.length || 0);
  const active = !!(q || kind || fav || arch || type);
  const total = res?.total ?? 0;
  const tagChips = q ? [] : facets.tags.slice(0, 14);
  const toggleTag = (x: string) => setQ((c) => (c.trim() + ' tag:' + x).trim());

  return (
    <div className="lib">
      <header className="lib-head">
        <div className="titlebar">
          <h1 className="display">{t('nav.library')}</h1>
          {res && <span className="mono dim count">{total === 1 ? t('filter.one') : t('library.count', { n: total })}{res.mode === 'fuzzy' ? ' · ~' : ''}</span>}
        </div>
        <div className="searchrow">
          <div className="search">
            <IcSearch />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search.placeholder')} enterKeyHint="search" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label={t('search.placeholder')} />
            {q && <button className="icon" onClick={() => setQ('')} aria-label={t('filter.clear')}><IcX /></button>}
          </div>
          <button className={'roundbtn' + (nFilters ? ' on' : '')} onClick={() => setSheet(true)} aria-label={t('filter.title')}><IcSliders />{nFilters > 0 && <b>{nFilters}</b>}</button>
          <button className="roundbtn hide-sm" onClick={() => pickView(view === 'grid' ? 'list' : 'grid')} aria-label={view === 'grid' ? t('view.list') : t('view.grid')}>{view === 'grid' ? <IcList /> : <IcGrid />}</button>
        </div>
        {sug && (
          <div className="suggest" role="listbox">
            {sug.tags.map((x) => <button key={x.tag} onClick={() => addToken('tag:' + x.tag)}><span className="mono">tag</span>{x.tag}</button>)}
            {sug.domains.map((x) => <button key={x.domain} onClick={() => addToken('domain:' + x.domain)}><span className="mono">site</span>{x.domain}</button>)}
          </div>
        )}
        {tagChips.length > 0 && <div className="rail">{tagChips.map((x) => <button key={x.tag} className="chip sm" onClick={() => toggleTag(x.tag)}>{x.tag}</button>)}</div>}
        {active && <div className="activebar mono"><span>{nFilters || 1} {t('filter.title').toLowerCase()}</span><button className="linkbtn" onClick={reset}>{t('filter.clear')}</button></div>}
      </header>

      {!res || !ready ? <Skeletons /> : res.items.length === 0 ? (
        <div className="empty">
          {active ? <><h2 className="serif">{t('search.empty')}</h2><p>{t('search.emptyHint')}</p><button className="btn" onClick={reset}>{t('filter.clear')}</button></>
            : <><h2 className="serif">{t('empty.title')}</h2><p>{t('empty.body')}</p><Link href="/add" className="btn solid">{t('nav.add')}</Link></>}
        </div>
      ) : view === 'list' ? (
        <div className="list">{res.items.map((l, i) => <Row key={l.id} l={l} i={i} />)}</div>
      ) : (
        <div className="grid">{res.items.map((l, i) => <Tile key={l.id} l={l} i={i} wide={i % 5 === 0} />)}</div>
      )}
      {sheet && <FilterSheet q={q} setQ={setQ} kind={kind} setKind={setKind} fav={fav} setFav={setFav} arch={arch} setArch={setArch} sort={sort} setSort={setSort} type={type} setType={setType} tags={facets.tags} total={total} onClose={() => setSheet(false)} onReset={reset} />}
    </div>
  );
}
