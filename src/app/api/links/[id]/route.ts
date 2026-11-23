import fs from 'node:fs';
import path from 'node:path';
import { authed, isResp, json } from '@/lib/api.ts';
import { backlinksOf, deleteLink, getLink, resolveWiki, retryLink, revisionsOf, updateLink, wikiRefs } from '@/lib/links.ts';
import { receiptOf } from '@/lib/receipts.ts';
import { transcriptOf } from '@/lib/youtube.ts';
import { listSnapshots } from '@/lib/snapshot.ts';
import { cfg } from '@/lib/config.ts';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const u = await authed(req); if (isResp(u)) return u;
  const l = getLink(u.id, Number((await params).id));
  if (!l) return json({ error: 'not_found' }, 404);
  const { content: _c, ...rest } = l;
  const backlinks = backlinksOf(u.id, { id: l.id, url: l.url, title: l.title });
  const wiki = l.item_type === 'note' ? wikiRefs(l.body).map((ref) => ({ ref, ...(resolveWiki(u.id, ref) || { id: null, title: null }) })) : [];
  const revisions = l.item_type === 'note' ? revisionsOf(u.id, l.id) : [];
  const snapshots = l.item_type === 'link' ? listSnapshots(u.id, l.id) : [];
  const receipt = l.item_type === 'link' ? receiptOf(u.id, l.id) : null;
  const transcript = l.item_type === 'link' ? transcriptOf(u.id, l.id) : null;
  return json({ ...rest, backlinks, wiki, revisions, snapshots, receipt, transcript });
}
export async function PATCH(req: Request, { params }: Ctx) {
  const u = await authed(req); if (isResp(u)) return u;
  const id = Number((await params).id);
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  if (b.retry) return retryLink(u.id, id) ? json({ ok: true }) : json({ error: 'not_found' }, 404);
  const ok = updateLink(u.id, id, {
    title: typeof b.title === 'string' ? b.title : undefined, summary: typeof b.summary === 'string' ? b.summary : undefined,
    notes: typeof b.notes === 'string' ? b.notes : undefined, kind: typeof b.kind === 'string' ? b.kind : undefined,
    body: typeof b.body === 'string' ? b.body : undefined,
    favorite: b.favorite as number | undefined, archived: b.archived as number | undefined, tags: Array.isArray(b.tags) ? b.tags.map(String) : undefined,
  });
  return ok ? json({ ok: true }) : json({ error: 'not_found' }, 404);
}
export async function DELETE(req: Request, { params }: Ctx) {
  const u = await authed(req); if (isResp(u)) return u;
  const r = deleteLink(u.id, Number((await params).id));
  if (!r) return json({ error: 'not_found' }, 404);
  for (const f of [r.image, r.shot]) if (f) fs.rmSync(path.join(cfg.dataDir, 'media', f), { force: true });
  return json({ ok: true });
}
