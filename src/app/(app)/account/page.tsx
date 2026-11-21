import { AccountPanel } from '@/components/AccountPanel.tsx';
import { getDb } from '@/lib/db.ts';
import { requireUser } from '@/lib/session.ts';
export const dynamic = 'force-dynamic';
export default async function Page() {
  const { user } = await requireUser();
  const n = (getDb().prepare('SELECT COUNT(*) n FROM links WHERE user_id=?').get(user.id) as { n: number }).n;
  return <AccountPanel me={{ ...user, links: n }} bot={process.env.TELEGRAM_BOT_USERNAME || ''} />;
}
