import type { RouterHistory } from '@tanstack/react-router';
import type { NavigationEntries } from '@renderer/shared/hooks/use-history-position';

/**
 * The window's Navigation API (`window.navigation`, which happy-dom lacks) over a test's memory
 * history: the entries the history holds, each with the URL hash history would give it, and
 * `currententrychange` as the history moves. `pages` are the history's first entries, the last of
 * them shown.
 */
export function fakeNavigation(history: RouterHistory, pages: string[]): NavigationEntries {
  const entryOf = (page: string) => ({ url: `http://localhost/#${page}` });
  let entries = pages.map(entryOf);
  let index = entries.length - 1;
  const listeners = new Set<() => void>();
  const last = () => entries.length - 1;
  history.subscribe(({ location, action }) => {
    const entry = entryOf(location.href);
    if (action.type === 'PUSH') {
      // a new entry drops the ones after the entry shown
      entries = [...entries.slice(0, index + 1), entry];
      index += 1;
    } else if (action.type === 'REPLACE') {
      entries[index] = entry;
    } else if (action.type === 'BACK') {
      index = Math.max(index - 1, 0);
    } else if (action.type === 'FORWARD') {
      index = Math.min(index + 1, last());
    } else {
      index = Math.min(Math.max(index + action.index, 0), last());
    }
    for (const listener of listeners) listener();
  });
  return {
    entries: () => entries,
    get currentEntry() {
      return { index };
    },
    addEventListener: (_type, listener) => void listeners.add(listener),
    removeEventListener: (_type, listener) => void listeners.delete(listener),
  };
}
