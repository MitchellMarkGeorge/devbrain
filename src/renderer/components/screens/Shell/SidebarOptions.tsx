/**
 * Mock-ups of a redesigned sidebar, for choosing between (Screens/Shell/Sidebar options). They are
 * drawn here, beside the real `Sidebar`, with the Figma file's sample workspace; nothing in the app
 * uses them. The option picked is then built into `Sidebar`, its stories and its guide, and this
 * file goes.
 *
 * Every option shares one set of rows, 28px against today's 32px: the pages a step stronger than
 * the lists under them and medium when current, a count at a row's end that gives way to the
 * page's shortcut on hover, a "…" on a pointed-at row, and a group's own actions on its label.
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import {
  Calendar,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  Ellipsis,
  FileText,
  Folder,
  House,
  Plus,
  Settings,
  Trash2,
} from 'lucide-react';
import { TaskStatus } from '@common/types';
import { StatusIcon } from '../../entities/StatusIcon';
import {
  Sidebar,
  SidebarAction,
  SidebarContent,
  SidebarFooter,
  SidebarFooterActions,
} from '../../shell/Sidebar';
import { SyncStatus } from '../../shell/SyncStatus';
import { ColourBar } from '../../ui/ColourBar';
import { Icon, renderIcon, type IconSource } from '../../ui/Icon';
import { Kbd } from '../../ui/Kbd';
import { ProgressRing } from '../../ui/ProgressRing';
import { cssColor, type Swatch } from '../../types';
import type { PageName } from './AppFrame';
import styles from './SidebarOptions.module.css';

interface RowProps {
  children: string;
  icon?: IconSource;
  iconColor?: Swatch;
  /** an event's calendar colour, as a bar in the icon's place */
  bar?: Swatch;
  active?: boolean;
  /** one of the app's pages: a step stronger than an item of a list */
  page?: boolean;
  /** a project's Tasks or Notes, under its name */
  nested?: boolean;
  /** what is open in it, at the row's end */
  count?: number;
  /** the page's shortcut, in the count's place while the row is pointed at */
  keys?: string;
  /** an event's time or a task's due day, at the row's end; `soon` draws it in the text colour */
  meta?: string;
  soon?: boolean;
  /** drawn at the row's end: a project's progress */
  end?: ReactNode;
  /** the row folds its children: a caret after its name */
  open?: boolean;
  onClick?: () => void;
  /** a "…" over the row's end while it is pointed at */
  menu?: boolean;
}

function Row({
  children,
  icon,
  iconColor,
  bar,
  active,
  page,
  nested,
  count,
  keys,
  meta,
  soon,
  end,
  open,
  onClick,
  menu,
}: RowProps) {
  const glyph = bar ? (
    <span className={styles.glyph}>
      <ColourBar color={bar} height={16} />
    </span>
  ) : (
    icon && (
      <span
        className={styles.glyph}
        data-coloured={iconColor ? '' : undefined}
        style={{ '--glyph-color': cssColor(iconColor) } as CSSProperties}
      >
        {renderIcon(icon, 16)}
      </span>
    )
  );
  return (
    <div
      className={styles.row}
      data-active={active ? '' : undefined}
      data-page={page ? '' : undefined}
      data-level={nested ? 1 : undefined}
    >
      <button
        type="button"
        className={styles.rowMain}
        aria-current={active ? 'page' : undefined}
        aria-expanded={open}
        onClick={onClick}
      >
        {glyph}
        <span className={styles.label}>{children}</span>
        {open !== undefined && (
          <Icon
            icon={ChevronRight}
            size={12}
            className={styles.caret}
            data-open={open ? '' : undefined}
          />
        )}
        <span className={styles.end}>
          {keys && (
            <span className={styles.keys}>
              <Kbd>{keys}</Kbd>
            </span>
          )}
          {count !== undefined && <span className={styles.count}>{count}</span>}
          {meta && <span className={soon ? styles.soon : undefined}>{meta}</span>}
          {end}
        </span>
      </button>
      {menu && (
        <span className={styles.more}>
          <SmallButton icon={Ellipsis} label={`Actions for ${children}`} />
        </span>
      )}
    </div>
  );
}

