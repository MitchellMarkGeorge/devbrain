/**
 * The shared frame for screen stories: DevBrain's sidebar filled with the Figma file's sample
 * workspace (or the settings' sidebar), and `ScreenFrame`, which sizes a `WorkspaceShell` to a Figma screen. Screen stories in
 * every area import these; nothing in the app does.
 */
import type { ReactNode } from 'react';
import { WorkspaceButton } from '../../shell/WorkspaceSwitcher';
import { TaskStatus } from '@common/types';
import {
  ArrowLeft,
  Calendar,
  Tasks,
  Help,
  Focus,
  Storage,
  More,
  Notes,
  Projects,
  ImportExport,
  Home,
  General,
  Add,
  Settings,
  Preferences,
  Trash,
  Integrations,
  type IconComponent,
} from '../../ui/icons';
import { WorkspaceShell, type WorkspaceShellProps } from '../../shell/WorkspaceShell';
import { Page, PageFavoriteButton, PageMenuButton } from '../../shell/Page';
import {
  Sidebar,
  SidebarContent,
  SidebarAction,
  SidebarFooter,
  SidebarFooterActions,
  SidebarGroup,
  SidebarHeader,
  SidebarHint,
  SidebarItem,
} from '../../shell/Sidebar';
import { StatusIcon } from '../../entities/StatusIcon';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/DropdownMenu';
import { IconButton } from '../../ui/IconButton';
import { SyncStatus, type SyncState } from '../../shell/SyncStatus';
import { WorkspaceSwitcher, type WorkspaceSummary } from '../../shell/WorkspaceSwitcher';

export type PageName =
  | 'Home'
  | 'Focus'
  | 'Tasks'
  | 'Projects'
  | 'Notes'
  | 'Calendar'
  | 'Integrations'
  | 'Trash'
  | 'Settings'
  | 'Help';

const NAV: { label: PageName; icon: typeof Home }[] = [
  { label: 'Home', icon: Home },
  { label: 'Focus', icon: Focus },
  { label: 'Tasks', icon: Tasks },
  { label: 'Projects', icon: Projects },
  { label: 'Notes', icon: Notes },
  { label: 'Calendar', icon: Calendar },
];

/** The figures at the pages' end, as the app draws them on a working day. */
const FIGURES: Partial<Record<PageName, { meta: string | number; metaLabel: string }>> = {
  Focus: { meta: 3, metaLabel: '3 tasks in focus' },
  Calendar: { meta: '2:30 PM', metaLabel: 'Next meeting at 2:30 PM' },
};

export const WORKSPACES: WorkspaceSummary[] = [
  { id: 'surveymonkey', name: 'SurveyMonkey', color: 'green' },
  { id: 'personal', name: 'Personal', color: 'blue' },
  { id: 'side-projects', name: 'Side projects', color: 'indigo' },
];

export interface DemoSidebarProps {
  /** the current page */
  active?: PageName;
  /** a first-run workspace: nothing favorited or opened yet, so each group says what it will hold */
  empty?: boolean;
  /** the sync line in the footer's row (none while synced: it shows only while it needs attention) */
  sync?: SyncState;
  /** open the workspace menu (the switcher screen) */
  workspaceMenuOpen?: boolean;
  /** the card above the footer's row: a `SidebarUpNext` or a `SidebarUpdate` */
  card?: ReactNode;
  /** one more action after the footer's Help */
  footerAction?: ReactNode;
}

/** The sample workspace at the sidebar's top, as the app draws it, opening the workspace menu. */
export function DemoWorkspace({ menuOpen }: { menuOpen?: boolean }) {
  return (
    <WorkspaceButton name="SurveyMonkey" color="green" defaultOpen={menuOpen}>
      <WorkspaceSwitcher workspaces={WORKSPACES} current="surveymonkey" />
    </WorkspaceButton>
  );
}

/**
 * The sidebar as the app draws it, for every screen: the workspace at its top, the six pages
 * (Focus with how many tasks are in focus, Calendar with the next meeting's time), Favorites, then Recents.
 */
export function DemoSidebar({
  active,
  empty,
  sync,
  workspaceMenuOpen,
  card,
  footerAction,
}: DemoSidebarProps) {
  return (
    <Sidebar
      header={
        <SidebarHeader>
          <DemoWorkspace menuOpen={workspaceMenuOpen} />
        </SidebarHeader>
      }
    >
      <SidebarContent>
        <SidebarGroup>
          {NAV.map((page) => (
            <SidebarItem
              key={page.label}
              icon={page.icon}
              active={active === page.label}
              // as the app draws them: the tasks in focus and the next meeting (none in a new
              // workspace)
              {...(!empty && FIGURES[page.label])}
            >
              {page.label}
            </SidebarItem>
          ))}
        </SidebarGroup>
        {empty ? (
          <>
            <SidebarGroup label="Favorites">
              <SidebarHint>Star a task, note or project to keep it here.</SidebarHint>
            </SidebarGroup>
            <SidebarGroup label="Recents">
              <SidebarHint>What you open shows here.</SidebarHint>
            </SidebarGroup>
          </>
        ) : (
          <>
            <SidebarGroup label="Favorites">
              <SidebarItem icon={Projects} iconColor="amber">
                API Gateway v2
              </SidebarItem>
              <SidebarItem bar="green">Sprint Planning</SidebarItem>
              <SidebarItem icon={Notes}>Auth provider eval matrix</SidebarItem>
              <SidebarItem icon={More}>More</SidebarItem>
            </SidebarGroup>
            <SidebarGroup label="Recents">
              <SidebarItem icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />}>
                Implement OAuth2 PKCE flow
              </SidebarItem>
              <SidebarItem icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />}>
                Refactor token refresh logic
              </SidebarItem>
              <SidebarItem bar="green">Mitchell / Jesse 1:1</SidebarItem>
              <SidebarItem icon={Projects} iconColor="blue">
                Auth Overhaul
              </SidebarItem>
              <SidebarItem icon={Notes}>PKCE design notes</SidebarItem>
            </SidebarGroup>
          </>
        )}
      </SidebarContent>
      <SidebarFooter card={card}>
        <SidebarFooterActions>
          <SidebarAction icon={Trash} label="Trash" tooltipSide="top" active={active === 'Trash'} />
          <SidebarAction
            icon={Settings}
            label="Settings"
            tooltipSide="top"
            active={active === 'Settings'}
          />
          <SidebarAction icon={Help} label="Help" shortcut="?" tooltipSide="top" />
          {footerAction}
        </SidebarFooterActions>
        {sync && <SyncStatus state={sync} retryAt="9:15 AM" onRetry={() => {}} />}
      </SidebarFooter>
    </Sidebar>
  );
}

