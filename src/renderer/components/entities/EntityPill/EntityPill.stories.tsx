import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent } from 'storybook/test';
import { CalendarDate, Tasks, Add } from '../../ui/icons';
import { Flex, Stack } from '../../layout/Flex';
import { Text } from '../../layout/Text';
import { PriorityIcon } from '../PriorityIcon';
import { ProgressRing } from '../../ui/ProgressRing';
import { StatusIcon } from '../StatusIcon';
import { TaskPriority, TaskStatus } from '@common/types';
import { EntityPill } from './EntityPill';
import { SplitPill, SplitPillChevron } from './SplitPill';

const meta = {
  title: 'Entities/EntityPill',
  component: EntityPill,
  args: { entity: { type: 'project', title: 'Website redesign', color: 'blue' } },
  argTypes: { prefix: { control: 'text' } },
} satisfies Meta<typeof EntityPill>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/**
 * One per thing it links to, from core's summaries: a project (in its colour, or none), a note, a
 * task and a subtask's parent (their status icons), and an event (its colour's bar). A colour is a
 * swatch name or a `#rrggbb` from core; anything else is ignored.
 */
export const Types: Story = {
  render: () => (
    <Flex gap="2" wrap="wrap">
      <EntityPill entity={{ type: 'project', title: 'Website redesign', color: 'blue' }} />
      <EntityPill entity={{ type: 'project', title: 'No colour', color: null }} />
      <EntityPill entity={{ type: 'project', title: 'Hex colour', color: '#d946ef' }} />
      <EntityPill entity={{ type: 'note', title: 'Q3 planning notes' }} />
      <EntityPill
        entity={{ type: 'task', title: 'Ship onboarding', status: TaskStatus.IN_PROGRESS }}
      />
      <EntityPill
        entity={{ type: 'parent', title: 'Calendar sync', status: TaskStatus.NOT_STARTED }}
      />
      <EntityPill entity={{ type: 'event', title: 'Mitchell / Jesse 1:1', color: 'green' }} />
      <EntityPill entity={{ type: 'event', title: 'Not a colour', color: 'url(evil)' }} />
    </Flex>
  ),
};

/** Property values use the same pill with their own glyph */
export const Properties: Story = {
  render: () => (
    <Flex gap="2" wrap="wrap">
      <EntityPill glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
        In progress
      </EntityPill>
      <EntityPill glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}>High</EntityPill>
      <EntityPill glyph={CalendarDate}>Jul 1</EntityPill>
      <EntityPill glyph={<ProgressRing value={3} total={12} size={12} />}>
        25%, 3 of 12 done
      </EntityPill>
      <EntityPill glyph={Tasks}>3 tasks, 2 in progress</EntityPill>
      <EntityPill glyph={Add}>Add</EntityPill>
    </Flex>
  ),
};

/**
 * A due date takes its tone (`tone`, from `dueTone`): overdue in `date-overdue`, today in
 * `date-today`, label and glyph, pointed at or not; a later one stays muted. The rule holds
 * wherever a due date shows.
 */
export const DueTones: Story = {
  name: 'Due dates',
  render: () => (
    <Flex gap="2" wrap="wrap">
      <EntityPill glyph={CalendarDate} tone="overdue">
        Oct 26
      </EntityPill>
      <EntityPill glyph={CalendarDate} tone="today">
        Today
      </EntityPill>
      <EntityPill glyph={CalendarDate}>Jul 1</EntityPill>
    </Flex>
  ),
};

/**
 * An event link names the instance it is for: a meeting of a series adds its day in
 * `subtle-foreground` after a gap, and one no longer on the calendar (cancelled, or removed by
 * sync) is dimmed with its title struck through. One the series no longer has because its time or
 * repeat changed (a mention of 10:30 after the 1:1 moved to 11:00) is only dimmed: nobody
 * cancelled it. Each opens that meeting.
 */
export const Meetings: Story = {
  render: () => {
    const jun16 = new Date(2026, 5, 16, 10, 30);
    return (
      <Flex gap="2" wrap="wrap">
        <EntityPill entity={{ type: 'event', title: 'Design review', color: 'indigo' }} />
        <EntityPill
          entity={{
            type: 'event',
            title: 'Mitchell / Jesse 1:1',
            color: 'green',
            startAt: jun16,
            originalStart: jun16,
          }}
        />
        <EntityPill
          entity={{
            type: 'event',
            title: 'Mitchell / Jesse 1:1',
            color: 'green',
            startAt: new Date(2026, 5, 9, 10, 30),
            originalStart: new Date(2026, 5, 9, 10, 30),
            cancelled: true,
          }}
        />
        <EntityPill
          entity={{
            type: 'event',
            title: 'Mitchell / Jesse 1:1',
            color: 'green',
            startAt: new Date(2026, 5, 2, 10, 30),
            originalStart: new Date(2026, 5, 2, 10, 30),
            cancelled: true,
            notInSeries: true,
          }}
        />
        <EntityPill entity={{ type: 'event', title: 'Offsite', color: 'pink', cancelled: true }} />
      </Flex>
    );
  },
};

export const WithPrefix: Story = {
  args: {
    entity: { type: 'event', title: 'Design review', color: 'indigo' },
    prefix: 'Linked to',
  },
};

/**
 * On the control surface wherever it sits: a fill a step above the ground, a faint edge and a
 * small soft shadow, so it reads as a chip on the page, a card, a hovered or a selected row alike.
 */
