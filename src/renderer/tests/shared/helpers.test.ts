import { describe, expect, it } from 'vitest';
import type { WorkspaceId } from '@common/ids';
import {
  IntegrationStatus,
  LinkState,
  Provider,
  type Event,
  type SourceSyncStatus,
} from '@common/types';
import { entityLink, eventEntityRef, instanceSummary } from '@renderer/shared/lib/entities';
import { errorCause, mutationErrorCopy } from '@renderer/shared/lib/mutation-errors';
import { importFailure, openFailure } from '@renderer/shared/lib/workspace/errors';
import { hasIntegration, summarizeSync } from '@renderer/shared/lib/sync-state';

// The workspace layout's pure helpers: where an entity opens, a failed write's words, and the
// sidebar's sync line.

const WS = 'wsp_work' as WorkspaceId;

describe('entityLink', () => {
  it('opens tasks, projects and notes at their pages', () => {
    expect(entityLink(WS, { id: 'tsk_1' })).toEqual({
      to: '/app/$workspaceId/tasks/$taskId',
      params: { workspaceId: WS, taskId: 'tsk_1' },
    });
    expect(entityLink(WS, { id: 'prj_1' })).toEqual({
      to: '/app/$workspaceId/projects/$projectId',
      params: { workspaceId: WS, projectId: 'prj_1' },
    });
    expect(entityLink(WS, { id: 'nte_1' })).toEqual({
      to: '/app/$workspaceId/notes/$noteId',
      params: { workspaceId: WS, noteId: 'nte_1' },
    });
  });

  it('opens an event in the calendar on its day', () => {
    // a time scheduled for a task: the calendar's week of it, the task's sheet at that time
    expect(entityLink(WS, { id: 'tbk_1', startAt: new Date(2026, 6, 1, 14) })).toEqual({
      to: '/app/$workspaceId/calendar',
      params: { workspaceId: WS },
      search: { view: 'week', date: '2026-07-01', sheet: 'tbk_1' },
    });
    expect(entityLink(WS, { id: 'evt_1', startAt: new Date(2026, 6, 1, 10) })).toEqual({
      to: '/app/$workspaceId/calendar',
      params: { workspaceId: WS },
      search: { date: '2026-07-01', sheet: 'evt_1', originalStart: undefined },
    });
    expect(entityLink(WS, { id: 'evt_1' })).toEqual({
      to: '/app/$workspaceId/calendar',
      params: { workspaceId: WS },
      search: { date: undefined, sheet: 'evt_1', originalStart: undefined },
    });
  });

  it('opens one occurrence of a series on its day, as that occurrence', () => {
    // a link to Jun 16's 1:1, moved to Jun 17: the day it is on now, named by its original start
    const jun16 = new Date(2026, 5, 16, 10, 30);
    expect(
      entityLink(WS, { id: 'evt_1on1', startAt: new Date(2026, 5, 17, 10), originalStart: jun16 }),
    ).toEqual({
      to: '/app/$workspaceId/calendar',
      params: { workspaceId: WS },
      search: { date: '2026-06-17', sheet: 'evt_1on1', originalStart: jun16.toISOString() },
    });
  });

  it('opens a cancelled event in the sheet on no day, as it is drawn on none', () => {
    const jun9 = new Date(2026, 5, 9, 10, 30);
    expect(
      entityLink(WS, { id: 'evt_1on1', startAt: jun9, originalStart: jun9, cancelled: true }),
    ).toMatchObject({ search: { date: undefined, originalStart: jun9.toISOString() } });
  });
});

describe('eventEntityRef', () => {
  // a weekly 30-minute 1:1, Tuesdays 10:30 local from 2 June 2026
  const START = new Date(2026, 5, 2, 10, 30);
  const event = (extra: Partial<Event> = {}) =>
    ({
      id: 'evt_1on1',
      startAt: START,
      endAt: new Date(2026, 5, 2, 11),
      allDay: false,
      startDate: null,
      endDate: null,
      timeZone: null,
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
      exdates: [],
      overrideStarts: [],
      external: null,
      ...extra,
    }) as unknown as Event;

  it('opens a series on its next occurrence, not its first', () => {
    const jun23 = new Date(2026, 5, 23, 10, 30);
    expect(eventEntityRef(event(), new Date(2026, 5, 22, 9, 48))).toEqual({
      id: 'evt_1on1',
      startAt: jun23,
      originalStart: jun23,
    });
    // ended after four occurrences: its last
    expect(
      eventEntityRef(event({ recurrenceRule: 'RRULE:FREQ=WEEKLY;COUNT=4' }), new Date(2026, 8, 1)),
    ).toMatchObject({ startAt: new Date(2026, 5, 23, 10, 30) });
  });

  it('opens a one-off on its day, and one sync removed as cancelled', () => {
    expect(eventEntityRef(event({ recurrenceRule: null }), new Date(2026, 5, 22))).toEqual({
      id: 'evt_1on1',
      startAt: START,
      cancelled: false,
    });
    const removed = event({
      recurrenceRule: null,
      external: {
        provider: Provider.GOOGLE_CALENDAR,
        state: LinkState.REMOVED,
        key: null,
        url: 'https://calendar.google.com',
        statusLabel: null,
        priorityLabel: null,
        lastSyncedAt: START,
      },
    });
    expect(eventEntityRef(removed, new Date(2026, 5, 22)).cancelled).toBe(true);
  });

  it('has nothing for another kind of id', () => {
    expect(entityLink(WS, { id: 'cal_1' })).toBeNull();
    expect(entityLink(WS, { id: 'nonsense' })).toBeNull();
  });
});

