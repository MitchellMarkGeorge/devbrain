import { useRef, type ReactNode } from 'react';
import { TaskPriority, TaskStatus } from '@common/types';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { CalendarDate, Time, Place, Repeat, Meeting, More, Notes, OpenIn } from '../../ui/icons';
import { AddSlot } from '../../detail/AddSlot';
import { Button } from '../../ui/Button';
import { EmptyIllustration, EmptyState } from '../../ui/EmptyState';
import { DetailSection } from '../../detail/DetailSection';
import { PropertyRow, PropertyValue, TASK_ADD_ITEMS } from '../../detail/PropertyRow';
import { TaskComposerTrigger } from '../../detail/TaskComposer';
import { IconButton } from '../../ui/IconButton';
import { EntityPill } from '../../entities/EntityPill';
import { LinkedTaskRow, type LinkedTaskRowData } from '../../lists/LinkedTaskRow';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProgressRing } from '../../ui/ProgressRing';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetItemHead,
  SheetItemTitle,
} from '../../ui/Sheet';
import { StatusIcon } from '../../entities/StatusIcon';
import { MentionsPill } from '../../detail/MentionsSection';
import { DateRange } from '../../detail/DateRange';
import { SyncedBadge } from '../../entities/SyncedBadge';
import { SAMPLE_MENTIONS } from '../../lists/MentionRow/fixtures';
import { TooltipProvider } from '../../ui/Tooltip';
import { storyDay } from '../../lib/story-dates';

const meta = {
  title: 'Screens/Sheets',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** The docked sheet alone: the 380px column on the right of a 1024px-tall window. */
function SheetColumn({
  name,
  actions,
  openAsPage = true,
  menu = true,
  children,
}: {
  /** "…": the item's menu, which a sheet with no item to act on leaves out */
  menu?: boolean;
  name: string;
  /** before "…": a synced event's Open in Google Calendar */
  actions?: ReactNode;
  /** ⤢: an item with a page (an event has none) */
  openAsPage?: boolean;
  children: ReactNode;
}) {
  const column = useRef<HTMLDivElement>(null);
  return (
    <TooltipProvider>
      <div style={{ display: 'flex', height: 1024, background: 'var(--panel)' }}>
        <div ref={column} style={{ position: 'relative', width: 'var(--sheet-width)' }} />
        <Sheet open>
          <SheetContent container={column}>
            <SheetHeader
              actions={
                <>
                  {actions}
                  {menu && <IconButton tone="muted" icon={More} label="More actions" />}
                </>
              }
              onOpenAsPage={openAsPage ? () => undefined : undefined}
            >
              {name}
            </SheetHeader>
            <SheetBody>{children}</SheetBody>
          </SheetContent>
        </Sheet>
      </div>
    </TooltipProvider>
  );
}

const SUBTASKS: LinkedTaskRowData[] = [
  { title: 'Generate code verifier', status: TaskStatus.COMPLETED, dueDate: storyDay(-6) },
  { title: 'S256 challenge', status: TaskStatus.COMPLETED, dueDate: storyDay(-5) },
  { title: 'Token exchange endpoint', status: TaskStatus.COMPLETED, dueDate: storyDay(-3) },
  { title: 'Mobile fallback', status: TaskStatus.NOT_STARTED, dueDate: storyDay(2) },
];

function Paragraph({ children }: { children: ReactNode }) {
  return <p style={{ margin: 0, fontSize: 14, lineHeight: '20px' }}>{children}</p>;
}

// what a task connects to, ending its links: its task note and what mentions it
const TASK_NOTE = (
  <EntityPill interactive glyph={Notes}>
    Task note
  </EntityPill>
);
const EVENT = (
  <EntityPill
    interactive
    prefix="Linked to"
    entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
  />
);
const PROJECT = (
  <EntityPill interactive entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }} />
);
const DESCRIPTION = (
  <Paragraph>
    Replace the implicit-flow handoff with PKCE for every first-party client, on web and mobile.
    S256 challenge, 96-character code verifier, 10-minute auth code lifetime.
  </Paragraph>
);

function QuietSubtasks({ canAdd = true }: { canAdd?: boolean }) {
  return (
    <DetailSection
      spacing="page"
      tone="quiet"
      title="Subtasks"
      glyph={<ProgressRing value={3} total={4} size={12} />}
      count="3/4"
    >
      <div>
        {SUBTASKS.map((t) => (
          <LinkedTaskRow key={t.title} task={t} onOpen={() => undefined} />
        ))}
      </div>
      {canAdd && <TaskComposerTrigger>Add subtask</TaskComposerTrigger>}
    </DetailSection>
  );
}

