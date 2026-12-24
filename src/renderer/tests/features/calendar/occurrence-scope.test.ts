import { describe, expect, it } from 'vitest';
import type { CalendarId } from '@common/ids';
import {
  deleteScopes,
  editScopes,
  eventRefOf,
  planDelete,
  planEdit,
  seriesOccurrenceOf,
  type EventTarget,
} from '@renderer/features/calendar/lib/occurrence';
import {
  canSplit,
  repeatPresetOf,
  repeatRule,
  shiftWeekdays,
  repeatPhrase,
} from '@renderer/features/calendar/lib/repeat';
import { event, id } from '../../fixtures/calendar';
import { parseDateString } from '@common/dates';

// The event sheet's occurrence-scope choices (docs/calendar/fullcalendar-adapter.md, "Editing and
// deleting a recurring event"): which choices an edit or delete of an occurrence offers, and the
// route and input each choice calls.

const H = 60 * 60_000;

// a daily 9:00 standup from Monday 5 October 2026, an hour long
const series = event({
  id: id('evt_standup'),
  title: 'Standup',
  startAt: new Date('2026-10-05T13:00:00Z'),
  endAt: new Date('2026-10-05T14:00:00Z'),
  timeZone: 'America/Toronto',
  recurrenceRule: 'RRULE:FREQ=DAILY',
});
// Thursday's occurrence, as FullCalendar expanded it
const thursday = new Date('2026-10-08T13:00:00Z');
const expanded: EventTarget = { event: series, occurrenceStart: thursday };
// Wednesday's, moved to 10:00: an override
const movedRow = event({
  id: id('evt_standup_wed'),
  title: 'Standup',
  startAt: new Date('2026-10-07T14:00:00Z'),
  endAt: new Date('2026-10-07T15:00:00Z'),
  seriesId: series.id,
  originalStartAt: new Date('2026-10-07T13:00:00Z'),
});
const oneOff = event({
  id: id('evt_review'),
  startAt: new Date('2026-10-06T17:00:00Z'),
  endAt: new Date('2026-10-06T18:00:00Z'),
});

describe("the sheet's ref (what its note and tasks are read and linked by)", () => {
  it('names a one-off by itself, for core to fill in its start', () => {
    const oneOff = event({
      id: id('evt_review'),
      title: 'Review',
      startAt: thursday,
      endAt: new Date(thursday.getTime() + H),
    });
    expect(eventRefOf({ event: oneOff })).toEqual({ eventId: 'evt_review' });
  });

  it('names an unedited occurrence by its series and the start it was opened at', () => {
    expect(eventRefOf(expanded)).toEqual({ eventId: series.id, originalStart: thursday });
    // a series opened at no occurrence is never linked whole
    expect(eventRefOf({ event: series })).toEqual({
      eventId: series.id,
      originalStart: series.startAt,
    });
  });

  it('names an override by the row, which core reads as its series and start', () => {
    expect(eventRefOf({ event: movedRow })).toEqual({ eventId: movedRow.id });
    // a start the URL names with it is not the row's: the row stands for its occurrence
    expect(eventRefOf({ event: movedRow, occurrenceStart: thursday })).toEqual({
      eventId: movedRow.id,
    });
  });
});

describe('the occurrence a target is', () => {
  it('is none for a one-off', () => {
    expect(seriesOccurrenceOf({ event: oneOff })).toBeNull();
  });

  it('is the clicked start of an expanded occurrence, lasting as the series does', () => {
    expect(seriesOccurrenceOf(expanded)).toEqual({
      seriesId: series.id,
      originalStartAt: thursday,
      start: thursday,
      end: new Date(thursday.getTime() + H),
    });
  });

  it('is the series’ first when the URL named no occurrence', () => {
    expect(seriesOccurrenceOf({ event: series })?.originalStartAt).toEqual(series.startAt);
  });

  it('is an override’s own series and original start, drawn where it moved', () => {
    expect(seriesOccurrenceOf({ event: movedRow })).toEqual({
      seriesId: series.id,
      originalStartAt: movedRow.originalStartAt,
      start: movedRow.startAt,
      end: movedRow.endAt,
    });
  });
});

