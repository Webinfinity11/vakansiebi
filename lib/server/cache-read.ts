import { after } from 'next/server';

/**
 * Register the actual database work inside a cache loader. On a stale hit the
 * outer cache promise resolves immediately, and the page may also stop waiting
 * for recommendations after four seconds. Neither should suspend a transaction
 * between BEGIN and COMMIT (or ROLLBACK and client release).
 */
export function keepCacheReadAlive<T>(
  read: Promise<T>,
  register: (completion: Promise<void>) => void = after,
): Promise<T> {
  try {
    // Only the lifetime observer settles unconditionally. The cache must still
    // receive the original failure so it cannot store a failed/empty result.
    register(
      read.then(
        () => {},
        () => {},
      ),
    );
  } catch (error) {
    // Workers and standalone tests have no Next request. Their caller awaits
    // the read directly. Never start a second query if registration fails.
    if (
      !(
        error instanceof Error &&
        error.message.includes('outside a request scope')
      )
    )
      console.warn('Could not register background cache read', error);
  }
  return read;
}