/**
 * Tasks board – task sheet, the sheet alone: a local task as its narrow page, in the sheet's
 * column. The page's pill rows (`PropertyRow`): only what is set, then "+ Add"; under them what it
 * connects to, its task note and what mentions it. Then the description and Subtasks, adding from
 * their foot. The header's "…" is the task page's menu, with Add to favorites first.
 */
export const TaskSheet: Story = {
  name: 'Tasks board – task sheet',
  render: () => (
    <SheetColumn name="Task">
      <SheetItemTitle>Implement OAuth2 PKCE flow</SheetItemTitle>
      <PropertyRow
        properties={
          <>
            <EntityPill
              interactive
              glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}
            >
              In progress
            </EntityPill>
            <EntityPill interactive glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
              High
            </EntityPill>
            <DateRange start="Jun 15" due="Jun 24" />
            {PROJECT}
          </>
        }
        links={
          <>
            {EVENT}
            {TASK_NOTE}
            <MentionsPill mentions={SAMPLE_MENTIONS} />
          </>
        }
        addItems={TASK_ADD_ITEMS.filter((i) =>
          ['schedule', 'parent', 'pull-request'].includes(i.key),
        )}
      />
      {DESCRIPTION}
      <QuietSubtasks />
    </SheetColumn>
  ),
};

/**
 * The task sheet for a Linear task: Linear's values as words, the project and link still pills;
 * where it comes from leads the links, and when it synced last ends it; no keys on its
 * subtask rows
 */
export const TaskSheetLinear: Story = {
  name: 'Task sheet – synced from Linear',
  render: () => (
    <SheetColumn name="Task">
      <SheetItemTitle>Implement OAuth2 PKCE flow</SheetItemTitle>
      <PropertyRow
        properties={
          <>
            <PropertyValue glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
              In Review
            </PropertyValue>
            <PropertyValue glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
              Urgent
            </PropertyValue>
            <PropertyValue glyph={CalendarDate}>Jun 24</PropertyValue>
            {PROJECT}
          </>
        }
        links={
          <>
            <SyncedBadge detail="ENG-124">Linear</SyncedBadge>
            {EVENT}
            {TASK_NOTE}
            <MentionsPill mentions={SAMPLE_MENTIONS} />
          </>
        }
        note="Synced 3 min ago"
        addItems={TASK_ADD_ITEMS.filter((i) => i.key === 'schedule')}
      />
      {DESCRIPTION}
      <QuietSubtasks canAdd={false} />
    </SheetColumn>
  ),
};

/** Under an event's title: how soon (amber within the hour), and Join at the line's end */
function EventLine({ when, soon = false }: { when: string; soon?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 24 }}>
      <span
        style={{
          flex: 1,
          color: soon ? 'var(--date-today)' : 'var(--muted-foreground)',
          font: 'var(--font-weight-medium) var(--text-sm) / var(--text-sm-leading) var(--font-sans)',
        }}
      >
        {when}
      </span>
      <Button size="sm" icon={Meeting}>
        Join
      </Button>
    </div>
  );
}

/**
 * Calendar week – event sheet, the sheet alone: a local event. How soon and Join under its title;
 * its properties as a row of pills that wraps, as a task's sheet draws its own (only what is set,
 * then "+ Add"), then what mentions it; its Note and Tasks as quiet sections, adding from their
 * foot. Delete event is in "…".
 */
