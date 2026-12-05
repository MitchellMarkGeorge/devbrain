import type { CSSProperties, ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProjectStatus, TaskStatus } from '@common/types';
import {
  ArrowRight,
  CircleCheck,
  Clock,
  Link2,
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
import { ProviderLogo } from '../../entities/ProviderLogo';
import { StatusIcon } from '../../entities/StatusIcon';
import { HomeRow, HomeRowNote } from '../../home/HomeRow';
import { HomeCards } from '../../home/HomeSection';
import { useFormat } from '../../lib/format';
import { storyAgo, storyDay } from '../../lib/story-dates';
import { MentionList } from '../../lists/MentionList';
import { SAMPLE_MENTIONS } from '../../lists/MentionRow/fixtures';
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
            <Brief />
          </EditorContent>
        </Header>
        <DetailSection spacing="page" title="Pick up where you left off">
          <Rows>
            {RECENT.map((item) => (
              <RecentRow key={item.title} item={item} />
            ))}
          </Rows>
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

// The four options on their own, each filling the main column where the task lists are today,
// beside today's rail (Progress and Notes), so they can be compared one at a time.

/** Option 1: the description is the page. Nothing under it; the rail is as it is today. */
export const DocumentOnly: Story = {
  name: '1 · The project as a document',
  render: () => (
    <Frame title="Auth Overhaul">
      <div className={page.main}>
        <Header project={AUTH_OVERHAUL.project} meta="9 days left">
          <EditorContent>
            <Brief />
            <h3>Open questions</h3>
            <ul>
              <li>Do the partner SDKs need a release of their own, or only new docs?</li>
              <li>How long do old refresh tokens keep working after the switch?</li>
            </ul>
            <h3>Out of scope</h3>
            <p>
              Third-party clients, and the move from session cookies to tokens on the admin site:
              both wait for the gateway work.
            </p>
          </EditorContent>
        </Header>
      </div>
      <TodaysRail />
    </Frame>
  ),
};

/**
 * Option 2: what to go back to, in three short groups: what is in progress, what else was last
 * worked on (tasks and notes together), and what is due next.
 */
export const PickUpOnly: Story = {
  name: '2 · Pick up where you left off',
  render: () => (
    <Frame title="Auth Overhaul">
      <div className={page.main}>
        <Header project={AUTH_OVERHAUL.project} meta="9 days left">
          <Summary />
        </Header>
        <DetailSection spacing="page" title="In progress" count={2}>
          <Rows>
            {RECENT.filter((item) => item.status === TaskStatus.IN_PROGRESS).map((item) => (
              <RecentRow key={item.title} item={item} />
            ))}
          </Rows>
        </DetailSection>
        <DetailSection spacing="page" title="Last worked on">
          <Rows>
            {[...RECENT, ...OLDER]
              .filter((item) => item.status !== TaskStatus.IN_PROGRESS)
              .map((item) => (
                <RecentRow key={item.title} item={item} />
              ))}
          </Rows>
        </DetailSection>
        <DetailSection spacing="page" title="Due next">
          <Rows>
            {DUE_NEXT.map((item) => (
              <DatedRow key={item.title} item={item} />
            ))}
          </Rows>
        </DetailSection>
      </div>
      <TodaysRail />
    </Frame>
  ),
};

/**
 * Option 6: the project in time. A strip from its start to its due date with today on it, then
 * what is dated, by day: what slipped, then tasks due, time scheduled for a task and the meetings
 * its tasks and notes are linked to.
 */
export const AheadOnly: Story = {
  name: '6 · What’s ahead',
  render: () => (
    <Frame title="Auth Overhaul">
      <div className={page.main}>
        <Header project={AUTH_OVERHAUL.project} meta="9 days left">
          <Summary />
        </Header>
        <Timeline />
        {AGENDA.map((group) => (
          <DetailSection key={group.title} spacing="page" title={group.title}>
            <Rows>
              {group.items.map((item) => (
                <DatedRow key={item.title} item={item} />
              ))}
            </Rows>
          </DetailSection>
        ))}
      </div>
      <TodaysRail />
    </Frame>
  ),
};

/**
 * Option 7: what the project points at. Pull requests come from its tasks' pull request links
 * (the app stores the link only, so a row can name the repository and number, not the title or
 * whether it merged); Mentioned in is what links to the project. Links would be new: a project has
 * nowhere to keep one today.
 */
export const ResourcesOnly: Story = {
  name: '7 · Resources',
  render: () => (
    <Frame title="Auth Overhaul">
      <div className={page.main}>
        <Header project={AUTH_OVERHAUL.project} meta="9 days left">
          <Summary />
        </Header>
        <DetailSection spacing="page" title="Pull requests" count={PULL_REQUESTS.length}>
          <Rows>
            {PULL_REQUESTS.map((pr) => (
              <HomeRow
                key={pr.ref}
                icon={<ProviderLogo provider="github" size={16} />}
                title={pr.ref}
                onOpen={() => {}}
              >
                <StatusIcon status={pr.status} size={12} />
                <HomeRowNote>{pr.task}</HomeRowNote>
              </HomeRow>
            ))}
          </Rows>
        </DetailSection>
        <DetailSection
          spacing="page"
          title="Links"
          count={LINKS.length}
          action={<Button size="icon-xs" variant="ghost" icon={Plus} aria-label="Add link" />}
        >
          <Rows>
            {LINKS.map((link) => (
              <HomeRow
                key={link.title}
                icon={<Icon icon={Link2} size={16} />}
                title={link.title}
                onOpen={() => {}}
              >
                <HomeRowNote>{link.host}</HomeRowNote>
              </HomeRow>
            ))}
          </Rows>
        </DetailSection>
        <DetailSection spacing="page" title="Mentioned in" count={SAMPLE_MENTIONS.length}>
          {/* its rows' glyphs lined up with the rows above */}
          <div style={{ margin: '0 -8px' }}>
            <MentionList mentions={SAMPLE_MENTIONS} limit={4} onOpen={() => {}} />
          </div>
        </DetailSection>
      </div>
      <TodaysRail />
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

/** The start of the description: why the project exists, when it is done, what was decided. */
function Brief() {
  return (
    <>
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
    </>
  );
}

/** A description of a line or two, as most projects have today. */
function Summary() {
  return (
    <p>
      Move every first-party client from the implicit grant to the code flow with PKCE, and retire
      the implicit grant by Jul 1.
    </p>
  );
}

/** Home's rows, their glyphs lined up with the section's title. */
function Rows({ children }: { children: ReactNode }) {
  return (
    <div className={styles.rows} role="table">
      {children}
    </div>
  );
}

/** The rail as the app has it today: Progress, then the latest notes. */
function TodaysRail() {
  const { formatRelative } = useFormat('minute');
  return (
    <aside className={page.rail} aria-label="Project at a glance">
      <Progress stats={{ completed: 3, inProgress: 2, notStarted: 7, overdue: 2 }} />
      <RailCard
        title="Notes"
        action={<Button size="icon-xs" variant="ghost" icon={Plus} aria-label="New note" />}
      >
        <ul className={page.notes}>
          {NOTES.map((note) => (
            <li key={note.title}>
              <button type="button">
                <Icon icon={FileText} size={14} />
                <span className={page.noteTitle}>{note.title}</span>
                <span className={page.noteTime}>{formatRelative(note.updatedAt)}</span>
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
  );
}

/** What was worked on before `RECENT`, for the longer list. */
const OLDER: RecentItem[] = [
  { title: 'Partner notice draft', did: 'Edited', at: storyAgo(60 * 24 * 6) },
];

interface DatedItem {
  title: string;
  /** the glyph: a task's status icon, a meeting's colour bar, a clock for scheduled time */
  glyph: ReactNode;
  /** what the date is: "Due", "Meeting", "Scheduled" */
  kind: string;
  /** the day or time at the right */
  when: string;
  tone?: 'today' | 'overdue';
}

const task = (status: TaskStatus) => <StatusIcon status={status} />;

const DUE_NEXT: DatedItem[] = [
  {
    title: 'Refactor token refresh logic',
    glyph: task(TaskStatus.IN_PROGRESS),
    kind: 'Due',
    when: '4d overdue',
    tone: 'overdue',
  },
  {
    title: 'Write PKCE migration guide',
    glyph: task(TaskStatus.NOT_STARTED),
    kind: 'Due',
    when: 'Today',
    tone: 'today',
  },
  {
    title: 'Add PKCE end-to-end tests',
    glyph: task(TaskStatus.NOT_STARTED),
    kind: 'Due',
    when: 'Jun 26',
  },
];

/** The project's dated things, by day. */
const AGENDA: { title: string; items: DatedItem[] }[] = [
  {
    title: 'Overdue',
    items: [
      {
        title: 'Refactor token refresh logic',
        glyph: task(TaskStatus.IN_PROGRESS),
        kind: 'Due',
        when: 'Jun 18',
        tone: 'overdue',
      },
      {
        title: 'Audit token storage',
        glyph: task(TaskStatus.NOT_STARTED),
        kind: 'Due',
        when: 'Jun 19',
        tone: 'overdue',
      },
    ],
  },
  {
    title: 'Today',
    items: [
      {
        title: 'Mitchell / Jesse 1:1',
        glyph: <ColourBar color="green" />,
        kind: 'Meeting',
        when: '10:30 AM',
      },
      {
        title: 'Write PKCE migration guide',
        glyph: task(TaskStatus.NOT_STARTED),
        kind: 'Due',
        when: 'Today',
        tone: 'today',
      },
    ],
  },
  {
    title: 'This week',
    items: [
      {
        title: 'Implement OAuth2 PKCE flow',
        glyph: <Icon icon={Clock} size={16} />,
        kind: 'Scheduled Wed',
        when: '2:00 PM',
      },
      {
        title: 'Implement OAuth2 PKCE flow',
        glyph: task(TaskStatus.IN_PROGRESS),
        kind: 'Due',
        when: 'Wed',
      },
      {
        title: 'Add PKCE end-to-end tests',
        glyph: task(TaskStatus.NOT_STARTED),
        kind: 'Due',
        when: 'Fri',
      },
    ],
  },
  {
    title: 'Later',
    items: [
      {
        title: 'Rotate token signing keys',
        glyph: task(TaskStatus.NOT_STARTED),
        kind: 'Due',
        when: 'Jun 29',
      },
      {
        title: 'Remove implicit grant endpoint',
        glyph: task(TaskStatus.NOT_STARTED),
        kind: 'Due',
        when: 'Jul 1',
      },
      { title: 'Project due', glyph: <Icon icon={Flag} size={16} />, kind: '', when: 'Jul 1' },
    ],
  },
];

/** Something with a date: its glyph, what the date is, and the day or time. */
function DatedRow({ item }: { item: DatedItem }) {
  return (
    <HomeRow
      icon={item.glyph}
      title={item.title}
      meta={item.when}
      metaTone={item.tone}
      onOpen={() => {}}
    >
      {item.kind && <HomeRowNote>{item.kind}</HomeRowNote>}
    </HomeRow>
  );
}

/** Where the dated tasks fall between Jun 1 and Jul 1, as a percent of the way. */
const MARKS: { at: number; tone?: 'overdue' | 'done' }[] = [
  { at: 20, tone: 'done' },
  { at: 37, tone: 'done' },
  { at: 47, tone: 'done' },
  { at: 57, tone: 'overdue' },
  { at: 60, tone: 'overdue' },
  { at: 77 },
  { at: 83 },
  { at: 93 },
];
const TODAY_AT = 70;

/** The project from its start to its due date: the time gone filled in, a dot per dated task. */
function Timeline() {
  return (
    <div className={styles.timeline} role="img" aria-label="Jun 1 to Jul 1, 9 days left">
      <div className={styles.track}>
        <span className={styles.elapsed} style={{ width: `${TODAY_AT}%` }} />
        {MARKS.map((mark) => (
          <span
            key={mark.at}
            className={styles.mark}
            data-tone={mark.tone}
            style={{ left: `${mark.at}%` }}
          />
        ))}
        <span className={styles.today} style={{ left: `${TODAY_AT}%` }} />
      </div>
      <div className={styles.timelineLabels}>
        <span>Jun 1</span>
        <span className={styles.todayLabel} style={{ left: `${TODAY_AT}%` }}>
          Today
        </span>
        <span>Jul 1</span>
      </div>
    </div>
  );
}

/** A task's pull request link: the repository and number are all the link says. */
const PULL_REQUESTS = [
  {
    ref: 'surveymonkey/web #4821',
    task: 'Implement OAuth2 PKCE flow',
    status: TaskStatus.IN_PROGRESS,
  },
  {
    ref: 'surveymonkey/auth-service #1207',
    task: 'Refactor token refresh logic',
    status: TaskStatus.IN_PROGRESS,
  },
  {
    ref: 'surveymonkey/ios #933',
    task: 'Validate the state parameter',
    status: TaskStatus.COMPLETED,
  },
];

const LINKS = [
  { title: 'RFC 7636: Proof Key for Code Exchange', host: 'datatracker.ietf.org' },
  { title: 'Sign-in flows', host: 'figma.com' },
  { title: 'Auth service dashboard', host: 'grafana.internal' },
];