function SmallButton({ icon, label }: { icon: typeof Plus; label: string }) {
  return (
    <button type="button" className={styles.smallButton} aria-label={label} title={label}>
      <Icon icon={icon} size={14} />
    </button>
  );
}

interface GroupProps {
  label: string;
  /** beside the label: today's date, a count */
  meta?: string;
  /** the group's own action, shown while it is pointed at: "New project" */
  action?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

function Group({ label, meta, action, defaultOpen = true, children }: GroupProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={styles.group}>
      <div className={styles.groupHead}>
        <button
          type="button"
          className={styles.groupLabel}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {label}
          <Icon icon={ChevronRight} size={12} className={styles.groupChevron} />
        </button>
        {meta && <span className={styles.groupMeta}>{meta}</span>}
        {action && (
          <span className={styles.groupActions}>
            <SmallButton icon={Plus} label={action} />
          </span>
        )}
      </div>
      {open && children}
    </div>
  );
}

const PAGES: { label: PageName; icon: typeof House; keys: string; count?: number }[] = [
  { label: 'Home', icon: House, keys: 'G H' },
  { label: 'Tasks', icon: CircleCheck, keys: 'G T', count: 12 },
  { label: 'Projects', icon: Folder, keys: 'G P' },
  { label: 'Notes', icon: FileText, keys: 'G N' },
  { label: 'Calendar', icon: Calendar, keys: 'G C', count: 3 },
];

function Pages({ active, without }: { active?: string; without?: PageName }) {
  return (
    <div className={`${styles.group} ${styles.pages}`}>
      {PAGES.filter((page) => page.label !== without).map((page) => (
        <Row
          key={page.label}
          page
          icon={page.icon}
          keys={page.keys}
          count={page.count}
          active={active === page.label}
        >
          {page.label}
        </Row>
      ))}
    </div>
  );
}

function Favorites() {
  return (
    <Group label="Favorites">
      <Row icon={Folder} iconColor="amber" menu>
        API Gateway v2
      </Row>
      <Row bar="green" menu>
        Sprint Planning
      </Row>
      <Row icon={FileText} menu>
        Auth provider eval matrix
      </Row>
    </Group>
  );
}

function Recents({ defaultOpen }: { defaultOpen?: boolean }) {
  return (
    <Group label="Recents" defaultOpen={defaultOpen}>
      <Row icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />} menu>
        Implement OAuth2 PKCE flow
      </Row>
      <Row icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />} menu>
        Refactor token refresh logic
      </Row>
      <Row bar="green" menu>
        Mitchell / Jesse 1:1
      </Row>
      <Row icon={Folder} iconColor="blue" menu>
        Auth Overhaul
      </Row>
      <Row icon={FileText} menu>
        PKCE design notes
      </Row>
    </Group>
  );
}

function Footer() {
  return (
    <SidebarFooter>
      <SyncStatus state="synced" lastSynced="2 min ago" />
      <SidebarFooterActions>
        <SidebarAction icon={Trash2} label="Trash" tooltipSide="top" />
        <SidebarAction icon={Settings} label="Settings" tooltipSide="top" />
        <SidebarAction icon={CircleHelp} label="Help" shortcut="?" tooltipSide="top" />
      </SidebarFooterActions>
    </SidebarFooter>
  );
}

export interface SidebarOptionProps {
  /** the current page, or in B "Auth Overhaul/Tasks" for a project's tasks */
  active?: string;
}

/**
 * A, "Tighter": today's sidebar, refined. The same three blocks in 28px rows; the pages lead and
 * carry counts (open tasks, events left today); Favorites, which the user chose, come before
 * Recents, which the app did.
 */
