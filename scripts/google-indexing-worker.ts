import 'dotenv/config';
import { db } from '../lib/server/db';
import {
  drainIndexingQueue,
  indexingQueueStatus,
} from '../lib/server/indexing-queue';
import { submitIndexNow } from '../lib/server/indexnow';
try {
  const delivered = await drainIndexingQueue();
  const status = await indexingQueueStatus();
  console.log(JSON.stringify({ indexing: delivered, ...status }));
  if (delivered.retried || delivered.rejected || delivered.disabled)
    console.warn(
      'Indexing notifications require attention; delivery status is recorded in the database.',
    );
  // Bing has no daily cap like Google's 200: every changed vacancy goes out.
  const indexNow = await submitIndexNow().catch((error) => {
    console.warn(
      'IndexNow submission deferred:',
      error instanceof Error ? error.message : error,
    );
    return null;
  });
  if (indexNow) console.log(JSON.stringify({ indexNow }));
} finally {
  await db().end();
}
