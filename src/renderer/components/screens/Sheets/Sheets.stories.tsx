import { useRef, type ReactNode } from 'react';
import { TaskPriority, TaskStatus } from '@common/types';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { CalendarDate, Time, Place, Add, Repeat, Meeting } from '../../ui/icons';
import { AddSlot } from '../../detail/AddSlot';
import { Button } from '../../ui/Button';
import { DetailRow, DetailRows, ReadOnlyRow } from '../../detail/DetailRow';
import { DetailSection } from '../../detail/DetailSection';
import { PropertyField, PropertyItem, PropertyList } from '../../detail/PropertyRow';
import { Icon } from '../../ui/Icon';
import { SwatchDot } from '../../ui/SwatchDot';
import { EntityPill } from '../../entities/EntityPill';
import { LinkedTaskRow, type LinkedTaskRowData } from '../../lists/LinkedTaskRow';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProgressRing } from '../../ui/ProgressRing';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDivider,
  SheetHeader,
  SheetItemHead,
  SheetItemTitle,
} from '../../ui/Sheet';
import { StatusIcon } from '../../entities/StatusIcon';
import { SourcePill } from '../../entities/SourcePill';
import { TaskNoteCard } from '../../detail/TaskNoteCard';
import { MentionsSection } from '../../detail/MentionsSection';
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
function SheetColumn({ name, children }: { name: string; children: ReactNode }) {
  const column = useRef<HTMLDivElement>(null);
  return (
    <TooltipProvider>
      <div style={{ display: 'flex', height: 1024, background: 'var(--panel)' }}>
        <div ref={column} style={{ position: 'relative', width: 'var(--sheet-width)' }} />
        <Sheet open>
          <SheetContent container={column}>
            <SheetHeader onOpenAsPage={() => undefined}>{name}</SheetHeader>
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

function Subtasks({ canAdd = true }: { canAdd?: boolean }) {
  return (
    <DetailSection
      title="Subtasks"
      glyph={<ProgressRing value={3} total={4} size={12} />}
      count="3/4"
      action={
        canAdd && (
          <Button size="sm" icon={Add}>
            Add
          </Button>
        )
      }
    >
      <div>
        {SUBTASKS.map((t) => (
          <LinkedTaskRow key={t.title} task={t} onOpen={() => undefined} />
        ))}
      </div>
    </DetailSection>
  );
}

/**
 * Tasks board – task sheet (7175:31599), the sheet alone: a local task, its properties as the
 * task page's rail draws them (each value opening its picker), and what mentions it at the end
 */
export const TaskSheet: Story = {
  name: 'Tasks board – task sheet',
  render: () => (
    <SheetColumn name="Task">
      <SheetItemTitle>Implement OAuth2 PKCE flow</SheetItemTitle>
      {/* the same properties block as the task page's rail */}
      <PropertyList>
        <PropertyItem label="Status">
          <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
          In progress
        </PropertyItem>
        <PropertyItem label="Priority">
          <PriorityIcon priority={TaskPriority.HIGH} size={14} />
          High
        </PropertyItem>
        <PropertyItem label="Start">
          <Icon icon={CalendarDate} size={14} />
          Jun 15
        </PropertyItem>
        <PropertyItem label="Due">
          <Icon icon={CalendarDate} size={14} />
          Jun 24
        </PropertyItem>
        <PropertyItem label="Project">
          <SwatchDot color="blue" />
          Auth Overhaul
        </PropertyItem>
        <PropertyField label="Link">
          <EntityPill
            interactive
            entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
          />
        </PropertyField>
      </PropertyList>
      <SheetDivider />
      <Paragraph>
        Replace the implicit-flow handoff with PKCE for every first-party client, on web and mobile.
        S256 challenge, 96-character code verifier, 10-minute auth code lifetime.
      </Paragraph>
      <Subtasks />
      <DetailSection title="Task note" style={{ gap: 8 }}>
        <TaskNoteCard
          title="Implement OAuth2 PKCE flow"
          tasksSummary="2 tasks · 1 in progress"
          updated="2h ago"
          layout="stacked"
        />
      </DetailSection>
      <MentionsSection mentions={SAMPLE_MENTIONS} />
    </SheetColumn>
  ),
};

/** The task sheet for a Linear task: the source line under the title, Linear's values as read-only rows */
export const TaskSheetLinear: Story = {
  name: 'Task sheet – synced from Linear',
  render: () => (
    <SheetColumn name="Task">
      <SheetItemHead>
        <SheetItemTitle>Implement OAuth2 PKCE flow</SheetItemTitle>
        <div>
          <SourcePill>ENG-124</SourcePill>
        </div>
      </SheetItemHead>
      <PropertyList>
        <PropertyField label="Status">
          <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
          In Review
        </PropertyField>
        <PropertyField label="Priority">
          <PriorityIcon priority={TaskPriority.HIGH} size={14} />
          Urgent
        </PropertyField>
        <PropertyField label="Due">
          <Icon icon={CalendarDate} size={14} />
          Jun 24
        </PropertyField>
        <PropertyField label="Project">
          <SwatchDot color="blue" />
          Auth Overhaul
        </PropertyField>
        <PropertyField label="Link">
          <EntityPill
            interactive
            entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
          />
        </PropertyField>
      </PropertyList>
      <SheetDivider />
      <Paragraph>
        Replace the implicit-flow handoff with PKCE for every first-party client, on web and mobile.
        S256 challenge, 96-character code verifier, 10-minute auth code lifetime.
      </Paragraph>
      <Subtasks canAdd={false} />
      <DetailSection title="Task note" style={{ gap: 8 }}>
        <TaskNoteCard
          title="Implement OAuth2 PKCE flow"
          project="Auth Overhaul"
          projectColor="blue"
          tasksSummary="2 tasks · 1 in progress"
          updated="2h ago"
          layout="stacked"
        />
      </DetailSection>
    </SheetColumn>
  ),
};

function MeetingValue() {
  return (
    <>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          color: 'var(--muted-foreground)',
          fontSize: 14,
        }}
      >
        meet.google.com/qvx-ptdm-kca
      </span>
      <Button size="sm" icon={Meeting}>
        Join
      </Button>
    </>
  );
}

