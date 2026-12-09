/**
 * A proposal, not the design system: the "Quiet" direction's second pass at the sidebar
 * (`QuietSidebarNext`). The first pass (`QuietSidebar`, in QuietFrame.tsx) only restyled the
 * stock one; this one changes what it says. Nothing in the app imports it.
 *
 * What changes, and why (docs/design-system/proposals/quiet/sidebar.md):
 * - The pages say something: Focus carries how many tasks are in focus (or a running session's
 *   clock) and Calendar the next meeting's time, so the sidebar answers "what's on" at a glance.
 * - Favorites, then Recents, as before; Focus is the place for what you're working on.
 * - A meeting about to start rises as a card above the footer, with Join; otherwise nothing.
 * - The header gains New (N) beside the workspace, the one action every page shares.
 * - Rows are 30px, icons a touch smaller and quieter, groups separated by space, not rules.
 */
import { type ReactNode } from 'react';
import { TaskStatus } from '@common/types';
import {
  Calendar,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  Crosshair,
  FileText,
  Folder,
  House,
  type LucideIcon,
  Plus,
  Settings,
  SquarePen,
  Trash2,
  Video,
} from 'lucide-react';
import { WORKSPACES } from '../Shell/AppFrame';
import {
  Sidebar,
  SidebarAction,
  SidebarContent,
  SidebarFooter,
  SidebarFooterActions,
  SidebarHeader,
} from '../../shell/Sidebar';
import { SyncStatus, type SyncState } from '../../shell/SyncStatus';
import { WorkspaceButton, WorkspaceSwitcher } from '../../shell/WorkspaceSwitcher';
import { StatusIcon } from '../../entities/StatusIcon';
import { cssColor, type Swatch } from '../../types';
import frame from './QuietFrame.module.css';
import styles from './QuietSidebarNext.module.css';

type Page = 'Home' | 'Focus' | 'Tasks' | 'Projects' | 'Notes' | 'Calendar';

const PAGES: { label: Page; icon: LucideIcon; keys: string }[] = [
  { label: 'Home', icon: House, keys: 'G H' },
  { label: 'Focus', icon: Crosshair, keys: 'G F' },
  { label: 'Tasks', icon: CircleCheck, keys: 'G T' },
  { label: 'Projects', icon: Folder, keys: 'G P' },
  { label: 'Notes', icon: FileText, keys: 'G N' },
  { label: 'Calendar', icon: Calendar, keys: 'G C' },
];

/** A row in the sidebar: glyph, label, and a quiet figure at its end. */
function Item({
  icon,
  glyph,
  color,
  children,
  meta,
  metaTone,
  current,
  hover,
  indent,
}: {
  icon?: LucideIcon;
  /** a node in the icon's place (a status) */
  glyph?: ReactNode;
  color?: Swatch;
  children: string;
  meta?: ReactNode;
  /** `live`: a running clock, in the accent */
  metaTone?: 'live';
  current?: boolean;
  hover?: boolean;
  indent?: boolean;
}) {
  const Icon = icon;
  return (
    <button
      type="button"
      className={styles.item}
      aria-current={current ? 'page' : undefined}
      data-hover={hover ? '' : undefined}
      data-indent={indent ? '' : undefined}
    >
      <span
        className={styles.icon}
        data-coloured={color ? '' : undefined}
        style={color ? { color: cssColor(color) } : undefined}
      >
        {glyph ?? (Icon && <Icon size={15} />)}
      </span>
      <span className={styles.label}>{children}</span>
      {meta != null && (
        <span className={styles.meta} data-tone={metaTone}>
          {metaTone === 'live' && <span className={styles.liveDot} aria-hidden />}
          {meta}
        </span>
      )}
    </button>
  );
}

/** A group's label: 12px, with its chevron and "+" shown on hover. */
function GroupLabel({ children, add }: { children: string; add?: boolean }) {
  return (
    <div className={styles.groupLabel}>
      <span>{children}</span>
      <ChevronRight size={12} className={styles.groupChevron} />
      {add && (
        <span className={styles.groupAdd} aria-label={`Add to ${children}`}>
          <Plus size={13} />
        </span>
      )}
    </div>
  );
}

