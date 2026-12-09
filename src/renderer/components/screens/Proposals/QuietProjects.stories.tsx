/**
 * A proposal, not the design system: the Projects page and a project's page in the "Quiet"
 * direction. The list is the Tasks page's: its views in plain words, Filter and Display at the
 * end, groups as inset bands, 36px rows. A project's page lays out as a task's: the project as a
 * document in a centred column, with its properties, progress and notes in a rail beside it, and
 * its tabs (Overview, Tasks, Notes) as the views at the top of the page.
 *
 * Compare with Screens/Projects/Projects, which shows the same projects today.
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProjectStatus, TaskStatus } from '@common/types';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CircleDashed,
  Ellipsis,
  FileText,
  Flag,
  Folder,
  ListFilter,
  Plus,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import { StatusIcon } from '../../entities/StatusIcon';
import { ProjectStatusIcon, PROJECT_STATUS_LABELS } from '../../entities/ProjectStatusIcon';
import { ProviderLogo } from '../../entities/ProviderLogo';
import { resolveColor, statusVar } from '../../types';
import { useFormat } from '../../lib/format';
import { SAMPLE_PROJECTS, AUTH_OVERHAUL } from '../../projects/ProjectCard/fixtures';
import { LIST_TASKS } from '../Tasks/data';
import { EditorContent } from '../../editor/EditorContent';
import { NOTES } from '../Notes/data';
import base from './QuietBase.module.css';
import blocks from './QuietComponents.module.css';
import rows from './QuietTasks.module.css';
import page from './QuietTaskPage.module.css';
import styles from './QuietPages.module.css';
import { cx, EmptyState, QButton } from './QuietComponents';
import { QuietWindow } from './QuietFrame';
import { Group, QuietRow, SelectionBar } from './QuietRows';
import { NoteRow, Prop, ProjectCard, ProjectRow, type RowState } from './QuietEntities';

const meta = {
  title: 'Proposals/Quiet/Projects',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** The views, as the status filter's: Active by default. */
const VIEWS = ['Active', 'Not started', 'On hold', 'Completed', 'All'] as const;
type View = (typeof VIEWS)[number];

/** Views in plain words, the current one on the control surface (the Tasks page's). */
function Views<T extends string>({
  views,
  current,
  counts,
  label,
}: {
  views: readonly T[];
  current: T;
  counts?: Partial<Record<T, number>>;
  label: string;
}) {
  const [view, setView] = useState<T>(current);
  return (
    <div className={rows.tabs} role="group" aria-label={label}>
      {views.map((v) => (
        <button
          key={v}
          type="button"
          className={cx(rows.tab, v === view && base.control)}
          aria-pressed={v === view}
          onClick={() => setView(v)}
        >
          {v}
          {counts?.[v] != null && <span className={styles.tabCount}>{counts[v]}</span>}
        </button>
      ))}
    </div>
  );
}

/** A list page's header: the views, then Filter and Display. */
function ListHeader({ children }: { children?: ReactNode }) {
  return (
    <header className={rows.header}>
      <div className={rows.controls}>
        {children}
        <span className={rows.spacer} />
        <QButton icon={ListFilter}>Filter</QButton>
        <QButton icon={SlidersHorizontal}>Display</QButton>
      </div>
    </header>
  );
}

const DESCRIPTIONS: Record<string, string> = {
  'AI Action Items': 'Follow up on what the meeting notes turn up, each as a task with an owner.',
  'API Gateway v2': 'Per-key rate limits, request tracing and a cleaner error format.',
  'Auth Overhaul': 'Move every first-party client to the code flow with PKCE by Jul 1.',
  'ML Platform': 'Shared feature store and a training queue, paused until Q3.',
  'User Interface Revamp': 'The new quiet look across tasks, notes and the calendar.',
  'Calendar sync': 'Two-way Google Calendar sync, with tasks on the calendar.',
};

