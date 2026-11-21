import { TabBar } from '@/components/TabBar.tsx';
import { requireUser } from '@/lib/session.ts';
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  return <div className="shell"><TabBar /><main className="main">{children}</main></div>;
}
