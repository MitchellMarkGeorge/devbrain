import type { CSSProperties, ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProjectStatus, TaskStatus } from '@common/types';
import {
  ArrowRight,
  CircleCheck,
  Clock,
  FileText,
  Flag,
  Folder,
  LayoutDashboard,
  Plus,
} from 'lucide-react';
// the app's own Overview styles (its two columns and rail cards), so the proposal sits in the
// layout the page has today
import page from '@renderer/features/projects/components/detail/ProjectPage.module.css';
import { DetailSection } from '../../detail/DetailSection';
import { EditorContent } from '../../editor/EditorContent';
import { StatusIcon } from '../../entities/StatusIcon';
import { HomeRow, HomeRowNote } from '../../home/HomeRow';
import { HomeCards } from '../../home/HomeSection';
import { useFormat } from '../../lib/format';
import { storyAgo, storyDay } from '../../lib/story-dates';
import { QuickAddRow } from '../../lists/QuickAddRow';
import { NoteCard } from '../../notes/NoteCard';
import { sampleNote, type SampleNote } from '../../notes/NoteCard/fixtures';
import { ProjectHeader } from '../../projects/ProjectHeader';
import { AUTH_OVERHAUL, type SampleProject } from '../../projects/ProjectCard/fixtures';
import { PageFavoriteButton, PageMenuButton } from '../../shell/Page';
import { statusVar } from '../../types';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { ColourBar } from '../../ui/ColourBar';
import { DropdownMenuItem } from '../../ui/DropdownMenu';
import { Icon } from '../../ui/Icon';
import { Tabs, TabsList, TabsTab } from '../../ui/Tabs';
import { ScreenFrame } from '../Shell/AppFrame';
import styles from './OverviewProposal.module.css';

/**
 * A proposal, not a built screen: the project's Overview without its two task lists (Open tasks,
 * Recently completed), which repeat the Tasks tab. In their place the description is the page's
 * body, "Pick up where you left off" lists what was last worked on (tasks and notes together),
 * and the latest notes are cards. The rail keeps Progress, which takes "New task", and gets
 * "What's ahead" where Notes was. Nothing here needs data the app doesn't store.
 */
const meta = {
  title: 'Screens/Projects/Overview (proposal)',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** A project with work under way. */
export const Active: Story = {
  render: () => (
    <Frame title="Auth Overhaul">
      <div className={page.main}>
        <Header project={AUTH_OVERHAUL.project} meta="9 days left">
          <EditorContent>
            <p>
              Our web and mobile clients still use the implicit grant, and it is a finding in every
              security review: access tokens come back in the redirect URI, where browser history
              and scripts on the page can leak them. This project moves every first-party client to
              the code flow with PKCE and retires the implicit grant by Jul 1.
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
        </Header>
        <DetailSection spacing="page" title="Pick up where you left off">
          <div className={styles.rows} role="table">
            {RECENT.map((item) => (
              <RecentRow key={item.title} item={item} />
            ))}
          </div>
        </DetailSection>
        <DetailSection
          spacing="page"
          title="Notes"
          count={6}
          action={<Button size="icon-xs" variant="ghost" icon={Plus} aria-label="New note" />}
        >
          <HomeCards>
            {NOTES.map((note) => (
              <NoteCard key={note.title} note={note} size="sm" onOpen={() => {}} />
            ))}
          </HomeCards>
          <button type="button" className={page.railLink} style={{ marginTop: 12 }}>
            All notes
            <Icon icon={ArrowRight} size={12} />
          </button>
        </DetailSection>
      </div>
      <aside className={page.rail} aria-label="Project at a glance">
        <Progress stats={{ completed: 3, inProgress: 2, notStarted: 7, overdue: 2 }} />
        <Ahead items={AHEAD} />
      </aside>
    </Frame>
  ),
};

/** A project just made: no description, tasks or notes yet. */
export const NewProject: Story = {
  render: () => (
    <Frame title="Billing Revamp">
      <div className={page.main}>
        <Header project={BILLING}>
          <p className={styles.placeholder}>What is this project for, and when is it done?</p>
        </Header>
        <DetailSection spacing="page" title="Pick up where you left off">
          <p className={page.sectionEmpty}>
            Nothing yet. The tasks and notes you work on in this project show up here.
          </p>
          <QuickAddRow className={page.quickAdd} />
          <Button size="xs" variant="ghost" className={page.moveHere}>
            Move Tasks Here
          </Button>
        </DetailSection>
        <DetailSection
          spacing="page"
          title="Notes"
          action={<Button size="icon-xs" variant="ghost" icon={Plus} aria-label="New note" />}
        >
          <p className={page.sectionEmpty}>No notes in this project yet.</p>
        </DetailSection>
      </div>
      <aside className={page.rail} aria-label="Project at a glance">
        <Progress />
        <Ahead
          items={[{ day: 'Jul 31', glyph: <Icon icon={Flag} size={12} />, title: 'Project due' }]}
        />
      </aside>
    </Frame>
  ),
};

const BILLING: SampleProject = {
  title: 'Billing Revamp',
  color: 'amber',
  status: ProjectStatus.NOT_STARTED,
  startDate: null,
  dueDate: storyDay(39),
  completedAt: null,
};

/** The window, the project's tabs on Overview, and the Overview's two columns. */
function Frame({ title, children }: { title: string; children: ReactNode }) {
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
      <div className={styles.page}>
        <div className={page.tabsBar}>
          <Tabs variant="ghost" className={page.tabs} defaultValue="overview">
            <TabsList aria-label="Project">
              <TabsTab value="overview" icon={LayoutDashboard}>
                Overview
              </TabsTab>
              <TabsTab value="tasks" icon={CircleCheck}>
                Tasks
              </TabsTab>
              <TabsTab value="notes" icon={FileText}>
                Notes
              </TabsTab>
            </TabsList>
          </Tabs>
        </div>
        <div className={styles.scroller}>
          <div className={page.layout}>{children}</div>
        </div>
      </div>
    </ScreenFrame>
  );
}

