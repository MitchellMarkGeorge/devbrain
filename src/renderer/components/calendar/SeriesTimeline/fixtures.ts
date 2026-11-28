import { storyDate } from '../../lib/story-dates';
import type { SeriesOccurrenceData } from './SeriesTimeline';

// a weekly 1:1, Tuesdays 10:30, around the story's now (Monday 22 June 2026, 9:48 AM)
const tuesday = (days: number) => storyDate(days, 10, 30);

/**
 * The 1:1's meetings, newest first: two to come (the next is tomorrow), one last week with a note
 * and open tasks, one moved a day, one with nothing linked, one cancelled, one older.
 */
export const SAMPLE_SERIES: SeriesOccurrenceData[] = [
  { originalStartAt: tuesday(8), startAt: tuesday(8), note: null, tasks: { total: 0, open: 0 } },
  { originalStartAt: tuesday(1), startAt: tuesday(1), note: null, tasks: { total: 0, open: 0 } },
  {
    originalStartAt: tuesday(-6),
    startAt: tuesday(-6),
    note: { title: '1:1 · Jun 16' },
    tasks: { total: 3, open: 2 },
  },
  {
    originalStartAt: tuesday(-13),
    // moved to the Wednesday
    startAt: tuesday(-12),
    note: { title: '1:1 · Jun 9' },
    tasks: { total: 2, open: 0 },
  },
  {
    originalStartAt: tuesday(-20),
    startAt: tuesday(-20),
    note: null,
    tasks: { total: 0, open: 0 },
  },
  {
    originalStartAt: tuesday(-27),
    startAt: tuesday(-27),
    state: 'cancelled',
    note: null,
    tasks: { total: 0, open: 0 },
  },
  {
    originalStartAt: tuesday(-34),
    startAt: tuesday(-34),
    note: { title: '1:1 · May 19' },
    tasks: { total: 1, open: 0 },
  },
];

/** tomorrow's meeting: the one the sheet shows when the 1:1 is opened from the calendar */
export const NEXT_MEETING = SAMPLE_SERIES[1];
/** last week's, with a note and tasks */
export const LAST_MEETING = SAMPLE_SERIES[2];
