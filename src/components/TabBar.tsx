'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useT } from './I18n.tsx';
import { IcLibrary, IcPlus, IcUser } from './Icons.tsx';

/** Floating glass dock. Glass is used on this navigation layer only; content stays on solid ground. */
export function TabBar() {
  const t = useT(); const path = usePathname();
  const [compact, setCompact] = useState(false); const last = useRef(0);
  useEffect(() => {
    const on = () => { const y = window.scrollY; const d = y - last.current;
      if (y < 60) setCompact(false); else if (d > 8) setCompact(true); else if (d < -8) setCompact(false); last.current = y; };
    window.addEventListener('scroll', on, { passive: true }); return () => window.removeEventListener('scroll', on);
  }, []);
  if (path.startsWith('/link/')) return null; // detail screen has its own action bar
  const items = [
    { href: '/', label: t('nav.library'), icon: <IcLibrary />, on: path === '/' },
    { href: '/add', label: t('nav.add'), icon: <IcPlus />, on: path === '/add' },
    { href: '/account', label: t('nav.account'), icon: <IcUser />, on: path === '/account' },
  ];
  return (
    <nav className="dock" data-compact={compact} aria-label="Main">
      {items.map((i) => (
        <Link key={i.href} href={i.href} className={'dock-item' + (i.on ? ' on' : '')} aria-current={i.on ? 'page' : undefined} aria-label={i.label}>
          {i.icon}<span>{i.label}</span>
        </Link>
      ))}
    </nav>
  );
}
