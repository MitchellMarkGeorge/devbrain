import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority } from '@common/types';
import { TaskStatus } from '@common/types';
import { Projects, PullRequest, Repeat } from '../../ui/icons';
import { IconButton } from '../../ui/IconButton';
import { Heading } from '../../layout/Heading';
import { Stack } from '../../layout/Flex';
import { DateRange } from '../DateRange';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { ProgressRing } from '../../ui/ProgressRing';
import { SyncedBadge } from '../../entities/SyncedBadge';
import { SourcePill } from '../../entities/SourcePill';
import { Scheduled } from '../../ui/icons';
import { StatusIcon } from '../../entities/StatusIcon';
import { TaskNoteCard } from '../TaskNoteCard';
import { userEvent } from 'storybook/test';
import { CalendarDate } from '../../ui/icons';
import { Icon } from '../../ui/Icon';
import { SwatchDot } from '../../ui/SwatchDot';
import {
  PropertyField,
  PropertyGroup,
  PropertyItem,
  PropertyAddMenu,
  PropertyList,
  PropertyRail,
  PropertyRow,
  PropertyValue,
  TASK_ADD_ITEMS,
} from './PropertyRow';

const meta = {
  title: 'Detail/PropertyRow',
  component: PropertyRow,
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 720, minHeight: 260 }}>
        <Story />
      </div>
    ),
  ],
  args: {
    properties: (
      <>
        <EntityPill glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
          In progress
        </EntityPill>
        <EntityPill glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
          High
        </EntityPill>
        <DateRange due="Jul 1" />
        <EntityPill entity={{ type: 'project', title: 'Website redesign', color: 'blue' }} />
      </>
    ),
    addItems: TASK_ADD_ITEMS.filter((i) => i.key !== 'priority' && i.key !== 'project'),
  },
} satisfies Meta<typeof PropertyRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A local task: properties and "+ Add" (Parent task, Event, Pull request still unset), no links */
export const LocalTask: Story = {};

/**
 * A task page header: the title, then the property rows. Only what is set is a pill; "+ Add" offers
 * the rest, last. The links follow the properties in the same row: what the task connects to, each pill opening it and saying what
 * it is where its glyph doesn't ("Linked to", "Subtask of").
 */
export const TaskPageHeader: Story = {
  render: (args) => (
    <Stack gap="4">
      <Heading level={1} variant="document">
        Design the onboarding flow
      </Heading>
      <PropertyRow
        {...args}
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
            <DateRange due="Jul 1" startPrompt={false} />
            <EntityPill
              interactive
              entity={{ type: 'project', title: 'Website redesign', color: 'blue' }}
            />
          </>
        }
        addItems={TASK_ADD_ITEMS.filter((i) => i.key === 'start' || i.key === 'pull-request')}
        links={
          <>
            <EntityPill
              interactive
              prefix="Linked to"
              entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'indigo' }}
            />
            <EntityPill
              interactive
              prefix="Subtask of"
              entity={{
                type: 'parent',
                title: 'Ship onboarding v2',
                status: TaskStatus.IN_PROGRESS,
              }}
            />
          </>
        }
      />
      <TaskNoteCard
        title="Onboarding flow notes"
        project="Website redesign"
        projectColor="blue"
        tasksSummary="2 tasks, 1 in progress"
        updated="2h ago"
      />
    </Stack>
  ),
};

/**
 * A synced Linear task: its provider's status, priority and dates as `PropertyValue`s, words with no
 * capsule, as they can't be changed here; its project a pill that opens it. "+ Add" offers only
 * what is DevBrain's (Schedule time, Event), and a quiet sync note
 */
export const SyncedTask: Story = {
  args: {
    addItems: TASK_ADD_ITEMS.filter((i) => i.key === 'schedule' || i.key === 'event'),
    properties: (
      <>
        <PropertyValue glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
          In progress
        </PropertyValue>
        <PropertyValue glyph={<PriorityIcon priority={TaskPriority.MEDIUM} size={12} />}>
          Medium
        </PropertyValue>
        <PropertyValue glyph={CalendarDate} tone="overdue">
          Jul 1
        </PropertyValue>
        <EntityPill interactive entity={{ type: 'project', title: 'Platform', color: 'green' }} />
      </>
    ),
    links: (
      <>
        <SyncedBadge detail="ENG-124">Linear</SyncedBadge>
        <EntityPill interactive glyph={PullRequest}>
          #482 Fix token refresh
        </EntityPill>
      </>
    ),
    note: 'Synced 3 min ago',
  },
};

