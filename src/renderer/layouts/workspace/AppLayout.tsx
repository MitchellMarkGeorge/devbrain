import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Outlet, useParams, useRouter, useRouterState } from '@tanstack/react-router';
import { WorkspaceShell, type WorkspaceShellControls } from '@renderer/components';
import { useOpenSearch } from '@renderer/features/search/hooks/use-open-search';
import { useCommandShortcut } from '@renderer/keyboard';
import { AppSidebar } from './AppSidebar';
import { CreateMenu } from './CreateMenu';
import { SettingsSidebar } from './SettingsSidebar';
import { useTransferCommands } from '@renderer/features/settings/hooks/use-transfers';
import { useUpdateNotice } from '@renderer/features/settings/hooks/use-updates';
import { useAppCommands } from './hooks/use-app-commands';
import { useMenuCommands } from './hooks/use-menu-commands';
import { useReminderClicks } from './hooks/use-reminder-clicks';
import { useHistoryPosition } from '@renderer/shared/hooks/use-history-position';
import { useOpenWorkspace } from '@renderer/shared/hooks/use-open-workspace';
import { useModalShown } from '@renderer/app/modals';
import { usePageSearches } from '@renderer/app/page-searches';
import { PillCardsProvider } from '@renderer/shared/components/PillCards';

/**
 * Every page in a workspace: the shell with the sidebar (the workspace menu at its top); in its
 * title bar back and forward on the router's history, search (the field opens it, as ⌘K does) and
 * New; the app-wide commands (from the keys and the app menu), import and export
 * (for the app menu), and the page. Each page declares its own title and actions (its `Page`'s), so
 * the layout holds nothing of the page's; it gives the pills in the page's rows their hover cards
 * (`PillCardsProvider`). While the settings are open the sidebar is
 * theirs (`SettingsSidebar`), whose Back to app returns to the last page outside them; otherwise
 * `AppSidebar`, whose links (and the keys that go to a page) show each section with its search as it was
 * last shown.
 */
export function AppLayout() {
  const router = useRouter();
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  // the page shown, once loaded (not one still loading, nor a /settings about to redirect)
  const shown = useRouterState({ select: (state) => state.resolvedLocation ?? state.location });
  const settingsPath = `/app/${workspaceId}/settings`;
  const inSettings = shown.pathname.startsWith(settingsPath);
  // the sidebar follows where the window is going, so the settings' sidebar is there while a
  // section's page is still loading (its own loading state beside it), and the app's is back as
  // soon as Back to app is chosen
  const goingTo = useRouterState({ select: (state) => state.location.pathname });
  const settingsSidebar = goingTo.startsWith(settingsPath);
  // the last page outside the settings, for Back to app (Home when they were opened first)
  const lastPage = useRef<string | null>(null);
  useEffect(() => {
    if (!inSettings) lastPage.current = shown.href;
  }, [inSettings, shown.href]);
  const backToApp = () => {
    if (lastPage.current) router.navigate({ href: lastPage.current });
    else router.navigate({ to: '/app/$workspaceId/home', params: { workspaceId } });
  };
  const position = useHistoryPosition();
  const openSearch = useOpenSearch();
  // the app-wide keys; ⌘\ toggles the shell's sidebar
  const shell = useRef<WorkspaceShellControls>(null);
  // leads the window's title
  const workspace = useOpenWorkspace();
  // a section's sidebar link and its key go back to it as it was left (its view and filters)
  const searchOf = usePageSearches();
  const goBack = () => {
    if (position.canGoBack) router.history.back();
  };
  const goForward = () => {
    if (position.canGoForward) router.history.forward();
  };
  useAppCommands({
    toggleSidebar: () => shell.current?.toggleSidebar(),
    goBack,
    goForward,
    searchOf,
  });
  // import and export, as commands, for the app menu; then the menu's commands, from main
  useTransferCommands();
  useMenuCommands();
  // an update that is ready to install, or out, said once (Settings › General has the rest)
  useUpdateNotice();
  // a clicked reminder's notification opens what it is about
  useReminderClicks();
  // a dialog (search, a create dialog, a confirmation) closes the sidebar's drawer, peeking or
  // pinned: the dialog is what the user turned to, and it shouldn't open over a sheet left open.
  // Before paint, so the two never show together
  const modalShown = useModalShown();
  // the keys the shell shows for its toggle, back and forward, as the keymap binds them
  const toggleSidebarKeys = useCommandShortcut('sidebar.toggle');
  const backKeys = useCommandShortcut('history.back');
  const forwardKeys = useCommandShortcut('history.forward');
  const keys = useMemo(
    () => ({
      toggleSidebar: toggleSidebarKeys,
      back: backKeys,
      forward: forwardKeys,
    }),
    [toggleSidebarKeys, backKeys, forwardKeys],
  );
  useLayoutEffect(() => {
    if (modalShown) shell.current?.closeDrawer();
  }, [modalShown]);
  return (
    <WorkspaceShell
      controlsRef={shell}
      workspaceName={workspace?.name}
      sidebar={
        settingsSidebar ? (
          <SettingsSidebar onBack={backToApp} />
        ) : (
          <AppSidebar searchOf={searchOf} />
        )
      }
      onBack={goBack}
      onForward={goForward}
      canGoBack={position.canGoBack}
      canGoForward={position.canGoForward}
      onSearch={openSearch}
      create={<CreateMenu />}
      keys={keys}
    >
      <PillCardsProvider>
        <Outlet />
      </PillCardsProvider>
    </WorkspaceShell>
  );
}