export type SettingsSectionName =
  | 'General'
  | 'Integrations'
  | 'Import & export'
  | 'Preferences'
  | 'Tasks'
  | 'Calendar'
  | 'Data & storage';

const CURRENT_WORKSPACE: { label: SettingsSectionName; icon: IconComponent }[] = [
  { label: 'General', icon: General },
  { label: 'Integrations', icon: Integrations },
  { label: 'Import & export', icon: ImportExport },
];
const ALL_WORKSPACES: { label: SettingsSectionName; icon: IconComponent }[] = [
  { label: 'Preferences', icon: Preferences },
  { label: 'Tasks', icon: Tasks },
  { label: 'Calendar', icon: Calendar },
  { label: 'Data & storage', icon: Storage },
];

/**
 * The sidebar while the settings are open, as the app's `SettingsSidebar` draws it: Back to app,
 * then the sections the open workspace owns (Current workspace) apart from those every workspace
 * shares (All workspaces).
 */
export function DemoSettingsSidebar({ active }: { active: SettingsSectionName }) {
  const item = ({ label, icon }: { label: SettingsSectionName; icon: IconComponent }) => (
    <SidebarItem key={label} icon={icon} active={label === active}>
      {label}
    </SidebarItem>
  );
  return (
    <Sidebar
      aria-label="Settings"
      header={
        <SidebarHeader>
          <SidebarItem icon={ArrowLeft}>Back to app</SidebarItem>
        </SidebarHeader>
      }
    >
      <SidebarContent>
        <SidebarGroup label="Current workspace" collapsible={false}>
          {CURRENT_WORKSPACE.map(item)}
        </SidebarGroup>
        <SidebarGroup label="All workspaces" collapsible={false}>
          {ALL_WORKSPACES.map(item)}
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}

/** The New menu as the app draws it, for screen stories: "+" opening the four things to create. */
export function DemoCreateMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<IconButton tone="muted" icon={Add} label="New" />} />
      <DropdownMenuContent align="start">
        <DropdownMenuItem icon={Tasks} shortcut="c">
          New task
        </DropdownMenuItem>
        <DropdownMenuItem icon={Notes} shortcut="n">
          New note
        </DropdownMenuItem>
        <DropdownMenuItem icon={Projects}>New project</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={Calendar}>New event</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The title bar's New as the app fills it, for a `WorkspaceShell` in a story: `DemoCreateMenu`. */
export function demoTitleBar() {
  return {
    create: <DemoCreateMenu />,
    onSearch: () => {},
  };
}

/** A detail page's actions as the app draws them, for `ScreenFrame`'s `actions`: the star and "…". */
export function DemoDetailActions() {
  return (
    <>
      <PageFavoriteButton favorite={false} />
      <PageMenuButton>
        <DropdownMenuItem>Copy as Markdown</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem>Move to trash</DropdownMenuItem>
      </PageMenuButton>
    </>
  );
}

export interface ScreenFrameProps extends Omit<WorkspaceShellProps, 'sidebar' | 'title'> {
  /** the Figma frame's size: 1440×1024 by default, 960×640 for the compact frames */
  width?: number;
  height?: number;
  sidebar?: ReactNode;
  /** the page's title, in the title bar's search field */
  title?: string;
  /** the page's actions, at the title bar's end; the children are drawn in its `Page` */
  actions?: ReactNode;
  /** open the workspace menu (the switcher screen) */
  workspaceMenuOpen?: boolean;
  /** props for the default `DemoSidebar` */
  page?: PageName;
  emptySidebar?: boolean;
  sync?: SyncState;
}

/**
 * An `WorkspaceShell` the size of a Figma screen, with the traffic lights drawn and the demo sidebar.
 * The shell measures itself, so a 960px frame behaves as a compact window.
 */
export function ScreenFrame({
  width = 1440,
  height = 1024,
  sidebar,
  title,
  actions,
  page,
  emptySidebar,
  sync,
  workspaceMenuOpen,
  style,
  children,
  ...props
}: ScreenFrameProps) {
  return (
    <div style={{ width, height, overflow: 'hidden', position: 'relative' }}>
      <WorkspaceShell
        sidebar={
          sidebar ?? (
            <DemoSidebar
              active={page}
              empty={emptySidebar}
              sync={sync}
              workspaceMenuOpen={workspaceMenuOpen}
            />
          )
        }
        style={style}
        {...demoTitleBar()}
        {...props}
      >
        <Page title={title} actions={actions}>
          {children}
        </Page>
      </WorkspaceShell>
    </div>
  );
}