/** Detached from Linear: the whole "+ Add" comes back and edits stay local */
export const DetachedTask: Story = {
  args: {
    ...SyncedTask.args,
    addItems: TASK_ADD_ITEMS.filter((i) => i.key !== 'project'),
    note: 'Edits stay in DevBrain',
  },
};

/** A project: status, dates and a progress pill */
export const Project: Story = {
  args: {
    properties: (
      <>
        <EntityPill glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
          In progress
        </EntityPill>
        <DateRange start="Jun 2" due="Aug 29" />
        <EntityPill glyph={<ProgressRing value={3} total={12} size={12} />}>
          25%, 3 of 12 done
        </EntityPill>
      </>
    ),
    addItems: TASK_ADD_ITEMS.filter((i) => i.key === 'event'),
  },
};

/**
 * A sheet's properties as rows (`PropertyList`): an 88px name in the secondary grey, then the
 * value, a button with a row-shaped hover and a chevron on hover, focus or while open. An unset
 * value invites.
 */
export const List: Story = {
  render: () => (
    <div style={{ width: 340 }}>
      <PropertyList>
        <PropertyItem label="Status">
          <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
          In progress
        </PropertyItem>
        <PropertyItem label="Priority">
          <PriorityIcon priority={TaskPriority.HIGH} size={14} />
          High
        </PropertyItem>
        <PropertyItem label="Due date" data-popup-open="">
          <Icon icon={CalendarDate} size={14} />
          Fri, Jun 26
        </PropertyItem>
        <PropertyItem label="Start date" empty>
          Add start date
        </PropertyItem>
        <PropertyItem label="Project">
          <SwatchDot color="blue" />
          Auth Overhaul
        </PropertyItem>
      </PropertyList>
    </div>
  ),
};

/**
 * A rail's groups (`PropertyGroup`): the group's label and the rows' names in 12px
 * `muted-foreground`, a step behind the values. Labels are text, so never the placeholder grey
 */
export const Groups: Story = {
  render: () => (
    <Stack gap="6" style={{ width: 300 }}>
      <PropertyGroup label="Properties">
        <PropertyList>
          <PropertyItem label="Status">
            <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
            In progress
          </PropertyItem>
          <PropertyItem label="Due date">
            <Icon icon={CalendarDate} size={14} />
            Fri, Jun 26
          </PropertyItem>
          <PropertyItem label="Start date" empty>
            Add start date
          </PropertyItem>
        </PropertyList>
      </PropertyGroup>
      <PropertyGroup label="Linked">
        <PropertyList>
          <PropertyItem label="Project">
            <SwatchDot color="amber" />
            Auth Overhaul
          </PropertyItem>
        </PropertyList>
      </PropertyGroup>
    </Stack>
  ),
  globals: { theme: 'dark' },
};

export const GroupsLight: Story = {
  ...Groups,
  name: 'Groups (light)',
  globals: { theme: 'light' },
};

/**
 * A synced task's properties: its provider's values, read-only (`PropertyField`), lined up with
 * the values' text; and a field holding a pill of its own (a linked event, opening its menu).
 */
export const ListReadOnly: Story = {
  render: () => (
    <div style={{ width: 340 }}>
      <PropertyList>
        <PropertyField label="Status">
          <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
          In Progress
        </PropertyField>
        <PropertyField label="Priority">
          <PriorityIcon priority={TaskPriority.HIGH} size={14} />
          Urgent
        </PropertyField>
        <PropertyField label="Event">
          <EntityPill
            interactive
            entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'indigo' }}
          />
        </PropertyField>
        <PropertyItem label="Start date" empty>
          Add start date
        </PropertyItem>
      </PropertyList>
    </div>
  ),
};

/** Due dates in their tone: overdue and today, as a picker's value and read-only */
export const ListDueTones: Story = {
  render: () => (
    <div style={{ width: 340 }}>
      <PropertyList>
        <PropertyItem label="Due" tone="overdue">
          <Icon icon={CalendarDate} size={14} />
          Dec 8
        </PropertyItem>
        <PropertyItem label="Due" tone="today">
          <Icon icon={CalendarDate} size={14} />
          Today
        </PropertyItem>
        <PropertyField label="Due" tone="overdue">
          <Icon icon={CalendarDate} size={14} />
          Dec 8
        </PropertyField>
      </PropertyList>
    </div>
  ),
};

