import { redirect } from 'next/navigation';
import { currentUser } from './auth-next.ts';
import { messages } from './i18n.ts';

export async function requireUser() {
  const u = await currentUser();
  if (!u) redirect('/login');
  return { user: u, messages: messages(u.ui_locale) };
}
