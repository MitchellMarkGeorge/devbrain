/**
 * A proposal, not the design system: a next step on the task page, for a synced task above all.
 * Built from the real components; what they don't draw yet is in QuietTaskPageNext.module.css.
 *
 * Today a Linear task with nothing of DevBrain's on it ends after its description: a synced task
 * has no local subtasks, and the quiet sections hide while empty. The page offers no next step,
 * though linking a task to your notes, time and context is what DevBrain is for.
 *
 * - **Next steps:** under the description (and a local task's subtasks), one quiet line for each
 *   thing the task can still have: **Write a task note…**, **Link a note or event…**, **Schedule
 *   time…**. Each goes once it is done; its result shows where it always has (the Task note
 *   section in the column; the link and the time in the rail, or the pills when narrow).
 * - **The rail:** priority always shows ("No priority" for a Linear issue with none); "+ Add" ends
 *   Properties and offers only what the rail draws; every value starts on one line.
 * - **The sheet:** the same lines, after the description, as the sheet is the page in one column.
 *
 * Compare with the captures in pages.md ("Task page", "Next steps"), taken from the built app.
 */
import { useRef, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import {
  Calendar,
  Expand,
  LinkTo,
  More,
  Notes,
  OpenIn,
  Scheduled,
  type IconComponent,
} from '../../ui/icons';
import { Icon } from '../../ui/Icon';
import { IconButton } from '../../ui/IconButton';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDivider,
  SheetHeader,
  SheetItemTitle,
} from '../../ui/Sheet';
import { TooltipProvider } from '../../ui/Tooltip';
import { EditorTitle } from '../../editor/EditorContent';
import { DetailSection } from '../../detail/DetailSection';
import {
  PropertyAddMenu,
  PropertyField,
  PropertyGroup,
  PropertyList,
  PropertyRow,
  PropertyValue,
  TASK_ADD_ITEMS,
  type PropertyRowAddItem,
} from '../../detail/PropertyRow';
import { TaskComposerTrigger } from '../../detail/TaskComposer';
import { TaskNoteRow } from '../../detail/TaskNoteRow';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { SourcePill } from '../../entities/SourcePill';
import { StatusIcon } from '../../entities/StatusIcon';
import { SyncedBadge } from '../../entities/SyncedBadge';
import { cn } from '../../lib/cn';
import { DemoDetailActions, ScreenFrame } from '../Shell/AppFrame';
import styles from './QuietTaskPageNext.module.css';

