import type { AppScope } from '../scope';

/**
 * Runs `work` once every opening, closing, deleting, importing and renaming of a workspace asked for
 * earlier has settled, however it did: they run one at a time, in the order asked, and one that
 * fails rejects for its own caller only.
 *
 * The work is given no signal, as all of it must finish. It never starts in its caller's turn, even
 * with nothing before it, so nothing it sends (`opening`) or throws comes before its caller has the
 * promise.
 */
export function inWorkspaceOrder<T>(
  { jobs }: Pick<AppScope, 'jobs'>,
  work: () => Promise<T>,
): Promise<T> {
  return jobs.inOrder('workspaces', async () => {
    // a job with nothing to wait for starts at once
    await Promise.resolve();
    return work();
  });
}
