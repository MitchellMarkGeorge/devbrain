import type { Meta, StoryObj } from '@storybook/react-vite';
import type { CSSProperties, ReactNode } from 'react';
import { ProjectStatus, TaskStatus, type ProjectStats } from '@common/types';
import type { NoteId } from '@common/ids';
import { ArrowRight, Calendar, Flag, Projects, Add, Tasks } from '../../ui/icons';

// the app's own Overview styles (its column and its rail)
import page from '@renderer/features/projects/components/detail/ProjectPage.module.css';
import { ProjectOverviewSkeleton } from '@renderer/features/projects/components/detail/ProjectOverviewSkeleton';
import { Button } from '../../ui/Button';
import { ProgressRing } from '../../ui/ProgressRing';
import { DropdownMenuItem } from '../../ui/DropdownMenu';
import { EditorContent, EditorTitle } from '../../editor/EditorContent';
import { DateRange } from '../../detail/DateRange';
import { MentionsSection } from '../../detail/MentionsSection';
import { DetailSection } from '../../detail/DetailSection';
import { NoteRow } from '../../lists/NoteRow';
import { TaskRow } from '../../lists/TaskRow';
import {
  PropertyAddMenu,
  PropertyField,
  PropertyGroup,
  PropertyRail,
  PropertyList,
  PropertyRow,
  PropertyValue,
} from '../../detail/PropertyRow';
import { EntityPill } from '../../entities/EntityPill';
import { SourcePill } from '../../entities/SourcePill';
import { SyncedBadge } from '../../entities/SyncedBadge';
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
import { percentOf, TASK_STATUS_LABELS } from '../../types';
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
 * as a document (its tile and name, the description, then Up next, Notes and Mentioned in) beside
 * a rail of one Properties list: status, dates, progress (the ring, as its row and card show it),
 * the overdue tasks (only when there are some), then the Linear group. Its tasks are in the Tasks tab.
 */
export const Overview: Story = {
  render: () => (
    <OverviewFrame title="Auth Overhaul">
      <div className={page.main}>
        <div className={page.titleBlock}>
          <TitleRow color="blue" title="Auth Overhaul" />
        </div>
        <div className={page.fitted}>
          <AuthDescription />
        </div>
        <OverviewSections />
      </div>
      <aside className={page.rail} aria-label="Project details">
        <PropertyRail>
          <PropertyGroup label="Properties" heading={false}>
            <PropertyList layout="stacked">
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
              <PropertyField label="Progress">{progressPill}</PropertyField>
              <PropertyField label="Overdue">{overduePill}</PropertyField>
            </PropertyList>
          </PropertyGroup>
          <PropertyGroup label="Linear" heading={false}>
            <PropertyList layout="stacked">
              <PropertyField label="Project">
                <SourcePill provider="linear">Linear</SourcePill>
              </PropertyField>
              <PropertyField label="Synced">
                <PropertyValue>3m ago</PropertyValue>
              </PropertyField>
            </PropertyList>
          </PropertyGroup>
        </PropertyRail>
      </aside>
    </OverviewFrame>
  ),
};

type MockStats = Omit<ProjectStats, 'numOfCancelled' | 'totalTasks'>;

const MOCK_STATS: MockStats = {
  numOfCompleted: 3,
  numOfInProgress: 2,
  numOfNotStarted: 7,
  numOfOverdue: 2,
};

/**
 * Proposed: the rail's Progress as a 64px ring with the percent in it (the completed status's
 * colour, as completed tasks are what fills it), beside a row per status, each opening the Tasks tab
 * on it. The overdue tasks stay a row of their own under them, as they are among the counts above.
 */
