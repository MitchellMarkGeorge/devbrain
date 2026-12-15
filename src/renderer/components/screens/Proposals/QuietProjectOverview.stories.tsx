/**
 * A proposal, not the design system: three ways to fill a project's Overview, which today is the
 * description alone beside a quiet rail. Each keeps that frame (the document column, the rail of
 * properties, progress and Linear) and adds what helps you pick the project back up, built from
 * the components the other pages use:
 *
 * - **A. Sections, as the task page:** under the description, the task page's sections: Up next
 *   (the next three open tasks), Notes (the three edited last) and Mentioned in.
 * - **B. Where you left off:** a quiet card over the description, derived from what is there: the
 *   task worked on last, the note edited last, and what is due next.
 * - **C. Recently:** under the description, a short log of the project's last week, by day: tasks
 *   done and started, notes written. Nothing to keep up: it reads what changed.
 *
 * Research behind them: Linear's project overview (a summary and properties under the title, the
 * latest update as a card over the description, milestones, an activity feed in the rail) and
 * Bonsai's (tasks by when they're due, recent activity). DevBrain is one person's, so it skips
 * what those do for a team (updates written for others, members, comments) and keeps what helps
 * you ramp back up.
 */
import type { CSSProperties, ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { NoteId } from '@common/ids';
import { ProjectStatus, TaskStatus } from '@common/types';
import page from '@renderer/features/projects/components/detail/ProjectPage.module.css';
import {
  ArrowRight,
  Calendar,
  Check,
  Edit,
  Flag,
  Notes as NotesIcon,
  Projects,
} from '../../ui/icons';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { DropdownMenuItem } from '../../ui/DropdownMenu';
import { Icon } from '../../ui/Icon';
import { ProgressRing } from '../../ui/ProgressRing';
import { ToggleGroup } from '../../ui/ToggleGroup';
import { EditorContent, EditorTitle } from '../../editor/EditorContent';
import { DetailSection } from '../../detail/DetailSection';
import { MentionsPill } from '../../detail/MentionsSection';
import {
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyValue,
} from '../../detail/PropertyRow';
import { EntityPill } from '../../entities/EntityPill';
import { PROJECT_STATUS_LABELS, ProjectStatusIcon } from '../../entities/ProjectStatusIcon';
import { SourcePill } from '../../entities/SourcePill';
import { StatusIcon } from '../../entities/StatusIcon';
import { ListRow } from '../../lists/ListRow';
import { MentionList } from '../../lists/MentionList';
import { SAMPLE_MENTIONS } from '../../lists/MentionRow/fixtures';
import { NoteRow } from '../../lists/NoteRow';
import { TaskList } from '../../lists/TaskList';
import { TaskRow } from '../../lists/TaskRow';
import { PageFavoriteButton, PageMenuButton, PageToolbar } from '../../shell/Page';
import { ScreenFrame } from '../Shell/AppFrame';
import { NOTES } from '../Notes/data';
import { LIST_TASKS } from '../Tasks/data';

const meta = {
  title: 'Proposals/Quiet/Project overview',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

// the project's tasks and notes, without their project (every one is this project's)
const TASKS = LIST_TASKS.filter((task) => task.project?.title === 'Auth Overhaul').map((task) => ({
  ...task,
  project: null,
}));
const UP_NEXT = [
  ...TASKS.filter((task) => task.status === TaskStatus.IN_PROGRESS),
  ...TASKS.filter((task) => task.status === TaskStatus.NOT_STARTED),
].slice(0, 3);
const NOTE_ROWS = NOTES.filter((note) => note.project?.title === 'Auth Overhaul' || note.link)
  .slice(0, 3)
  .map((note, i) => ({ ...note, id: `nte_overview_${i}` as NoteId, project: null }));

/** The page's frame: the tabs, then the Overview's column and its rail. */
function Overview({ children }: { children: ReactNode }) {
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
      <PageToolbar
        className={page.tabsBar}
        start={
          <ToggleGroup
            variant="views"
            aria-label="Project"
            defaultValue="overview"
            items={[
              { value: 'overview', label: 'Overview' },
              { value: 'tasks', label: 'Tasks' },
              { value: 'notes', label: 'Notes' },
            ]}
          />
        }
      />
      <div className={page.overview} style={{ overflow: 'auto' }}>
        <div className={page.overviewContent}>
          <div className={page.layout}>
            <div className={page.main}>
              <div className={page.titleBlock}>
                <div className={page.titleRow}>
                  <span
                    className={page.tile}
                    style={{ '--tile': 'var(--swatch-blue)' } as CSSProperties}
                  >
                    <Icon icon={Projects} size={20} />
                  </span>
                  <EditorTitle size="page">Auth Overhaul</EditorTitle>
                </div>
                <div className={page.links}>
                  <MentionsPill mentions={SAMPLE_MENTIONS.slice(0, 2)} />
                </div>
              </div>
              {children}
            </div>
            <aside className={page.rail} aria-label="Project details">
              <Rail />
            </aside>
          </div>
        </div>
      </div>
    </ScreenFrame>
  );
}

/** The rail as it is: one Properties list, then Linear. */
function Rail() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      <PropertyGroup label="Properties">
        <PropertyList>
          <PropertyField label="Status">
            <EntityPill
              interactive
              glyph={<ProjectStatusIcon status={ProjectStatus.ACTIVE} size={12} />}
            >
              {PROJECT_STATUS_LABELS[ProjectStatus.ACTIVE]}
            </EntityPill>
          </PropertyField>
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
          <PropertyField label="Progress">
            <EntityPill interactive glyph={<ProgressRing value={3} total={12} size={12} />}>
              3 of 12 · 25%
            </EntityPill>
          </PropertyField>
          <PropertyField label="Overdue">
            <EntityPill interactive glyph={Flag} tone="overdue">
              2 tasks
            </EntityPill>
          </PropertyField>
        </PropertyList>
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
  );
}

