import { describe, expect, it } from 'vitest';
import type { EventId } from '@common/ids';
import { meetingsOf } from '@renderer/shared/hooks/use-workspace-editor-host';
import { fakeEvent } from '../routing/fake-calendar';

// The meetings the editor's "@" menu offers for a repeating event (docs/calendar/occurrence-links.md,
// "Mentions"): its next, counting today's, then the one before, from what the link pickers read.

// a weekly 1:1 on Tuesdays at 10:30, from Tuesday 2 June 2026
const SERIES = fakeEvent('evt_1on1', 'Mitchell / Jesse 1:1', new Date(2026, 5, 2, 10, 30), {
  recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=TU',
});
const tuesday = (date: number) => new Date(2026, 5, date, 10, 30);

describe('meetingsOf', () => {
  it('offers the next occurrence, then the one before, each with its day', () => {
    // Thursday 18 June
    const offered = meetingsOf([SERIES], SERIES, new Date(2026, 5, 18, 12));
    expect(offered).toEqual([
      { originalStart: tuesday(23), startAt: tuesday(23) },
      { originalStart: tuesday(16), startAt: tuesday(16) },
    ]);
  });

  it("counts today's as the next, even once it has started", () => {
    const offered = meetingsOf([SERIES], SERIES, new Date(2026, 5, 16, 15));
    expect(offered.map((at) => at.startAt)).toEqual([tuesday(16), tuesday(9)]);
  });

  it('passes over a cancelled occurrence, and names an override by its original start at its own time', () => {
    const moved = new Date(2026, 5, 24, 14);
    const series = {
      ...SERIES,
      exdates: [tuesday(16), tuesday(23)],
      overrideStarts: [tuesday(23)],
    };
    const override = fakeEvent('evt_row', 'Mitchell / Jesse 1:1', moved, {
      seriesId: SERIES.id as EventId,
      originalStartAt: tuesday(23),
    });
    const offered = meetingsOf([series, override], series, new Date(2026, 5, 18, 12));
    // the one before Jun 16 is Jun 9, outside the week before that the pickers read
    expect(offered).toEqual([{ originalStart: tuesday(23), startAt: moved }]);
  });

  it('offers the meeting a picker links when none is around now', () => {
    // nothing read for the range: the one occurrenceToLink picks, the latest before today
    expect(meetingsOf([], SERIES, new Date(2026, 5, 18, 12))).toEqual([
      { originalStart: tuesday(16), startAt: tuesday(16) },
    ]);
  });
});
