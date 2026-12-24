import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskPriority } from '@common/types';
import { PriorityIcon } from '../../entities/PriorityIcon';
import { TaskComposer, TaskComposerTrigger } from '../../detail/TaskComposer';
import { DraftTaskList, DraftTaskRow } from './DraftTaskRow';

const meta = {
  title: 'Lists/DraftTaskRow',
  component: DraftTaskRow,
  args: { title: 'Task title', onRemove: () => {} },
  decorators: [
    (Story) => (
      <div style={{ width: 568 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DraftTaskRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** The subtasks typed into the new-task dialog. */
export const Subtasks: Story = {
  render: () => (
    <div>
      <DraftTaskRow title="Generate the code verifier and challenge" />
      <DraftTaskRow title="Exchange the code for tokens" />
      <DraftTaskRow title="Store the refresh token in the keychain" />
    </div>
  ),
};

export const Hover: Story = { args: { state: 'hover' } };

/** With what was picked for it: its priority and due date, quiet on the right */
export const WithMeta: Story = {
  args: {
    meta: (
      <>
        <PriorityIcon priority={TaskPriority.HIGH} size={14} />
        Jun 24
      </>
    ),
  },
};

/** A new task's subtasks: the label and count, the rows, then "+ Add subtask" opening the composer */
export const List: Story = {
  render: function Render() {
    const [tasks, setTasks] = useState([
      'Register a passkey on the account page',
      'Verify the passkey assertion at sign-in',
    ]);
    const [open, setOpen] = useState(false);
    return (
      <DraftTaskList
        label="Subtasks"
        count={tasks.length}
        adder={
          open ? (
            <TaskComposer
              description={false}
              submitVariant="default"
              placeholder="Subtask title"
              submitLabel="Add subtask"
              onSubmit={({ title }) => setTasks((t) => [...t, title])}
              onCancel={() => setOpen(false)}
            />
          ) : (
            <TaskComposerTrigger onClick={() => setOpen(true)}>Add subtask</TaskComposerTrigger>
          )
        }
      >
        {tasks.map((title) => (
          <DraftTaskRow
            key={title}
            title={title}
            onRemove={() => setTasks((t) => t.filter((x) => x !== title))}
          />
        ))}
      </DraftTaskList>
    );
  },
};
