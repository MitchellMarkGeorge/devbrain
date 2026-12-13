/**
 * A proposal, not the design system: ways to add a subtask on the task page, under its subtasks.
 * Today it is `QuickAddRow`: "+ Add subtask…", which, typing, takes the focused row's tint and ring,
 * a status icon, the default priority and date drawn as text, and a ↵ key. The same section in each:
 *
 * - **A. The row to be**: typing draws the subtask as its row will look, with no box: a status
 *   circle, the title, and on the right its priority and due date as pills that open their
 *   pickers, so they can be changed before ↵. "↵ to add" in the faint grey, only while typing.
 * - **B. A composer** (as Linear's sub-issues and Todoist's sub-tasks): a small card in the list
 *   with the title, a description, the pills and "+ Add", then Cancel and Add subtask.
 * - **C. A, pasting a list**: pasting several lines drafts a subtask per line; ↵ adds them all.
 */
import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { TaskId } from '@common/ids';
import { TaskPriority, TaskStatus } from '@common/types';
import { Add, Calendar } from '../../ui/icons';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { StatusIcon } from '../../entities/StatusIcon';
import { DetailSection } from '../../detail/DetailSection';
import { ProgressRing } from '../../ui/ProgressRing';
import { TaskList } from '../../lists/TaskList';
import { QuickAddRow } from '../../lists/QuickAddRow';
import { sampleTask } from '../../lists/TaskRow/fixtures';
import { storyDay } from '../../lib/story-dates';
import styles from './SubtaskAdd.module.css';

const meta = {
  title: 'Proposals/Quiet/Adding a subtask',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const DUE = storyDay(2);
const SUBTASKS = [
  sampleTask({
    id: 'tsk_a' as TaskId,
    title: 'Show the proration on the invoice preview',
    dueDate: DUE,
  }),
  sampleTask({
    id: 'tsk_b' as TaskId,
    title: 'Charge the difference on upgrade',
    status: TaskStatus.IN_PROGRESS,
    dueDate: DUE,
  }),
  sampleTask({
    id: 'tsk_c' as TaskId,
    title: 'Credit unused days on downgrade',
    status: TaskStatus.COMPLETED,
    dueDate: DUE,
  }),
];

function Section({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div className={styles.column}>
      <p className={styles.caption}>{caption}</p>
      <DetailSection
        spacing="page"
        tone="quiet"
        title="Subtasks"
        glyph={<ProgressRing value={1} total={3} size={12} />}
        count="1/3"
      >
        <div>
          <TaskList compact tasks={SUBTASKS} showParent={false} selectionBar={false} />
          {children}
        </div>
      </DetailSection>
    </div>
  );
}

const pills = (
  <>
    <EntityPill interactive glyph={<PriorityIcon priority={TaskPriority.LOW} size={12} />}>
      Low
    </EntityPill>
    <EntityPill interactive glyph={Calendar}>
      Jun 24
    </EntityPill>
  </>
);

/** Today: the ring, a status icon, the priority and date as text, and ↵ */
export const Today: Story = {
  render: () => (
    <Section caption="Today: QuickAddRow, typing">
      <QuickAddRow
        compact
        placeholder="Add subtask…"
        state="typing"
        defaultValue="Email the finance team"
        priority={TaskPriority.LOW}
        date="Jun 24"
      />
    </Section>
  ),
};

/** A. At rest: "+ Add subtask" in the placeholder grey, where the next row will be */
export const RowToBeAtRest: Story = {
  name: 'A. The row to be (at rest)',
  render: () => (
    <Section caption="A. At rest">
      <div className={styles.ghost}>
        <span className={styles.slot}>
          <Icon icon={Add} size={14} />
        </span>
        <span>Add subtask</span>
      </div>
    </Section>
  ),
};

/** A. Typing: the subtask as its row will look; the pills open their pickers before ↵ */
export const RowToBe: Story = {
  name: 'A. The row to be (typing)',
  render: () => (
    <Section caption="A. Typing: no box, the row as it will be; Low and Jun 24 open their pickers">
      <div className={styles.ghost} data-typing="">
        <span className={styles.slot}>
          <StatusIcon status={TaskStatus.NOT_STARTED} size={14} />
        </span>
        <span>
          Email the finance team
          <span className={styles.caret} />
        </span>
        <span className={styles.side}>
          {pills}
          <span className={styles.hint}>↵ to add</span>
        </span>
      </div>
    </Section>
  ),
};

/** B. A composer in the list, as Linear's and Todoist's */
export const Composer: Story = {
  name: 'B. A composer',
  render: () => (
    <Section caption="B. A composer: a title, a description, its pills, then Add subtask">
      <div className={styles.composer}>
        <div className={styles.composerTitle}>
          <StatusIcon status={TaskStatus.NOT_STARTED} size={14} />
          <span>
            Email the finance team
            <span className={styles.caret} />
          </span>
        </div>
        <div className={styles.composerDescription}>Add a description…</div>
        <div className={styles.composerFoot}>
          {pills}
          <EntityPill interactive glyph={Add}>
            Add
          </EntityPill>
          <span className={styles.spacer} />
          <Button size="sm" variant="ghost">
            Cancel
          </Button>
          <Button size="sm" variant="primary">
            Add subtask
          </Button>
        </div>
      </div>
    </Section>
  ),
};

/** C. A, pasting a list: a draft per line, all added on ↵ */
export const PasteAList: Story = {
  name: 'C. A, pasting a list',
  render: () => (
    <Section caption="C. Pasting three lines drafts three subtasks; ↵ adds them all, Esc drops them">
      {['Email the finance team', 'Update the pricing page', 'Tell support about the change'].map(
        (title) => (
          <div key={title} className={styles.ghost} data-typing="">
            <span className={styles.slot}>
              <span className={styles.dashed} />
            </span>
            <span className={styles.draft}>{title}</span>
            <span className={styles.side}>
              <EntityPill glyph={Calendar}>Jun 24</EntityPill>
            </span>
          </div>
        ),
      )}
      <div className={styles.pasteBar}>
        <span>3 subtasks from what you pasted</span>
        <span>↵ to add all · Esc to drop</span>
      </div>
    </Section>
  ),
};
