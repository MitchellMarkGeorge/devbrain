import { afterEach, describe, expect, it } from 'vitest';
import { QueryObserver } from '@tanstack/react-query';
import { queryClient } from '@renderer/ipc';

// The app's query client: a read from main that failed is not asked again on its own (a page
// offers Retry), so nothing waits through React Query's retries (1 s, 2 s, 4 s). A mutation
// refetches what it changed before it settles, and a refetch of something gone would hold it up.

afterEach(() => queryClient.clear());

describe('the app’s query client', () => {
  it('does not retry a read that failed', async () => {
    let reads = 0;
    const observer = new QueryObserver(queryClient, {
      queryKey: ['notes', 'get', { id: 'nte_gone' }],
      queryFn: () => {
        reads += 1;
        throw new Error('not_found');
      },
    });
    const unsubscribe = observer.subscribe(() => {});
    try {
      // with retries, the first retry alone waits a second, the query pending until then
      await expect.poll(() => observer.getCurrentResult().status, { timeout: 500 }).toBe('error');
      expect(reads).toBe(1);
    } finally {
      unsubscribe();
    }
  });
});