export function SidebarOptionA({ active }: SidebarOptionProps) {
  return (
    <Sidebar>
      <SidebarContent>
        <div className={styles.option}>
          <Pages active={active} />
          <Favorites />
          <Recents />
        </div>
      </SidebarContent>
      <Footer />
    </Sidebar>
  );
}

interface DemoProject {
  title: string;
  color: Swatch;
  done: number;
  total: number;
  notes: number;
}

const PROJECTS: DemoProject[] = [
  { title: 'Auth Overhaul', color: 'blue', done: 5, total: 12, notes: 4 },
  { title: 'API Gateway v2', color: 'amber', done: 6, total: 8, notes: 2 },
  { title: 'User Interface Revamp', color: 'indigo', done: 1, total: 9, notes: 1 },
];

/**
 * B, "Projects": the projects themselves are in the sidebar, as Linear lists teams and Todoist
 * projects. Each opens to its Tasks and Notes and shows its progress; the group's label is the
 * Projects page, so that page leaves the list above. Recents rest folded.
 */
export function SidebarOptionB({ active }: SidebarOptionProps) {
  const [open, setOpen] = useState<string | null>('Auth Overhaul');
  return (
    <Sidebar>
      <SidebarContent>
        <div className={styles.option}>
          <Pages active={active} without="Projects" />
          <Group label="Projects" action="New project">
            {PROJECTS.map((project) => (
              <div key={project.title} className={styles.group}>
                <Row
                  icon={Folder}
                  iconColor={project.color}
                  open={open === project.title}
                  onClick={() => setOpen(open === project.title ? null : project.title)}
                  active={active === project.title}
                  end={
                    <ProgressRing
                      value={project.done}
                      total={project.total}
                      size={14}
                      color={project.color}
                    />
                  }
                  menu
                >
                  {project.title}
                </Row>
                {open === project.title && (
                  <>
                    <Row
                      nested
                      icon={CircleCheck}
                      count={project.total - project.done}
                      active={active === `${project.title}/Tasks`}
                    >
                      Tasks
                    </Row>
                    <Row
                      nested
                      icon={FileText}
                      count={project.notes}
                      active={active === `${project.title}/Notes`}
                    >
                      Notes
                    </Row>
                  </>
                )}
              </div>
            ))}
            <Row icon={Ellipsis} count={4}>
              All projects
            </Row>
          </Group>
          <Favorites />
          <Recents defaultOpen={false} />
        </div>
      </SidebarContent>
      <Footer />
    </Sidebar>
  );
}

/**
 * C, "Today": under the pages, what the day holds, so the sidebar answers "what am I working on
 * and when" from any page: the meetings left today with their times, then the tasks in progress
 * with their due days. Both replace Recents, which mostly repeated them.
 */
export function SidebarOptionC({ active }: SidebarOptionProps) {
  return (
    <Sidebar>
      <SidebarContent>
        <div className={styles.option}>
          <Pages active={active} />
          <Group label="Today" meta="Sat, Dec 5">
            <Row bar="green" meta="in 25 min" soon>
              Mitchell / Jesse 1:1
            </Row>
            <Row bar="blue" meta="2:00 PM">
              Sprint Planning
            </Row>
            <Row bar="indigo" meta="4:30 PM">
              Design Review
            </Row>
          </Group>
          <Group label="In progress" meta="3">
            <Row icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />} meta="Mon" menu>
              Implement OAuth2 PKCE flow
            </Row>
            <Row icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />} meta="Today" soon menu>
              Refactor token refresh logic
            </Row>
            <Row icon={<StatusIcon status={TaskStatus.IN_PROGRESS} />} menu>
              Rate limit dashboards
            </Row>
          </Group>
          <Favorites />
        </div>
      </SidebarContent>
      <Footer />
    </Sidebar>
  );
}
