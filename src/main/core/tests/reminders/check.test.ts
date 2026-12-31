import { beforeEach, describe, expect, it } from 'vitest';
import { createEvent, updateEvent } from '../../events';
import { checkReminders, newReminderMemory, type ReminderMemory } from '../../reminders';
import { setSetting } from '../../settings';
import { createDb, testScope } from '../utils';

// A check is a read at the scope's time, so each test moves the clock and checks, as main does
// just after each minute starts.

const MINUTE = 60 * 1000;
const at = (hour: number, minute = 0, second = 0) =>
  new Date(Date.UTC(2026, 11, 2, hour, minute, second));

let clock: Date;
let scope: ReturnType<typeof testScope>;
let memory: ReminderMemory;

beforeEach(() => {
  clock = at(9);
  scope = testScope(createDb(), { now: () => clock });
  // checking starts at 9:00, as a workspace opened then
  memory = newReminderMemory(clock);
});

function event(title: string, start: Date, minutes = 30) {
  return createEvent(scope, {
    title,
    startAt: start,
    endAt: new Date(start.getTime() + minutes * MINUTE),
  });
}

// one check at `time`, as "timing title"
function checkAt(time: Date): string[] {
  clock = time;
  const check = checkReminders(scope, memory);
  memory = check.memory;
  return check.reminders.map((reminder) => `${reminder.timing} ${reminder.item.title}`);
}

// a check each minute after the last one up to `time`: what each sent, leaving out those that sent nothing
function checkEachMinuteUntil(time: Date): string[][] {
  const sent: string[][] = [];
  for (let next = clock.getTime() + MINUTE; next <= time.getTime(); next += MINUTE) {
    const due = checkAt(new Date(next));
    if (due.length > 0) sent.push(due);
  }
  return sent;
}

describe('checkReminders', () => {
  it('reminds of an item the lead time before it starts, then as it starts, and never again', () => {
    event('Standup', at(9, 30));
    expect(checkAt(at(9))).toEqual([]);

    expect(checkEachMinuteUntil(at(9, 14))).toEqual([]);
    expect(checkAt(at(9, 15))).toEqual(['upcoming Standup']);
    expect(checkEachMinuteUntil(at(9, 29))).toEqual([]);
    expect(checkAt(at(9, 30))).toEqual(['startingNow Standup']);
    expect(checkEachMinuteUntil(at(10, 30))).toEqual([]);
  });

  it('reminds at once of an item starting within the lead time when checking starts', () => {
    event('Standup', at(9, 5));
    expect(checkAt(at(9))).toEqual(['upcoming Standup']);
  });

  it('reminds of nothing that started before checking started', () => {
    event('Standup', at(8, 50), 120);
    expect(checkAt(at(9))).toEqual([]);
    expect(checkEachMinuteUntil(at(9, 40))).toEqual([]);
  });

  it('gives what is due at one check together, in the order the items start', () => {
    event('Later', at(9, 10));
    event('Sooner', at(9, 5));
    expect(checkAt(at(9))).toEqual(['upcoming Sooner', 'upcoming Later']);
  });

  it('reminds of a moved item again at its new time', () => {
    const standup = event('Standup', at(9, 10));
    expect(checkAt(at(9))).toEqual(['upcoming Standup']);

    updateEvent(scope, standup.id, { startAt: at(9, 20), endAt: at(9, 50) });
    expect(checkEachMinuteUntil(at(9, 5))).toEqual([['upcoming Standup']]);
  });

  it("after a sleep, gives what started meanwhile and hasn't ended as started, once", () => {
    expect(checkAt(at(9))).toEqual([]);
    event('Ended', at(9, 10), 30);
    event('Going on', at(9, 40), 60);
    event('Coming', at(10, 5));

    // the computer slept from 9:00 to 10:00
    expect(checkAt(at(10))).toEqual(['alreadyStarted Going on', 'upcoming Coming']);
    expect(checkEachMinuteUntil(at(10, 2))).toEqual([]);
  });

  it('looks from the last check on, so a late check misses nothing', () => {
    event('Standup', at(9, 20));
    expect(checkEachMinuteUntil(at(9, 4))).toEqual([]);
    // no check from 9:05 on, and 9:20's runs 30 seconds late
    expect(checkAt(at(9, 20, 30))).toEqual(['startingNow Standup']);
  });

  it('finds nothing while reminders are off, and nothing past once they are on', () => {
    setSetting(scope.app, 'settings.reminders', { enabled: false, before: '15m' });
    event('Standup', at(9, 10));
    event('Planning', at(9, 40));
    expect(checkAt(at(9))).toEqual([]);
    expect(checkEachMinuteUntil(at(9, 15))).toEqual([]);

    setSetting(scope.app, 'settings.reminders', { enabled: true, before: '15m' });
    // Standup started while off; Planning is 15 minutes away at 9:25
    expect(checkEachMinuteUntil(at(9, 30))).toEqual([['upcoming Planning']]);
  });

  it('follows a new lead time from the next check', () => {
    event('Standup', at(9, 30));
    expect(checkAt(at(9))).toEqual([]);
    setSetting(scope.app, 'settings.reminders', { enabled: true, before: '30m' });
    expect(checkAt(at(9, 1))).toEqual(['upcoming Standup']);
  });

  it('forgets a reminder a day after its item started', () => {
    event('Standup', at(9, 5));
    checkAt(at(9));
    expect(memory.sentStarts.size).toBeGreaterThan(0);

    checkAt(new Date(at(9, 6).getTime() + 24 * 60 * MINUTE));
    expect(memory.sentStarts.size).toBe(0);
  });

  it('writes nothing and sends no change', () => {
    event('Standup', at(9, 5));
    const changes: unknown[] = [];
    scope.changes.add((change) => changes.push(change));
    checkAt(at(9));
    expect(changes).toEqual([]);
  });
});
