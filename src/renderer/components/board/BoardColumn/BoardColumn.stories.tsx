import { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority, TaskStatus } from '@common/types';
import { storyDay } from '../../lib/story-dates';
import { TASK_STATUS_LABELS } from '../../types';
import {
  sampleEventLink,
  sampleLinear,
  sampleNoteLink,
  sampleProject,
  manyTasks,
  sampleTask,
} from '../../lists/TaskRow/fixtures';
import { BoardCard } from '../BoardCard';
import { DropdownMenuItem } from '../../ui/DropdownMenu';
import { Board, BoardColumn } from './BoardColumn';
import { BoardColumnSkeleton } from './BoardColumnSkeleton';

const DEVBRAIN = sampleProject('DevBrain 1.0', 'blue');

const notStarted = [
  sampleTask({
    title: 'Fix calendar sync for recurring events',
    priority: TaskPriority.HIGH,
    external: sampleLinear('ENG-131'),
    project: sampleProject('Calendar', 'green'),
    dueDate: storyDay(0),
  }),
  sampleTask({ title: 'Renew the domain', dueDate: storyDay(20) }),
];

const inProgress = [
  sampleTask({
    title: 'Ship the onboarding flow',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.HIGH,
    external: sampleLinear('ENG-124'),
    link: sampleEventLink('Mitchell / Jesse 1:1', 'indigo'),
    project: DEVBRAIN,
    subtaskProgress: { completed: 3, total: 4 },
    dueDate: storyDay(-3),
  }),
  sampleTask({
    title: 'Write the Q4 planning doc',
    status: TaskStatus.IN_PROGRESS,
    priority: TaskPriority.MEDIUM,
    link: sampleNoteLink('Q4 planning notes'),
    project: sampleProject('Planning', 'amber'),
    dueDate: storyDay(11),
  }),
];

const completed = [
  sampleTask({
    title: 'Set up the release pipeline',
    status: TaskStatus.COMPLETED,
    priority: TaskPriority.MEDIUM,
    external: sampleLinear('ENG-98'),
    project: DEVBRAIN,
    dueDate: storyDay(-2),
  }),
];

const meta = {
  title: 'Board/BoardColumn',
  component: BoardColumn,
  args: { status: TaskStatus.IN_PROGRESS, tasks: inProgress },
  argTypes: {
    status: {
      control: { type: 'select', labels: TASK_STATUS_LABELS },
      options: [TaskStatus.NOT_STARTED, TaskStatus.IN_PROGRESS, TaskStatus.COMPLETED],
    },
  },
} satisfies Meta<typeof BoardColumn>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: (args) => (
    <div style={{ width: 300 }}>
      <BoardColumn {...args} />
    </div>
  ),
};

export const Empty: Story = {
  render: (args) => (
    <div style={{ width: 300 }}>
      <BoardColumn {...args} status={TaskStatus.NOT_STARTED} tasks={[]} />
    </div>
  ),
};

/**
 * A card from another column dragged over this one (`dropLabel`): its cards dim under a panel
 * naming how the column is ordered, as the card goes where the sort puts it.
 */
export const DropTarget: Story = {
  args: { dropLabel: 'Sorted by Due date' },
  render: (args) => (
    <div style={{ width: 300, height: 520, display: 'flex' }}>
      <BoardColumn {...args} />
    </div>
  ),
};

/**
 * `renderCard` draws each card from the props the column gives it, `ref` included: a page wraps
 * each card in a hook of its own this way (the tasks board makes them draggable). Here the page
 * fades the first card with a style of its own.
 */
export const RenderCard: Story = {
  name: 'Cards drawn by the page',
  render: (args) => (
    <div style={{ width: 300 }}>
      <BoardColumn
        {...args}
        renderCard={(card, task) => (
          <BoardCard
            {...card}
            style={task.id === args.tasks[0]?.id ? { opacity: 0.4 } : undefined}
          />
        )}
      />
    </div>
  ),
};

/** Three lanes, 8px apart, with their counts; Completed has no "+ Add task" */
export const FullBoard: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div style={{ padding: 24, maxWidth: 1080 }}>
      <Board>
        <BoardColumn status={TaskStatus.NOT_STARTED} tasks={notStarted} count={notStarted.length} />
        <BoardColumn
          status={TaskStatus.IN_PROGRESS}
          tasks={inProgress}
          count={inProgress.length}
          cardProps={(_, i) => ({ state: i === 0 ? 'hover' : undefined })}
        />
        <BoardColumn
          status={TaskStatus.COMPLETED}
          tasks={completed}
          count={completed.length}
          add={false}
        />
      </Board>
    </div>
  ),
};

/**
 * A board narrower than its columns (a docked sheet beside it in a medium window): the columns
 * keep `board-column-min-width` (272px) and the board scrolls sideways, under a scrollbar along
 * its bottom edge.
 */
export const NarrowBoard: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div style={{ padding: 24, maxWidth: 640 }}>
      <Board>
        <BoardColumn status={TaskStatus.NOT_STARTED} tasks={notStarted} />
        <BoardColumn status={TaskStatus.IN_PROGRESS} tasks={inProgress} />
        <BoardColumn status={TaskStatus.COMPLETED} tasks={completed} add={false} />
      </Board>
    </div>
  ),
};

