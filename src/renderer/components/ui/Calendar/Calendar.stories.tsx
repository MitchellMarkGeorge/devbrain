import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { DateRange } from 'react-day-picker';
import { Calendar } from './Calendar';

// a fixed month, so the picture does not change from day to day
const TODAY = new Date(2026, 5, 22);

const meta = {
  title: 'UI/Calendar',
  component: Calendar,
  args: { today: TODAY, defaultMonth: TODAY },
} satisfies Meta<typeof Calendar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const SingleSelection: Story = {
  render: (args) => {
    const [selected, setSelected] = useState<Date | undefined>(new Date(2026, 5, 24));
    return <Calendar {...args} mode="single" selected={selected} onSelect={setSelected} />;
  },
};

/** The start and due range picker */
export const Range: Story = {
  render: (args) => {
    const [range, setRange] = useState<DateRange | undefined>({
      from: new Date(2026, 5, 23),
      to: new Date(2026, 5, 26),
    });
    return <Calendar {...args} mode="range" selected={range} onSelect={setRange} />;
  },
};

/** A range across weeks: its ends on `secondary`, the days between as `item-hover` squares */
export const RangeAcrossWeeks: Story = {
  render: (args) => {
    const [range, setRange] = useState<DateRange | undefined>({
      from: new Date(2026, 5, 10),
      to: new Date(2026, 5, 24),
    });
    return <Calendar {...args} mode="range" selected={range} onSelect={setRange} />;
  },
};

/**
 * Today inside a range: it keeps its red chip with the white number on the band (a red number on
 * the band's fill was under 4.5:1)
 */
export const TodayInRange: Story = {
  render: (args) => {
    const [range, setRange] = useState<DateRange | undefined>({
      from: new Date(2026, 5, 19),
      to: new Date(2026, 5, 25),
    });
    return <Calendar {...args} mode="range" selected={range} onSelect={setRange} />;
  },
};

export const TodayInRangeLight: Story = { ...TodayInRange, globals: { theme: 'light' } };

/** A range that starts and ends on the same day */
export const OneDayRange: Story = {
  render: (args) => {
    const [range, setRange] = useState<DateRange | undefined>({
      from: new Date(2026, 5, 18),
      to: new Date(2026, 5, 18),
    });
    return <Calendar {...args} mode="range" selected={range} onSelect={setRange} />;
  },
};

export const OnCard: Story = {
  render: () => (
    <div
      style={{
        display: 'inline-block',
        padding: 12,
        borderRadius: 'var(--radius-lg)',
        background: 'var(--dialog)',
        boxShadow: 'var(--shadow-dialog)',
      }}
    >
      <Calendar today={TODAY} defaultMonth={TODAY} mode="single" selected={new Date(2026, 5, 24)} />
    </div>
  ),
};

/** Today chosen: the red chip keeps, with a red ring around it */
export const TodaySelected: Story = {
  args: { variant: 'picker', mode: 'single', selected: TODAY },
};

/**
 * The week a view shows, on a band (`band`): the calendar page's month popover. Today keeps its
 * chip; a click picks a day without filling it
 */
export const Band: Story = {
  args: {
    mode: 'single',
    band: { from: new Date(2026, 5, 22), to: new Date(2026, 5, 28) },
  },
};

/** The same in the light theme */
export const BandLight: Story = { ...Band, globals: { theme: 'light' } };

/** The date pickers' layout: ‹ June 2026 › with the month centred */
export const Picker: Story = {
  args: { variant: 'picker', mode: 'single', selected: new Date(2026, 5, 24) },
};

/** Two months for the range picker, without outside days */
export const PickerTwoMonths: Story = {
  render: (args) => {
    const [range, setRange] = useState<DateRange | undefined>({
      from: new Date(2026, 5, 22),
      to: new Date(2026, 6, 1),
    });
    return (
      <Calendar
        {...args}
        variant="picker"
        numberOfMonths={2}
        showOutsideDays={false}
        mode="range"
        selected={range}
        onSelect={setRange}
      />
    );
  },
};

/**
 * Reduced motion (the toolbar's Motion › Reduced): it opens and closes with no growth, slide or
 * fade, and ends the same.
 */
export const ReducedMotion: Story = { ...Picker, globals: { motion: 'reduce' } };