const meta = {
  title: 'Proposals/Quiet/Task page, next steps',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const SYNCED_TITLE = 'Cut the sign-up form to two fields';
const LOCAL_TITLE = 'Rate limit by key, not by IP';

/* ---------- the parts ---------- */

/** One next step: its glyph, then its words (a new `NextStep`, Part B). */
function Step({
  icon,
  hover,
  children,
}: {
  icon: IconComponent;
  hover?: boolean;
  children: ReactNode;
}) {
  return (
    <button type="button" className={cn(styles.step, hover && styles.stepHover)}>
      <span className={styles.stepGlyph} aria-hidden>
        <Icon icon={icon} size={14} />
      </span>
      {children}
    </button>
  );
}

type StepKey = 'note' | 'link' | 'schedule';

/**
 * The next steps still open, in their order: writing comes first (it lands right here, in the
 * column), then connecting it to what exists, then finding it time.
 */
function NextSteps({ open, hover }: { open: StepKey[]; hover?: StepKey }) {
  if (open.length === 0) return null;
  return (
    <div className={styles.steps} role="group" aria-label="Next steps">
      {open.includes('note') && (
        <Step icon={Notes} hover={hover === 'note'}>
          Write a task note…
        </Step>
      )}
      {open.includes('link') && (
        <Step icon={LinkTo} hover={hover === 'link'}>
          Link a note or event…
        </Step>
      )}
      {open.includes('schedule') && (
        <Step icon={Scheduled} hover={hover === 'schedule'}>
          Schedule time…
        </Step>
      )}
    </div>
  );
}

/** The synced task's description: Linear's own text, "Size: M" its first line. */
function SyncedText({ sheet = false }: { sheet?: boolean }) {
  return (
    <div className={sheet ? styles.sheetText : styles.text}>
      <p>
        <strong>Size: M</strong>
      </p>
      <p>
        Ask for an email and a password only; the name and company move to the first project’s
        setup.
      </p>
    </div>
  );
}

const PROJECT = (
  <EntityPill
    interactive
    entity={{ type: 'project', title: 'Mobile onboarding', color: 'amber' }}
  />
);

const SCHEDULED = (
  <EntityPill interactive glyph={Scheduled}>
    Mon, Dec 14, 2:00 PM
  </EntityPill>
);

/** A read-only value with no glyph ("2d ago"): its words start where the others' do. */
function Bare({ children }: { children: ReactNode }) {
  return <PropertyValue data-bare="">{children}</PropertyValue>;
}

/** The synced task's status and priority, Linear's words (`PropertyValue`). */
const SYNCED_STATUS = (
  <PropertyValue glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
    In Progress
  </PropertyValue>
);
const SYNCED_PRIORITY = (
  <PropertyValue glyph={<PriorityIcon priority={TaskPriority.NONE} size={12} />}>
    No priority
  </PropertyValue>
);
const SYNCED_START = (
  <PropertyValue glyph={Calendar} aria-label="Starts Dec 10">
    Dec 10
  </PropertyValue>
);

/** The Linear group: the issue, and when it last synced. `open`: option B's "Open in Linear". */
function LinearGroup({ open = false }: { open?: boolean }) {
  return (
    <PropertyGroup label="Linear">
      <PropertyList>
        <PropertyField label="Issue">
          <SourcePill className={styles.key}>ENG-131</SourcePill>
        </PropertyField>
        <PropertyField label="Synced">
          <Bare>2d ago</Bare>
        </PropertyField>
      </PropertyList>
      {open && (
        <button type="button" className={styles.groupAction}>
          <Icon icon={OpenIn} size={12} />
          Open in Linear
        </button>
      )}
    </PropertyGroup>
  );
}

/** What a local task's "+ Add" offers with these set: only what the rail draws. */
const LOCAL_ADD: PropertyRowAddItem[] = TASK_ADD_ITEMS.filter((item) =>
  ['start', 'parent', 'pull-request'].includes(item.key),
);

/**
 * The synced task's rail, as proposed: priority always, "+ Add" (nothing to offer a synced task,
 * so none) at the end of Properties, every value on one line.
 */
function SyncedRail({
  scheduled = false,
  linked = false,
  linearOpen = false,
}: {
  scheduled?: boolean;
  linked?: boolean;
  linearOpen?: boolean;
}) {
  return (
    <aside className={cn(styles.rail, styles.aligned)} aria-label="Task details">
      <PropertyGroup label="Properties">
        <PropertyList>
          <PropertyField label="Status">{SYNCED_STATUS}</PropertyField>
          <PropertyField label="Priority">{SYNCED_PRIORITY}</PropertyField>
          <PropertyField label="Start">{SYNCED_START}</PropertyField>
          <PropertyField label="Project">{PROJECT}</PropertyField>
          {scheduled && <PropertyField label="Scheduled">{SCHEDULED}</PropertyField>}
        </PropertyList>
      </PropertyGroup>
      {linked && (
        <PropertyGroup label="Linked">
          <PropertyList>
            <PropertyField label="Note">
              <EntityPill interactive entity={{ type: 'note', title: 'Sign-up interviews' }} />
            </PropertyField>
          </PropertyList>
        </PropertyGroup>
      )}
      <LinearGroup open={linearOpen} />
    </aside>
  );
}

/** The task page's frame: the column, and the rail beside it where it is wide. */
function TaskPage({
  title,
  rail,
  narrow = false,
  children,
}: {
  title: string;
  rail?: ReactNode;
  narrow?: boolean;
  children: ReactNode;
}) {
  return (
    <ScreenFrame
      page="Tasks"
      title={title}
      actions={<DemoDetailActions />}
      width={narrow ? 1120 : 1440}
      height={narrow ? 760 : 900}
    >
      <div className={cn(styles.page, narrow && styles.narrow)}>
        <div className={styles.layout}>
          <div className={styles.content}>{children}</div>
          {!narrow && rail}
        </div>
      </div>
    </ScreenFrame>
  );
}

/* ---------- the synced task ---------- */

function SyncedPage({
  open = ['note', 'link', 'schedule'],
  noted = false,
  scheduled = false,
  hover,
}: {
  open?: StepKey[];
  noted?: boolean;
  scheduled?: boolean;
  hover?: StepKey;
}) {
  return (
    <TaskPage title={SYNCED_TITLE} rail={<SyncedRail scheduled={scheduled} />}>
      <EditorTitle size="page">{SYNCED_TITLE}</EditorTitle>
      <SyncedText />
      {noted && (
        <DetailSection spacing="page" tone="quiet" title="Task note">
          <TaskNoteRow title={SYNCED_TITLE} updated="Just now" />
        </DetailSection>
      )}
      <NextSteps open={open} hover={hover} />
    </TaskPage>
  );
}

/**
 * A Linear task with nothing of DevBrain's on it yet (the user's "MIT-64"): under its description,
 * the three next steps. The rail shows its priority ("No priority": Linear's words), "+ Add" is
 * gone (a synced task's fields are Linear's, and the three lines offer what is DevBrain's), and
 * every value starts on one line.
 */
export const SyncedEmpty: Story = {
  name: 'Synced, nothing added',
  globals: { theme: 'dark' },
  render: () => <SyncedPage />,
};

export const SyncedEmptyLight: Story = {
  name: 'Synced, nothing added (light)',
  globals: { theme: 'light' },
  render: () => <SyncedPage hover="note" />,
};

/**
 * After writing a task note and scheduling time: the note is the Task note section, where its
 * line was; the time is the rail's Scheduled row (its pill adds more). The link's line stays, the
 * one step left.
 */
export const SyncedAdded: Story = {
  name: 'Synced, a note and time added',
  globals: { theme: 'dark' },
  render: () => <SyncedPage open={['link']} noted scheduled />,
};

export const SyncedAddedLight: Story = {
  name: 'Synced, a note and time added (light)',
  globals: { theme: 'light' },
  render: () => <SyncedPage open={['link']} noted scheduled />,
};

/* ---------- narrow: the rail as pills ---------- */

function SyncedNarrow() {
  return (
    <TaskPage title={SYNCED_TITLE} narrow>
      <EditorTitle size="page">{SYNCED_TITLE}</EditorTitle>
      <PropertyRow
        properties={
          <>
            {SYNCED_STATUS}
            {SYNCED_PRIORITY}
            {SYNCED_START}
            {PROJECT}
          </>
        }
        links={<SyncedBadge detail="ENG-131">Linear</SyncedBadge>}
        note="Synced 2d ago"
        addItems={[]}
      />
      <SyncedText />
      <NextSteps open={['note', 'link', 'schedule']} />
    </TaskPage>
  );
}

/**
 * Too narrow for the rail (a window of 1,120px with the sidebar docked): the pill rows under the
 * title, now with the priority and the start date (today's pills drop a synced task's start), and
 * the same next steps.
 */
export const SyncedNarrowDark: Story = {
  name: 'Synced, a narrow window',
  globals: { theme: 'dark' },
  render: () => <SyncedNarrow />,
};

export const SyncedNarrowLight: Story = {
  name: 'Synced, a narrow window (light)',
  globals: { theme: 'light' },
  render: () => <SyncedNarrow />,
};

/* ---------- a local task ---------- */

function LocalPage() {
  return (
    <TaskPage
      title={LOCAL_TITLE}
      rail={
        <aside className={cn(styles.rail, styles.aligned)} aria-label="Task details">
          <PropertyGroup label="Properties">
            <PropertyList>
              <PropertyField label="Status">
                <EntityPill
                  interactive
                  glyph={<StatusIcon status={TaskStatus.NOT_STARTED} size={12} />}
                >
                  Not started
                </EntityPill>
              </PropertyField>
              <PropertyField label="Priority">
                <EntityPill
                  interactive
                  glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}
                >
                  High
                </EntityPill>
              </PropertyField>
              <PropertyField label="Due">
                <EntityPill interactive glyph={Calendar}>
                  Dec 20
                </EntityPill>
              </PropertyField>
              <PropertyField label="Project">
                <EntityPill
                  interactive
                  entity={{ type: 'project', title: 'Public API', color: 'green' }}
                />
              </PropertyField>
            </PropertyList>
            <div>
              <PropertyAddMenu items={LOCAL_ADD} />
            </div>
          </PropertyGroup>
        </aside>
      }
    >
      <EditorTitle size="page">{LOCAL_TITLE}</EditorTitle>
      <div className={styles.text}>
        <p>
          Limit requests by API key instead of by client IP, so one office behind a NAT doesn’t
          share a single budget.
        </p>
      </div>
      <DetailSection spacing="page" tone="quiet" title="Subtasks">
        <TaskComposerTrigger>Add subtask</TaskComposerTrigger>
      </DetailSection>
      <NextSteps open={['note', 'link', 'schedule']} />
    </TaskPage>
  );
}