/** The project's description, as its editor draws it: a short brief. */
function Brief() {
  return (
    <EditorContent>
      <p>
        Our web and mobile clients still use the implicit grant, and it is a finding in every
        security review. This project moves every first-party client to the code flow with PKCE and
        retires the implicit grant by Jul 1.
      </p>
      <h3>Done when</h3>
      <ul>
        <li>Web, iOS and Android sign in through the code flow with PKCE (S256).</li>
        <li>The implicit grant endpoint returns 410 and is gone from the SDK docs.</li>
      </ul>
    </EditorContent>
  );
}

/** A section's link to its tab, at the end of its heading: "All tasks →". */
function TabLink({ children }: { children: ReactNode }) {
  return (
    <Button size="sm" variant="ghost">
      {children}
      <Icon icon={ArrowRight} size={12} />
    </Button>
  );
}

/** The project's notes as the Notes page's rows, in a section. */
function NoteRows() {
  return (
    <div role="grid" aria-label="Notes">
      {NOTE_ROWS.map((note) => (
        <NoteRow key={note.id} note={note} onSelect={() => {}} />
      ))}
    </div>
  );
}

/**
 * A. The task page's sections under the description: Up next (in progress first, then the next
 * due, three at most, as compact rows), the three notes edited last, and what mentions it. Each
 * heading links to its tab. It reads as the task page does, one document from top to bottom.
 */
export const Sections: Story = {
  name: 'A. Sections, as the task page',
  render: () => (
    <Overview>
      <Brief />
      <DetailSection title="Up next" count={9} spacing="page" action={<TabLink>All tasks</TabLink>}>
        <TaskList tasks={UP_NEXT} compact showProject={false} aria-label="Up next" />
      </DetailSection>
      <DetailSection title="Notes" count={3} spacing="page" action={<TabLink>All notes</TabLink>}>
        <NoteRows />
      </DetailSection>
      <DetailSection title="Mentioned in" count={2} spacing="page">
        <MentionList mentions={SAMPLE_MENTIONS.slice(0, 2)} />
      </DetailSection>
    </Overview>
  ),
};

/**
 * B. Where you left off: a quiet card over the description, read from what is already there, so
 * there's nothing to write: the task you worked on last, the note you edited last, and what is due
 * next. It answers "where was I?" before the brief answers "what is this?".
 */
export const LeftOff: Story = {
  name: 'B. Where you left off',
  render: () => (
    <Overview>
      <Card render={<section aria-label="Where you left off" />} style={{ gap: 4, padding: 8 }}>
        <div
          style={{
            padding: '4px 8px',
            color: 'var(--placeholder-foreground)',
            font: 'var(--font-weight-medium) var(--text-xs) / var(--text-xs-leading) var(--font-sans)',
          }}
        >
          Where you left off
        </div>
        <div role="grid" aria-label="Where you left off">
          <TaskRow task={UP_NEXT[0]} showProject={false} compact onSelect={() => {}} />
          <NoteRow note={NOTE_ROWS[0]} onSelect={() => {}} />
          <TaskRow
            task={{ ...UP_NEXT[1], status: TaskStatus.NOT_STARTED }}
            showProject={false}
            compact
            onSelect={() => {}}
          />
        </div>
      </Card>
      <Brief />
    </Overview>
  ),
};

// the project's last week, as it would be read from its tasks' and notes' dates
const RECENT: { day: string; items: { glyph: ReactNode; title: string; detail: string }[] }[] = [
  {
    day: 'Today',
    items: [
      {
        glyph: <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />,
        title: 'Started Implement OAuth2 PKCE flow',
        detail: '10:12',
      },
      {
        glyph: <Icon icon={Edit} size={14} />,
        title: 'Edited PKCE design notes',
        detail: '9:40',
      },
    ],
  },
  {
    day: 'Yesterday',
    items: [
      {
        glyph: <StatusIcon status={TaskStatus.COMPLETED} size={14} />,
        title: 'Completed Draft ADR for token storage',
        detail: '16:05',
      },
      {
        glyph: <Icon icon={NotesIcon} size={14} />,
        title: 'Wrote Architecture ADR #4 — PKCE',
        detail: '11:30',
      },
    ],
  },
  {
    day: 'Monday',
    items: [
      {
        glyph: <Icon icon={Check} size={14} />,
        title: 'Added 3 tasks',
        detail: '14:20',
      },
    ],
  },
];

/**
 * C. Recently: under the description, the project's last week, by day: tasks started and done,
 * notes written and edited. A log you never have to keep, read from the dates on what's there;
 * "Show the last month" for more.
 */
export const Recently: Story = {
  name: 'C. Recently',
  render: () => (
    <Overview>
      <Brief />
      <DetailSection title="Recently" spacing="page">
        <div role="grid" aria-label="Recently">
          {RECENT.map((group) => (
            <div key={group.day}>
              <div
                style={{
                  padding: '8px 8px 2px',
                  color: 'var(--placeholder-foreground)',
                  font: 'var(--font-weight-medium) var(--text-xs) / var(--text-xs-leading) var(--font-sans)',
                }}
              >
                {group.day}
              </div>
              {group.items.map((item) => (
                <ListRow key={item.title} icon={item.glyph} title={item.title} meta={item.detail} />
              ))}
            </div>
          ))}
        </div>
        <div>
          <Button size="sm" variant="ghost">
            Show the last month
          </Button>
        </div>
      </DetailSection>
    </Overview>
  ),
};

/** A in the light theme. */
export const SectionsLight: Story = {
  ...Sections,
  name: 'A. Sections, as the task page (light)',
  globals: { theme: 'light' },
};
