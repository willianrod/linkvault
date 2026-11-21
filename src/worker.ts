import { getDb } from './lib/db.ts';
import { claimNext, processLink } from './lib/process.ts';
import { notifyDone, pollTelegram } from './lib/telegram.ts';
import { closeBrowser } from './lib/scrape.ts';

const sig = { stop: false };
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { sig.stop = true; closeBrowser().finally(() => process.exit(0)); });

async function jobs() {
  getDb();
  console.log('[worker] started');
  while (!sig.stop) {
    const l = claimNext();
    if (!l) { await new Promise((r) => setTimeout(r, 2000)); continue; }
    console.log(`[worker] processing #${l.id} ${l.url}`);
    const d = await processLink(l);
    console.log(`[worker] #${l.id} -> ${d.ok ? 'ready' : d.link.status + ': ' + d.link.error}`);
    if (d.ok || d.link.status === 'error') await notifyDone(d.link, d.ok, d.tags);
  }
}
await Promise.all([jobs(), pollTelegram(sig)]);