/**
 * 1,000 cards a column, loaded 100 at a time as `onEndReached` fires: the board fills the
 * window's height and each column scrolls its own cards under its header, drawing only the cards
 * in view, measured as they draw (pills wrap). The column binds no keys: the app's board keys move
 * focus through its `handle`, scrolling a card into view first.
 */
export const ThousandCards: Story = {
  name: '1,000 cards a column',
  parameters: { layout: 'fullscreen' },
  render: function ThousandCards() {
    const [loaded, setLoaded] = useState(100);
    const all = useMemo(() => manyTasks(3000), []);
    const column = (status: TaskStatus) =>
      all.filter((task) => task.status === status).slice(0, loaded);
    const more = () => setLoaded((count) => Math.min(1000, count + 100));
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          height: '100vh',
          boxSizing: 'border-box',
          padding: 24,
          maxWidth: 1080,
        }}
      >
        <Board>
          {[TaskStatus.NOT_STARTED, TaskStatus.IN_PROGRESS, TaskStatus.COMPLETED].map((status) => (
            <BoardColumn
              key={status}
              status={status}
              tasks={column(status)}
              rowCount={1000}
              onEndReached={more}
              add={status !== TaskStatus.COMPLETED}
            />
          ))}
        </Board>
      </div>
    );
  },
};

export const FullBoardDark: Story = {
  ...FullBoard,
  name: 'Full board (dark)',
  globals: { theme: 'dark' },
};
export const FullBoardLight: Story = {
  ...FullBoard,
  name: 'Full board (light)',
  globals: { theme: 'light' },
};

/**
 * Selection on the board: each card's checkbox at its top right, shown on every card once any is
 * selected; a selected card takes the accent's tint and edge.
 */
export const Selected: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div style={{ padding: 24, maxWidth: 1080 }}>
      <Board>
        <BoardColumn
          status={TaskStatus.NOT_STARTED}
          tasks={notStarted}
          count={notStarted.length}
          cardProps={(_, i) => ({ selected: i === 0, selecting: true, onSelect: () => {} })}
        />
        <BoardColumn
          status={TaskStatus.IN_PROGRESS}
          tasks={inProgress}
          count={inProgress.length}
          cardProps={(_, i) => ({ selected: i === 1, selecting: true, onSelect: () => {} })}
        />
      </Board>
    </div>
  ),
};

/**
 * Dragging, as a still: the card in the hand is lifted (2% larger, tilted 1.5°, the floating
 * shadow), its own place a faint copy, and the column under it tinted with a chip naming its order.
 */
export const Dragging: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div style={{ padding: 24, maxWidth: 1080, position: 'relative' }}>
      <Board>
        <BoardColumn
          status={TaskStatus.NOT_STARTED}
          tasks={notStarted}
          count={notStarted.length}
          cardProps={(_, i) => ({ placeholder: i === 0 })}
        />
        <BoardColumn
          status={TaskStatus.IN_PROGRESS}
          tasks={inProgress}
          count={inProgress.length}
          dropLabel="Sorted by Due date"
        />
      </Board>
      {/* the card in the hand: a row, so drawn in a grid of its own */}
      <div
        role="grid"
        aria-label="Dragged card"
        style={{ position: 'absolute', left: 360, top: 170, width: 300 }}
      >
        <BoardCard task={notStarted[0]!} lifted />
      </div>
    </div>
  ),
};
export const DraggingLight: Story = {
  ...Dragging,
  name: 'Dragging (light)',
  globals: { theme: 'light' },
};

function FoldingBoard() {
  const [folded, setFolded] = useState(true);
  return (
    <div style={{ padding: 24, maxWidth: 1080, height: 420, display: 'flex' }}>
      <Board>
        <BoardColumn status={TaskStatus.NOT_STARTED} tasks={notStarted} count={notStarted.length} />
        <BoardColumn status={TaskStatus.IN_PROGRESS} tasks={inProgress} count={inProgress.length} />
        <BoardColumn
          status={TaskStatus.COMPLETED}
          tasks={completed}
          count={completed.length}
          add={false}
          folded={folded}
          onFoldedChange={setFolded}
          menu={<DropdownMenuItem onClick={() => setFolded(true)}>Fold column</DropdownMenuItem>}
        />
      </Board>
    </div>
  );
}

/**
 * Completed folded to a 44px strip, its glyph, count and name upright; a click unfolds it, and its
 * "…" menu folds it again. The width closes in 200ms on `ease-move` as the cards fade.
 */
export const Folded: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <FoldingBoard />,
};

/** Reduced motion: folding and unfolding change the width at once, and end the same. */
export const ReducedMotion: Story = {
  ...Folded,
  name: 'Reduced motion',
  globals: { motion: 'reduce' },
};

/**
 * `BoardColumnSkeleton`: the board while it loads, one lane per column it will show, each with its
 * header and a few placeholder cards on the card's surface
 */
export const Skeleton: Story = {
  render: () => (
    <div style={{ height: 520, display: 'flex' }}>
      <Board>
        <BoardColumnSkeleton />
        <BoardColumnSkeleton
          labelWidth={72}
          cards={[
            [180, true],
            [210, false],
            [140, true],
          ]}
        />
      </Board>
    </div>
  ),
};
