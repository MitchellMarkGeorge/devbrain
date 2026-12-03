import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventId } from '@common/ids';
import { ReminderService, type Reminder, type ReminderSettings } from '../../reminders/service';
import type { ReminderItem, ReminderSource } from '../../reminders/sources';

// The service's clock is Vitest's: each test starts at 9:00:00 and moves time on, which runs the
// check at the start of each minute.

const MINUTE = 60 * 1000;
const at = (hour: number, minute = 0) => new Date(Date.UTC(2026, 11, 2, hour, minute));

function item(title: string, start: Date, minutes = 30): ReminderItem {
  return {
    instanceKey: `${title}:${start.getTime()}`,
    kind: 'event',
    id: `evt_${title}` as EventId,
    title,
    startAt: start,
    endAt: new Date(start.getTime() + minutes * MINUTE),
    originalStart: null,
  };
}

// a source over a list the test changes, answering as a real one does: what starts in [from, to)
class ListSource implements ReminderSource {
  items: ReminderItem[] = [];
  calls: [Date, Date][] = [];
  async startingBetween(start: Date, end: Date) {
    this.calls.push([start, end]);
    return this.items.filter((i) => i.startAt >= start && i.startAt < end);
  }
}

let source: ListSource;
let settings: ReminderSettings;
let service: ReminderService;
let sent: Reminder[][];
const logger = { warn: vi.fn(), error: vi.fn() };

// what each check sent, as "timing title"
const sentAs = () => sent.map((due) => due.map((r) => `${r.timing} ${r.item.title}`));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(at(9));
  source = new ListSource();
  settings = { enabled: true, leadMinutes: 15 };
  service = new ReminderService({ sources: [source], settings: () => settings, logger });
  sent = [];
  service.onDue(({ reminders }) => sent.push(reminders));
  logger.warn.mockClear();
});

afterEach(async () => {
  await service.stop();
  vi.useRealTimers();
});

// runs the clock to just past `time`'s minute check, which comes 100ms into the minute
async function runUntil(time: Date) {
  await vi.advanceTimersByTimeAsync(time.getTime() + 200 - Date.now());
}

async function startService() {
  service.start();
  await vi.advanceTimersByTimeAsync(0);
}

describe('ReminderService', () => {
  it('reminds of an item leadMinutes it starts, then as it starts', async () => {
    source.items = [item('Standup', at(9, 30))];
    await startService();
    expect(sent).toEqual([]);

    await runUntil(at(9, 14));
    expect(sent).toEqual([]);
    await runUntil(at(9, 15));
    expect(sentAs()).toEqual([['upcoming Standup']]);

    await runUntil(at(9, 30));
    expect(sentAs()).toEqual([['upcoming Standup'], ['startingNow Standup']]);

    // and never again
    await runUntil(at(10, 30));
    expect(sent).toHaveLength(2);
  });

  it('checks on the minute, so an item starting on it is reminded as it starts', async () => {
    vi.setSystemTime(new Date(at(9).getTime() + 20_000));
    source.items = [item('Review', at(9, 16))];
    await startService();
    expect(sent).toEqual([]);

    // 9:01:00.1, the first minute's check: 15 minutes before
    await vi.advanceTimersByTimeAsync(40_100);
    expect(sentAs()).toEqual([['upcoming Review']]);
  });

  it('reminds at once of an item starting within leadMinutes when it starts checking', async () => {
    source.items = [item('Standup', at(9, 5))];
    await startService();
    expect(sentAs()).toEqual([['upcoming Standup']]);
  });

  it('reminds of nothing that started before it started checking', async () => {
    vi.setSystemTime(at(9, 10));
    source.items = [item('Standup', at(9))];
    await startService();
    await runUntil(at(9, 40));
    expect(sent).toEqual([]);
  });

  it('sends what is due at one check together, in the order the items start', async () => {
    source.items = [item('Later', at(9, 10)), item('Sooner', at(9, 5))];
    await startService();
    expect(sentAs()).toEqual([['upcoming Sooner', 'upcoming Later']]);
  });

  it('reminds of a moved item again at its new time', async () => {
    source.items = [item('Standup', at(9, 10))];
    await startService();
    source.items = [item('Standup', at(9, 20))];
    await runUntil(at(9, 5));
    expect(sentAs()).toEqual([['upcoming Standup'], ['upcoming Standup']]);
  });

  it("after a sleep, sends what started meanwhile and hasn't ended as started, once", async () => {
    await startService();
    // what is there when the computer goes to sleep at 9:00, for a check that comes at 10:00
    source.items = [
      item('Ended', at(9, 10), 30),
      item('Going on', at(9, 40), 60),
      item('Coming', at(10, 5)),
    ];
    vi.setSystemTime(at(10));
    await service.checkNow();
    expect(sentAs()).toEqual([['alreadyStarted Going on', 'upcoming Coming']]);

    await runUntil(at(10, 2));
    expect(sent).toHaveLength(1);
  });

  it('checks the time from the last check on, so a late check misses nothing', async () => {
    await startService();
    source.items = [item('Standup', at(9, 20))];
    // 9:20's check runs 30 seconds late
    vi.setSystemTime(at(9, 20).getTime() + 30_000);
    await service.checkNow();
    expect(sentAs()).toEqual([['startingNow Standup']]);
  });

  it('reminds of nothing while off, and nothing past once turned on', async () => {
    settings = { enabled: false, leadMinutes: 15 };
    source.items = [item('Standup', at(9, 10)), item('Planning', at(9, 40))];
    await startService();
    await runUntil(at(9, 15));
    expect(sent).toEqual([]);
    expect(source.calls).toEqual([]);

    settings = { enabled: true, leadMinutes: 15 };
    await runUntil(at(9, 24));
    expect(sent).toEqual([]);
    await runUntil(at(9, 25));
    // Standup started while off; Planning is 15 minutes away at 9:25
    expect(sentAs()).toEqual([['upcoming Planning']]);
  });

  it('follows a new leadMinutes from the next check', async () => {
    source.items = [item('Standup', at(9, 30))];
    await startService();
    settings = { enabled: true, leadMinutes: 30 };
    await runUntil(at(9, 1));
    expect(sentAs()).toEqual([['upcoming Standup']]);
  });

  it("logs a failing source by its error's class and still sends the others'", async () => {
    const failing: ReminderSource = { startingBetween: () => Promise.reject(new TypeError('x')) };
    service = new ReminderService({
      sources: [failing, source],
      settings: () => settings,
      logger,
    });
    service.onDue(({ reminders }) => sent.push(reminders));
    source.items = [item('Standup', at(9, 5))];
    await startService();
    expect(sentAs()).toEqual([['upcoming Standup']]);
    expect(logger.warn).toHaveBeenCalledWith('Reading reminders failed error=TypeError');
  });

  it('sends nothing once stopped, even from a check that was running', async () => {
    let release!: () => void;
    const slow: ReminderSource = {
      startingBetween: (start, end) =>
        new Promise((resolve) => (release = () => resolve(source.startingBetween(start, end)))),
    };
    service = new ReminderService({ sources: [slow], settings: () => settings, logger });
    service.onDue(({ reminders }) => sent.push(reminders));
    source.items = [item('Standup', at(9, 5))];
    service.start();
    const stopped = service.stop();
    release();
    await stopped;
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    expect(sent).toEqual([]);
    expect(await service.checkNow()).toBeUndefined();
  });
});
