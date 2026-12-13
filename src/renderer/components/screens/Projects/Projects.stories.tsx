import type { Meta, StoryObj } from '@storybook/react-vite';
import type { CSSProperties, ReactNode } from 'react';
import { TaskStatus } from '@common/types';
import type { NoteId } from '@common/ids';
import { ArrowRight, Notes, Flag, Projects, Add } from '../../ui/icons';

// the app's own Overview styles (its two columns and the rail's cards)
import page from '@renderer/features/projects/components/detail/ProjectPage.module.css';
import { ProjectOverviewSkeleton } from '@renderer/features/projects/components/detail/ProjectOverviewSkeleton';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { DropdownMenuItem } from '../../ui/DropdownMenu';
import { EditorContent } from '../../editor/EditorContent';
import { Icon } from '../../ui/Icon';
import { Skeleton } from '../../ui/Skeleton';
import { PageContent, PageFavoriteButton, PageMenuButton, PageToolbar } from '../../shell/Page';
import { CardGrid } from '../../shell/CardGrid';
import { ToggleGroup } from '../../ui/ToggleGroup';
import { GroupHeading } from '../../lists/GroupHeading';
import { TaskList } from '../../lists/TaskList';
import { NoteList } from '../../lists/NoteList';
import { LIST_TASKS } from '../Tasks/data';
import { NOTES as SAMPLE_NOTES } from '../Notes/data';
import { statusVar, TASK_STATUS_LABELS } from '../../types';
import { ScreenFrame } from '../Shell/AppFrame';
import { DemoHeader, DemoToolbarEnd } from '../../lists/ListToolbar/fixtures';
import { ProjectCard } from '../../projects/ProjectCard';
import { AUTH_OVERHAUL, SAMPLE_PROJECTS } from '../../projects/ProjectCard/fixtures';
import { ProjectHeader } from '../../projects/ProjectHeader';
import { StatusIcon } from '../../entities/StatusIcon';