/**
 * A local task with its sections empty: Subtasks keeps its heading and "+ Add subtask" (it ends a
 * list), and the next steps follow, the same three as a synced task's, so the two pages read
 * alike. "+ Add" ends Properties and offers what the rail draws (Start date, Parent task, Pull
 * request); a local subtask has no "Link a note or event…", as it takes its parent's links.
 */
export const LocalEmpty: Story = {
  name: 'Local, sections empty',
  globals: { theme: 'dark' },
  render: () => <LocalPage />,
};

export const LocalEmptyLight: Story = {
  name: 'Local, sections empty (light)',
  globals: { theme: 'light' },
  render: () => <LocalPage />,
};

/* ---------- the sheet ---------- */

function SyncedSheet() {
  const column = useRef<HTMLDivElement>(null);
  return (
    <TooltipProvider>
      <div className={styles.sheetFrame}>
        <div ref={column} className={styles.sheetColumn} />
        <Sheet open>
          <SheetContent container={column}>
            <SheetHeader
              actions={
                <>
                  <IconButton tone="muted" icon={More} label="More actions" />
                  <IconButton tone="muted" icon={Expand} label="Open in full" />
                </>
              }
            >
              Task
            </SheetHeader>
            <SheetBody>
              <SheetItemTitle>{SYNCED_TITLE}</SheetItemTitle>
              <PropertyList className={styles.aligned}>
                <PropertyField label="Linear">
                  <SourcePill className={styles.key}>ENG-131</SourcePill>
                </PropertyField>
                <PropertyField label="Status">{SYNCED_STATUS}</PropertyField>
                <PropertyField label="Priority">{SYNCED_PRIORITY}</PropertyField>
                <PropertyField label="Start">{SYNCED_START}</PropertyField>
                <PropertyField label="Project">{PROJECT}</PropertyField>
                <PropertyField label="Synced">
                  <Bare>2d ago</Bare>
                </PropertyField>
              </PropertyList>
              <SheetDivider />
              <SyncedText sheet />
              <NextSteps open={['note', 'link', 'schedule']} />
            </SheetBody>
          </SheetContent>
        </Sheet>
      </div>
    </TooltipProvider>
  );
}