describe('instanceSummary', () => {
  const START = new Date(2026, 5, 2, 10, 30);
  const JUN_9 = new Date(2026, 5, 9, 10, 30);
  const event = (extra: Partial<Event> = {}) =>
    ({
      id: 'evt_1on1',
      title: '1:1',
      startAt: START,
      endAt: new Date(2026, 5, 2, 11),
      recurrenceRule: 'RRULE:FREQ=WEEKLY',
      seriesId: null,
      originalStartAt: null,
      color: null,
      calendar: { id: 'cal_work', name: 'Work', color: '#22c55e' },
      exdates: [],
      overrideStarts: [],
      external: null,
      ...extra,
    }) as unknown as Event;

  it("keeps a series' start, and a one-off's drops", () => {
    expect(
      instanceSummary({ event: event(), start: JUN_9, end: JUN_9, cancelled: false }, JUN_9),
    ).toMatchObject({ originalStart: JUN_9, color: '#22c55e' });
    expect(
      instanceSummary(
        { event: event({ recurrenceRule: null }), start: START, end: START, cancelled: false },
        null,
      ).originalStart,
    ).toBeNull();
  });

  it('keeps the start a series that stopped repeating no longer has, so its sheet says so', () => {
    const former = event({ recurrenceRule: null, originalStartAt: START });
    expect(
      instanceSummary(
        { event: former, start: START, end: START, cancelled: true, notInSeries: true },
        JUN_9,
      ),
    ).toMatchObject({ originalStart: JUN_9, cancelled: true, notInSeries: true });
  });
});

// a failed call as tRPC's client carries it
const failure = (code: string, message = 'Nope', data: Record<string, unknown> = {}) => ({
  data: { code, message, data },
});

describe('mutationErrorCopy', () => {
  it('explains a synced item, whatever it is and wherever it is synced from', () => {
    expect(mutationErrorCopy(failure('external_read_only'), "Couldn't save the event")).toEqual({
      title: "Couldn't save the event",
      description: "It's synced from another app. Change it there.",
    });
  });

  it('says when to retry a rate-limited call', () => {
    const retryAt = new Date(2026, 6, 1, 9, 15);
    const copy = mutationErrorCopy(failure('rate_limited', 'Slow down', { retryAt }), 'x', {
      formatTime: () => '9:15 AM',
    });
    expect(copy).toEqual({ title: 'Too many requests', description: 'Try again after 9:15 AM.' });
    expect(mutationErrorCopy(failure('rate_limited')).description).toBe(
      'Try again in a few minutes.',
    );
  });

  it('asks to wait for a reconnect before switching the account', () => {
    expect(mutationErrorCopy(failure('integration_busy'), "Couldn't switch Linear")).toEqual({
      title: "Couldn't switch Linear",
      description: 'The account is being reconnected. Try again once its sign-in has finished.',
    });
  });

  it('keeps an internal error generic, leading with what failed', () => {
    expect(mutationErrorCopy(new Error('boom'))).toEqual({
      title: 'Something went wrong',
      description: 'Try again.',
    });
    expect(mutationErrorCopy(failure('internal', 'secret detail'), "Couldn't save")).toEqual({
      title: "Couldn't save",
      description: 'Something went wrong. Try again.',
    });
  });

  it("names the action, with core's reason", () => {
    expect(mutationErrorCopy(failure('not_found'), "Couldn't open the task")).toEqual({
      title: "Couldn't open the task",
      description: 'It may have been deleted.',
    });
    for (const entity of ['task', 'event']) {
      expect(
        mutationErrorCopy(failure('already_has_note', '', { entity }), "Couldn't link the note"),
      ).toEqual({
        title: "Couldn't link the note",
        description: `This ${entity} already has a note.`,
      });
    }
    expect(
      mutationErrorCopy(failure('task_hierarchy', 'Tasks cannot be their own parent'), 'x'),
    ).toEqual({
      title: 'x',
      description: "A task can't be a subtask of itself or of one of its own subtasks.",
    });
    expect(
      mutationErrorCopy(
        failure('task_hierarchy', 'Task is not a subtask', { reason: 'not_subtask' }),
        'x',
      ).description,
    ).toBe("It isn't a subtask.");
  });

  it("shows core's own sentence only where it was written for the user", () => {
    expect(
      errorCause(failure('detach_failed', "Task ENG-1 can't be reattached because it was deleted")),
    ).toBe("Task ENG-1 can't be reattached because it was deleted.");
    expect(errorCause(failure('import_file', 'tasks.csv has no "title" column'))).toBe(
      'tasks.csv has no "title" column.',
    );
  });

  it('never shows a message no one wrote for the user', () => {
    const raw = 'SqliteError: no such column tasks.x at /app/src/main/core/tasks/service.ts';
    // a validation's message, an internal error's, a code this build doesn't know, an error that
    // isn't main's, and one with a property's name for its code
    const failures = [
      failure('invalid_input', raw),
      failure('invalid_cursor', raw),
      failure('internal', raw),
      failure('some_new_code', raw),
      failure('toString', raw),
      new Error(raw),
      raw,
    ];
    for (const error of failures) {
      expect(errorCause(error)).toBe('Something went wrong. Try again.');
      const copy = mutationErrorCopy(error, "Couldn't save the task");
      expect(copy).toEqual({
        title: "Couldn't save the task",
        description: 'Something went wrong. Try again.',
      });
      expect(openFailure(error, 'Acme').description).toBe('Something went wrong. Try again.');
      expect(importFailure(error).description).toBe('Something went wrong. Try again.');
    }
    // nor a code, a path or a class name, for any code but those whose sentence core writes
    for (const code of ['not_found', 'unsafe_url', 'workspace_data_missing', 'oauth_error']) {
      const cause = errorCause(failure(code, raw));
      expect(cause).not.toContain('Sqlite');
      expect(cause).not.toContain(code);
    }
  });
});

