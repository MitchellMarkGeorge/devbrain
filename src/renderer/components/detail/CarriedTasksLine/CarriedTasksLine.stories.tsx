import type { Meta, StoryObj } from '@storybook/react-vite';
import { storyDate } from '../../lib/story-dates';
import { CarriedTasksLine } from './CarriedTasksLine';

const meta = {
  title: 'Detail/CarriedTasksLine',
  component: CarriedTasksLine,
  args: { count: 2, from: storyDate(-6, 10, 30), onOpen: () => {}, onMove: () => {} },
  decorators: [
    (Story) => (
      <div style={{ width: 348 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CarriedTasksLine>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Under a meeting still to come: last week's open tasks, "2 still open from Jun 16", Move here on the right */
export const Default: Story = {};

/** One task */
export const One: Story = { args: { count: 1 } };

/** While the tasks move: Move here waits */
export const Moving: Story = { args: { moving: true } };
