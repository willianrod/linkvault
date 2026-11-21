'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useT } from './I18n.tsx';
import { LinkCard } from './LinkCard.tsx';
import { IcSearch, IcX } from './Icons.tsx';
import type { LinkView } from '@/lib/links.ts';

const KINDS = ['tool', 'site', 'store', 'product', 'article', 'video', 'repo', 'docs'];
type Res = { items: LinkView[]; total: number; mode: string };
type Facets = { tags: { tag: string; n: number }[]; domains: { domain: string; n: number }[] };

export function Library() {
  const t = useT();
  const [q, setQ] = useState(''); const [kind, setKind] = useState(''); const [fav, setFav] = useState(false); const [arch, setArch] = useState(false);
  const [sort, setSort] = useState('relevance'); const [res, setRes] = useState<Res | null>(null); const [facets, setFacets] = useState<Facets>({ tags: [], domains: [] });
  const [sug, setSug] = useState<{ tags: { tag: string }[]; domains: { domain: string }[] } | null>(null);
  const [help, setHelp] = useState(false); const [loading, setLoading] = useState(false);
  const seq = useRef(0); const first = useRef(true);

  useEffect(() => { // restore state from URL
    const p = new URLSearchParams(location.search);
    setQ(p.get('q') || ''); setKind(p.get('kind') || ''); setFav(p.get('fav') === '1'); setArch(p.get('archived') === '1');
    first.current = false;
  }, []);

  const load = useCallback(async () => {
    const my = ++seq.current; setLoading(true);
    const p = new URLSearchParams();
    if (q) p.set('q', q); if (kind) p.set('kind', kind); if (fav) p.set('fav', '1'); if (arch) p.set('archived', '1');
    const hasQ = q.trim().length > 0;
    p.set('sort', hasQ ? sort : sort === 'relevance' ? 'recent' : sort); p.set('limit', '60');
    const r = await fetch('/api/links?' + p).then((x) => x.json()).catch(() => null);
    if (my !== seq.current || !r) return;
    setRes(r); setLoading(false);
    const url = new URLSearchParams(); if (q) url.set('q', q); if (kind) url.set('kind', kind); if (fav) url.set('fav', '1'); if (arch) url.set('archived', '1');
    history.replaceState(null, '', url.size ? '?' + url : location.pathname);
  }, [q, kind, fav, arch, sort]);

  useEffect(() => { if (first.current) return; const h = setTimeout(load, q ? 180 : 0); return () => clearTimeout(h); }, [load, q]);
  useEffect(() => { fetch('/api/tags').then((r) => r.json()).then(setFacets).catch(() => {}); }, [res?.total]);
  // poll while something is being analyzed
  const busy = res?.items.some((i) => i.status === 'pending' || i.status === 'processing');
  useEffect(() => { if (!busy) return; const h = setInterval(load, 3500); return () => clearInterval(h); }, [busy, load]);

  // autocomplete for the last token
  useEffect(() => {
    const last = q.split(/\s+/).pop() || '';
    if (last.length < 2 || /:/.test(last)) { setSug(null); return; }
    const h = setTimeout(() => fetch('/api/tags?q=' + encodeURIComponent(last)).then((r) => r.json()).then((s) => setSug(s.tags.length || s.domains.length ? s : null)), 120);
    return () => clearTimeout(h);
  }, [q]);

  const addToken = (tok: string) => { setQ((cur) => { const parts = cur.trim().split(/\s+/).filter(Boolean); if (parts.length && !/:/.test(parts[parts.length - 1]) && sug) parts.pop(); return [...parts, tok].join(' ') + ' '; }); setSug(null); };
  const tagInQ = (tag: string) => new RegExp(`(^|\\s)tag:${tag}(\\s|$)`, 'i').test(q);
  const toggleTag = (tag: string) => setQ((cur) => tagInQ(tag) ? cur.replace(new RegExp(`\\s*tag:${tag}`, 'i'), '').trim() : (cur.trim() + ' tag:' + tag).trim());
  const clear = () => { setQ(''); setKind(''); setFav(false); setArch(false); };
  const active = q || kind || fav || arch;

  return (
    <div className="lib">
      <header className="searchbar">
        <div className="input">
          <IcSearch />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search.placeholder')} enterKeyHint="search" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label={t('search.placeholder')} />
          {q && <button className="icon" onClick={() => setQ('')} aria-label={t('filter.clear')}><IcX /></button>}
        </div>
        {sug && (
          <div className="sug">
            {sug.tags.map((x) => <button key={x.tag} onClick={() => addToken('tag:' + x.tag)}><b>tag</b> {x.tag}</button>)}
            {sug.domains.map((x) => <button key={x.domain} onClick={() => addToken('domain:' + x.domain)}><b>site</b> {x.domain}</button>)}
          </div>
        )}
        <div className="chips" role="toolbar">
          <button className={'chip' + (!kind && !fav && !arch ? ' on' : '')} onClick={() => { setKind(''); setFav(false); setArch(false); }}>{t('filter.all')}</button>
          <button className={'chip' + (fav ? ' on' : '')} onClick={() => setFav(!fav)}>★ {t('filter.fav')}</button>
          {KINDS.map((k) => <button key={k} className={'chip' + (kind === k ? ' on' : '')} onClick={() => setKind(kind === k ? '' : k)}>{t('kind.' + k)}</button>)}
          <button className={'chip' + (arch ? ' on' : '')} onClick={() => setArch(!arch)}>{t('filter.archived')}</button>
        </div>
        {facets.tags.length > 0 && (
          <div className="chips tagrow">
            {facets.tags.slice(0, 30).map((x) => <button key={x.tag} className={'tag' + (tagInQ(x.tag) ? ' on' : '')} onClick={() => toggleTag(x.tag)}>{x.tag}<small>{x.n}</small></button>)}
          </div>
        )}
      </header>

      <div className="bar">
        <span className="dim">{res ? (res.total === 1 ? t('search.result1') : t('search.results', { n: res.total })) : ''}{res?.mode === 'fuzzy' ? ' · ~' : ''}</span>
        <span className="grow" />
        {q && <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label={t('search.sort')}>
          {['relevance', 'recent', 'oldest', 'title'].map((s) => <option key={s} value={s}>{t('sort.' + s)}</option>)}</select>}
        <button className="linkbtn" onClick={() => setHelp(!help)}>?</button>
        {active && <button className="linkbtn" onClick={clear}>{t('filter.clear')}</button>}
      </div>
      {help && <p className="help">{t('search.helpBody')}</p>}

      {res && res.items.length === 0 && !loading && (
        <div className="empty">
          {active ? <><h2>{t('search.empty')}</h2><p>{t('search.emptyHint')}</p></> : <><h2>{t('empty.title')}</h2><p>{t('empty.body')}</p><Link href="/add" className="btn">{t('nav.add')}</Link></>}
        </div>
      )}
      <div className="grid">{res?.items.map((l) => <LinkCard key={l.id} l={l} onTag={toggleTag} />)}</div>
    </div>
  );
}