const NOW = new Date(2026, 6, 1, 9, 0);

function source(extra: Partial<SourceSyncStatus> = {}): SourceSyncStatus {
  return {
    sourceId: 'src_1',
    integrationId: 'int_1',
    provider: 'linear',
    sourceType: 'tasks',
    status: IntegrationStatus.CONNECTED,
    enabled: true,
    running: false,
    lastSyncedAt: new Date(2026, 6, 1, 8, 58),
    lastError: null,
    retryAt: null,
    ...extra,
  } as SourceSyncStatus;
}

describe('hasIntegration', () => {
  it('counts an account that is set up, whatever its state and whether its sources are on or off', () => {
    expect(hasIntegration([source({ enabled: false })])).toBe(true);
    expect(
      hasIntegration([source({ status: IntegrationStatus.NEEDS_REAUTH, enabled: false })]),
    ).toBe(true);
    // turned off, it is still set up: the sidebar says "Sync off", not "Set up sync"
    expect(hasIntegration([source({ status: IntegrationStatus.DISABLED })])).toBe(true);
  });

  it('counts nothing with no sources', () => {
    expect(hasIntegration([])).toBe(false);
  });
});

describe('summarizeSync', () => {
  it('shows nothing while nothing syncs', () => {
    expect(summarizeSync([], true, NOW)).toBeNull();
    expect(summarizeSync([source({ enabled: false })], true, NOW)).toBeNull();
    expect(summarizeSync([source({ status: IntegrationStatus.DISABLED })], true, NOW)).toBeNull();
  });

  it('says a sync that went well is synced, as of the source that synced longest ago', () => {
    const earlier = source({ sourceId: 'src_2' as never, lastSyncedAt: new Date(2026, 6, 1, 7) });
    expect(summarizeSync([source(), earlier], true, NOW)).toEqual({
      state: 'synced',
      retryAt: null,
      syncedAt: new Date(2026, 6, 1, 7),
    });
    // a source turned off is not counted: it brings nothing in
    const off = source({ enabled: false, lastSyncedAt: new Date(2026, 5, 1) });
    expect(summarizeSync([source(), off], true, NOW)?.syncedAt).toEqual(
      new Date(2026, 6, 1, 8, 58),
    );
  });

  it('gives no time until every source has synced once', () => {
    const fresh = source({ sourceId: 'src_2' as never, lastSyncedAt: null });
    expect(summarizeSync([source(), fresh], true, NOW)).toMatchObject({
      state: 'synced',
      syncedAt: null,
    });
  });

  it('puts the worst state first', () => {
    const failed = source({ lastError: 'Boom' });
    const running = source({ running: true });
    const limited = source({ lastError: 'Slow', retryAt: new Date(2026, 6, 1, 9, 15) });
    expect(summarizeSync([failed, running], false, NOW)?.state).toBe('offline');
    expect(summarizeSync([failed, running], true, NOW)?.state).toBe('syncing');
    expect(summarizeSync([failed, limited], true, NOW)?.state).toBe('error');
    expect(summarizeSync([limited], true, NOW)).toMatchObject({
      state: 'rate-limited',
      retryAt: new Date(2026, 6, 1, 9, 15),
    });
    const signedOut = source({ status: IntegrationStatus.NEEDS_REAUTH });
    expect(summarizeSync([signedOut], true, NOW)).toMatchObject({
      state: 'signed-out',
      provider: signedOut.provider,
    });
    // a failure is worse than an account to sign in to again
    expect(summarizeSync([signedOut, failed], true, NOW)?.state).toBe('error');
  });
});
