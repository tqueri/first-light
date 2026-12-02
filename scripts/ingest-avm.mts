/**
 * Read the sky geometry (AVM) of every gallery image that has none yet.
 *   pnpm ingest:avm        (the daily cron also fills a few per run)
 */
import { db } from "../src/lib/db.ts";
import { backfillWcs } from "../src/lib/ingest/avm.ts";

const prisma = db();
let total = 0;
for (;;) {
  const r = await backfillWcs(prisma, 40, console.warn);
  total += r.done;
  console.log(`checked ${r.checked}: ${r.done} with geometry, ${r.none} without, ${r.failed} failed`);
  if (r.checked < 40 || r.done + r.none === 0) break;
}
console.log(`done: ${total} images now carry their sky geometry`);
await prisma.$disconnect();
