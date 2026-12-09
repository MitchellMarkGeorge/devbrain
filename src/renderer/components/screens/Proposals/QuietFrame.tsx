/**
 * A proposal, not the design system: the "Quiet" direction's window, shared by its page stories:
 * the real `WorkspaceShell` inside QuietBase's `.quiet`, with the proposal's sidebar
 * (`QuietSidebar`) and, for a page that docks one, `DockedSheet`. Nothing in the app imports it.
 */
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { TaskStatus } from '@common/types';
import {
  ArrowLeft,
  Calendar,
  CalendarDays,
  Database,
  FolderInput,
  PanelTop,
  SlidersHorizontal,
  Zap,
  type LucideIcon,
  CircleCheck,
  CircleHelp,
  Crosshair,
  FileText,
  Folder,
  House,
  Settings,
  Trash2,
} from 'lucide-react';
import { ScreenFrame, WORKSPACES } from '../Shell/AppFrame';
import {
  Sidebar,
  SidebarAction,
  SidebarContent,
  SidebarFooter,
  SidebarFooterActions,
  SidebarGroup,
  SidebarHeader,
  SidebarItem,
} from '../../shell/Sidebar';
import { SyncStatus, type SyncState } from '../../shell/SyncStatus';
import { useWorkspaceShell } from '../../shell/WorkspaceShell';
import { WorkspaceButton, WorkspaceSwitcher } from '../../shell/WorkspaceSwitcher';
import { StatusIcon } from '../../entities/StatusIcon';
import base from './QuietBase.module.css';
import styles from './QuietFrame.module.css';

export const NAV = [
  { label: 'Home', icon: House },
  { label: 'Focus', icon: Crosshair },
  { label: 'Tasks', icon: CircleCheck },
  { label: 'Projects', icon: Folder },
  { label: 'Notes', icon: FileText },
  { label: 'Calendar', icon: Calendar },
] as const;

/**
 * The sidebar in the proposal: the workspace at its top, full width (out of the title bar, where
 * it shared the first column with the window's controls and was cut to "SurveyM…"); the pages,
 * the current one on a fill a step lighter than the canvas; Favorites, then Recents, both
 * collapsible; and the footer's actions. Labels are the sidebar's grey; an entity keeps its colour
 * on its glyph, as in a row (a status, a project's folder, an event's calendar). The sync line
 * shows only while a sync needs attention (`sync`): one that went well says nothing.
 */
export function QuietSidebar({
  active = 'Tasks',
  sync,
}: {
  active?: (typeof NAV)[number]['label'];
  /** a sync that needs attention: anything but one that went well (syncing, failed, offline…) */
  sync?: Exclude<SyncState, 'synced'>;
}) {
  return (
    <Sidebar
      className={styles.sidebar}
      header={
        <SidebarHeader>
          <WorkspaceButton name="SurveyMonkey" color="green">
            <WorkspaceSwitcher workspaces={WORKSPACES} current="surveymonkey" />
          </WorkspaceButton>
        </SidebarHeader>
      }
    >
      <SidebarContent>
        <SidebarGroup>
          {NAV.map((page) => (
            <SidebarItem key={page.label} icon={page.icon} active={page.label === active}>
              {page.label}
            </SidebarItem>
          ))}
        </SidebarGroup>
        <SidebarGroup label="Favorites" collapsible defaultOpen>
          <SidebarItem icon={Folder} iconColor="amber">
            API Gateway v2
          </SidebarItem>
          <SidebarItem icon={CalendarDays} iconColor="green">
            Sprint Planning
          </SidebarItem>
          <SidebarItem icon={FileText}>Auth provider eval matrix</SidebarItem>
        </SidebarGroup>
        <SidebarGroup label="Recents" collapsible defaultOpen>
          <SidebarItem icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />}>
            Implement OAuth2 PKCE flow
          </SidebarItem>
          <SidebarItem icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />}>
            Refactor token refresh logic
          </SidebarItem>
          <SidebarItem icon={CalendarDays} iconColor="green">
            Mitchell / Jesse 1:1
          </SidebarItem>
          <SidebarItem icon={Folder} iconColor="blue">
            Auth Overhaul
          </SidebarItem>
          <SidebarItem icon={FileText}>PKCE design notes</SidebarItem>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        {sync && (
          <SyncStatus state={sync} lastSynced="2 min ago" retryAt="9:15 AM" onRetry={() => {}} />
        )}
        <SidebarFooterActions>
          <SidebarAction icon={Trash2} label="Trash" tooltipSide="top" />
          <SidebarAction icon={Settings} label="Settings" tooltipSide="top" />
          <SidebarAction icon={CircleHelp} label="Help" shortcut="?" tooltipSide="top" />
        </SidebarFooterActions>
      </SidebarFooter>
    </Sidebar>
  );
}