const meta = {
  title: 'Screens/Projects/Projects',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Projects page as cards (Display › Cards), under the views' header. */
export const Cards: Story = {
  render: () => (
    <ScreenFrame page="Projects" title="Projects">
      <DemoHeader list="projects" layout="cards" />
      <PageContent layout="grid">
        <CardGrid gap="md">
          {SAMPLE_PROJECTS.slice(0, 5).map((sample) => (
            <ProjectCard key={sample.project.title} {...sample} />
          ))}
        </CardGrid>
      </PageContent>
    </ScreenFrame>
  ),
};

/**
 * A project's Overview as the app draws it: the project as a document (its header, with the
 * description as the page's body) beside a rail of its progress and latest notes. Its tasks are
 * in the Tasks tab, not listed here. Replaces Figma "Project (overview)" (7159:12540).
 */
export const Overview: Story = {
  render: () => (
    <OverviewFrame title="Auth Overhaul">
      <div className={page.main}>
        <ProjectHeader
          project={AUTH_OVERHAUL.project}
          meta="9 days left"
          icon={<Tile color="blue" />}
          description={
            <EditorContent>
              <p>
                Our web and mobile clients still use the implicit grant, and it is a finding in
                every security review: access tokens come back in the redirect URI, where browser
                history and scripts on the page can leak them. This project moves every first-party
                client to the code flow with PKCE and retires the implicit grant by Jul 1.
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
            </EditorContent>
          }
        />
      </div>
      <aside className={page.rail} aria-label="Project at a glance">
        <ProgressCard stats={{ completed: 3, inProgress: 2, notStarted: 7, overdue: 2 }} />
        <RailCard
          title="Notes"
          action={<Button size="icon-sm" variant="ghost" icon={Add} aria-label="New note" />}
        >
          <ul className={page.notes}>
            {NOTES.map((note) => (
              <li key={note.title}>
                <button type="button">
                  <Icon icon={Notes} size={14} />
                  <span className={page.noteTitle}>{note.title}</span>
                  <span className={page.noteTime}>{note.edited}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className={page.railLink}>
            All notes
            <Icon icon={ArrowRight} size={12} />
          </button>
        </RailCard>
      </aside>
    </OverviewFrame>
  ),
};

/** A project just made: the description's placeholder, no tasks ("Move Tasks Here") and no notes. */
export const OverviewEmpty: Story = {
  render: () => (
    <OverviewFrame title="Billing Revamp">
      <div className={page.main}>
        <ProjectHeader
          project={SAMPLE_PROJECTS[4].project}
          icon={<Tile color="indigo" />}
          description={<p style={{ color: 'var(--muted-foreground)' }}>Add a description…</p>}
        />
      </div>
      <aside className={page.rail} aria-label="Project at a glance">
        <ProgressCard />
        <RailCard
          title="Notes"
          action={<Button size="icon-sm" variant="ghost" icon={Add} aria-label="New note" />}
        >
          <p className={page.quiet}>No notes in this project yet.</p>
        </RailCard>
      </aside>
    </OverviewFrame>
  ),
};

/**
 * A project whose page is slow to load (the route's pending page): the tabs, the header and the
 * rail's cards as skeletons, each where it will be.
 */
export const OverviewLoading: Story = {
  render: () => (
    <ScreenFrame page="Projects" title="Projects">
      <div style={{ display: 'flex', flex: 1, flexDirection: 'column', minHeight: 0 }}>
        <PageToolbar
          className={page.tabsBar}
          aria-hidden
          start={
            <div className={page.pendingTabs}>
              {[72, 64, 64].map((width, index) => (
                <Skeleton key={index} width={width} height={28} />
              ))}
            </div>
          }
        />
        <ProjectOverviewSkeleton />
      </div>
    </ScreenFrame>
  ),
};

/**
 * The project's tabs as the list pages' views, the current one on the control surface, with the
 * tab's actions at the row's end: Filter and Display on Tasks, New note on Notes.
 */
function ProjectTabsRow({ tab }: { tab: 'overview' | 'tasks' | 'notes' }) {
  return (
    <PageToolbar
      className={page.tabsBar}
      start={
        <ToggleGroup
          variant="views"
          aria-label="Project"
          defaultValue={tab}
          items={[
            { value: 'overview', label: 'Overview' },
            { value: 'tasks', label: 'Tasks', count: 12 },
            { value: 'notes', label: 'Notes', count: 3 },
          ]}
        />
      }
      end={
        tab === 'tasks' ? (
          <DemoToolbarEnd list="tasks" compact groupBy="status" />
        ) : tab === 'notes' ? (
          <Button icon={Add}>New note</Button>
        ) : undefined
      }
    />
  );
}

/** The project's frame on its Tasks or Notes tab: the tabs' row over the tab's list. */
function TabFrame({ tab, children }: { tab: 'tasks' | 'notes'; children: ReactNode }) {
  return (
    <ScreenFrame
      page="Projects"
      title="Auth Overhaul"
      actions={
        <>
          <PageFavoriteButton favorite={false} />
          <PageMenuButton>
            <DropdownMenuItem>Move to trash</DropdownMenuItem>
          </PageMenuButton>
        </>
      }
    >
      <ProjectTabsRow tab={tab} />
      <PageContent layout="list">{children}</PageContent>
    </ScreenFrame>
  );
}

/** The Tasks tab: the Tasks page's list by status, each row without its project. */
export const TasksTab: Story = {
  name: 'Tasks tab',
  render: () => (
    <TabFrame tab="tasks">
      <TaskList
        aria-label="Tasks"
        showProject={false}
        groups={[TaskStatus.IN_PROGRESS, TaskStatus.NOT_STARTED, TaskStatus.COMPLETED].flatMap(
          (status) => {
            const tasks = LIST_TASKS.filter(
              (task) => task.project?.title === 'Auth Overhaul' && task.status === status,
            );
            return tasks.length === 0
              ? []
              : [
                  {
                    id: String(status),
                    heading: (
                      <GroupHeading
                        label={TASK_STATUS_LABELS[status]}
                        icon={<StatusIcon status={status} size={14} />}
                        count={tasks.length}
                      />
                    ),
                    tasks,
                  },
                ];
          },
        )}
      />
    </TabFrame>
  ),
};

/** The Notes tab: the Notes page's rows, each without its project; one selected. */
export const NotesTab: Story = {
  name: 'Notes tab',
  render: () => (
    <TabFrame tab="notes">
      <NoteList
        aria-label="Notes"
        notes={NOTE_ROWS.map((note) => ({ ...note, project: null }))}
        defaultSelected={[NOTE_ROWS[0].id]}
      />
    </TabFrame>
  ),
};

const NOTE_ROWS = SAMPLE_NOTES.filter(
  (note) => note.project?.title === 'Auth Overhaul' || note.link,
).map((note, i) => ({ ...note, id: `nte_${i}` as NoteId }));

const NOTES = [
  { title: 'PKCE design notes', edited: '2h ago' },
  { title: 'Auth provider eval matrix', edited: '3d ago' },
  { title: 'Partner notice draft', edited: '6d ago' },
];

/** The window, the project's tabs on Overview, and the Overview's two columns. */
function OverviewFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ScreenFrame
      page="Projects"
      title={title}
      actions={
        <>
          <PageFavoriteButton favorite={false} />
          <PageMenuButton>
            <DropdownMenuItem>Move to trash</DropdownMenuItem>
          </PageMenuButton>
        </>
      }
    >
      <div style={{ display: 'flex', flex: 1, flexDirection: 'column', minHeight: 0 }}>
        <ProjectTabsRow tab="overview" />
        <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '32px 32px 64px' }}>
          <div className={page.layout}>{children}</div>
        </div>
      </div>
    </ScreenFrame>
  );
}