/** Calendar week – event sheet (7175:30140), the sheet alone: a local event */
export const EventSheet: Story = {
  name: 'Calendar week – event sheet',
  render: () => (
    <SheetColumn name="Event">
      <SheetItemTitle barColor="blue">Design Review</SheetItemTitle>
      <DetailRows>
        <DetailRow label="Date">
          <EntityPill glyph={CalendarDate}>Mon, Jun 22</EntityPill>
        </DetailRow>
        <DetailRow label="Time">
          <EntityPill glyph={Time}>1:00 – 2:00 PM (EDT)</EntityPill>
        </DetailRow>
        <DetailRow label="Repeats">
          <EntityPill glyph={Repeat}>Every week</EntityPill>
        </DetailRow>
        <DetailRow label="Calendar">
          <EntityPill entity={{ type: 'event', title: 'Work', color: 'blue' }} />
        </DetailRow>
        <DetailRow label="Location">
          <EntityPill glyph={Place}>Room 4B</EntityPill>
        </DetailRow>
        <DetailRow label="Meeting">
          <MeetingValue />
        </DetailRow>
      </DetailRows>
      <SheetDivider />
      <Paragraph>
        Walk through the user interface mockups and agree what ships in the first revamp milestone.
      </Paragraph>
      <DetailSection title="Event note" style={{ gap: 8 }}>
        <AddSlot>Add a note</AddSlot>
      </DetailSection>
      <DetailSection
        title="Linked tasks"
        count={2}
        action={
          <Button size="sm" icon={Add}>
            Add
          </Button>
        }
      >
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
      </DetailSection>
    </SheetColumn>
  ),
};

/** The event sheet for a Google Calendar event: the source line under the title and read-only rows */
export const EventSheetGoogle: Story = {
  name: 'Event sheet – Google Calendar',
  render: () => (
    <SheetColumn name="Event">
      <SheetItemHead>
        <SheetItemTitle barColor="indigo">Engineering All-hands</SheetItemTitle>
        <div>
          <SourcePill provider="google-calendar">Google Calendar</SourcePill>
        </div>
      </SheetItemHead>
      <DetailRows>
        <ReadOnlyRow label="Date" glyph={CalendarDate}>
          Fri, Jun 26
        </ReadOnlyRow>
        <ReadOnlyRow label="Time" glyph={Time}>
          11:00 AM – 12:00 PM (EDT)
        </ReadOnlyRow>
        <ReadOnlyRow label="Repeats" glyph={Repeat}>
          Every 2 weeks
        </ReadOnlyRow>
        <ReadOnlyRow label="Calendar" glyph={<CalendarBar color="var(--swatch-indigo)" />}>
          Engineering
        </ReadOnlyRow>
        <ReadOnlyRow label="Location" glyph={Place}>
          Atrium, 4th floor
        </ReadOnlyRow>
        <DetailRow label="Meeting">
          <MeetingValue />
        </DetailRow>
      </DetailRows>
      <SheetDivider />
      <Paragraph>
        Roadmap update, team news and open Q&amp;A. Post questions in #eng-allhands beforehand.
      </Paragraph>
      <DetailSection title="Event note" style={{ gap: 8 }}>
        <AddSlot>Add a note</AddSlot>
      </DetailSection>
      <DetailSection
        title="Linked tasks"
        action={
          <Button size="sm" icon={Add}>
            Add
          </Button>
        }
      >
        <AddSlot>Link a task</AddSlot>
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