export const EventSheet: Story = {
  name: 'Calendar week – event sheet',
  parameters: { now: new Date(2026, 5, 22, 12, 40) },
  render: () => (
    <SheetColumn name="Event" openAsPage={false}>
      <SheetItemHead>
        <SheetItemTitle barColor="blue">Design Review</SheetItemTitle>
        <EventLine when="In 20m" soon />
      </SheetItemHead>
      <PropertyRow
        properties={
          <>
            <EntityPill interactive glyph={CalendarDate}>
              Mon, Jun 22
            </EntityPill>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <EntityPill interactive glyph={Time}>
                1:00 PM
              </EntityPill>
              <EntityPill interactive>2:00 PM</EntityPill>
            </span>
            <EntityPill interactive glyph={Repeat}>
              Every week
            </EntityPill>
            <EntityPill interactive entity={{ type: 'event', title: 'Work', color: 'blue' }} />
            <EntityPill interactive glyph={Place}>
              Room 4B
            </EntityPill>
            <EntityPill interactive glyph={Meeting}>
              meet.google.com/qvx-ptdm-kca
            </EntityPill>
          </>
        }
        links={<MentionsPill mentions={SAMPLE_MENTIONS} />}
        addItems={[]}
      />
      <Paragraph>
        Walk through the user interface mockups and agree what ships in the first revamp milestone.
      </Paragraph>
      <DetailSection spacing="page" tone="quiet" title="Note">
        <AddSlot>Add a note</AddSlot>
      </DetailSection>
      <DetailSection spacing="page" tone="quiet" title="Tasks" count={2}>
        <div>
          <LinkedTaskRow
            task={{
              title: 'Create user interface mockups',
              status: TaskStatus.NOT_STARTED,
              dueDate: storyDay(8),
            }}
          />
          <LinkedTaskRow
            task={{
              title: 'Write PKCE migration guide',
              status: TaskStatus.NOT_STARTED,
              dueDate: storyDay(0),
            }}
          />
        </div>
        <TaskComposerTrigger>Add task</TaskComposerTrigger>
      </DetailSection>
    </SheetColumn>
  ),
};

/**
 * The event sheet for a Google Calendar event: read-only words among the pills' rows, and Open in Google Calendar in the
 * header where ⤢ would be; its Note and Tasks are DevBrain's, so they still invite
 */
export const EventSheetGoogle: Story = {
  name: 'Event sheet – Google Calendar',
  render: () => (
    <SheetColumn
      name="Event"
      openAsPage={false}
      actions={<IconButton tone="muted" icon={OpenIn} label="Open in Google Calendar" />}
    >
      <SheetItemHead>
        <SheetItemTitle barColor="indigo">Engineering All-hands</SheetItemTitle>
        <EventLine when="In 4d" />
      </SheetItemHead>
      <PropertyRow
        properties={
          <>
            <PropertyValue glyph={CalendarDate}>Fri, Jun 26</PropertyValue>
            <PropertyValue glyph={Time}>11:00 AM – 12:00 PM (EDT)</PropertyValue>
            <PropertyValue glyph={Repeat}>Every 2 weeks</PropertyValue>
            <PropertyValue glyph={<CalendarBar color="var(--swatch-indigo)" />}>
              Engineering
            </PropertyValue>
            <PropertyValue glyph={Place}>Atrium, 4th floor</PropertyValue>
            <PropertyValue glyph={Meeting}>meet.google.com/abc-defg-hij</PropertyValue>
          </>
        }
        addItems={[]}
      />
      <Paragraph>
        Roadmap update, team news and open Q&amp;A. Post questions in #eng-allhands beforehand.
      </Paragraph>
      <DetailSection spacing="page" tone="quiet" title="Note">
        <AddSlot>Add a note</AddSlot>
      </DetailSection>
      <DetailSection spacing="page" tone="quiet" title="Tasks">
        <TaskComposerTrigger>Add task</TaskComposerTrigger>
      </DetailSection>
    </SheetColumn>
  ),
};

function CalendarBar({ color }: { color: string }) {
  return (
    <span style={{ display: 'inline-flex', justifyContent: 'center', width: 14 }}>
      <span style={{ width: 3, height: 12, borderRadius: 2, background: color }} />
    </span>
  );
}

/**
 * A sheet whose item couldn't be read: the app's `LoadError`, as a page shows it, in the sheet's
 * body. What couldn't be loaded, why, and Retry, which reads it again. The header keeps only
 * Close: there is no item to open as a page or act on.
 */
export const SheetLoadError: Story = {
  name: "A sheet that couldn't be loaded",
  render: () => (
    <SheetColumn name="Task" openAsPage={false} menu={false}>
      <EmptyState
        role="alert"
        placement="inline"
        illustration={<EmptyIllustration name="warning" />}
        title="This task couldn't be loaded"
        description="Something went wrong reading this workspace."
        action={<Button size="sm">Retry</Button>}
      />
    </SheetColumn>
  ),
};

/**
 * A sheet whose item is gone (deleted for good while it was open, or opened from an old link):
 * as a page's not-found, in the sheet's body, with Close, as nothing here can be retried.
 */
export const SheetDeleted: Story = {
  name: 'A sheet whose item was deleted',
  render: () => (
    <SheetColumn name="Task" openAsPage={false} menu={false}>
      <EmptyState
        placement="inline"
        illustration={<EmptyIllustration name="broken-page" />}
        title="This task was deleted"
        description="It's no longer in this workspace."
        action={<Button size="sm">Close</Button>}
      />
    </SheetColumn>
  ),
};
