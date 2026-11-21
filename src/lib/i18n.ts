import ptBR from '../messages/pt-BR.json' with { type: 'json' };
import en from '../messages/en.json' with { type: 'json' };
import { cfg, LOCALES, type Locale } from './config.ts';

export type Messages = typeof ptBR;
const all: Record<Locale, Messages> = { 'pt-BR': ptBR, en: en as Messages };

export function normLocale(l?: string | null): Locale {
  if (l && (LOCALES as readonly string[]).includes(l)) return l as Locale;
  if (l?.toLowerCase().startsWith('pt')) return 'pt-BR';
  if (l?.toLowerCase().startsWith('en')) return 'en';
  return cfg.defaultLocale as Locale;
}
export const messages = (l?: string | null): Messages => all[normLocale(l)];

export function translator(l?: string | null) {
  const m = messages(l) as unknown as Record<string, string>;
  return (key: string, vars?: Record<string, string | number>) => {
    let s = m[key] ?? (all.en as unknown as Record<string, string>)[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
}
