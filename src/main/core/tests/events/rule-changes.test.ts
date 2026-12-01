import { describe, it, expect } from 'vitest';
import { onlyEndChanged } from '../../events/recurrence';

// Google keeps a series' exceptions when only its end changes, and discards them for any other
// change to its rule (docs/calendar/occurrence-links.md, "A synced series changing in Google").

describe('onlyEndChanged', () => {
  it('is true when only UNTIL or COUNT is added, changed or dropped', () => {
    const weekly = 'RRULE:FREQ=WEEKLY;BYDAY=TU';
    expect(onlyEndChanged(weekly, 'RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20261229T045959Z')).toBe(true);
    expect(
      onlyEndChanged('RRULE:FREQ=WEEKLY;COUNT=6', 'RRULE:FREQ=WEEKLY;UNTIL=20261229T045959Z'),
    ).toBe(true);
    expect(onlyEndChanged('RRULE:FREQ=WEEKLY;COUNT=6', 'RRULE:FREQ=WEEKLY;COUNT=3')).toBe(true);
    // the parts in another order are the same rule
    expect(onlyEndChanged(weekly, 'RRULE:BYDAY=TU;FREQ=WEEKLY;COUNT=2')).toBe(true);
    // EXDATE lines kept as they were
    expect(
      onlyEndChanged(
        `${weekly}\nEXDATE:20261215T153000Z`,
        `${weekly};COUNT=4\nEXDATE:20261215T153000Z`,
      ),
    ).toBe(true);
  });

  it('is false for any other change', () => {
    expect(onlyEndChanged('RRULE:FREQ=WEEKLY', 'RRULE:FREQ=WEEKLY;INTERVAL=2')).toBe(false);
    expect(onlyEndChanged('RRULE:FREQ=WEEKLY;BYDAY=TU', 'RRULE:FREQ=WEEKLY;BYDAY=WE')).toBe(false);
    expect(onlyEndChanged('RRULE:FREQ=WEEKLY', 'RRULE:FREQ=DAILY;COUNT=5')).toBe(false);
    expect(onlyEndChanged('RRULE:FREQ=WEEKLY', 'RRULE:FREQ=WEEKLY\nEXDATE:20261215T153000Z')).toBe(
      false,
    );
  });

  it("is null for a rule it can't read", () => {
    expect(
      onlyEndChanged('RRULE:FREQ=WEEKLY\nRDATE:20261231T140000Z', 'RRULE:FREQ=WEEKLY'),
    ).toBeNull();
    expect(onlyEndChanged('RRULE:FREQ=WEEKLY', 'RRULE:FREQ=WEEKLY\nRRULE:FREQ=DAILY')).toBeNull();
  });
});