/**
 * The task's sheet is its page in one column, so it has the same next steps after the
 * description. Its properties are one plain list (decided), the key a row, no "+ Add" for a
 * synced task.
 */
export const SheetSynced: Story = {
  name: 'Sheet, synced',
  globals: { theme: 'dark' },
  render: () => <SyncedSheet />,
};

export const SheetSyncedLight: Story = {
  name: 'Sheet, synced (light)',
  globals: { theme: 'light' },
  render: () => <SyncedSheet />,
};

/* ---------- the rail, today and proposed ---------- */

/** Today's rail for the synced task, as the app draws it. */
function RailToday() {
  return (
    <div className={cn(styles.rail, styles.guides)}>
      <PropertyGroup label="Properties">
        <PropertyList>
          <PropertyField label="Status">{SYNCED_STATUS}</PropertyField>
          <PropertyField label="Start">{SYNCED_START}</PropertyField>
          <PropertyField label="Project">{PROJECT}</PropertyField>
        </PropertyList>
      </PropertyGroup>
      <PropertyGroup label="Linear">
        <PropertyList>
          <PropertyField label="Issue">
            <SourcePill>ENG-131</SourcePill>
          </PropertyField>
          <PropertyField label="Synced">
            <PropertyValue>2d ago</PropertyValue>
          </PropertyField>
        </PropertyList>
      </PropertyGroup>
      <div>
        <PropertyAddMenu
          items={TASK_ADD_ITEMS.filter((item) =>
            ['schedule', 'event', 'task-note'].includes(item.key),
          ).map((item) => (item.key === 'event' ? { ...item, label: 'Event or note' } : item))}
        />
      </div>
    </div>
  );
}

function RailCompare({ linearOpen = false }: { linearOpen?: boolean }) {
  return (
    <div className={styles.compare}>
      <div className={styles.compareColumn}>
        <span className={styles.caption}>Today</span>
        <RailToday />
      </div>
      <div className={styles.compareColumn}>
        <span className={styles.caption}>Proposed</span>
        <div className={styles.guides}>
          <SyncedRail />
        </div>
      </div>
      <div className={styles.compareColumn}>
        <span className={styles.caption}>Option: “Open in Linear” in its group</span>
        <div className={styles.guides}>
          <SyncedRail linearOpen={linearOpen} />
        </div>
      </div>
    </div>
  );
}

/**
 * The synced task's rail, today and proposed, with a line at the values' glyphs and one at their
 * words: today a read-only value starts 5px left of a pill's contents and "2d ago" 12px left of
 * "In Progress". The third column is the optional Linear group (propose, not build).
 */
export const RailFixes: Story = {
  name: 'The rail, today and proposed',
  globals: { theme: 'dark' },
  render: () => <RailCompare linearOpen />,
};

export const RailFixesLight: Story = {
  name: 'The rail, today and proposed (light)',
  globals: { theme: 'light' },
  render: () => <RailCompare linearOpen />,
};