/** The meeting about to start: its colour, title, when, and Join. */
function UpNext({ title, when, color }: { title: string; when: string; color: Swatch }) {
  return (
    <div className={styles.upNext}>
      <span className={styles.upNextBar} style={{ background: cssColor(color) }} />
      <div className={styles.upNextText}>
        <span className={styles.upNextTitle}>{title}</span>
        <span className={styles.upNextWhen}>{when}</span>
      </div>
      <button type="button" className={styles.join}>
        <Video size={13} />
        Join
      </button>
    </div>
  );
}

export interface SidebarNextProps {
  active?: Page;
  /** a page pointed at */
  hover?: Page;
  /** the tasks in focus, at Focus's end */
  inFocus?: number;
  /** the next meeting's start, at Calendar's end ("2:30") */
  nextAt?: string;
  /** a Focus session running: its clock at Focus's end */
  focus?: string;
  /** a meeting starting within 15 minutes: the card above the footer */
  meeting?: { title: string; when: string; color: Swatch };
  /** nothing opened yet: Recents says what it will hold */
  fresh?: boolean;
  sync?: Exclude<SyncState, 'synced'>;
}

export function QuietSidebarNext({
  active = 'Tasks',
  hover,
  inFocus = 3,
  nextAt = '2:30',
  focus,
  meeting,
  fresh,
  sync,
}: SidebarNextProps) {
  const meta: Partial<Record<Page, { value: ReactNode; tone?: 'live' }>> = {
    Calendar: meeting
      ? { value: meeting.when.split(' · ')[1] }
      : nextAt
        ? { value: nextAt }
        : undefined,
    Focus: focus ? { value: focus, tone: 'live' } : inFocus ? { value: inFocus } : undefined,
  };
  return (
    <Sidebar
      className={`${frame.sidebar} ${styles.sidebar}`}
      header={
        <SidebarHeader className={styles.header}>
          <div className={styles.workspace}>
            <WorkspaceButton name="SurveyMonkey" color="green">
              <WorkspaceSwitcher workspaces={WORKSPACES} current="surveymonkey" />
            </WorkspaceButton>
          </div>
          <SidebarAction icon={SquarePen} label="New" shortcut="N" tooltipSide="bottom" />
        </SidebarHeader>
      }
    >
      <SidebarContent>
        <div className={styles.groups}>
          <div className={styles.group} role="group" aria-label="Pages">
            {PAGES.map((page) => (
              <Item
                key={page.label}
                icon={page.icon}
                current={page.label === active}
                hover={page.label === hover}
                meta={meta[page.label]?.value}
                metaTone={meta[page.label]?.tone}
              >
                {page.label}
              </Item>
            ))}
          </div>

          <div className={styles.group} role="group" aria-label="Favorites">
            <GroupLabel add>Favorites</GroupLabel>
            <Item icon={Folder} color="amber">
              API Gateway v2
            </Item>
            <Item icon={Folder} color="blue">
              Auth Overhaul
            </Item>
            <Item icon={CalendarDays} color="green">
              Sprint Planning
            </Item>
            <Item icon={FileText}>Auth provider eval matrix</Item>
          </div>

          <div className={styles.group} role="group" aria-label="Recents">
            <GroupLabel>Recents</GroupLabel>
            {fresh ? (
              <p className={styles.hint}>What you open shows here.</p>
            ) : (
              <>
                <Item glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} />}>
                  Implement OAuth2 PKCE flow
                </Item>
                <Item icon={CalendarDays} color="green">
                  Mitchell / Jesse 1:1
                </Item>
                <Item icon={FileText}>PKCE design notes</Item>
                <Item glyph={<StatusIcon status={TaskStatus.NOT_STARTED} />}>
                  Audit token storage
                </Item>
              </>
            )}
          </div>
        </div>
      </SidebarContent>
      <SidebarFooter className={styles.footer}>
        {meeting && <UpNext {...meeting} />}
        <div className={styles.footerRow}>
          {sync ? (
            <SyncStatus state={sync} lastSynced="2 min ago" retryAt="9:15 AM" onRetry={() => {}} />
          ) : (
            <span />
          )}
          <SidebarFooterActions>
            <SidebarAction icon={Trash2} label="Trash" tooltipSide="top" />
            <SidebarAction icon={Settings} label="Settings" shortcut="," tooltipSide="top" />
            <SidebarAction icon={CircleHelp} label="Help" shortcut="?" tooltipSide="top" />
          </SidebarFooterActions>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
