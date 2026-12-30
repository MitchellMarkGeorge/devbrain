import { describe, expect, it } from 'vitest';
import type { ExternalCalendar } from '../../integrations/types';
import { calendarsToSync } from '../../sync/calendar-selection';

// The selection rule alone; event-engine.test.ts runs it over stored rows.

function calendar(id: string, overrides: Partial<ExternalCalendar> = {}): ExternalCalendar {
  return { id, name: id, primary: false, color: null, timeZone: 'UTC', ...overrides };
}

const ids = (calendars: ExternalCalendar[]) => calendars.map(({ id }) => id);

describe('calendarsToSync', () => {
  const primary = calendar('ada', { primary: true });
  const team = calendar('team');

  it("syncs only the primary calendar on a source's first listing", () => {
    expect(ids(calendarsToSync([team, primary], { ofSource: [], kept: [] }))).toEqual(['ada']);
  });

  it('syncs the selected calendars once the source has rows, and no new one', () => {
    const ofSource = [
      { externalId: 'ada', selected: false },
      { externalId: 'team', selected: true },
    ];
    const listed = [primary, team, calendar('new', { primary: true })];
    expect(ids(calendarsToSync(listed, { ofSource, kept: [] }))).toEqual(['team']);
  });

  it('goes by the selection a calendar kept from a disconnect, primary or not', () => {
    const kept = [
      { externalId: 'ada', selected: false },
      { externalId: 'team', selected: true },
    ];
    expect(ids(calendarsToSync([primary, team], { ofSource: [], kept }))).toEqual(['team']);
  });

  it('leaves out a selected calendar the account no longer lists', () => {
    const ofSource = [
      { externalId: 'ada', selected: true },
      { externalId: 'gone', selected: true },
    ];
    expect(ids(calendarsToSync([primary], { ofSource, kept: [] }))).toEqual(['ada']);
  });

  it('visits the primary calendar first, then by name, then by id', () => {
    const listed = [
      calendar('z', { name: 'Work' }),
      calendar('b', { name: 'Home' }),
      calendar('a', { name: 'Home' }),
      primary,
    ];
    const ofSource = listed.map(({ id }) => ({ externalId: id, selected: true }));
    expect(ids(calendarsToSync(listed, { ofSource, kept: [] }))).toEqual(['ada', 'a', 'b', 'z']);
  });
});
