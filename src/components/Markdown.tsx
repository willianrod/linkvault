'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';

export type WikiTarget = { ref: string; id: number | null; title: string | null };

const INLINE_RE = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\]|https?:\/\/[^\s)<>"']+|\[\[[^\[\]\n]+\]\])/g;

function inline(text: string, wiki: Map<string, WikiTarget>, kb: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0; let k = 0; let m: RegExpExecArray | null;
  const push = (n: ReactNode) => out.push(n);
  while ((m = INLINE_RE.exec(text))) {
    if (m.index > last) push(text.slice(last, m.index));
    const tok = m[0]; const key = `${kb}.${k++}`;
    if (tok.startsWith('**')) push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith('`')) push(<code key={key} className="mono">{tok.slice(1, -1)}</code>);
    else if (tok.startsWith('*')) push(<em key={key}>{tok.slice(1, -1)}</em>);
    else if (tok.startsWith('[[')) {
      const ref = tok.slice(2, -2).trim();
      const hit = wiki.get(ref) || wiki.get(ref.toLowerCase());
      if (hit?.id) push(<Link key={key} href={`/link/${hit.id}`} className="wikilink">{hit.title || ref}</Link>);
      else push(<span key={key} className="wikilink unresolved">{ref}</span>);
    } else if (tok.startsWith('[')) {
      const mm = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/)!;
      push(<a key={key} href={mm[2]} target="_blank" rel="noopener noreferrer">{mm[1]}</a>);
    } else push(<a key={key} href={tok} target="_blank" rel="noopener noreferrer">{tok.replace(/^https?:\/\//, '')}</a>);
    last = m.index + tok.length;
  }
  if (last < text.length) push(text.slice(last));
  return out;
}

/** Minimal markdown for notes: headings, lists, bold/italic/code, links, [[wiki-links]]. No deps, no HTML passthrough. */
export function Markdown({ src, wiki }: { src: string; wiki: WikiTarget[] }) {
  const map = new Map<string, WikiTarget>();
  for (const w of wiki) if (w.id) { map.set(w.ref, w); map.set(w.ref.toLowerCase(), w); }
  const blocks: ReactNode[] = [];
  let para: string[] = []; let list: string[] = []; let bi = 0;
  const flushP = () => { if (para.length) { const p = para; blocks.push(<p key={bi++}>{p.flatMap((line, i) => i ? [ ' ', ...inline(line, map, `p${bi}`) ] : inline(line, map, `p${bi}`))}</p>); para = []; } };
  const flushL = () => { if (list.length) { const l = list; blocks.push(<ul key={bi++}>{l.map((x, i) => <li key={i}>{inline(x, map, `l${bi}.${i}`)}</li>)}</ul>); list = []; } };
  for (const raw of src.split('\n')) {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,3})\s+(.*)/);
    if (h) { flushP(); flushL(); const level = h[1].length; blocks.push(level === 1 ? <h3 key={bi++} className="md-h1">{inline(h[2], map, `h${bi}`)}</h3> : <h4 key={bi++} className="md-h2">{inline(h[2], map, `h${bi}`)}</h4>); continue; }
    if (/^\s*[-*]\s+/.test(line)) { flushP(); list.push(line.replace(/^\s*[-*]\s+/, '')); continue; }
    if (!line.trim()) { flushP(); flushL(); continue; }
    flushL(); para.push(line);
  }
  flushP(); flushL();
  return <div className="md">{blocks}</div>;
}

/** Plain-text excerpt of a note body for cards and lists. */
export const noteExcerpt = (body: string, n = 140) => body
  .replace(/\[\[([^\[\]]+)\]\]/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
