import { AddForm } from '@/components/AddForm.tsx';
import { extractUrls } from '@/lib/links-client.ts';
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await searchParams; // PWA share target: ?url= / ?text=
  const shared = extractUrls([s.url, s.text].filter(Boolean).join(' '))[0] || '';
  return <AddForm prefill={shared} />;
}
