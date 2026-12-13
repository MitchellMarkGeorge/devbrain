import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { TaskId } from '@common/ids';
import { TaskPriority } from '@common/types';
import { Calendar } from '../../ui/icons';
import { EntityPill } from '../../entities/EntityPill';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { TaskList } from '../../lists/TaskList';
import { sampleTask } from '../../lists/TaskRow/fixtures';
import type { TaskRowData } from '../../lists/TaskRow';
import { RichTextEditor } from '@renderer/editor/RichTextEditor';
import { TaskComposer, TaskComposerTrigger } from './TaskComposer';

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

// the page's description editor, as the app passes it
const description = (
  <RichTextEditor label="Description" initialValue="" compact placeholder="Add a description…" />
);

const meta = {
  title: 'Detail/TaskComposer',
  component: TaskComposer,
  args: {
    placeholder: 'Subtask title',
    submitLabel: 'Add subtask',
    pills,
    description,
    onSubmit: () => {},
    onCancel: () => {},
    autoFocus: false,
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 680 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TaskComposer>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Open, empty: the title's placeholder, the description, the pills, Cancel and Add subtask */
export const Empty: Story = {};

/** Typing a title: Add subtask is enabled; ↵ adds it and keeps the composer open */
export const Typing: Story = { args: { defaultTitle: 'Email the finance team' } };

/** Without a description, as a create dialog's drafted tasks */
export const TitleOnly: Story = {
  args: { description: undefined, placeholder: 'Task title', submitLabel: 'Add task' },
};

/** In a list: "+ Add subtask" opens it; each one added joins the list above */
export const InAList: Story = {
  render: function InAList(args) {
    const [open, setOpen] = useState(false);
    const [tasks, setTasks] = useState<TaskRowData[]>([
      sampleTask({ id: 'tsk_1' as TaskId, title: 'Per-project keys' }),
    ]);
    return (
      <div>
        <TaskList compact tasks={tasks} selectionBar={false} />
        {open ? (
          <TaskComposer
            {...args}
            autoFocus
            onSubmit={({ title }) =>
              setTasks((list) => [
                ...list,
                sampleTask({ id: `tsk_${list.length + 1}` as TaskId, title }),
              ])
            }
            onCancel={() => setOpen(false)}
          />
        ) : (
          <TaskComposerTrigger onClick={() => setOpen(true)}>Add subtask</TaskComposerTrigger>
        )}
      </div>
    );
  },
};
