import { describe, expect, it } from 'vitest';
import { meetingsToMention } from '@renderer/shared/lib/calendar/link-occurrences';
import { fakeEvent } from '../routing/fake-calendar';

// The meetings the editor's "@" menu offers for a repeating event (docs/calendar/occurrence-links.md,
// "Mentions"): of those search gives it, its next, counting today's, then the one before.

// a weekly 1:1 on Tuesdays at 10:30, from Tuesday 2 June 2026
const SERIES = fakeEvent('evt_1on1', 'Mitchell / Jesse 1:1', new Date(2026, 5, 2, 10, 30), {
  recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=TU',
});
const tuesday = (date: number) => new Date(2026, 5, date, 10, 30);
const meeting = (date: number, startAt = tuesday(date)) => ({
  originalStart: tuesday(date),
  startAt,
});

describe('meetingsToMention', () => {
  it('offers the next occurrence, then the one before, each with its day', () => {
    // Thursday 18 June
    const meetings = [meeting(16), meeting(23), meeting(30)];
    expect(meetingsToMention(SERIES, meetings, new Date(2026, 5, 18, 12))).toEqual([
      meeting(23),
      meeting(16),
    ]);
  });

  it("counts today's as the next, even once it has started", () => {
    const meetings = [meeting(9), meeting(16), meeting(23)];
    expect(meetingsToMention(SERIES, meetings, new Date(2026, 5, 16, 15))).toEqual([
      meeting(16),
      meeting(9),
    ]);
  });

  it('names an override by its original start at its own time, and offers one alone', () => {
    const moved = meeting(23, new Date(2026, 5, 24, 14));
    expect(meetingsToMention(SERIES, [moved], new Date(2026, 5, 18, 12))).toEqual([moved]);
  });

  it('offers the meeting a picker links when none is around now', () => {
    // the one occurrenceToLink picks, the latest before today
    expect(meetingsToMention(SERIES, [], new Date(2026, 5, 18, 12))).toEqual([meeting(16)]);
  });
});
