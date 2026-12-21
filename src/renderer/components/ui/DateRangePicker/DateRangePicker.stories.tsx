import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { DateRange } from 'react-day-picker';
import { DateRangePicker, type DateRangeEnd } from './DateRangePicker';

const TODAY = new Date(2026, 5, 22);

const meta = {
  title: 'UI/DateRangePicker',
  component: DateRangePicker,
  args: {
    today: TODAY,
    value: { from: new Date(2026, 5, 22), to: new Date(2026, 6, 1) },
    active: 'due',
  },
} satisfies Meta<typeof DateRangePicker>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Jun 22 (today) → Jul 1, the due field being set: Custom is checked, as no quick range matches.
 * Pick a quick range, or a day in the months.
 */
export const Default: Story = {
  render: function Default(args) {
    const [value, setValue] = useState<DateRange | undefined>(args.value);
    const [active, setActive] = useState<DateRangeEnd>(args.active ?? 'start');
    return (
      <div
        style={{
          display: 'inline-block',
          borderRadius: 'var(--radius-xl)',
          background: 'var(--overlay)',
          boxShadow: 'var(--shadow-overlay)',
        }}
      >
        <DateRangePicker
          {...args}
          value={value}
          onChange={setValue}
          active={active}
          onActiveChange={setActive}
          onCancel={() => setValue(args.value)}
          onApply={() => undefined}
        />
      </div>
    );
  },
};

/** A quick range chosen: This week, checked in the column */
export const QuickRange: Story = {
  ...Default,
  args: { value: { from: new Date(2026, 5, 22), to: new Date(2026, 5, 28) } },
};

/**
 * One month (`months={1}`), for a sheet, which two months are wider than: drawn as the date picker
 * is, in one `picker-width` column. The two dates are its first row, the quick ranges its quick
 * choices (a glyph, the name, the day the range ends, or a check on the one chosen)
 */
export const OneMonth: Story = { ...Default, args: { months: 1 } };

/** Without the quick ranges, and with Clear in place of Cancel and Apply */
export const Plain: Story = {
  render: (args) => (
    <div
      style={{
        display: 'inline-block',
        borderRadius: 'var(--radius-xl)',
        background: 'var(--overlay)',
        boxShadow: 'var(--shadow-overlay)',
      }}
    >
      <DateRangePicker {...args} quickRanges={[]} onClear={() => undefined} />
    </div>
  ),
};

/** Reduced motion: nothing in the picker moves */
export const ReducedMotion: Story = { ...Default, globals: { motion: 'reduce' } };