describe('the choices offered', () => {
  const available = (choices: { scope: string; unavailable?: string }[]) =>
    choices.filter((choice) => !choice.unavailable).map((choice) => choice.scope);

  it('offers all three for a change of title, time or place', () => {
    expect(available(editScopes({ title: 'Sync' }, series.recurrenceRule))).toEqual([
      'this',
      'following',
      'all',
    ]);
    expect(available(deleteScopes(series.recurrenceRule))).toEqual(['this', 'following', 'all']);
  });

  it('leaves out "This event" for a new calendar or rule: an occurrence repeats with its series', () => {
    expect(
      available(editScopes({ calendarId: 'cal_home' as CalendarId }, series.recurrenceRule)),
    ).toEqual(['following', 'all']);
    expect(available(editScopes({ recurrenceRule: null }, series.recurrenceRule))).toEqual([
      'following',
      'all',
    ]);
  });

  it('leaves out "This and following" for a rule core can’t split', () => {
    for (const rule of [
      'RRULE:FREQ=DAILY\nRDATE:20261010T090000',
      'RRULE:FREQ=DAILY\nEXRULE:FREQ=WEEKLY;BYDAY=SA',
      'RRULE:FREQ=WEEKLY;BYDAY=MO\nRRULE:FREQ=WEEKLY;BYDAY=TH',
    ]) {
      expect(canSplit(rule), rule).toBe(false);
      expect(available(editScopes({ title: 'Sync' }, rule))).toEqual(['this', 'all']);
      expect(available(deleteScopes(rule))).toEqual(['this', 'all']);
    }
    expect(canSplit('RRULE:FREQ=DAILY\nEXDATE:20261009T090000')).toBe(true);
  });
});

describe('the call each choice makes', () => {
  it('updates and deletes a one-off directly, whatever the scope', () => {
    expect(planEdit({ event: oneOff }, 'this', { title: 'Review' })).toEqual({
      route: 'update',
      input: { id: oneOff.id, title: 'Review' },
    });
    expect(planDelete({ event: oneOff }, 'all')).toEqual({
      route: 'delete',
      input: { id: oneOff.id },
    });
  });

  it('sends "This event" and "This and following" to the occurrence routes', () => {
    const later = {
      startAt: new Date(thursday.getTime() + H),
      endAt: new Date(thursday.getTime() + 2 * H),
    };
    expect(planEdit(expanded, 'this', later)).toEqual({
      route: 'updateOccurrence',
      input: { seriesId: series.id, originalStartAt: thursday, scope: 'this', ...later },
    });
    expect(planEdit(expanded, 'following', { location: 'Room 2A' })).toEqual({
      route: 'updateOccurrence',
      input: {
        seriesId: series.id,
        originalStartAt: thursday,
        scope: 'following',
        location: 'Room 2A',
      },
    });
    expect(planDelete(expanded, 'this')).toEqual({
      route: 'deleteOccurrence',
      input: { seriesId: series.id, originalStartAt: thursday, scope: 'this' },
    });
    expect(planDelete(expanded, 'following')).toEqual({
      route: 'deleteOccurrence',
      input: { seriesId: series.id, originalStartAt: thursday, scope: 'following' },
    });
  });

  it('names an override by its series and original start, never where it moved', () => {
    expect(planEdit({ event: movedRow }, 'this', { title: 'Sync' })).toEqual({
      route: 'updateOccurrence',
      input: {
        seriesId: series.id,
        originalStartAt: movedRow.originalStartAt,
        scope: 'this',
        title: 'Sync',
      },
    });
    expect(planDelete({ event: movedRow }, 'all')).toEqual({
      route: 'delete',
      input: { id: series.id },
    });
  });

  it('moves "All events" from a later occurrence onto the series’ first by the same amount', () => {
    // Thursday 9:00–10:00 dragged to 10:00–11:30
    const patch = {
      title: 'Sync',
      startAt: new Date(thursday.getTime() + H),
      endAt: new Date(thursday.getTime() + 2.5 * H),
    };
    expect(planEdit(expanded, 'all', patch)).toEqual({
      route: 'update',
      input: {
        id: series.id,
        title: 'Sync',
        startAt: new Date(series.startAt.getTime() + H),
        endAt: new Date(series.endAt.getTime() + 1.5 * H),
      },
    });
    // from a moved row the shift is from where it is now, and the series must be given
    expect(
      planEdit(
        { event: movedRow },
        'all',
        { startAt: new Date(movedRow.startAt.getTime() + H) },
        series,
      ),
    ).toEqual({
      route: 'update',
      input: {
        id: series.id,
        startAt: new Date(series.startAt.getTime() + H),
        endAt: series.endAt,
      },
    });
    expect(() => planEdit({ event: movedRow }, 'all', { title: 'Sync' })).toThrow();
  });

  it('moves an all-day series’ dates by the days the occurrence moved', () => {
    const allDay = event({
      id: id('evt_offsite'),
      allDay: true,
      startDate: parseDateString('2026-10-05'),
      endDate: parseDateString('2026-10-06'),
      startAt: new Date(2026, 9, 5),
      endAt: new Date(2026, 9, 6),
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
    });
    const target = { event: allDay, occurrenceStart: new Date(2026, 9, 12) };
    expect(
      planEdit(target, 'all', {
        allDay: true,
        startDate: parseDateString('2026-10-14'),
        endDate: parseDateString('2026-10-15'),
      }),
    ).toEqual({
      route: 'update',
      input: { id: allDay.id, allDay: true, startDate: '2026-10-07', endDate: '2026-10-08' },
    });
  });
});