function MockProgressGroup({ stats }: { stats: MockStats }) {
  const { numOfCompleted: done, numOfInProgress, numOfNotStarted, numOfOverdue } = stats;
  const total = done + numOfInProgress + numOfNotStarted;
  const rows = [
    [TaskStatus.COMPLETED, done, 'completed'],
    [TaskStatus.IN_PROGRESS, numOfInProgress, 'in progress'],
    [TaskStatus.NOT_STARTED, numOfNotStarted, 'not started'],
  ] as const;
  return (
    <PropertyRail density="compact" surface="none">
      <PropertyGroup label="Progress">
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-5)' }}>
          <div
            style={{ position: 'relative', display: 'grid', flex: 'none', placeItems: 'center' }}
          >
            <ProgressRing
              value={done}
              total={total}
              size={64}
              stroke={5}
              color="var(--status-completed)"
            />
            <span
              aria-hidden
              style={{
                position: 'absolute',
                color: 'var(--foreground)',
                font: 'var(--font-weight-medium) var(--text-sm) / var(--text-sm-leading) var(--font-sans)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {percentOf(done, total)}%
            </span>
          </div>
          <PropertyList values="plain" names="hidden">
            {rows.map(([status, count, label]) => (
              <PropertyField key={status} label={TASK_STATUS_LABELS[status]}>
                <EntityPill interactive glyph={<StatusIcon status={status} size={16} decorative />}>
                  {count} {label}
                </EntityPill>
              </PropertyField>
            ))}
          </PropertyList>
        </div>
        {numOfOverdue > 0 && (
          <PropertyList values="plain" names="hidden">
            <PropertyField label="Overdue">
              <EntityPill interactive glyph={Flag} tone="overdue">
                {numOfOverdue} overdue
              </EntityPill>
            </PropertyField>
          </PropertyList>
        )}
      </PropertyGroup>
    </PropertyRail>
  );
}

/** The rail's Progress as the app has it now, to compare. */
function CurrentProgressGroup() {
  return (
    <PropertyRail density="compact" surface="none">
      <PropertyGroup label="Progress">
        <PropertyList values="plain" names="hidden">
          <PropertyField label="Progress">{progressPill}</PropertyField>
          <PropertyField label="Overdue">
            <EntityPill interactive glyph={Flag} tone="overdue">
              2 overdue
            </EntityPill>
          </PropertyField>
        </PropertyList>
      </PropertyGroup>
    </PropertyRail>
  );
}

/** The rail as the app draws it, flush to the page, around the Progress group given. */
function MockRail({ progress }: { progress: ReactNode }) {
  return (
    <aside className={page.rail} aria-label="Project details">
      <div className={page.railCards}>
        <PropertyRail density="compact" surface="none">
          <PropertyGroup label="Properties">
            <PropertyList values="plain" names="hidden">
              <PropertyField label="Status">{statusPill(ProjectStatus.ACTIVE)}</PropertyField>
              <PropertyField label="Dates">
                <EntityPill interactive glyph={Calendar}>
                  Jun 1 → Jul 1
                </EntityPill>
              </PropertyField>
            </PropertyList>
          </PropertyGroup>
        </PropertyRail>
        {progress}
        <PropertyRail density="compact" surface="none">
          <PropertyGroup label="Synced from Linear">
            <div className={page.railSource}>
              <SourcePill provider="linear">Linear</SourcePill>
              <span className={page.railSourceNote}>3m ago</span>
            </div>
          </PropertyGroup>
        </PropertyRail>
      </div>
    </aside>
  );
}

/** Proposed, not in the app: the Overview with progress as a ring and a row per status. */
export const OverviewProgressRing: Story = {
  name: 'Overview, progress ring (proposal)',
  render: () => (
    <OverviewFrame title="Auth Overhaul">
      <div className={page.main}>
        <div className={page.titleBlock}>
          <TitleRow color="blue" title="Auth Overhaul" />
        </div>
        <div className={page.fitted}>
          <AuthDescription />
        </div>
        <OverviewSections />
      </div>
      <MockRail progress={<MockProgressGroup stats={MOCK_STATS} />} />
    </OverviewFrame>
  ),
};

/** The proposal beside the rail as it is now, and at none done, all done and large counts. */
export const ProgressRingStates: Story = {
  name: 'Progress ring states (proposal)',
  render: () => {
    const stats = (done: number, doing: number, todo: number, overdue = 0): MockStats => ({
      numOfCompleted: done,
      numOfInProgress: doing,
      numOfNotStarted: todo,
      numOfOverdue: overdue,
    });
    const states: [string, ReactNode][] = [
      ['Now', <CurrentProgressGroup key="now" />],
      ['Proposed', <MockProgressGroup key="new" stats={MOCK_STATS} />],
      ['None completed', <MockProgressGroup key="none" stats={stats(0, 2, 4)} />],
      ['All completed', <MockProgressGroup key="all" stats={stats(12, 0, 0)} />],
      ['Large counts', <MockProgressGroup key="large" stats={stats(128, 14, 106, 11)} />],
    ];
    return (
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, var(--detail-rail-width))',
          gap: 'var(--space-12)',
          padding: 'var(--space-8)',
        }}
      >
        {states.map(([label, progress]) => (
          <div
            key={label}
            style={{ display: 'grid', alignContent: 'start', gap: 'var(--space-4)' }}
          >
            <strong style={{ font: 'var(--font-weight-medium) var(--text-xs) var(--font-sans)' }}>
              {label}
            </strong>
            {progress}
          </div>
        ))}
      </div>
    );
  },
};

