'use client';
import Link from 'next/link';
import { useT } from './I18n.tsx';
import { noteExcerpt } from './Markdown.tsx';
import type { LinkView } from '@/lib/links.ts';

export function snippetHtml(s?: string) {
  if (!s) return null;
  let on = false;
  return s.split(/(\[\[|\]\])/).map((p, i) => (p === '[[' ? ((on = true), null) : p === ']]' ? ((on = false), null) : on ? <mark key={i}>{p}</mark> : <span key={i}>{p}</span>));
}

type T = Pick<LinkView, 'id' | 'image_path' | 'shot_path' | 'domain' | 'title'>;
export function Thumb({ l, eager }: { l: T; eager?: boolean }) {
  const src = l.image_path ? `/api/media/${l.image_path}` : l.shot_path ? `/api/media/${l.shot_path}` : null;
  if (src) return <img src={src} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" className={l.image_path ? '' : 'shot'} />;
  return <div className="ph"><span>{(l.title || l.domain).trim().slice(0, 1).toUpperCase()}</span></div>;
}

const busyOf = (l: LinkView) => l.status === 'pending' || l.status === 'processing';

function Meta({ l }: { l: LinkView }) {
  const t = useT();
  const isNote = l.item_type === 'note';
  return <div className="mono meta">{isNote ? <span className="notelabel">{t('type.note')}</span> : <span>{l.domain}</span>}{!isNote && l.kind !== 'other' && <><i>/</i><span>{t('kind.' + l.kind)}</span></>}</div>;
}

export function Tile({ l, i, wide }: { l: LinkView; i: number; wide?: boolean }) {
  const t = useT(); const busy = busyOf(l);
  return (
    <article className={'tile' + (wide ? ' wide' : '')} style={{ '--i': Math.min(i, 12) } as React.CSSProperties}>
      <Link href={`/link/${l.id}`} className="tile-link">
        <div className="tile-img">
          <Thumb l={l} />
          {l.favorite ? <span className="badge" aria-label="favorite">★</span> : null}
          {(busy || l.status === 'error') && <span className={'badge status mono' + (busy ? ' pulse' : '')}>{t('status.' + l.status)}</span>}
        </div>
        <Meta l={l} />
        <h3 className="tile-title">{l.title || l.domain}</h3>
        {wide && !busy && (l.item_type === 'note' ? l.body && <p className="tile-sum">{noteExcerpt(l.body)}</p> : l.summary && <p className="tile-sum">{l.summary}</p>)}
        {wide && l.tags.length > 0 && !busy && <p className="mono hashes">{l.tags.slice(0, 3).map((x) => '#' + x).join('  ')}</p>}
      </Link>
    </article>
  );
}

export function Row({ l, i }: { l: LinkView; i: number }) {
  const t = useT(); const busy = busyOf(l);
  return (
    <article className="row-item" style={{ '--i': Math.min(i, 12) } as React.CSSProperties}>
      <Link href={`/link/${l.id}`} className="row-link">
        <div className="row-thumb"><Thumb l={l} />{l.favorite ? <span className="badge" aria-label="favorite">★</span> : null}</div>
        <div className="row-body">
          <Meta l={l} />
          <h3>{l.title || l.domain}</h3>
          {busy ? <p className="dim pulse mono small">{t('status.' + l.status)}</p>
            : l.status === 'error' ? <p className="dim mono small">{t('status.error')}</p>
            : l.item_type === 'note' ? <p className="row-sum">{l.snippet ? snippetHtml(l.snippet) : noteExcerpt(l.body || '')}</p>
            : <p className="row-sum">{l.snippet ? snippetHtml(l.snippet) : l.summary}</p>}
          {l.tags.length > 0 && !busy && <p className="mono hashes">{l.tags.slice(0, 4).map((x) => '#' + x).join('  ')}</p>}
        </div>
      </Link>
    </article>
  );
}

export function Skeletons({ n = 6 }: { n?: number }) {
  return <div className="grid">{Array.from({ length: n }, (_, i) => <div key={i} className={'tile sk' + (i % 5 === 0 ? ' wide' : '')}><div className="tile-img" /><div className="sk-line" /><div className="sk-line s" /></div>)}</div>;
}
