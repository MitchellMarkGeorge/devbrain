import type { Meta, StoryObj } from '@storybook/react-vite';
import type { CSSProperties, ReactNode } from 'react';
import { TaskStatus } from '@common/types';
import {
  ArrowRight,
  CircleCheck,
  FileText,
  Flag,
  Folder,
  LayoutDashboard,
  LayoutGrid,
  Plus,
} from 'lucide-react';
// the app's own Overview styles (its two columns and the rail's cards)
import page from '@renderer/features/projects/components/detail/ProjectPage.module.css';
import { ProjectOverviewSkeleton } from '@renderer/features/projects/components/detail/ProjectOverviewSkeleton';
import { Breadcrumb } from '../../ui/Breadcrumb';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { DropdownMenuItem } from '../../ui/DropdownMenu';
import { EditorContent } from '../../editor/EditorContent';
import { Icon } from '../../ui/Icon';
import { Skeleton } from '../../ui/Skeleton';
import { PageFavoriteButton, PageMenuButton } from '../../shell/Page';
import { Tabs, TabsList, TabsTab } from '../../ui/Tabs';
import { statusVar } from '../../types';
import { ScreenFrame } from '../Shell/AppFrame';
import { DemoToolbarEnd, DemoToolbarStart } from '../../lists/ListToolbar/fixtures';
import { ProjectCard } from '../../projects/ProjectCard';
import { AUTH_OVERHAUL, SAMPLE_PROJECTS } from '../../projects/ProjectCard/fixtures';
import { ProjectHeader } from '../../projects/ProjectHeader';
import { StatusIcon } from '../../entities/StatusIcon';
import { AppFrame, PageHeader, Spacer } from '../Calendar/AppFrame';

const meta = {
  title: 'Screens/Projects/Projects',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const crumbHeader = { height: 48, borderBottom: 0 } as const;
const crumbTitle = { font: 'inherit', letterSpacing: 'normal' } as const;

/** Figma "Projects (cards)" (7158:15487) */
export const Cards: Story = {
  render: () => (
    <AppFrame page="Projects">
      <PageHeader
        style={crumbHeader}
        title={
          <span style={crumbTitle}>
            <Breadcrumb
              items={[
                { label: 'Projects', href: '#' },
                { label: 'Cards', icon: LayoutGrid },
              ]}
            />
          </span>
        }
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 24px 12px' }}>
        <DemoToolbarStart list="projects" />
        <Spacer />
        <DemoToolbarEnd list="projects" layout="cards" />
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
          gap: 16,
          padding: '4px 24px 24px',
          alignContent: 'start',
        }}
      >
        {SAMPLE_PROJECTS.slice(0, 5).map((sample) => (
          <ProjectCard key={sample.project.title} {...sample} />
        ))}
      </div>
    </AppFrame>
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
          action={<Button size="icon-xs" variant="ghost" icon={Plus} aria-label="New note" />}
        >
          <ul className={page.notes}>
            {NOTES.map((note) => (
              <li key={note.title}>
                <button type="button">
                  <Icon icon={FileText} size={14} />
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
          description={<p style={{ color: 'var(--subtle-foreground)' }}>Add a description…</p>}
        />
      </div>
      <aside className={page.rail} aria-label="Project at a glance">
        <ProgressCard />
        <RailCard
          title="Notes"
          action={<Button size="icon-xs" variant="ghost" icon={Plus} aria-label="New note" />}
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
        <div className={page.tabsBar} aria-hidden>
          <div className={page.pendingTabs}>
            {[96, 72, 72].map((width, index) => (
              <Skeleton key={index} width={width} height={28} />
            ))}
          </div>
        </div>
        <ProjectOverviewSkeleton />
      </div>
    </ScreenFrame>
  ),
};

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
      <Icon icon={Folder} size={20} />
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
      action={<Button size="icon-xs" variant="ghost" icon={Plus} aria-label="New task" />}
    >
      {!stats ? (
        <div>
          <p className={page.quiet}>No tasks in this project yet.</p>
          <Button size="xs" variant="outline" className={page.moveHere}>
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
