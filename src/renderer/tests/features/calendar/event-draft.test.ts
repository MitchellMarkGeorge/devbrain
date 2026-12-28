import { describe, expect, it } from 'vitest';
import type { CalendarId } from '@common/ids';
import {
  changedLabels,
  changeFields,
  draftPatch,
  listText,
  withEventDraft,
  type EventFields,
} from '@renderer/features/calendar/lib/event-draft';
import { moveEnd, moveStart, moveToDay } from '@renderer/features/calendar/lib/timing';

const at = (day: number, hour: number, minute = 0) => new Date(2026, 5, day, hour, minute);
const saved: EventFields = {
  title: 'Standup',
  timing: { start: at(22, 9), end: at(22, 9, 30), allDay: false },
  recurrenceRule: null,
  calendarId: 'cal_work' as CalendarId,
  location: '',
  meetingUrl: 'meet.example.com/x',
  description: '',
};
const draftOf = (...changes: Partial<EventFields>[]) => ({
  saved,
  fields: changes.reduce((fields, change) => changeFields(fields, change, saved), {}),
});

describe("an event's draft", () => {
  it('drops a field put back to what is saved', () => {
    const later = moveStart(saved.timing, at(22, 10));
    expect(draftOf({ title: 'Sync' }, { title: 'Standup' }).fields).toEqual({});
    expect(draftOf({ timing: later }, { timing: moveStart(later, at(22, 9)) }).fields).toEqual({});
  });

  it("keeps the space typed at a title's end, which is no change on its own", () => {
    const draft = draftOf({ title: 'Standup ' });
    expect(draft.fields.title).toBe('Standup ');
    expect(changedLabels(draft)).toEqual([]);
    expect(draftPatch(draft)).toBeNull();
  });

  it('says what changed, a date apart from a time', () => {
    const moved = moveToDay(saved.timing, at(24, 0));
    expect(changedLabels(draftOf({ timing: moved }))).toEqual(['date']);
    expect(changedLabels(draftOf({ timing: moveStart(moved, at(24, 11)) }))).toEqual([
      'date',
      'time',
    ]);
    expect(changedLabels(draftOf({ timing: moveEnd(saved.timing, at(22, 10))! }))).toEqual([
      'time',
    ]);
    expect(listText(['title'])).toBe('title');
    expect(listText(['title', 'time', 'location'])).toBe('title, time and location');
  });

  it('is one edit holding only what changed', () => {
    const draft = draftOf(
      { title: ' Sync ' },
      { timing: moveEnd(saved.timing, at(22, 10))! },
      { meetingUrl: '' },
      { recurrenceRule: 'RRULE:FREQ=DAILY' },
    );
    expect(draftPatch(draft)).toEqual({
      title: 'Sync',
      endAt: at(22, 10),
      meetingUrl: null,
      recurrenceRule: 'RRULE:FREQ=DAILY',
    });
  });

  it("can't be saved with no title, or a meeting link that isn't one", () => {
    expect(draftPatch(draftOf({ title: ' ' }))).toBeNull();
    expect(draftPatch(draftOf({ meetingUrl: 'javascript:alert(1)' }))).toBeNull();
  });

  it('draws the one occurrence shown as edited, and the others as they are', () => {
    const occurrence = (day: number) => ({
      id: `evt_a@${day}`,
      title: 'Standup',
      start: at(day, 9),
      end: at(day, 9, 30),
      extendedProps: { occurrenceOf: 'evt_a' },
    });
    const items = [occurrence(22), occurrence(23)];
    const timing = { start: at(23, 11), end: at(23, 11, 30), allDay: false };
    const shown = { id: 'evt_a', start: at(23, 9) };
    const drawn = withEventDraft(items, shown, { title: 'Sync', timing });
    expect(drawn[0]).toBe(items[0]);
    expect(drawn[1]).toMatchObject({ id: 'evt_a@23', title: 'Sync', start: at(23, 11) });
    // the same array when nothing the grid shows has changed
    expect(withEventDraft(items, shown, { location: 'Room 1' })).toBe(items);
    expect(withEventDraft(items, shown, undefined)).toBe(items);
  });
});
