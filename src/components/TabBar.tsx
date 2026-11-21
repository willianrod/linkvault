'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useT } from './I18n.tsx';
import { IcLibrary, IcPlus, IcUser } from './Icons.tsx';

export function TabBar() {
  const t = useT(); const path = usePathname();
  const items = [{ href: '/', label: t('nav.library'), icon: <IcLibrary />, on: path === '/' || path.startsWith('/link') },
    { href: '/add', label: t('nav.add'), icon: <IcPlus />, on: path === '/add' },
    { href: '/account', label: t('nav.account'), icon: <IcUser />, on: path === '/account' }];
  return (
    <nav className="tabbar" aria-label="Main">
      <div className="brand">LinkVault</div>
      {items.map((i) => (
        <Link key={i.href} href={i.href} className={'tab' + (i.on ? ' on' : '')} aria-current={i.on ? 'page' : undefined}>{i.icon}<span>{i.label}</span></Link>
      ))}
    </nav>
  );
}
