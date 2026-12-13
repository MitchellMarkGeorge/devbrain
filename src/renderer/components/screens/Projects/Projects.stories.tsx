import type { Meta, StoryObj } from '@storybook/react-vite';
import type { CSSProperties, ReactNode } from 'react';
import { ProjectStatus, TaskStatus } from '@common/types';
import type { NoteId } from '@common/ids';
import { ArrowRight, Calendar, Notes, Flag, Projects, Add, Tasks } from '../../ui/icons';

// the app's own Overview styles (its column and its rail)
import page from '@renderer/features/projects/components/detail/ProjectPage.module.css';
import { ProjectOverviewSkeleton } from '@renderer/features/projects/components/detail/ProjectOverviewSkeleton';
import { Button } from '../../ui/Button';
import { DropdownMenuItem } from '../../ui/DropdownMenu';
import { EditorContent, EditorTitle } from '../../editor/EditorContent';
import { DateRange } from '../../detail/DateRange';
import { PillPopover } from '../../detail/PillPopover';
import { MentionsPill } from '../../detail/MentionsSection';
import {
  PropertyAddMenu,
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyRow,
  PropertyValue,
} from '../../detail/PropertyRow';
import { EntityPill } from '../../entities/EntityPill';
import { SourcePill } from '../../entities/SourcePill';
import { SyncedBadge } from '../../entities/SyncedBadge';
import { ProjectGlyph } from '../../entities/ProjectPicker';
import { PROJECT_STATUS_LABELS, ProjectStatusIcon } from '../../entities/ProjectStatusIcon';
import { SAMPLE_MENTIONS } from '../../lists/MentionRow/fixtures';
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
import { SAMPLE_PROJECTS } from '../../projects/ProjectCard/fixtures';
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
 * A project's Overview as the app draws it on a wide page, laid out as a task's page: the project
 * as a document (its tile and name, what mentions it, the description as the page's body) beside
 * a rail of plain groups: Properties, Progress (each row opening the Tasks tab on its tasks), the
 * three latest notes and, for a synced project, Linear. Its tasks are in the Tasks tab.
 */
export const Overview: Story = {
  render: () => (
    <OverviewFrame title="Auth Overhaul">
      <div className={page.main}>
        <div className={page.titleBlock}>
          <TitleRow color="blue" title="Auth Overhaul" />
          <div className={page.links}>
            <MentionsPill mentions={SAMPLE_MENTIONS.slice(0, 2)} />
          </div>
        </div>
        <AuthDescription />
      </div>
      <aside className={page.rail} aria-label="Project details">
        <div className={page.railGroups}>
          <PropertyGroup label="Properties">
            <PropertyList>
              <PropertyField label="Status">{statusPill(ProjectStatus.ACTIVE)}</PropertyField>
              <PropertyField label="Start">
                <EntityPill interactive glyph={Calendar}>
                  Jun 1
                </EntityPill>
              </PropertyField>
              <PropertyField label="Due">
                <EntityPill interactive glyph={Calendar}>
                  Jul 1
                </EntityPill>
              </PropertyField>
              <PropertyField label="Time left">
                <PropertyValue>9 days left</PropertyValue>
              </PropertyField>
              <PropertyField label="Colour">
                <EntityPill interactive glyph={<ProjectGlyph color="blue" />}>
                  Blue
                </EntityPill>
              </PropertyField>
            </PropertyList>
          </PropertyGroup>
          <PropertyGroup label="Progress">
            <Progress stats={STATS} />
          </PropertyGroup>
          <PropertyGroup label="Notes">
            <RailNotes />
          </PropertyGroup>
          <PropertyGroup label="Linear">
            <PropertyList>
              <PropertyField label="Project">
                <SourcePill provider="linear">Linear</SourcePill>
              </PropertyField>
              <PropertyField label="Synced">
                <PropertyValue>3m ago</PropertyValue>
              </PropertyField>
            </PropertyList>
          </PropertyGroup>
        </div>
      </aside>
    </OverviewFrame>
  ),
};

/**
 * The Overview on a narrow page (960 wide): no rail; its properties are pill rows under the name,
 * the dates as one range and Progress a pill that opens its rows, then where it comes from, what
 * mentions it and how long is left.
 */
export const OverviewNarrow: Story = {
  name: 'Overview, narrow',
  render: () => (
    <OverviewFrame title="Auth Overhaul" width={960} height={640}>
      <div className={page.main}>
        <div className={page.titleBlock}>
          <TitleRow color="blue" title="Auth Overhaul" />
        </div>
        <PropertyRow
          properties={
            <>
              {statusPill(ProjectStatus.ACTIVE)}
              <DateRange start="Jun 1" due="Jul 1" startPrompt={false} />
              <PillPopover glyph={Tasks} label="3 of 12 done" heading="Progress">
                <div className={page.progressPopover}>
                  <Progress stats={STATS} />
                </div>
              </PillPopover>
            </>
          }
          links={
            <>
              <SyncedBadge state="synced" provider="linear">
                Linear
              </SyncedBadge>
              <MentionsPill mentions={SAMPLE_MENTIONS.slice(0, 2)} />
            </>
          }
          note="9 days left"
          addItems={[]}
        />
        <AuthDescription />
      </div>
    </OverviewFrame>
  ),
};

/** A project just made: the description's placeholder, "+ Add" for its dates, no tasks or notes. */
export const OverviewEmpty: Story = {
  render: () => (
    <OverviewFrame title="Billing Revamp">
      <div className={page.main}>
        <div className={page.titleBlock}>
          <TitleRow color="indigo" title="Billing Revamp" />
        </div>
        <p style={{ margin: 0, color: 'var(--placeholder-foreground)' }}>Add a description…</p>
      </div>
      <aside className={page.rail} aria-label="Project details">
        <div className={page.railGroups}>
          <PropertyGroup label="Properties">
            <PropertyList>
              <PropertyField label="Status">{statusPill(ProjectStatus.NOT_STARTED)}</PropertyField>
              <PropertyField label="Colour">
                <EntityPill interactive glyph={<ProjectGlyph color="indigo" />}>
                  Indigo
                </EntityPill>
              </PropertyField>
            </PropertyList>
            <div className={page.railAdd}>
              <PropertyAddMenu items={DATE_ITEMS} />
            </div>
          </PropertyGroup>
          <PropertyGroup label="Progress">
            <Progress />
          </PropertyGroup>
          <PropertyGroup label="Notes">
            <p className={page.quiet}>No notes yet.</p>
          </PropertyGroup>
        </div>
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

const STATS = { completed: 3, inProgress: 2, notStarted: 7, overdue: 2 };

const DATE_ITEMS = [
  { key: 'start', label: 'Start date', icon: Calendar },
  { key: 'due', label: 'Due date', icon: Calendar },
];

const statusPill = (status: ProjectStatus) => (
  <EntityPill interactive glyph={<ProjectStatusIcon status={status} size={12} />}>
    {PROJECT_STATUS_LABELS[status]}
  </EntityPill>
);

/** The window, the project's tabs on Overview, and the Overview's column (and rail). */
function OverviewFrame({
  title,
  width,
  height,
  children,
}: {
  title: string;
  width?: number;
  height?: number;
  children: ReactNode;
}) {
  return (
    <ScreenFrame
      page="Projects"
      title={title}
      width={width}
      height={height}
      actions={
        <>
          <PageFavoriteButton favorite={false} />
          <PageMenuButton>
            <DropdownMenuItem>Move to trash</DropdownMenuItem>
          </PageMenuButton>
        </>
      }
    >
      <ProjectTabsRow tab="overview" />
      <div className={page.overview} style={{ overflow: 'auto' }}>
        <div className={page.overviewContent}>
          <div className={page.layout}>{children}</div>
        </div>
      </div>
    </ScreenFrame>
  );
}

/** The project's tile (its folder in its colour on a tint of it) beside its name. */
function TitleRow({ color, title }: { color: string; title: string }) {
  return (
    <div className={page.titleRow}>
      <span className={page.tile} style={{ '--tile': `var(--swatch-${color})` } as CSSProperties}>
        <Icon icon={Projects} size={20} />
      </span>
      <EditorTitle size="page">{title}</EditorTitle>
    </div>
  );
}

function AuthDescription() {
  return (
    <EditorContent>
      <p>
        Our web and mobile clients still use the implicit grant, and it is a finding in every
        security review: access tokens come back in the redirect URI, where browser history and
        scripts on the page can leak them. This project moves every first-party client to the code
        flow with PKCE and retires the implicit grant by Jul 1.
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
  );
}

function RailNotes() {
  return (
    <>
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
    </>
  );
}

const SEGMENTS = [
  { status: TaskStatus.COMPLETED, label: 'Completed', key: 'completed' },
  { status: TaskStatus.IN_PROGRESS, label: 'In progress', key: 'inProgress' },
  { status: TaskStatus.NOT_STARTED, label: 'Not started', key: 'notStarted' },
] as const;

/** Progress: the percent, "N of M done", the bar, a row per status and the overdue; or none yet. */
function Progress({
  stats,
}: {
  stats?: { completed: number; inProgress: number; notStarted: number; overdue: number };
}) {
  if (!stats) {
    return (
      <div className={page.progress}>
        <p className={page.quiet}>No tasks yet.</p>
        <Button size="sm" className={page.moveHere}>
          Move tasks here
        </Button>
      </div>
    );
  }
  const total = stats.completed + stats.inProgress + stats.notStarted;
  return (
    <div className={page.progress}>
      <div className={page.progressFigure}>
        <span className={page.percent}>
          {Math.round((stats.completed / total) * 100)}
          <span className={page.percentSign}>%</span>
        </span>
        <span className={page.quiet}>
          {stats.completed} of {total} done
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
    </div>
  );
}