/** The header's tile: the folder in the project's colour on a tint of it. */
function Tile({ color }: { color: string }) {
  return (
    <span className={page.tile} style={{ '--tile': `var(--swatch-${color})` } as CSSProperties}>
      <Icon icon={Projects} size={20} />
    </span>
  );
}

function RailCard({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className={page.railCard} render={<section aria-label={title} />}>
      <header className={page.railHead}>
        <h2 className={page.railTitle}>{title}</h2>
        {action}
      </header>
      {children}
    </Card>
  );
}

const SEGMENTS = [
  { status: TaskStatus.COMPLETED, label: 'Completed', key: 'completed' },
  { status: TaskStatus.IN_PROGRESS, label: 'In progress', key: 'inProgress' },
  { status: TaskStatus.NOT_STARTED, label: 'Not started', key: 'notStarted' },
] as const;

/** Progress, with "+" for a new task; with no tasks, "Move Tasks Here". */
function ProgressCard({
  stats,
}: {
  stats?: { completed: number; inProgress: number; notStarted: number; overdue: number };
}) {
  const total = stats ? stats.completed + stats.inProgress + stats.notStarted : 0;
  return (
    <RailCard
      title="Progress"
      action={<Button size="icon-sm" variant="ghost" icon={Add} aria-label="New task" />}
    >
      {!stats ? (
        <div>
          <p className={page.quiet}>No tasks in this project yet.</p>
          <Button size="sm" className={page.moveHere}>
            Move Tasks Here
          </Button>
        </div>
      ) : (
        <>
          <div className={page.progressFigure}>
            <span className={page.percent}>
              {Math.round((stats.completed / total) * 100)}
              <span className={page.percentSign}>%</span>
            </span>
            <span className={page.quiet}>
              {stats.completed} of {total} tasks done
            </span>
          </div>
          <div className={page.bar} role="img" aria-label="Tasks by status">
            {SEGMENTS.map((segment) => (
              <span
                key={segment.status}
                style={
                  {
                    flexGrow: stats[segment.key],
                    '--segment': statusVar(segment.status),
                  } as CSSProperties
                }
              />
            ))}
          </div>
          <ul className={page.statRows}>
            {SEGMENTS.map((segment) => (
              <li key={segment.status}>
                <button type="button">
                  <StatusIcon status={segment.status} size={12} />
                  <span>{segment.label}</span>
                  <span className={page.statCount}>{stats[segment.key]}</span>
                </button>
              </li>
            ))}
            <li>
              <button type="button" data-tone="overdue">
                <Icon icon={Flag} size={12} />
                <span>{stats.overdue} overdue</span>
                <Icon icon={ArrowRight} size={12} className={page.statCount} />
              </button>
            </li>
          </ul>
        </>
      )}
    </RailCard>
  );
}
