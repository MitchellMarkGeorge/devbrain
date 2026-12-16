import type { Meta, StoryObj } from '@storybook/react-vite';
import { TaskNoteRow } from './TaskNoteRow';

const meta = {
  title: 'Detail/TaskNoteRow',
  component: TaskNoteRow,
  args: { title: 'Proration working notes', updated: 'Yesterday' },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 680 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TaskNoteRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** On the task page: the title and when it was edited, as a "Mentioned in" row */
export const Default: Story = {};

export const LongTitle: Story = {
  args: {
    title:
      'Notes from the proration review with billing, support and the two customers who reported it',
  },
};
