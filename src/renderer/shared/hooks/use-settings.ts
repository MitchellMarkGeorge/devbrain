import { useSuspenseQuery } from '@tanstack/react-query';
import type { AppSettings } from '@common/types';
import { trpc } from '@renderer/ipc';

/**
 * The settings file's settings, always there: startup seeds them, the workspace's route reads them
 * under the splash before any page's loader, and a change refetches them in the background while
 * these stay. So it never waits, and a page never draws a frame on fallback defaults. It suspends
 * only to say so in its type; one of the three reads a page may suspend on (docs/renderer/
 * routing.md, "Loading"). Write them with `useSetSetting`.
 */
export function useSettings(): AppSettings {
  return useSuspenseQuery(trpc.settings.get.queryOptions()).data;
}