/**
 * The Overview on a narrow page (960 wide): no rail; its properties are pill rows under the name,
 * the dates as one range, progress and the overdue tasks, then where it comes from and what
 * mentions it.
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
              {progressPill}
              {overduePill}
            </>
          }
          links={
            <>
              <SyncedBadge state="synced" provider="linear">
                Linear
              </SyncedBadge>
            </>
          }
          addItems={[]}
        />
        <AuthDescription />
      </div>
    </OverviewFrame>
  ),
};

/** A project just made: the description's placeholder, no tasks, and "+ Add" for its dates and Move tasks here. */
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
        <PropertyRail>
          <PropertyGroup label="Properties" heading={false}>
            <PropertyList layout="stacked">
              <PropertyField label="Status">{statusPill(ProjectStatus.NOT_STARTED)}</PropertyField>
              <PropertyField label="Progress">
                <PropertyValue className={page.empty}>No tasks</PropertyValue>
              </PropertyField>
            </PropertyList>
            <div className={page.railAdd}>
              <PropertyAddMenu items={ADD_ITEMS} />
            </div>
          </PropertyGroup>
        </PropertyRail>
      </aside>
    </OverviewFrame>
  ),
};

/**
 * A project whose page is slow to load (its loading state): the tabs, the header and the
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
            { value: 'tasks', label: 'Tasks' },
            { value: 'notes', label: 'Notes' },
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

// the Overview's open tasks and latest notes, without their project (every one is this project's)
const UP_NEXT = LIST_TASKS.filter(
  (task) =>
    task.project?.title === 'Auth Overhaul' &&
    !task.parentTask &&
    (task.status === TaskStatus.IN_PROGRESS || task.status === TaskStatus.NOT_STARTED),
)
  .sort(
    (a, b) =>
      Number(b.status === TaskStatus.IN_PROGRESS) - Number(a.status === TaskStatus.IN_PROGRESS),
  )
  .slice(0, 3)
  .map((task) => ({ ...task, project: null }));

/**
 * The sections under the description, as a task's page has them: Up next (three open tasks, in
 * progress first, as Home's compact rows), Notes (the three edited last) and Mentioned in.
 */
function OverviewSections() {
  const tabLink = (label: string) => (
    <Button size="sm" variant="ghost">
      {label}
      <Icon icon={ArrowRight} size={12} />
    </Button>
  );
  return (
    <>
      <DetailSection
        title="Up next"
        count={9}
        spacing="page"
        tone="quiet"
        action={tabLink('All tasks')}
      >
        <div role="grid" aria-label="Up next" className={page.sectionRows}>
          {UP_NEXT.map((task) => (
            <TaskRow key={task.id} task={task} compact showProject={false} />
          ))}
        </div>
      </DetailSection>
      <DetailSection title="Notes" spacing="page" tone="quiet" action={tabLink('All notes')}>
        <div role="grid" aria-label="Notes" className={page.sectionRows}>
          {NOTE_ROWS.slice(0, 3).map((note) => (
            <NoteRow key={note.id} note={{ ...note, project: null }} compact />
          ))}
        </div>
      </DetailSection>
      <MentionsSection mentions={SAMPLE_MENTIONS.slice(0, 2)} tone="quiet" spacing="page" />
    </>
  );
}

const ADD_ITEMS = [
  { key: 'start', label: 'Start date', icon: Calendar },
  { key: 'due', label: 'Due date', icon: Calendar },
  { key: 'tasks', label: 'Move tasks here', icon: Tasks },
];

// progress as the project's row and card show it, and the overdue tasks, only when there are some
const progressPill = (
  <EntityPill interactive glyph={<ProgressRing value={3} total={12} size={12} />}>
    3 of 12 · 25%
  </EntityPill>
);
const overduePill = (
  <EntityPill interactive glyph={Flag} tone="overdue">
    2 tasks
  </EntityPill>
);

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