/**
 * A sheet docked beside the page: portalled into the shell's sheet column, as `ui/Sheet` is, which
 * opens to its width and narrows the page.
 */
export function DockedSheet({ children }: { children: ReactNode }) {
  const { sheetContainer } = useWorkspaceShell();
  if (!sheetContainer) return null;
  return createPortal(
    <div data-sheet="" data-open="" style={{ height: '100%' }}>
      {children}
    </div>,
    sheetContainer,
  );
}

export type PageName = (typeof NAV)[number]['label'];

export const SETTINGS_SECTIONS = {
  'Current workspace': [
    { label: 'General', icon: PanelTop },
    { label: 'Integrations', icon: Zap },
    { label: 'Import & export', icon: FolderInput },
  ],
  'All workspaces': [
    { label: 'Preferences', icon: SlidersHorizontal },
    { label: 'Tasks', icon: CircleCheck },
    { label: 'Calendar', icon: Calendar },
    { label: 'Data & storage', icon: Database },
  ],
} as const satisfies Record<string, readonly { label: string; icon: LucideIcon }[]>;

export type SettingsSection =
  (typeof SETTINGS_SECTIONS)[keyof typeof SETTINGS_SECTIONS][number]['label'];

/**
 * Settings' own sidebar, in the app's place: Back to app at its top (where the workspace sits),
 * then the sections the open workspace keeps (Current workspace) apart from those every workspace
 * shares (All workspaces), the current one on the sidebar's fill.
 */
export function QuietSettingsSidebar({ active }: { active: SettingsSection }) {
  return (
    <Sidebar
      className={styles.sidebar}
      aria-label="Settings"
      header={
        <SidebarHeader>
          <SidebarItem icon={ArrowLeft}>Back to app</SidebarItem>
        </SidebarHeader>
      }
    >
      <SidebarContent>
        {Object.entries(SETTINGS_SECTIONS).map(([group, items]) => (
          <SidebarGroup key={group} label={group} collapsible={false}>
            {items.map(({ label, icon }) => (
              <SidebarItem key={label} icon={icon} active={label === active}>
                {label}
              </SidebarItem>
            ))}
          </SidebarGroup>
        ))}
      </SidebarContent>
    </Sidebar>
  );
}

/**
 * A window in the proposal: the shell at a Figma screen's size, the proposal's sidebar with `page`
 * current, the page's title in the title bar, its `actions` at the bar's end, and `overlay` (a
 * dialog, toasts) over the whole window.
 */
export function QuietWindow({
  page,
  title,
  actions,
  sync,
  overlay,
  width,
  height,
  sidebar,
  children,
}: {
  /** a sidebar in the app's place (Settings') */
  sidebar?: ReactNode;
  /** the window's size, 1440 × 1024 by default; 960 × 640 is the compact window */
  width?: number;
  height?: number;
  page?: PageName;
  title: string;
  actions?: ReactNode;
  sync?: Exclude<SyncState, 'synced'>;
  overlay?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={base.quiet} style={{ position: 'relative' }}>
      <ScreenFrame
        width={width}
        height={height}
        title={title}
        actions={actions}
        sidebar={sidebar ?? <QuietSidebar active={page} sync={sync} />}
        workspace={null}
      >
        {children}
      </ScreenFrame>
      {overlay}
    </div>
  );
}