/** A value focused from the keyboard: the focus ring, and its chevron */
export const ListFocus: Story = {
  ...List,
  play: async () => {
    await userEvent.tab();
  },
};

/** Reduced motion: the hover fill and the chevron change at once */
export const ReducedMotion: Story = { ...List, globals: { motion: 'reduce' } };

/**
 * A project's rail as a card (`PropertyRail`): its groups with no headings (`heading={false}`, each a
 * section named by its `aria-label`), their lists stacked, a hairline between them; "+ Add" ends
 * Properties.
 * The card ground in light; the field's fill in the control's ring in dark.
 */
export const Rail: Story = {
  render: () => (
    <div style={{ width: 272 }}>
      <PropertyRail>
        <PropertyGroup label="Properties" heading={false}>
          <PropertyList layout="stacked">
            <PropertyField label="Status">
              <EntityPill
                interactive
                glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}
              >
                In progress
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
            <PropertyField label="Due" tone="overdue">
              <EntityPill interactive glyph={CalendarDate} tone="overdue">
                Dec 8
              </EntityPill>
            </PropertyField>
            <PropertyField label="Project">
              <EntityPill
                interactive
                entity={{ type: 'project', title: 'Public API', color: 'green' }}
              />
            </PropertyField>
            <PropertyField label="Scheduled">
              <EntityPill interactive glyph={Scheduled}>
                Thu, Dec 17, 2:00 PM
              </EntityPill>
            </PropertyField>
          </PropertyList>
          <div style={{ display: 'flex' }}>
            <PropertyAddMenu
              items={TASK_ADD_ITEMS.filter((i) => i.key === 'start' || i.key === 'parent')}
            />
          </div>
        </PropertyGroup>
        <PropertyGroup label="Linked" heading={false}>
          <PropertyList layout="stacked">
            <PropertyField label="Event">
              <EntityPill
                interactive
                entity={{ type: 'event', title: 'API review', color: 'indigo' }}
              />
            </PropertyField>
          </PropertyList>
        </PropertyGroup>
      </PropertyRail>
    </div>
  ),
  globals: { theme: 'light' },
};

export const RailDark: Story = {
  ...Rail,
  name: 'Rail (dark)',
  globals: { theme: 'dark' },
};

/**
 * A synced task's rail: Linear's values as `PropertyValue`s, their glyphs 8px in; its Linear group
 * under the hairline, "2d ago" (no glyph) 8px in under its name. No "+ Add".
 */
export const RailSynced: Story = {
  render: () => (
    <div style={{ width: 272 }}>
      <PropertyRail>
        <PropertyGroup label="Properties" heading={false}>
          <PropertyList layout="stacked">
            <PropertyField label="Status">
              <PropertyValue glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
                In Progress
              </PropertyValue>
            </PropertyField>
            <PropertyField label="Start">
              <PropertyValue glyph={CalendarDate}>Dec 10</PropertyValue>
            </PropertyField>
            <PropertyField label="Project">
              <EntityPill
                interactive
                entity={{ type: 'project', title: 'Mobile onboarding', color: 'amber' }}
              />
            </PropertyField>
          </PropertyList>
        </PropertyGroup>
        <PropertyGroup label="Linear" heading={false}>
          <PropertyList layout="stacked">
            <PropertyField label="Issue">
              <SourcePill>ENG-131</SourcePill>
            </PropertyField>
            <PropertyField label="Synced">
              <PropertyValue>2d ago</PropertyValue>
            </PropertyField>
          </PropertyList>
        </PropertyGroup>
      </PropertyRail>
    </div>
  ),
  globals: { theme: 'light' },
};

/**
 * A task page's rail, flush to the page with no card (`surface="none"`): its sections 24px apart,
 * each under a heading of the values' size, the values alone (`values="plain"`,
 * `names="hidden"`): no names beside them (they stay for a screen reader, and a value's tooltip
 * says its name), each value its 16px glyph and medium words. "Properties" keeps a row for the
 * priority and the dates while unset, as a quiet offer in the placeholder grey, regular
 * (`data-empty`), and ends in "+ Add" for everything else that is unset; "Project"
 * holds the project (or the offer "Add project") and "Linked" is there once it holds something. A
 * value that opens what it names (the project) has its
 * change button right after it, shown while the row is pointed at or focused.
 */
