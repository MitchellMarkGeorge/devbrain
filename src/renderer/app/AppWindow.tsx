import { RouterProvider } from '@tanstack/react-router';
import type { AppRouter } from './router';
import { DevBrainUnavailable } from './Root';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { trpc } from '@renderer/ipc';
import { defaultKeymap, KeyboardProvider } from '@renderer/keyboard';
import { applyThemeSetting } from './theme';
import {
  HistoryPositionProvider,
  type NavigationEntries,
} from '@renderer/shared/hooks/use-history-position';

/**
 * What the window draws, inside its providers (main.tsx, and the routing tests' harness): the
 * keyboard layer around the router, or, when DevBrain couldn't open its data folder
 * (InitialLoadContext.devBrainAvailable), the screen saying so. That is known before anything
 * renders and holds until DevBrain is reopened, so the router isn't mounted at all: no route's
 * beforeLoad or loader runs. The keyboard layer is here, above the root layout, so the root can
 * clear the undo stack. `navigation` is the window's history as the browser holds it
 * (`navigationOf(window)`), which the window bar's arrows read.
 */
export function AppWindow({
  router,
  navigation,
  devBrainAvailable,
}: {
  router: AppRouter;
  navigation: NavigationEntries;
  devBrainAvailable: boolean;
}) {
  // apply the theme globally
  const settings = useQuery(trpc.settings.get.queryOptions());
  const theme = settings.data?.theme;

  useEffect(() => {
    if (theme) applyThemeSetting(theme);
  }, [theme]);

  return devBrainAvailable ? (
    <KeyboardProvider keymap={defaultKeymap}>
      <HistoryPositionProvider navigation={navigation}>
        <RouterProvider router={router} />
      </HistoryPositionProvider>
    </KeyboardProvider>
  ) : (
    <DevBrainUnavailable />
  );
}