describe('a series moved to another day', () => {
  // every Monday at 9:00 Toronto, from Monday 5 October 2026
  const weekly = event({
    id: id('evt_one_on_one'),
    title: '1:1',
    startAt: new Date('2026-10-05T13:00:00Z'),
    endAt: new Date('2026-10-05T13:30:00Z'),
    timeZone: 'America/Toronto',
    recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO',
  });
  // the 12 October occurrence, dragged to Tuesday 13 October at 10:00
  const monday = new Date('2026-10-12T13:00:00Z');
  const target = { event: weekly, occurrenceStart: monday };
  const tuesday = {
    startAt: new Date('2026-10-13T14:00:00Z'),
    endAt: new Date('2026-10-13T14:30:00Z'),
  };

  it('takes its weekdays with it for "All events" and "This and following"', () => {
    expect(planEdit(target, 'all', tuesday)).toEqual({
      route: 'update',
      input: {
        id: weekly.id,
        startAt: new Date('2026-10-06T14:00:00Z'),
        endAt: new Date('2026-10-06T14:30:00Z'),
        recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=TU',
      },
    });
    expect(planEdit(target, 'following', tuesday)).toEqual({
      route: 'updateOccurrence',
      input: {
        seriesId: weekly.id,
        originalStartAt: monday,
        scope: 'following',
        ...tuesday,
        recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=TU',
      },
    });
  });

  it('leaves the rule alone for "This event", a change of time alone, or a rule the patch sets', () => {
    expect(planEdit(target, 'this', tuesday).input).not.toHaveProperty('recurrenceRule');
    const later = {
      startAt: new Date(monday.getTime() + H),
      endAt: new Date(monday.getTime() + 1.5 * H),
    };
    expect(planEdit(target, 'all', later).input).not.toHaveProperty('recurrenceRule');
    const own = { ...tuesday, recurrenceRule: 'RRULE:FREQ=DAILY' };
    expect(planEdit(target, 'all', own).input).toMatchObject({
      recurrenceRule: 'RRULE:FREQ=DAILY',
    });
    // a daily series repeats from its start: nothing to move
    expect(
      planEdit(expanded, 'all', { startAt: new Date(thursday.getTime() + 24 * H) }).input,
    ).not.toHaveProperty('recurrenceRule');
  });

  it('moves an all-day series’ weekdays by the days its dates moved', () => {
    const allDay = event({
      id: id('evt_review_day'),
      allDay: true,
      startDate: parseDateString('2026-10-09'),
      endDate: parseDateString('2026-10-10'),
      startAt: new Date(2026, 9, 9),
      endAt: new Date(2026, 9, 10),
      recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=FR',
    });
    const friday = { event: allDay, occurrenceStart: new Date(2026, 9, 16) };
    expect(
      planEdit(friday, 'all', {
        allDay: true,
        startDate: parseDateString('2026-10-19'),
        endDate: parseDateString('2026-10-20'),
      }).input,
    ).toMatchObject({ startDate: '2026-10-12', recurrenceRule: 'RRULE:FREQ=WEEKLY;BYDAY=MO' });
  });
});

