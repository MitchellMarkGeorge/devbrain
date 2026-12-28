import { RouterProvider } from '@tanstack/react-router';
import type { AppRouter } from './router';
import { DevBrainUnavailable } from './Root';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { trpc } from '@renderer/ipc';
import { toast } from '@renderer/components';
import { defaultKeymap, KeyboardProvider, type Undoable } from '@renderer/keyboard';
import { applyThemeSetting } from './theme';

// ⌘Z changes something that may be off screen (a task back on another view, a note back in its
// project), and nothing else says it did: a short toast names what was taken back
const sayUndone = (entry: Undoable) => toast({ title: 'Undone', description: entry.label });
const sayUndoFailed = (error: unknown) => {
  console.error('Undo failed:', error);
  toast({ tone: 'error', title: "Couldn't undo the last change" });
};

/**
 * What the window draws, inside its providers (main.tsx, and the routing tests' harness): the
 * keyboard layer around the router, or, when DevBrain couldn't open its data folder
 * (InitialLoadContext.devBrainAvailable), the screen saying so. That is known before anything
 * renders and holds until DevBrain is reopened, so the router isn't mounted at all: no route's
 * beforeLoad or loader runs. The keyboard layer is here, above the root layout, so the root can
 * clear the undo stack.
 */
export function AppWindow({
  router,
  devBrainAvailable,
}: {
  router: AppRouter;
  devBrainAvailable: boolean;
}) {
  // apply the theme globally
  const settings = useQuery(trpc.settings.get.queryOptions());
  const theme = settings.data?.theme;

  useEffect(() => {
    if (theme) applyThemeSetting(theme);
  }, [theme]);

  return devBrainAvailable ? (
    <KeyboardProvider keymap={defaultKeymap} onUndone={sayUndone} onUndoError={sayUndoFailed}>
      <RouterProvider router={router} />
    </KeyboardProvider>
  ) : (
    <DevBrainUnavailable />
  );
}