/** The project page's header: its tile, name, pills and how long is left, over the description. */
function Header({
  project,
  meta,
  children,
}: {
  project: SampleProject;
  meta?: string;
  children: ReactNode;
}) {
  return (
    <ProjectHeader
      project={project}
      meta={meta}
      icon={
        <span
          className={page.tile}
          style={{ '--tile': `var(--swatch-${project.color})` } as CSSProperties}
        >
          <Icon icon={Folder} size={20} />
        </span>
      }
      description={children}
    />
  );
}

interface RecentItem {
  title: string;
  /** a task's status; a note has none */
  status?: TaskStatus;
  /** what was last done to it */
  did: 'Edited' | 'Opened' | 'Completed';
  at: Date;
}

/** The project's tasks and notes by when they were last opened, edited or completed. */
const RECENT: RecentItem[] = [
  {
    title: 'Implement OAuth2 PKCE flow',
    status: TaskStatus.IN_PROGRESS,
    did: 'Edited',
    at: storyAgo(40),
  },
  { title: 'PKCE design notes', did: 'Edited', at: storyAgo(120) },
  {
    title: 'Refactor token refresh logic',
    status: TaskStatus.IN_PROGRESS,
    did: 'Opened',
    at: storyAgo(60 * 20),
  },
  {
    title: 'Validate the state parameter',
    status: TaskStatus.COMPLETED,
    did: 'Completed',
    at: storyAgo(60 * 68),
  },
  { title: 'Auth provider eval matrix', did: 'Edited', at: storyAgo(60 * 72) },
];

/** A task (its status icon) or a note, what was last done to it and when. */
function RecentRow({ item }: { item: RecentItem }) {
  const { formatRelative } = useFormat('minute');
  return (
    <HomeRow
      icon={
        item.status === undefined ? (
          <Icon icon={FileText} size={16} />
        ) : (
          <StatusIcon status={item.status} />
        )
      }
      title={item.title}
      meta={formatRelative(item.at)}
      onOpen={() => {}}
    >
      <HomeRowNote>{item.did}</HomeRowNote>
    </HomeRow>
  );
}

const NOTES: SampleNote[] = [
  sampleNote({
    title: 'PKCE design notes',
    preview: 'S256 challenge, 96-char verifier, 10-minute code TTL.',
  }),
  sampleNote({
    title: 'Auth provider eval matrix',
    updatedAt: storyAgo(60 * 72),
    preview: 'Auth0, Okta and rolling our own, against the six things we need.',
  }),
  sampleNote({
    title: 'Partner notice draft',
    updatedAt: storyAgo(60 * 24 * 6),
    preview: 'On Jul 1 the implicit grant stops working. What you need to change.',
  }),
];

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

interface Stats {
  completed: number;
  inProgress: number;
  notStarted: number;
  overdue: number;
}

const SEGMENTS = [
  { status: TaskStatus.COMPLETED, label: 'Completed', key: 'completed' },
  { status: TaskStatus.IN_PROGRESS, label: 'In progress', key: 'inProgress' },
  { status: TaskStatus.NOT_STARTED, label: 'Not started', key: 'notStarted' },
] as const;

/** Today's Progress card, with "New task" in its header now that no task list has an "Add task…" row. */
function Progress({ stats }: { stats?: Stats }) {
  const total = stats ? stats.completed + stats.inProgress + stats.notStarted : 0;
  return (
    <RailCard
      title="Progress"
      action={<Button size="icon-xs" variant="ghost" icon={Plus} aria-label="New task" />}
    >
      {!stats ? (
        <p className={page.quiet}>No tasks yet.</p>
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

interface AheadItem {
  day: string;
  today?: boolean;
  glyph: ReactNode;
  title: string;
  /** a meeting's or a scheduled task's time of day */
  time?: string;
}

/**
 * What is dated from here on: tasks due, time scheduled for a task, meetings the project's tasks
 * and notes are linked to, and the project's own due date last.
 */
const AHEAD: AheadItem[] = [
  {
    day: 'Today',
    today: true,
    glyph: <ColourBar color="green" />,
    title: 'Mitchell / Jesse 1:1',
    time: '10:30 AM',
  },
  {
    day: 'Today',
    today: true,
    glyph: <StatusIcon status={TaskStatus.NOT_STARTED} size={12} />,
    title: 'Write PKCE migration guide',
  },
  {
    day: 'Wed',
    glyph: <Icon icon={Clock} size={12} />,
    title: 'Implement OAuth2 PKCE flow',
    time: '2:00 PM',
  },
  {
    day: 'Jun 26',
    glyph: <StatusIcon status={TaskStatus.NOT_STARTED} size={12} />,
    title: 'Add PKCE end-to-end tests',
  },
  { day: 'Jul 1', glyph: <Icon icon={Flag} size={12} />, title: 'Project due' },
];

function Ahead({ items }: { items: AheadItem[] }) {
  return (
    <RailCard title="What’s ahead">
      <ul className={styles.ahead}>
        {items.map((item) => (
          <li key={item.title}>
            <button type="button">
              <span className={styles.aheadDay} data-tone={item.today ? 'today' : undefined}>
                {item.day}
              </span>
              <span className={styles.aheadGlyph}>{item.glyph}</span>
              <span className={styles.aheadTitle}>{item.title}</span>
              {item.time && <span className={styles.aheadTime}>{item.time}</span>}
            </button>
          </li>
        ))}
      </ul>
    </RailCard>
  );
}
