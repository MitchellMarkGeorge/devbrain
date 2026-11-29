import type { Meta, StoryObj } from '@storybook/react-vite';
import { SeriesStrip } from './SeriesStrip';

const meta = {
  title: 'Calendar/SeriesStrip',
  component: SeriesStrip,
  // the event sheet's content width
  decorators: [(Story) => <div style={{ width: 348 }}>{Story()}</div>],
  args: {
    title: 'Mitchell / Jesse 1:1',
    repeats: 'Every week on Tuesday',
    times: '10:30 – 11:00 AM',
    color: 'indigo',
    onClick: () => {},
  },
} satisfies Meta<typeof SeriesStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

/** In a meeting's sheet: the series it belongs to, which a click opens */
export const Default: Story = {};

/** A long title and rule are cut with "…" */
export const Long: Story = {
  args: {
    title: 'Platform architecture review and quarterly planning',
    repeats: 'Every 2 weeks on Monday, Wednesday and Friday',
  },
};

/** An all-day series has no times */
export const AllDay: Story = {
  args: { title: 'On call', repeats: 'Every month on day 1', times: undefined, color: 'amber' },
};
