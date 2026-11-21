import { notFound } from 'next/navigation';
import { LinkDetail } from '@/components/LinkDetail.tsx';
import { getLink } from '@/lib/links.ts';
import { requireUser } from '@/lib/session.ts';
export const dynamic = 'force-dynamic';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireUser();
  const l = getLink(user.id, Number((await params).id)); if (!l) notFound();
  const { content: _c, ...view } = l;
  return <LinkDetail initial={view} />;
}
