import { getDb, now } from './lib/db.ts';
import { claimNext, processLink } from './lib/process.ts';
import { backfillEmbeddings } from './lib/embeddings.ts';
import { drainSnapshotQueue } from './lib/snapshot.ts';
import { fireDueReminders } from './lib/reminders.ts';
import { notifyDone, pollTelegram } from './lib/telegram.ts';
import { closeBrowser } from './lib/scrape.ts';

const sig = { stop: false };
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { sig.stop = true; closeBrowser().finally(() => process.exit(0)); });

async function jobs() {
  getDb();
  console.log('[worker] started');
  let lastTick = 0;
  while (!sig.stop) {
    const l = claimNext();
    if (!l) {
      if (now() - lastTick >= 30) { // embed backlog, fire reminders, drain snapshot queue while idle
        lastTick = now();
        const n = await backfillEmbeddings(4).catch(() => 0);
        if (n) console.log(`[worker] embedded ${n} item(s)`);
        const fired = fireDueReminders();
        if (fired) console.log(`[worker] fired ${fired} reminder(s)`);
        if (await drainSnapshotQueue()) console.log(`[worker] snapshot captured`);
      }
      await new Promise((r) => setTimeout(r, 2000)); continue;
    }
    console.log(`[worker] processing #${l.id} ${l.url}`);
    const d = await processLink(l);
    console.log(`[worker] #${l.id} -> ${d.ok ? 'ready' : d.link.status + ': ' + d.link.error}`);
    if (d.ok || d.link.status === 'error') await notifyDone(d.link, d.ok, d.tags);
  }
}
await Promise.all([jobs(), pollTelegram(sig)]);
