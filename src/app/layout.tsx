import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import './globals.css';
import { I18nProvider } from '@/components/I18n.tsx';
import { currentUser } from '@/lib/auth-next.ts';
import { messages, normLocale } from '@/lib/i18n.ts';
import { SwRegister } from '@/components/SwRegister.tsx';

export const metadata: Metadata = {
  title: 'LinkVault', description: 'Your saved links, searchable.', manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'LinkVault', statusBarStyle: 'black-translucent' }, icons: { icon: '/icon.svg', apple: '/apple-icon.png' },
};
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: dark)', color: '#000000' }, { media: '(prefers-color-scheme: light)', color: '#ffffff' }], width: 'device-width', initialScale: 1, viewportFit: 'cover' };

const THEME_JS = `try{var t=localStorage.getItem('lv_theme');if(t)document.documentElement.dataset.theme=t}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const u = await currentUser();
  const locale = normLocale(u?.ui_locale || (await cookies()).get('lv_locale')?.value);
  return (
    <html lang={locale} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_JS }} /></head>
      <body>
        <I18nProvider locale={locale} messages={messages(locale) as unknown as Record<string, string>}>{children}</I18nProvider>
        <SwRegister />
      </body>
    </html>
  );
}
