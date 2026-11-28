import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { storyDate } from '../../lib/story-dates';
import { SeriesTimeline } from './SeriesTimeline';
import { LAST_MEETING, NEXT_MEETING, SAMPLE_SERIES } from './fixtures';

const meta = {
  title: 'Calendar/SeriesTimeline',
  component: SeriesTimeline,
  // the event sheet's content width
  decorators: [(Story) => <div style={{ width: 348 }}>{Story()}</div>],
  args: {
    occurrences: SAMPLE_SERIES,
    current: NEXT_MEETING.originalStartAt,
    color: 'indigo',
    onOpen: () => {},
    onShowEarlier: () => {},
  },
} satisfies Meta<typeof SeriesTimeline>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Opened on tomorrow's meeting: it is marked Next and selected */
export const OnNextMeeting: Story = {};

/** Opened on last week's: its note fills the dot, and its open tasks show in the in-progress colour */
export const OnPastMeeting: Story = {
  args: { current: LAST_MEETING.originalStartAt },
};

/** Click a row to select it, as the sheet then shows that meeting */
export const Interactive: Story = {
  render: (args) => {
    const [current, setCurrent] = useState(args.current);
    return (
      <SeriesTimeline {...args} current={current} onOpen={(o) => setCurrent(o.originalStartAt)} />
    );
  },
};

/**
 * The series opened on its own (from search or a note), with no meeting chosen: nothing is
 * selected
 */
export const NoMeetingChosen: Story = {
  args: { current: undefined },
};

/**
 * The series' time changed after a meeting got a note: the note stays, at the start it had, and
 * says the series no longer meets then
 */
export const Detached: Story = {
  args: {
    occurrences: [
      SAMPLE_SERIES[0],
      SAMPLE_SERIES[1],
      {
        originalStartAt: storyDate(-6, 10, 0),
        startAt: storyDate(-6, 10, 0),
        state: 'detached',
        note: { title: 'Planning notes' },
        tasks: { total: 1, open: 1 },
      },
      SAMPLE_SERIES[2],
    ],
  },
};

/** A new series: only meetings to come, and nothing earlier to load */
export const NewSeries: Story = {
  args: { occurrences: SAMPLE_SERIES.slice(0, 2), onShowEarlier: undefined },
};

/** A Google Calendar series keeps its calendar's colour */
export const CalendarColour: Story = {
  args: { color: 'green', current: LAST_MEETING.originalStartAt },
};
