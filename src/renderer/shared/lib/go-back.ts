import type { AnyRouter } from '@tanstack/react-router';

/**
 * Goes back one history entry, and resolves once the router has loaded and drawn the page there,
 * as `navigate`'s promise does for a new one (`history.back()` itself returns nothing). Call it
 * only when there is an entry to go back to (`useHistoryPosition().canGoBack`).
 */
export function goBack(router: AnyRouter, steps = 1): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = router.subscribe('onResolved', () => {
      unsubscribe();
      resolve();
    });
    router.history.go(-steps);
  });
}

/**
 * How many entries back the last page other than the one shown is, within its workspace: where a
 * page that is going (its item moved to the trash) leaves to. A sheet shown and closed beside a
 * page, and a tab, are entries of that same page, so one step back would show it again. 0 when
 * every entry before is the page's own, another workspace's, or there is none (or no Navigation
 * API): the page then goes to its list instead.
 */
export function stepsBackOffPage(): number {
  const navigation = (
    window as {
      navigation?: { entries(): { url: string | null }[]; currentEntry: { index: number } | null };
    }
  ).navigation;
  const index = navigation?.currentEntry?.index;
  if (!navigation || index === undefined) return 0;
  const pathOf = (entry: { url: string | null } | undefined) =>
    entry?.url ? new URL(entry.url).hash.slice(1).split('?')[0] : undefined;
  const entries = navigation.entries();
  const here = pathOf(entries[index]);
  const workspace = here?.split('/')[2];
  for (let at = index - 1; at >= 0; at--) {
    const path = pathOf(entries[at]);
    if (path === undefined || path.split('/')[2] !== workspace) return 0;
    if (path !== here) return index - at;
  }
  return 0;
}