// the projects synced from Linear
const SYNCED = new Set(['API Gateway v2', 'Auth Overhaul']);

const STATUS_GROUPS = [
  ProjectStatus.ACTIVE,
  ProjectStatus.NOT_STARTED,
  ProjectStatus.ON_HOLD,
  ProjectStatus.COMPLETED,
];

/** The Projects page: the views, then the projects in a list (by status in All) or as cards. */
function ProjectsPage({
  view = 'All',
  layout = 'list',
  empty = false,
  states = {},
}: {
  view?: View;
  layout?: 'list' | 'cards';
  /** a workspace with no projects yet */
  empty?: boolean;
  /** rows pointed at or selected, by title */
  states?: Record<string, RowState>;
}) {
  const selected = Object.values(states).filter((s) => s === 'selected').length;
  const projects = empty ? [] : SAMPLE_PROJECTS;
  const counts = {
    Active: projects.filter((p) => p.project.status === ProjectStatus.ACTIVE).length,
  };
  return (
    <QuietWindow page="Projects" title="Projects">
      <div className={styles.fill}>
        <ListHeader>
          <Views views={VIEWS} current={view} counts={counts} label="View" />
        </ListHeader>
        {projects.length === 0 ? (
          <div className={rows.emptyWrap}>
            <EmptyState
              illustration="box"
              title="No projects yet"
              action={
                <QButton icon={Plus} keys="C">
                  New project
                </QButton>
              }
            >
              Group tasks and notes toward a goal, and see how far along it is.
            </EmptyState>
          </div>
        ) : layout === 'cards' ? (
          <div className={styles.cardsPage}>
            <div className={styles.cards}>
              {projects.map((sample) => (
                <ProjectCard
                  key={sample.project.title}
                  sample={sample}
                  description={DESCRIPTIONS[sample.project.title]}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className={cx(rows.list, selected > 0 && styles.selecting)}>
            {STATUS_GROUPS.map((status) => {
              const group = projects.filter((p) => p.project.status === status);
              if (group.length === 0) return null;
              return (
                <Group
                  key={status}
                  glyph={<ProjectStatusIcon status={status} size={14} />}
                  label={PROJECT_STATUS_LABELS[status]}
                  count={group.length}
                >
                  {group.map((sample) => (
                    <ProjectRow
                      key={sample.project.title}
                      sample={sample}
                      synced={SYNCED.has(sample.project.title)}
                      showStatus={false}
                      state={states[sample.project.title]}
                    />
                  ))}
                </Group>
              );
            })}
          </div>
        )}
        {selected > 0 && <SelectionBar count={selected} actions={PROJECT_ACTIONS} />}
      </div>
    </QuietWindow>
  );
}

/** What the selection bar offers for projects, with their keys. */
const PROJECT_ACTIONS = [
  { icon: CircleDashed, label: 'Status', keys: 'S' },
  { icon: CalendarDays, label: 'Due', keys: 'D' },
  { icon: Star, label: 'Favorite', keys: 'F' },
];

/* ---------- a project's page ---------- */

const TABS = ['Overview', 'Tasks', 'Notes'] as const;
type Tab = (typeof TABS)[number];

const AUTH_TASKS = LIST_TASKS.filter(
  (t) => t.project?.title === 'Auth Overhaul' && !t.parentTask,
).map((t) => ({ ...t, project: null }));
const AUTH_NOTES = NOTES.filter((n) => n.project?.title === 'Auth Overhaul' || n.link);

const STATS = { completed: 3, inProgress: 2, notStarted: 7, overdue: 2 };
const SEGMENTS = [
  { status: TaskStatus.COMPLETED, label: 'Completed', count: STATS.completed },
  { status: TaskStatus.IN_PROGRESS, label: 'In progress', count: STATS.inProgress },
  { status: TaskStatus.NOT_STARTED, label: 'Not started', count: STATS.notStarted },
];

/** A property as a pill, for the narrow page's row: it opens the same picker. */
const propPill = (children: ReactNode, empty?: boolean) => (
  <button
    type="button"
    aria-haspopup="dialog"
    className={cx(base.control, blocks.propPill, empty && blocks.propPillEmpty)}
  >
    {children}
  </button>
);

/** The overview: the project as a document, beside the rail of its properties, progress, notes. */
function Overview({ fresh = false }: { fresh?: boolean }) {
  const project = fresh ? SAMPLE_PROJECTS[4].project : AUTH_OVERHAUL.project;
  const total = STATS.completed + STATS.inProgress + STATS.notStarted;
  const { formatRelative } = useFormat('minute');
  return (
    <div className={page.scroll}>
      <div className={page.layout}>
        <div className={page.content}>
          <div className={page.titleBlock}>
            {!fresh && (
              <div className={page.crumbs}>
                <span className={cx(base.control, blocks.propPill)}>
                  <ProviderLogo provider="linear" size={12} />
                  Linear
                </span>
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span
                className={styles.tile}
                style={{ '--tile': resolveColor(project.color) } as CSSProperties}
              >
                <Folder size={18} strokeWidth={1.75} />
              </span>
              <h1 className={page.title}>{project.title}</h1>
            </div>
            <div className={page.pillRow}>
              {propPill(
                <>
                  <ProjectStatusIcon status={project.status} size={12} />
                  {PROJECT_STATUS_LABELS[project.status]}
                </>,
              )}
              {propPill(
                fresh ? (
                  <>
                    <CalendarDays size={12} strokeWidth={1.75} />
                    Dates
                  </>
                ) : (
                  <>
                    <CalendarDays size={12} strokeWidth={1.75} />
                    Jun 1
                    <ArrowRight size={12} strokeWidth={1.75} />
                    Jul 1
                  </>
                ),
                fresh,
              )}
              {!fresh &&
                propPill(
                  <>
                    <StatusIcon status={TaskStatus.COMPLETED} size={12} />3 of 12 done
                  </>,
                )}
            </div>
          </div>
          {fresh ? (
            <div className={page.description}>
              <p className={styles.muted}>Add a description…</p>
            </div>
          ) : (
            <div className={styles.doc}>
              <EditorContent>
                <p>
                  Our web and mobile clients still use the implicit grant, and it is a finding in
                  every security review: access tokens come back in the redirect URI, where browser
                  history and scripts on the page can leak them. This project moves every
                  first-party client to the code flow with PKCE and retires the implicit grant by
                  Jul 1.
                </p>
                <h3>Done when</h3>
                <ul>
                  <li>Web, iOS and Android sign in through the code flow with PKCE (S256).</li>
                  <li>The implicit grant endpoint returns 410 and is gone from the SDK docs.</li>
                  <li>Partners have had two weeks’ notice of the change.</li>
                </ul>
                <h3>Decisions</h3>
                <ul>
                  <li>Refresh tokens rotate on every use; a reused one revokes its family.</li>
                  <li>No fallback to the implicit flow behind a flag.</li>
                </ul>
                <h3>Out of scope</h3>
                <p>
                  Third-party clients keep the implicit grant until the partner programme’s own
                  migration in Q4.
                </p>
              </EditorContent>
            </div>
          )}
        </div>

        <aside className={page.rail}>
          <div className={page.card}>
            <span className={page.cardLabel}>Properties</span>
            <dl className={blocks.props}>
              <Prop label="Status">
                <ProjectStatusIcon status={project.status} size={14} />
                {PROJECT_STATUS_LABELS[project.status]}
              </Prop>
              <Prop label="Start" empty={fresh}>
                <CalendarDays size={14} strokeWidth={1.75} />
                {fresh ? 'Add date' : 'Mon, Jun 1'}
              </Prop>
              <Prop label="Due" empty={fresh}>
                <CalendarDays size={14} strokeWidth={1.75} />
                {fresh ? 'Add date' : 'Wed, Jul 1'}
              </Prop>
              <Prop label="Colour">
                <span
                  className={blocks.dot}
                  style={{ background: resolveColor(project.color), margin: '0 3px' }}
                />
                {fresh ? 'Indigo' : 'Blue'}
              </Prop>
            </dl>
          </div>
          <div className={page.card}>
            <span className={page.cardLabel}>Progress</span>
            {fresh ? (
              <span className={styles.muted}>No tasks yet.</span>
            ) : (
              <>
                <div className={styles.figure}>
                  <span className={styles.percent}>
                    {Math.round((STATS.completed / total) * 100)}%
                  </span>
                  <span className={styles.muted}>
                    {STATS.completed} of {total} done
                  </span>
                </div>
                <div className={styles.bar} role="img" aria-label="Tasks by status">
                  {SEGMENTS.map((s) => (
                    <span
                      key={s.status}
                      style={
                        { flexGrow: s.count, '--segment': statusVar(s.status) } as CSSProperties
                      }
                    />
                  ))}
                </div>
                {SEGMENTS.map((s) => (
                  <div key={s.status} className={styles.stat}>
                    <StatusIcon status={s.status} size={12} />
                    {s.label}
                    <span>{s.count}</span>
                  </div>
                ))}
                <div className={cx(styles.stat, styles.statOverdue)}>
                  <Flag size={12} strokeWidth={1.75} />
                  {STATS.overdue} overdue
                  <ArrowRight size={12} strokeWidth={1.75} />
                </div>
              </>
            )}
          </div>
          <div className={page.card}>
            <span className={page.cardLabel}>Notes</span>
            {fresh ? (
              <span className={styles.muted}>No notes yet.</span>
            ) : (
              <>
                {AUTH_NOTES.slice(0, 3).map((note) => (
                  <div key={note.title} className={styles.stat}>
                    <FileText size={12} strokeWidth={1.75} className={styles.muted} />
                    <span className={blocks.subTitle}>{note.title}</span>
                    <span>{formatRelative(note.updatedAt)}</span>
                  </div>
                ))}
                <span className={styles.railLink}>
                  All notes <ArrowRight size={12} strokeWidth={1.75} />
                </span>
              </>
            )}
          </div>
          {!fresh && (
            <div className={page.card}>
              <span className={page.cardLabel}>Synced from Linear</span>
              <div className={page.source}>
                <ProviderLogo provider="linear" size={14} />
                Auth Overhaul
                <span className={page.sourceMeta}>3m ago</span>
              </div>
              <div className={page.cardActions}>
                <QButton variant="ghost" size="sm" icon={ArrowUpRight}>
                  Open in Linear
                </QButton>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

/** The Tasks tab: the Tasks page's list, its project left out of every row. */
function TasksTab() {
  const groups = [
    { status: TaskStatus.IN_PROGRESS, label: 'In progress' },
    { status: TaskStatus.NOT_STARTED, label: 'Not started' },
    { status: TaskStatus.COMPLETED, label: 'Completed' },
  ];
  return (
    <div className={rows.list}>
      {groups.map((g) => {
        const group = AUTH_TASKS.filter((t) => t.status === g.status);
        if (!group.length) return null;
        return (
          <Group
            key={g.label}
            glyph={<StatusIcon status={g.status} size={14} />}
            label={g.label}
            count={group.length}
          >
            {group.map((task) => (
              <QuietRow key={task.id} task={task} showProject={false} />
            ))}
          </Group>
        );
      })}
    </div>
  );
}

/** The Notes tab: the Notes page's rows, the project left out. */
function NotesTab() {
  return (
    <div className={rows.list} role="list">
      <div style={{ height: 8 }} />
      {AUTH_NOTES.map((note) => (
        <NoteRow key={note.title} note={note} showProject={false} />
      ))}
    </div>
  );
}

/** A project's page: its tabs as the views at the top, with the tab's actions at the end. */
function ProjectPage({
  tab = 'Overview',
  fresh = false,
  width,
  height,
}: {
  tab?: Tab;
  /** a project just made: no description, dates, tasks or notes */
  fresh?: boolean;
  width?: number;
  height?: number;
}) {
  return (
    <QuietWindow
      page="Projects"
      title={fresh ? 'User Interface Revamp' : 'Auth Overhaul'}
      width={width}
      height={height}
      actions={
        <>
          <QButton variant="ghost" icon={Star} label="Favorite" />
          <QButton variant="ghost" icon={Ellipsis} label="More" />
        </>
      }
    >
      <div className={styles.fill}>
        <div className={styles.pageTabs}>
          <Views
            views={TABS}
            current={tab}
            counts={fresh ? undefined : { Tasks: 12, Notes: AUTH_NOTES.length }}
            label="Project"
          />
          <span className={styles.spacer} />
          {tab === 'Tasks' && (
            <>
              <QButton icon={ListFilter}>Filter</QButton>
              <QButton icon={SlidersHorizontal}>Display</QButton>
            </>
          )}
          {tab === 'Notes' && <QButton icon={Plus}>New note</QButton>}
        </div>
        <div style={{ flex: 1, minHeight: 0 }}>
          {tab === 'Overview' && <Overview fresh={fresh} />}
          {tab === 'Tasks' && <TasksTab />}
          {tab === 'Notes' && <NotesTab />}
        </div>
      </div>
    </QuietWindow>
  );
}

/** Every project, by status (the All view), one pointed at. */
export const List: Story = {
  name: 'Projects (dark)',
  render: () => <ProjectsPage states={{ 'Auth Overhaul': 'hover' }} />,
  globals: { theme: 'dark' },
};

/** Two projects selected: every row shows its checkbox, and the selection bar floats over the list. */
export const ListSelected: Story = {
  name: 'Projects, two selected',
  render: () => (
    <ProjectsPage states={{ 'API Gateway v2': 'selected', 'Auth Overhaul': 'selected' }} />
  ),
  globals: { theme: 'dark' },
};

/** The same in the light theme. */
export const ListLight: Story = {
  name: 'Projects (light)',
  render: () => <ProjectsPage />,
  globals: { theme: 'light' },
};

/** As cards (Display › Cards): the description's first lines, the status and progress. */
export const Cards: Story = {
  name: 'Projects as cards',
  render: () => <ProjectsPage layout="cards" />,
  globals: { theme: 'dark' },
};

/** No projects yet. */
export const Empty: Story = {
  name: 'Projects, none yet',
  render: () => <ProjectsPage empty view="Active" />,
  globals: { theme: 'dark' },
};

/** A project's Overview: the document, what's next, and the rail. */
export const ProjectOverview: Story = {
  name: 'Project, overview (dark)',
  render: () => <ProjectPage />,
  globals: { theme: 'dark' },
};

/** The same in the light theme. */
export const OverviewLight: Story = {
  name: 'Project, overview (light)',
  render: () => <ProjectPage />,
  globals: { theme: 'light' },
};

/** The compact window: the rail's properties and progress as pills under the title. */
export const OverviewNarrow: Story = {
  name: 'Project, overview in a narrow window',
  render: () => <ProjectPage width={960} height={640} />,
  globals: { theme: 'dark' },
};

/** A project just made: each empty part says what goes there. */
export const OverviewNew: Story = {
  name: 'Project, just made',
  render: () => <ProjectPage fresh />,
  globals: { theme: 'dark' },
};

/** The Tasks tab: the Tasks page's list, by status. */
export const ProjectTasks: Story = {
  name: 'Project, tasks',
  render: () => <ProjectPage tab="Tasks" />,
  globals: { theme: 'dark' },
};

/** The Notes tab, in the light theme. */
export const ProjectNotes: Story = {
  name: 'Project, notes (light)',
  render: () => <ProjectPage tab="Notes" />,
  globals: { theme: 'light' },
};
