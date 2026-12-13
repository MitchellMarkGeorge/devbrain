import { useRef, type ReactNode } from 'react';
import { TaskPriority, TaskStatus } from '@common/types';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { CalendarDate, Time, Place, Add, Repeat, Meeting, More, Tasks } from '../../ui/icons';
import { AddSlot } from '../../detail/AddSlot';
import { Button } from '../../ui/Button';
import { DetailRow, DetailRows, ReadOnlyRow } from '../../detail/DetailRow';
import { DetailSection } from '../../detail/DetailSection';
import {
  PropertyAddMenu,
  PropertyField,
  PropertyList,
  PropertyValue,
  TASK_ADD_ITEMS,
} from '../../detail/PropertyRow';
import { TaskComposerTrigger } from '../../detail/TaskComposer';
import { TaskNoteRow } from '../../detail/TaskNoteRow';
import { IconButton } from '../../ui/IconButton';
import { Stack } from '../../layout/Flex';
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
function SheetColumn({
  name,
  glyph,
  children,
}: {
  name: string;
  glyph?: typeof Tasks;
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
              glyph={glyph}
              actions={<IconButton tone="muted" icon={More} label="More actions" />}
              onOpenAsPage={() => undefined}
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

const PROPERTIES_LOCAL = (
  <PropertyList>
    <PropertyField label="Status">
      <EntityPill interactive glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
        In progress
      </EntityPill>
    </PropertyField>
    <PropertyField label="Priority">
      <EntityPill interactive glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
        High
      </EntityPill>
    </PropertyField>
    <PropertyField label="Start">
      <EntityPill interactive glyph={CalendarDate}>
        Jun 15
      </EntityPill>
    </PropertyField>
    <PropertyField label="Due">
      <EntityPill interactive glyph={CalendarDate}>
        Jun 24
      </EntityPill>
    </PropertyField>
    <PropertyField label="Project">
      <EntityPill interactive entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }} />
    </PropertyField>
    <PropertyField label="Event">
      <EntityPill
        interactive
        entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
      />
    </PropertyField>
  </PropertyList>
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
 * Tasks board – task sheet, the sheet alone: a local task as its page in one column. The rail's
 * rows as one plain list (only what is set, then "+ Add"), the description, then the page's quiet
 * sections: Subtasks adding from their foot, Task note as the page's row, Mentioned in. The
 * header's "…" is the task page's menu, with Add to favorites first.
 */
export const TaskSheet: Story = {
  name: 'Tasks board – task sheet',
  render: () => (
    <SheetColumn name="Task" glyph={Tasks}>
      <SheetItemTitle>Implement OAuth2 PKCE flow</SheetItemTitle>
      <Stack gap="3">
        {PROPERTIES_LOCAL}
        <div>
          <PropertyAddMenu
            items={TASK_ADD_ITEMS.filter((i) =>
              ['schedule', 'parent', 'pull-request'].includes(i.key),
            )}
          />
        </div>
      </Stack>
      <SheetDivider />
      <Paragraph>
        Replace the implicit-flow handoff with PKCE for every first-party client, on web and mobile.
        S256 challenge, 96-character code verifier, 10-minute auth code lifetime.
      </Paragraph>
      <QuietSubtasks />
      <DetailSection spacing="page" tone="quiet" title="Task note">
        <TaskNoteRow title="Implement OAuth2 PKCE flow" updated="2h ago" />
      </DetailSection>
      <MentionsSection mentions={SAMPLE_MENTIONS} tone="quiet" spacing="page" />
    </SheetColumn>
  ),
};

/**
 * The task sheet for a Linear task: its key first among the properties and when it synced last;
 * Linear's values as words, the project and link still pills; no keys on its subtask rows
 */
export const TaskSheetLinear: Story = {
  name: 'Task sheet – synced from Linear',
  render: () => (
    <SheetColumn name="Task" glyph={Tasks}>
      <SheetItemTitle>Implement OAuth2 PKCE flow</SheetItemTitle>
      <Stack gap="3">
        <PropertyList>
          <PropertyField label="Linear">
            <SourcePill>ENG-124</SourcePill>
          </PropertyField>
          <PropertyField label="Status">
            <PropertyValue glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
              In Review
            </PropertyValue>
          </PropertyField>
          <PropertyField label="Priority">
            <PropertyValue glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
              Urgent
            </PropertyValue>
          </PropertyField>
          <PropertyField label="Due">
            <PropertyValue glyph={CalendarDate}>Jun 24</PropertyValue>
          </PropertyField>
          <PropertyField label="Project">
            <EntityPill
              interactive
              entity={{ type: 'project', title: 'Auth Overhaul', color: 'blue' }}
            />
          </PropertyField>
          <PropertyField label="Event">
            <EntityPill
              interactive
              entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }}
            />
          </PropertyField>
          <PropertyField label="Synced">
            <PropertyValue>3 min ago</PropertyValue>
          </PropertyField>
        </PropertyList>
        <div>
          <PropertyAddMenu items={TASK_ADD_ITEMS.filter((i) => i.key === 'schedule')} />
        </div>
      </Stack>
      <SheetDivider />
      <Paragraph>
        Replace the implicit-flow handoff with PKCE for every first-party client, on web and mobile.
        S256 challenge, 96-character code verifier, 10-minute auth code lifetime.
      </Paragraph>
      <QuietSubtasks canAdd={false} />
      <DetailSection spacing="page" tone="quiet" title="Task note">
        <TaskNoteRow title="Implement OAuth2 PKCE flow" updated="2h ago" />
      </DetailSection>
      <MentionsSection mentions={SAMPLE_MENTIONS} tone="quiet" spacing="page" />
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
