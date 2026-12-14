import type { AnyRouter } from '@tanstack/react-router';

/**
 * Goes back one history entry, and resolves once the router has loaded and drawn the page there,
 * as `navigate`'s promise does for a new one (`history.back()` itself returns nothing). Call it
 * only when there is an entry to go back to (`useHistoryPosition().canGoBack`).
 */
export function goBack(router: AnyRouter): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = router.subscribe('onResolved', () => {
      unsubscribe();
      resolve();
    });
    router.history.back();
  });
}