export const OnSurfaces: Story = {
  render: () => (
    <Stack gap="3">
      {[
        ['var(--panel)', 'Page'],
        ['var(--card)', 'Card'],
        ['var(--hover)', 'Hovered row'],
        ['var(--accent-tint)', 'Selected row'],
      ].map(([ground, label]) => (
        <Flex
          key={label}
          gap="3"
          align="center"
          style={{
            background: ground,
            padding: 'var(--space-3)',
            borderRadius: 'var(--radius-xl)',
          }}
        >
          <Text size="xs" tone="muted" style={{ width: 80 }}>
            {label}
          </Text>
          <EntityPill size="sm" entity={{ type: 'project', title: 'Mobile app', color: 'pink' }} />
          <EntityPill size="sm" entity={{ type: 'event', title: 'Standup', color: 'blue' }} />
        </Flex>
      ))}
    </Stack>
  ),
};

/**
 * Read-only (`interactive={false}`): a synced task's or project's own values among the pill rows,
 * which its provider sets. The same capsule as a pill that opens something, but a `span`: no hover,
 * no press, no pointer. `data-empty` for one its provider leaves unset, in the placeholder grey.
 */
export const ReadOnly: Story = {
  render: () => (
    <Flex gap="2" wrap="wrap">
      <EntityPill
        interactive={false}
        glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}
      >
        In Review
      </EntityPill>
      <EntityPill
        interactive={false}
        glyph={<PriorityIcon priority={TaskPriority.HIGH} size={12} />}
      >
        High
      </EntityPill>
      <EntityPill interactive={false} glyph={CalendarDate} tone="overdue">
        Jun 15 → Jun 24
      </EntityPill>
      <EntityPill
        interactive={false}
        glyph={<PriorityIcon priority={TaskPriority.NONE} size={12} />}
        data-empty=""
      >
        No priority
      </EntityPill>
      <EntityPill interactive={false} glyph={CalendarDate} data-empty="">
        No dates
      </EntityPill>
    </Flex>
  ),
};

export const ReadOnlyDark: Story = {
  ...ReadOnly,
  name: 'Read-only (dark)',
  globals: { theme: 'dark' },
};

/** 24px (a dialog's properties, a page's links) and 22px (`size="sm"`, in a list row or a card) */
export const Sizes: Story = {
  render: () => (
    <Flex gap="2" align="center">
      <EntityPill entity={{ type: 'project', title: 'Website redesign', color: 'blue' }} />
      <EntityPill
        size="sm"
        entity={{ type: 'project', title: 'Website redesign', color: 'blue' }}
      />
      <EntityPill size="sm" glyph={<StatusIcon status={TaskStatus.IN_PROGRESS} size={12} />}>
        In progress
      </EntityPill>
    </Flex>
  ),
};

/**
 * At rest, pointed at (drawn by `data-popup-open`, the look it keeps while its picker is open),
 * and from the keyboard. Hold one: it shrinks to 97% while pressed.
 */
export const States: Story = {
  render: () => (
    <Flex gap="2" align="center">
      <EntityPill entity={{ type: 'project', title: 'Rest', color: 'blue' }} />
      <EntityPill data-popup-open="" entity={{ type: 'project', title: 'Hover', color: 'blue' }} />
      <EntityPill data-disabled="" entity={{ type: 'project', title: 'Disabled', color: 'blue' }} />
    </Flex>
  ),
};

export const Focus: Story = {
  render: () => (
    <EntityPill entity={{ type: 'project', title: 'Website redesign', color: 'blue' }} />
  ),
  play: async () => {
    await userEvent.tab();
  },
};

/** Reduced motion: a press no longer shrinks the pill, and its hover changes at once */
export const ReducedMotion: Story = {
  globals: { motion: 'reduce' },
  render: () => (
    <Flex gap="2" align="center">
      <EntityPill entity={{ type: 'project', title: 'Website redesign', color: 'blue' }} />
      <EntityPill entity={{ type: 'note', title: 'Q3 planning notes' }} />
    </Flex>
  ),
};

/**
 * `SplitPill`: a relation you can open and change, each in one click. The pill opens the item; the
 * chevron opens its picker or menu (a task page's project, parent, link and pull request).
 */
export const Split: Story = {
  render: () => (
    <Flex gap="2" wrap="wrap">
      <SplitPill aria-label="Project">
        <EntityPill
          interactive
          entity={{ type: 'project', title: 'Website redesign', color: 'blue' }}
        />
        <SplitPillChevron aria-label="Change project" />
      </SplitPill>
      <SplitPill aria-label="Parent task">
        <EntityPill
          interactive
          entity={{ type: 'parent', title: 'Calendar sync', status: TaskStatus.IN_PROGRESS }}
        />
        <SplitPillChevron aria-label="Change parent task" />
      </SplitPill>
      <SplitPill aria-label="Link">
        <EntityPill interactive entity={{ type: 'note', title: 'Q3 planning notes' }} />
        <SplitPillChevron aria-label="Change link" />
      </SplitPill>
    </Flex>
  ),
};

/** The chevron pointed at: only its half steps up. */
export const SplitHover: Story = {
  render: () => (
    <SplitPill aria-label="Project">
      <EntityPill
        interactive
        entity={{ type: 'project', title: 'Website redesign', color: 'blue' }}
      />
      <SplitPillChevron aria-label="Change project" />
    </SplitPill>
  ),
  play: async ({ canvas }) => {
    await userEvent.hover(canvas.getByRole('button', { name: 'Change project' }));
  },
};
