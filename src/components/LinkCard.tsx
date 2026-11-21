'use client';
import Link from 'next/link';
import { useT } from './I18n.tsx';
import type { LinkView } from '@/lib/links.ts';

export function snippetHtml(s?: string) {
  if (!s) return null;
  const parts = s.split(/(\[\[|\]\])/); let on = false;
  return parts.map((p, i) => (p === '[[' ? ((on = true), null) : p === ']]' ? ((on = false), null) : on ? <mark key={i}>{p}</mark> : <span key={i}>{p}</span>));
}

export function Thumb({ l }: { l: Pick<LinkView, 'id' | 'image_path' | 'shot_path' | 'domain'> }) {
  const src = l.image_path ? `/api/media/${l.image_path}` : l.shot_path ? `/api/media/${l.shot_path}` : null;
  return src ? <img src={src} alt="" loading="lazy" className={l.image_path ? '' : 'shot'} /> : <div className="ph">{l.domain.slice(0, 1).toUpperCase()}</div>;
}

export function LinkCard({ l, onTag }: { l: LinkView; onTag?: (t: string) => void }) {
  const t = useT();
  const busy = l.status === 'pending' || l.status === 'processing';
  return (
    <article className="card">
      <Link href={`/link/${l.id}`} className="card-main">
        <div className="thumb"><Thumb l={l} />{l.favorite ? <span className="fav">★</span> : null}</div>
        <div className="card-body">
          <div className="meta"><span>{l.domain}</span>{l.kind !== 'other' && <><i>·</i><span>{t('kind.' + l.kind)}</span></>}</div>
          <h3>{l.title || l.domain}</h3>
          {busy ? <p className="dim pulse">{t('status.' + l.status)}</p>
            : l.status === 'error' ? <p className="dim">{t('status.error')}</p>
            : <p className="sum">{l.snippet ? snippetHtml(l.snippet) : l.summary}</p>}
        </div>
      </Link>
      {l.tags.length > 0 && !busy && (
        <div className="tags">{l.tags.slice(0, 4).map((x) => <button key={x} className="tag" onClick={() => onTag?.(x)}>{x}</button>)}</div>
      )}
    </article>
  );
}