describe('"All events" moved across a change of the clocks', () => {
  it('keeps the series at the time of day it was moved to', () => {
    const zone = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      // weekly on Mondays at 10:00 from 2 March 2026; the clocks go forward on Sunday 8 March
      const weekly = event({
        id: id('evt_dst'),
        startAt: new Date(2026, 2, 2, 10),
        endAt: new Date(2026, 2, 2, 11),
        recurrenceRule: 'RRULE:FREQ=WEEKLY',
      });
      const monday = new Date(2026, 2, 9, 10);
      const target = { event: weekly, occurrenceStart: monday };
      // that Monday's meeting, moved to the Saturday before at 10:00: 47 hours earlier
      const plan = planEdit(target, 'all', {
        startAt: new Date(2026, 2, 7, 10),
        endAt: new Date(2026, 2, 7, 11),
      });
      expect(plan.input).toMatchObject({
        startAt: new Date(2026, 1, 28, 10),
        endAt: new Date(2026, 1, 28, 11),
      });
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
});

describe('shiftWeekdays', () => {
  it('moves each weekday of the RRULE and EXRULE lines, keeping positions and other parts', () => {
    expect(shiftWeekdays('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', 1)).toBe(
      'RRULE:FREQ=WEEKLY;BYDAY=TU,WE,TH,FR,SA',
    );
    expect(shiftWeekdays('RRULE:FREQ=WEEKLY;BYDAY=MO;INTERVAL=2', -1)).toBe(
      'RRULE:FREQ=WEEKLY;BYDAY=SU;INTERVAL=2',
    );
    expect(shiftWeekdays('RRULE:FREQ=MONTHLY;BYDAY=2TU', 2)).toBe('RRULE:FREQ=MONTHLY;BYDAY=2TH');
    expect(
      shiftWeekdays(
        'RRULE:FREQ=WEEKLY;BYDAY=SU\nEXRULE:FREQ=WEEKLY;INTERVAL=4;BYDAY=SU\nEXDATE:20261018',
        1,
      ),
    ).toBe('RRULE:FREQ=WEEKLY;BYDAY=MO\nEXRULE:FREQ=WEEKLY;INTERVAL=4;BYDAY=MO\nEXDATE:20261018');
  });

  it('returns a rule with no weekdays, or moved by whole weeks, as it is', () => {
    expect(shiftWeekdays('RRULE:FREQ=DAILY', 3)).toBe('RRULE:FREQ=DAILY');
    expect(shiftWeekdays('RRULE:FREQ=WEEKLY;BYDAY=MO', 7)).toBe('RRULE:FREQ=WEEKLY;BYDAY=MO');
  });
});

describe('the repeat choices', () => {
  const monday = new Date(2026, 9, 5, 9);
  it('writes a rule per choice, a weekly one naming no day', () => {
    expect(repeatRule('none')).toBeNull();
    // no day named: it repeats on the weekday it starts on, wherever its start is moved after
    expect(repeatRule('weekly')).toBe('RRULE:FREQ=WEEKLY');
    expect(repeatRule('weekdays')).toBe('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
  });

  it('reads a rule back as its choice, or custom', () => {
    expect(repeatPresetOf(null, monday)).toBe('none');
    expect(repeatPresetOf('RRULE:FREQ=DAILY', monday)).toBe('daily');
    expect(repeatPresetOf('RRULE:FREQ=WEEKLY;BYDAY=TH', monday)).toBe('weekly');
    expect(repeatPresetOf('RRULE:FREQ=WEEKLY;INTERVAL=2', monday)).toBe('custom');
  });
});

describe('repeatPhrase', () => {
  it('words how a series repeats inside a sentence, day names capitalised', () => {
    const tuesday = new Date(2026, 11, 8, 10, 30);
    expect(repeatPhrase('RRULE:FREQ=WEEKLY;BYDAY=TU,WE,TH,FR,SA', tuesday)).toBe(
      'every week on Tuesday, Wednesday, Thursday, Friday and Saturday',
    );
    expect(repeatPhrase('RRULE:FREQ=WEEKLY;BYDAY=TU', tuesday)).toBe('every week');
  });
});
