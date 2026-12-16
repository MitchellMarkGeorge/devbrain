import { Link, useMatchRoute, useParams } from '@tanstack/react-router';
import {
  Calendar,
  Tasks,
  Help,
  Focus,
  Notes,
  Projects,
  Home,
  Settings,
  Trash,
  type IconComponent,
} from '@renderer/components/ui/icons';
import {
  Sidebar,
  SidebarAction,
  SidebarContent,
  SidebarFooter,
  SidebarFooterActions,
  SidebarGroup,
  SidebarHeader,
  SidebarItem,
} from '@renderer/components';
import { useRunCommand } from '@renderer/keyboard';
import type { FileRouteTypes } from '@renderer/routeTree.gen';
import { SidebarFavorites, SidebarRecents, SidebarSync } from './SidebarEntities';
import { CalendarItem, FocusItem, SidebarMeetingCard, type PageItemProps } from './SidebarFigures';
import { WorkspaceMenu } from './WorkspaceMenu';

type PagePath = Extract<FileRouteTypes['to'], `/app/$workspaceId/${string}`>;

interface NavPage {
  to: PagePath;
  label: string;
  icon: IconComponent;
}

const FOCUS: PagePath = '/app/$workspaceId/focus';
const CALENDAR: PagePath = '/app/$workspaceId/calendar';

const NAV: NavPage[] = [
  { to: '/app/$workspaceId/home', label: 'Home', icon: Home },
  { to: '/app/$workspaceId/focus', label: 'Focus', icon: Focus },
  { to: '/app/$workspaceId/tasks', label: 'Tasks', icon: Tasks },
  { to: '/app/$workspaceId/projects', label: 'Projects', icon: Projects },
  { to: '/app/$workspaceId/notes', label: 'Notes', icon: Notes },
  { to: '/app/$workspaceId/calendar', label: 'Calendar', icon: Calendar },
];

const FOOTER: NavPage[] = [
  { to: '/app/$workspaceId/trash', label: 'Trash', icon: Trash },
  { to: '/app/$workspaceId/settings', label: 'Settings', icon: Settings },
];

/**
 * The app's sidebar: the workspace menu at its top, the pages as links (a page's details keep it
 * active; Integrations is a section of the settings; Focus ends with how many tasks are in focus and Calendar with the next meeting's time,
 * `SidebarFigures`), Favorites and Recents, then the meeting about to start (its card, with Join) and the footer's row:
 * Trash, Settings and Help as icons (Help opens the keyboard shortcuts, as `?` does), then the sync
 * line (only while a sync needs attention). Search and New are in the title bar (`AppLayout`
 * gives them to the shell).
 */
export interface AppSidebarProps {
  /** a page's search as it was last shown (the root layout keeps them), by its path */
  searchOf: (pathname: string) => Record<string, unknown> | undefined;
}

export function AppSidebar({ searchOf }: AppSidebarProps) {
  const { workspaceId } = useParams({ from: '/app/$workspaceId' });
  const matchRoute = useMatchRoute();
  const run = useRunCommand();
  const isActive = (page: NavPage) =>
    Boolean(matchRoute({ to: page.to, params: { workspaceId }, fuzzy: true }));
  // a section's link goes back to it as it was left: its view and filters (and the router puts it
  // back where it was scrolled). Read as the
  // link is followed, not as it's drawn, so it's never a step behind the page shown
  const link = (page: NavPage) => (
    <Link
      to={page.to}
      params={{ workspaceId }}
      search={() => searchOf(page.to.replace('$workspaceId', workspaceId)) ?? {}}
    />
  );
  // a page with a figure at its end reads it in its own item, so it re-renders that item alone
  const item = (page: NavPage) => {
    const props: PageItemProps = {
      icon: page.icon,
      active: isActive(page),
      render: link(page),
      children: page.label,
    };
    if (page.to === FOCUS) return <FocusItem key={page.to} {...props} searchOf={searchOf} />;
    if (page.to === CALENDAR) return <CalendarItem key={page.to} {...props} />;
    return <SidebarItem key={page.to} {...props} />;
  };
  const action = (page: NavPage) => (
    <SidebarAction
      key={page.to}
      icon={page.icon}
      label={page.label}
      tooltipSide="top"
      active={isActive(page)}
      render={link(page)}
    />
  );
  return (
    <Sidebar
      header={
        <SidebarHeader>
          <WorkspaceMenu />
        </SidebarHeader>
      }
    >
      <SidebarContent>
        <SidebarGroup>{NAV.map(item)}</SidebarGroup>
        <SidebarFavorites />
        <SidebarRecents />
      </SidebarContent>
      <SidebarFooter card={<SidebarMeetingCard />}>
        <SidebarFooterActions>
          {FOOTER.map(action)}
          <SidebarAction
            icon={Help}
            label="Help"
            shortcut="?"
            tooltipSide="top"
            onClick={() => run('help.shortcuts')}
          />
        </SidebarFooterActions>
        <SidebarSync />
      </SidebarFooter>
    </Sidebar>
  );
}