export const RailValues: Story = {
  render: () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, width: 240 }}>
      <PropertyRail density="compact" surface="none">
        <PropertyGroup label="Properties">
          <PropertyList values="plain" names="hidden">
            <PropertyField label="Status">
              <EntityPill
                interactive
                glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}
              >
                In progress
              </EntityPill>
            </PropertyField>
            <PropertyField label="Priority">
              <EntityPill
                interactive
                glyph={<PriorityIcon priority={TaskPriority.NONE} size={12} />}
                data-empty=""
              >
                No priority
              </EntityPill>
            </PropertyField>
            <PropertyField label="Dates">
              <EntityPill interactive glyph={CalendarDate} tone="overdue">
                Dec 8
              </EntityPill>
            </PropertyField>
            <PropertyField label="Add">
              <PropertyAddMenu
                items={TASK_ADD_ITEMS.filter((i) =>
                  ['schedule', 'event', 'pull-request', 'parent', 'task-note'].includes(i.key),
                )}
              />
            </PropertyField>
          </PropertyList>
        </PropertyGroup>
      </PropertyRail>
      <PropertyRail density="compact" surface="none">
        <PropertyGroup label="Project">
          <PropertyList values="plain" names="hidden">
            <PropertyField
              label="Project"
              action={<IconButton size="sm" icon={Repeat} label="Change project" />}
            >
              <EntityPill
                interactive
                entity={{ type: 'project', title: 'Public API', color: 'green' }}
              />
            </PropertyField>
          </PropertyList>
        </PropertyGroup>
      </PropertyRail>
    </div>
  ),
  globals: { theme: 'light' },
};

export const RailValuesDark: Story = {
  ...RailValues,
  name: 'Rail values (dark)',
  globals: { theme: 'dark' },
};

/**
 * A synced task's rail values: Linear's status as a `PropertyValue`, and what Linear leaves unset
 * and DevBrain can't set as `empty` ones ("No priority", "No dates", "No project"), in the
 * placeholder grey with no fill when pointed at, where a local task's rows offer to set them.
 */
export const RailValuesSynced: Story = {
  render: () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, width: 240 }}>
      <PropertyRail density="compact" surface="none">
        <PropertyGroup label="Properties">
          <PropertyList values="plain" names="hidden">
            <PropertyField label="Status">
              <PropertyValue glyph={<StatusIcon status={TaskStatus.CANCELLED} size={12} />}>
                Canceled
              </PropertyValue>
            </PropertyField>
            <PropertyField label="Priority">
              <PropertyValue empty glyph={<PriorityIcon priority={TaskPriority.NONE} size={12} />}>
                No priority
              </PropertyValue>
            </PropertyField>
            <PropertyField label="Dates">
              <PropertyValue empty glyph={CalendarDate}>
                No dates
              </PropertyValue>
            </PropertyField>
          </PropertyList>
        </PropertyGroup>
      </PropertyRail>
      <PropertyRail density="compact" surface="none">
        <PropertyGroup label="Project">
          <PropertyList values="plain" names="hidden">
            <PropertyField label="Project">
              <PropertyValue empty glyph={Projects}>
                No project
              </PropertyValue>
            </PropertyField>
          </PropertyList>
        </PropertyGroup>
      </PropertyRail>
    </div>
  ),
  globals: { theme: 'light' },
};

export const RailValuesSyncedDark: Story = {
  ...RailValuesSynced,
  name: 'Rail values, synced (dark)',
  globals: { theme: 'dark' },
};

/** A stacked list alone: each name over its value, the value at the column's edge. */
export const ListStacked: Story = {
  render: () => (
    <div style={{ width: 240 }}>
      <PropertyList layout="stacked">
        <PropertyItem label="Status">
          <StatusIcon status={TaskStatus.IN_PROGRESS} size={14} />
          In progress
        </PropertyItem>
        <PropertyField label="Priority">
          <PropertyValue glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>
            Urgent
          </PropertyValue>
        </PropertyField>
        <PropertyField label="Synced">
          <PropertyValue>3 min ago</PropertyValue>
        </PropertyField>
      </PropertyList>
    </div>
  ),
};
