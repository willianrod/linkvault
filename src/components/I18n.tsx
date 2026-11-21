'use client';
import { createContext, useContext } from 'react';

type Dict = Record<string, string>;
const Ctx = createContext<{ locale: string; m: Dict }>({ locale: 'pt-BR', m: {} });

export function I18nProvider({ locale, messages, children }: { locale: string; messages: Dict; children: React.ReactNode }) {
  return <Ctx.Provider value={{ locale, m: messages }}>{children}</Ctx.Provider>;
}
export function useT() {
  const { m, locale } = useContext(Ctx);
  const t = (key: string, vars?: Record<string, string | number>) => {
    let s = m[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
  return Object.assign(t, { locale });
}
